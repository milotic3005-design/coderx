/**
 * CMS posts each quarter's files weeks before they take effect. These tests load a January 2027
 * quarter next to October 2026 and move the clock across January 1.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { importRelease } from "@/ingest/pipeline";
import { benefitData, resolveBenefitQuery } from "@/lib/data/benefit";
import { getDrugDetail, getFamilyListing, getHcpcsDetail, getHealth, getHomeData, getNdcDetail } from "@/lib/data/queries";
import { auditItems, biosimilarGroups, quarterlyChanges, siteOfCareData } from "@/lib/data/tools";
import type { DbHandle } from "@/lib/db/client";
import { seededDb } from "../helpers/db";
import { FIXTURE_DIR, fixtureFetcher } from "../helpers/fixtures";

const BEFORE = new Date("2026-12-31T23:00:00-05:00");
const AFTER = new Date("2027-01-01T01:00:00-05:00");

/** The October fixture re-dated to January, with Truxima's code changed from Q5115 to Q5154. */
const january = (file: string, edits: [string, string][] = []) => {
  const text = readFileSync(join(FIXTURE_DIR, file), "latin1");
  return [["October 1, 2026 through December 31, 2026", "January 1, 2027 through March 31, 2027"], ["Q5115", "Q5154"], ...edits].reduce((s, [from, to]) => {
    if (from !== "Q5115" && !s.includes(from)) throw new Error(`${file} has no "${from}"`);
    return s.replaceAll(from, to);
  }, text);
};

const URLS = { payment: "https://www.cms.gov/payment-2027q1.zip", crosswalk: "https://www.cms.gov/crosswalk-2027q1.zip", mue: "https://www.cms.gov/mue-2027q1.zip", hcpcs: "https://www.cms.gov/hcpcs-2027q1.zip" };

let h: DbHandle;
beforeAll(async () => {
  h = await seededDb();
  const hcpcs = readFileSync(join(FIXTURE_DIR, "hcpcs-2026q4.txt"), "latin1")
    .split("\n")
    .map((l) => (l.startsWith("Q5154") ? l.replace("2025100120251001", "2027010120270101") : l))
    .join("\n");
  const fetcher = fixtureFetcher({
    [URLS.payment]: zipSync({ "section 508 version of January 2027 Medicare Part B Payment Limit File 120326.csv": strToU8(january("payment-2026q4.csv", [["72.094", "71.133"]]), true) }),
    [URLS.crosswalk]: zipSync({
      "section 508 version of January 2027 ASP NDC-HCPCS Crosswalk 120326.csv": strToU8(january("crosswalk-asp-2026q4.csv"), true),
      "section 508 version of January 2027 OPPS NDC-HCPCS Crosswalk 120326.csv": strToU8(january("crosswalk-opps-2026q4.csv"), true),
    }),
    [URLS.mue]: zipSync({ "MCR_MUE_PractitionerServices_Eff_01-01-2027.csv": strToU8(readFileSync(join(FIXTURE_DIR, "mue-practitioner-2026q4.csv"), "latin1").replace("J9312,150,", "J9312,140,"), true) }),
    [URLS.hcpcs]: zipSync({ "HCPC2027_JAN_ANWEB_120226.txt": strToU8(hcpcs, true) }),
  });
  for (const [sourceKey, url] of [["cms_hcpcs", URLS.hcpcs], ["cms_payment_limits", URLS.payment], ["cms_ndc_hcpcs", URLS.crosswalk], ["cms_mue_practitioner", URLS.mue]] as const) {
    const outcome = await importRelease(h.db, { sourceKey, period: "2027-Q1", url, publicationLabel: "December 2026" }, { fetcher, plausibility: "relaxed" });
    if (outcome.status !== "imported") throw new Error(`${sourceKey}: ${outcome.reason}`);
  }
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: BEFORE });
});
afterAll(async () => {
  vi.useRealTimers();
  await h?.close();
});

