import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseAlert } from "@/lib/payer-changes/parse-alert";
import type { PayerChange } from "@/lib/payer-changes/types";
import {
  DEFAULT_FILTERS,
  changeTypes,
  daysBetween,
  filterChanges,
  filtersToQuery,
  isUnconfirmed,
  parseFilters,
  payerFamily,
  tiles,
  whenLabel,
  type Filters,
} from "@/lib/payer-changes/view";

// The saved Dec 11 alert, not data/payer-changes.json, so these tests do not change when a new alert is imported.
const { changes } = parseAlert(readFileSync(resolve(__dirname, "../fixtures/payer-alert-2026-12-11.txt"), "utf8")).file;
const TODAY = "2026-12-13";
const f = (over: Partial<Filters>): Filters => ({ ...DEFAULT_FILTERS, ...over });
const find = (payer: RegExp, drug: RegExp) => {
  const hits = changes.filter((c) => payer.test(c.payer) && drug.test(c.drug));
  expect(hits).toHaveLength(1);
  return hits[0];
};

describe("dates", () => {
  it("counts whole days between two ISO dates", () => {
    expect(daysBetween("2026-12-13", "2027-01-01")).toBe(19);
    expect(daysBetween("2026-12-13", "2026-12-01")).toBe(-12);
    expect(daysBetween("2027-03-01", "2027-03-15")).toBe(14); // across a month with no daylight-saving surprise
  });

  it("words a past date as in effect, never a negative count", () => {
    expect(whenLabel(-12)).toBe("In effect · 12 days ago");
    expect(whenLabel(-1)).toBe("In effect · 1 day ago");
    expect(whenLabel(0)).toBe("Today");
    expect(whenLabel(1)).toBe("1 day away");
    expect(whenLabel(19)).toBe("19 days away");
  });
});

describe("change types", () => {
  it("reads the kind of change from the row's wording", () => {
    expect(changeTypes(find(/^Aetna$/, /^Onivyde/))).toContain("pa");
    expect(changeTypes(find(/^Ambetter/, /^Infused cancer/))).toContain("coverage");
    expect(changeTypes(find(/^Premera/, /^trastuzumab: Kanjinti/))).toContain("preferred");
    expect(changeTypes(find(/^Kaiser/, /^Site of care/))).toContain("site");
    expect(changeTypes(find(/^Medicare \(CMS\)/, /340B/))).toContain("billing");
    expect(changeTypes(find(/^CHPW/, /antibiotics/))).toContain("billing");
  });

  it("calls a row with no other kind a criteria or policy update", () => {
    expect(changeTypes(find(/^UnitedHealthcare \(Commercial\)/, /^Benlysta/))).toEqual(["criteria"]);
  });

  it("groups a payer's lines of business under one name", () => {
    expect(payerFamily("UnitedHealthcare (Medicare Advantage)")).toBe("UnitedHealthcare");
    expect(payerFamily("Ambetter (Exchange formulary)")).toBe("Ambetter");
    expect(payerFamily("Premera/LifeWise")).toBe("Premera/LifeWise");
  });
});

describe("filterChanges", () => {
  it("finds an HCPCS code typed in lower case", () => {
    const hits = filterChanges(changes, f({ q: "j9279", window: "all" }), TODAY);
    expect(hits.map((c) => c.drug)).toEqual(expect.arrayContaining([expect.stringMatching(/^Otarmeni/)]));
    expect(hits.every((c) => c.codes.includes("J9279"))).toBe(true);
  });

  it("needs every word of the search somewhere in the row", () => {
    const hits = filterChanges(changes, f({ q: "kanjinti premera", window: "all" }), TODAY);
    expect(hits).toHaveLength(1);
    expect(hits[0].payer).toBe("Premera/LifeWise");
  });

  it("keeps changes in effect or due within the window", () => {
    const in14 = filterChanges(changes, f({ window: "14" }), TODAY);
    expect(in14.length).toBeGreaterThan(0);
    expect(in14.every((c) => daysBetween(TODAY, c.effective) <= 14)).toBe(true);
    const in30 = filterChanges(changes, f({ window: "30" }), TODAY);
    expect(in30.some((c) => c.effective === "2027-01-01")).toBe(true);
    expect(in30.some((c) => c.effective === "2027-01-16")).toBe(false);
    expect(filterChanges(changes, f({ window: "now" }), TODAY).every((c) => c.effective <= TODAY)).toBe(true);
    expect(filterChanges(changes, f({ window: "all" }), TODAY)).toHaveLength(changes.length);
  });

  it("keeps only rows that affect current patients when asked", () => {
    const hits = filterChanges(changes, f({ window: "all", current: true }), TODAY);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((c) => c.currentPatients.startsWith("Yes"))).toBe(true);
  });

  it("filters by payer and by kind of change together", () => {
    const hits = filterChanges(changes, f({ window: "all", payer: "UnitedHealthcare", type: "pa" }), TODAY);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((c) => c.payer.startsWith("UnitedHealthcare") && changeTypes(c).includes("pa"))).toBe(true);
  });

  it("finds rows still to be confirmed, and trusts a follow-up note over the alert's wording", () => {
    const regence = find(/^Regence/, /^denosumab, cancer/);
    expect(isUnconfirmed(regence)).toBe(true);
    const confirmed: PayerChange = { ...regence, review: { date: "2026-12-20", verdict: "Confirmed", text: "On the policy." } };
    expect(isUnconfirmed(confirmed)).toBe(false);
    const hits = filterChanges(changes, f({ window: "all", unconfirmed: true }), TODAY);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every(isUnconfirmed)).toBe(true);
  });
});

describe("tiles", () => {
  it("counts what each tile's filter would show", () => {
    const t = tiles(changes, TODAY);
    expect(t.within14).toBe(filterChanges(changes, f({ window: "14" }), TODAY).length);
    expect(t.within30).toBe(filterChanges(changes, f({ window: "30" }), TODAY).length);
    expect(t.current).toBe(filterChanges(changes, f({ window: "all", current: true }), TODAY).length);
    expect(t.unconfirmed).toBe(filterChanges(changes, f({ window: "all", unconfirmed: true }), TODAY).length);
  });
});

describe("filters in the address", () => {
  it("ignores values it does not know", () => {
    expect(parseFilters({ when: "7", type: "bogus", current: "maybe", payer: "Nobody" }, ["Aetna"])).toEqual(DEFAULT_FILTERS);
  });

  it("reads what it knows and writes only what differs from the defaults", () => {
    const parsed = parseFilters({ q: "  Kanjinti ", when: "all", type: "preferred", current: "1", payer: "Aetna" }, ["Aetna"]);
    expect(parsed).toEqual(f({ q: "Kanjinti", window: "all", type: "preferred", current: true, payer: "Aetna" }));
    expect(filtersToQuery(parsed)).toBe("q=Kanjinti&payer=Aetna&when=all&type=preferred&current=1");
    expect(filtersToQuery(DEFAULT_FILTERS)).toBe("");
    expect(parseFilters({ q: ["first", "second"] }, [])).toEqual(f({ q: "first" }));
  });
});
