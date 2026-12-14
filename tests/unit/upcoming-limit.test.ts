import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CrosswalkTable, PaymentHistoryTable, UpcomingLimit } from "@/components/detail-blocks";
import type { CrosswalkEntry, PaymentPeriod } from "@/lib/data/queries";

const period = (p: Partial<PaymentPeriod>): PaymentPeriod => ({
  period: "2026-Q4", effectiveStart: "2026-10-01", effectiveEnd: "2026-12-31", paymentLimit: "72.094", paymentLimitText: null, dosageDescriptor: "10 MG", coinsurancePct: "20",
  vaccineAwpPct: null, vaccineLimit: null, bloodAwpPct: null, bloodLimit: null, clottingFactor: null, notes: null, methodology: "ASP", aspDataPeriod: null, releaseId: 1, revisions: [], ...p,
});
const now = period({});
const next = period({ period: "2027-Q1", effectiveStart: "2027-01-01", effectiveEnd: "2027-03-31", paymentLimit: "71.133" });
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("a price CMS has posted but that has not started", () => {
  it("is labeled upcoming with its start date and the change from today's", () => {
    expect(text(renderToStaticMarkup(createElement(UpcomingLimit, { now, next })))).toBe("Upcoming: $71.133 per 10 MG starts Jan 1, 2027 (Q1 2027), −1.3% from today’s limit.");
  });
  it("gives no change when nothing is in effect today, and quotes CMS text as published", () => {
    expect(text(renderToStaticMarkup(createElement(UpcomingLimit, { now: null, next: { ...next, paymentLimit: null, paymentLimitText: "N/A" } })))).toBe("Upcoming: N/A per 10 MG starts Jan 1, 2027 (Q1 2027).");
  });
  it("shows nothing when no later quarter is posted", () => {
    expect(renderToStaticMarkup(createElement(UpcomingLimit, { now, next: null }))).toBe("");
  });
  it("is marked in the history table, and only that row", () => {
    const html = renderToStaticMarkup(createElement(PaymentHistoryTable, { payments: [next, now], caption: "History", latestPeriod: "2026-Q4" }));
    const rows = html.split("<tr").slice(2).map(text);
    expect(rows[0]).toContain("Q1 2027 Upcoming");
    expect(rows[1]).not.toContain("Upcoming");
  });
  it("marks an NDC that only the next crosswalk lists by its start, not as dropped", () => {
    const entry: CrosswalkEntry = { ndcRaw: "0310-0720-10", ndc11: "00310072010", ndcFormatted: "00310-0720-10", hcpcsCode: "J9397", nocGenericName: null, labelerName: "AstraZeneca", drugName: "Faslodex", hcpcsDosage: "25 MG", packageSize: "5", packageQuantity: "2", billUnitsPerItem: "10", billUnitsPerPackage: "20", types: ["ASP"], periods: ["2027-Q1"], latestPeriod: "2027-Q1", isCurrent: false, isUpcoming: true, releaseId: 1, fda: null, medicaid: null };
    const html = text(renderToStaticMarkup(createElement(CrosswalkTable, { entries: [entry], caption: "x", latestPeriod: "2026-Q4" })));
    expect(html).toContain("Starts Q1 2027");
    expect(html).not.toContain("Not in");
  });
});