describe("before the next quarter starts", () => {
  it("code page: today's limit is current and January's is upcoming", async () => {
    const d = (await getHcpcsDetail("J9312", h.db))!;
    expect(d.latestPaymentPeriod).toBe("2026-Q4");
    expect(d.payment).toMatchObject({ period: "2026-Q4", paymentLimit: "72.094" });
    expect(d.upcomingPayment).toMatchObject({ period: "2027-Q1", paymentLimit: "71.133", effectiveStart: "2027-01-01" });
    expect(d.payments.map((p) => p.period)).toEqual(["2027-Q1", "2026-Q4", "2026-Q3"]);
    expect(d.billingUnit.period).toBe("2026-Q4");
    expect(d.releases.payment?.period).toBe("2026-Q4");
    expect(d.releases.crosswalk?.period).toBe("2026-Q4");
    expect(d.mue.find((m) => m.serviceType === "practitioner")).toMatchObject({ value: 150, period: "2026-Q4" });
  });

  it("code page: an NDC in both quarters stays current", async () => {
    const d = (await getHcpcsDetail("J9312", h.db))!;
    expect(d.latestCrosswalkPeriod).toBe("2026-Q4");
    expect(d.crosswalk.map((x) => [x.ndcFormatted, x.isCurrent, x.isUpcoming, x.latestPeriod])).toEqual([
      ["50242-0051-21", true, false, "2026-Q4"],
      ["50242-0053-06", true, false, "2026-Q4"],
    ]);
  });

  it("code page: a code that ends with this quarter is still current", async () => {
    const d = (await getHcpcsDetail("Q5115", h.db))!;
    expect(d.payment).toMatchObject({ period: "2026-Q4", paymentLimit: "35.988" });
    expect(d.upcomingPayment).toBeNull();
    expect(d.crosswalk.every((x) => x.isCurrent)).toBe(true);
    expect(d.linkedDrugs.map((x) => [x.slug, x.relationship.isCurrent])).toEqual([["truxima-rituximab-abbs", true]]);
  });

  it("code page: a code that starts in January has no limit today, and says when it starts", async () => {
    const d = (await getHcpcsDetail("Q5154", h.db))!;
    expect(d.startsOn).toBe("2027-01-01");
    expect(d.payment).toBeNull();
    expect(d.upcomingPayment).toMatchObject({ period: "2027-Q1", paymentLimit: "35.988" });
    expect(d.billingUnit).toMatchObject({ text: "10 MG", period: "2027-Q1" });
    expect(d.crosswalk.map((x) => [x.ndcFormatted, x.isCurrent, x.isUpcoming, x.latestPeriod])).toEqual([
      ["63459-0103-10", false, true, "2027-Q1"],
      ["63459-0104-50", false, true, "2027-Q1"],
    ]);
  });

  it("drug page: the code billed today comes first and its replacement is upcoming", async () => {
    const d = (await getDrugDetail("truxima-rituximab-abbs", h.db))!;
    expect(d.codes.map((c) => [c.code, c.relationship?.isCurrent, c.isUpcoming, c.payment?.period ?? null, c.upcomingPayment?.period ?? null])).toEqual([
      ["Q5115", true, false, "2026-Q4", null],
      ["Q5154", false, true, null, "2027-Q1"],
    ]);
    expect(d.codes[1].startsOn).toBe("2027-01-01");
    expect(d.releases.payment?.period).toBe("2026-Q4");
  });

  it("NDC page: today's code and limit lead", async () => {
    const d = (await getNdcDetail("63459010310", h.db))!;
    expect(d.crosswalk.map((x) => [x.hcpcsCode, x.isCurrent, x.isUpcoming])).toEqual([
      ["Q5115", true, false],
      ["Q5154", false, true],
    ]);
    const rituxan = (await getNdcDetail("50242005121", h.db))!;
    expect(rituxan.codes[0].payment).toMatchObject({ period: "2026-Q4", paymentLimit: "72.094" });
    expect(rituxan.codes[0].upcomingPayment).toMatchObject({ period: "2027-Q1" });
  });

  it("tools price with the quarter in effect", async () => {
    const audit = await auditItems([{ hcpcs: "J9312", ndc11: "50242005121" }], h.db);
    expect(audit).toMatchObject({ paymentPeriod: "2026-Q4", crosswalkPeriod: "2026-Q4" });
    expect(audit.rows[0].code?.payment).toMatchObject({ period: "2026-Q4", limit: "72.094" });

    const { groups, paymentPeriod } = await biosimilarGroups(h.db);
    expect(paymentPeriod).toBe("2026-Q4");
    expect(groups.flatMap((g) => g.products).find((p) => p.slug === "rituxan-rituximab")?.codes[0].payment?.limit).toBe("72.094");

    expect((await siteOfCareData("J9312", h.db)).asp).toMatchObject({ period: "2026-Q4", limit: 72.094 });
    expect((await benefitData({ code: "J9312" }, h.db)).asp).toMatchObject({ period: "2026-Q4", limit: 72.094 });
    expect((await resolveBenefitQuery("63459-0103-10", h.db)).code).toBe("Q5115");
  });

  it("home and browse pages name the quarter in effect", async () => {
    expect((await getHomeData(h.db)).paymentPeriod).toBe("2026-Q4");
    const list = (await getFamilyListing("J", { page: 1, pageSize: 100, status: "all", drugOnly: false }, h.db))!;
    expect(list.paymentPeriod).toBe("2026-Q4");
    expect(list.rows.find((r) => r.code === "J9312")?.paymentLimit).toBe("72.094");
  });

  it("the changes report still opens on the newest quarter and cites that quarter's files", async () => {
    const d = await quarterlyChanges(null, h.db);
    expect(d).toMatchObject({ period: "2027-Q1", previous: "2026-Q4" });
    expect(d.provenance.filter((p) => p.sourceKey !== "cms_opps_addendum_b").map((p) => p.period)).toEqual(["2027-Q1", "2027-Q1", "2027-Q1"]);
  });

  it("the health check reports both the quarter in effect and the one waiting", async () => {
    const health = await getHealth(h.db);
    expect(health.latest.cms_payment_limits.period).toBe("2026-Q4");
    expect(health.upcoming.cms_payment_limits.period).toBe("2027-Q1");
    // The code table is rebuilt from the newest HCPCS file, so that file is what the pages cite.
    expect(health.latest.cms_hcpcs.period).toBe("2027-Q1");
  });
});

describe("once the quarter starts", () => {
  beforeEach(() => {
    vi.setSystemTime(AFTER);
  });

  it("switches every page to the January price without a new import", async () => {
    const d = (await getHcpcsDetail("J9312", h.db))!;
    expect(d.payment).toMatchObject({ period: "2027-Q1", paymentLimit: "71.133" });
    expect(d.upcomingPayment).toBeNull();
    expect(d.mue.find((m) => m.serviceType === "practitioner")?.value).toBe(140);
    expect((await siteOfCareData("J9312", h.db)).asp).toMatchObject({ period: "2027-Q1", limit: 71.133 });
    expect((await getHealth(h.db)).upcoming).toEqual({});
  });

  it("switches the drug to its new code", async () => {
    const d = (await getDrugDetail("truxima-rituximab-abbs", h.db))!;
    expect(d.codes.map((c) => [c.code, c.relationship?.isCurrent, c.isUpcoming, c.startsOn])).toEqual([
      ["Q5154", true, false, null],
      ["Q5115", false, false, null],
    ]);
    expect((await resolveBenefitQuery("63459-0103-10", h.db)).code).toBe("Q5154");
  });
});
