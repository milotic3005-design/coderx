/** One line per payer for the Washington drug coverage page, on small made-up plans that copy the real files' values. */
import { describe, expect, it } from "vitest";
import type { CopayRow } from "@/lib/copay-compare";
import { costRange, payerSummary, searchPlans, tierLabel } from "@/lib/coverage-summary";
import type { CoverageGroup, WaCoverageData } from "@/lib/data/wa-coverage";
import { appleHealthRow, exchangeRows, partDRow, type CoverageRow, type PdlRow } from "@/lib/wa-coverage";

const match = { matchedName: "test", rxcuis: ["1", "2"], products: [], ndcs: ["n1"] };
const cost = (over: Partial<CopayRow>): CopayRow => ({ group: "partd", insurer: "Medicare Part D plan (PDP)", plan: "Test", planId: "S1", tier: "Tier 3", cost: "$47.00 copay", supply: "", deductibleFirst: "no", deductibleNote: null, restrictions: "", other: [], sort: { rank: 0, amount: 47 }, ...over });
const copays = (over: Partial<WaCoverageData["copays"]> = {}): WaCoverageData["copays"] => ({ rows: [], unlisted: [], provenance: [], partdLoaded: true, exchangeMissing: [], insulin: "none", ...over });
const group = (key: CoverageGroup["key"], name: string, rows: CoverageRow[], state: CoverageGroup["state"] = "ok"): CoverageGroup => ({ key, name, title: name, state, rows, note: null, provenance: [] });
const pdl = (over: Partial<PdlRow>): PdlRow => ({ ndc11: "n1", label: "TEST", coverage: "CP", nonCoveredReason: "", pharmacyPreferred: "P", pharmacyPa: "Y", medicalPreferred: "X", medicalPa: "", paPolicy: "", ...over });

describe("Medicare Part D, many plans in one line", () => {
  const formularies = [
    { formularyId: "A", pdpPlans: 4, mapdPlans: 100 },
    { formularyId: "B", pdpPlans: 0, mapdPlans: 19 },
    { formularyId: "C", pdpPlans: 2, mapdPlans: 0 },
  ];
  const listing = (formularyId: string, rxcui: string, quantityLimit: boolean, tier = 3) => ({ formularyId, rxcui, tier, priorAuth: true, stepTherapy: false, quantityLimit });

  it("gives the plan count instead of 'unknown' when plans differ", () => {
    const s = payerSummary(group("partd", "Medicare Part D", [partDRow(match, formularies, [listing("A", "1", true), listing("B", "1", false)])]), copays());
    expect(s.listed).toEqual({ text: "123 of 125 plans", tone: "yes" });
    expect(s.priorAuth).toEqual({ text: "Yes", tone: "yes" });
    expect(s.stepTherapy).toEqual({ text: "No", tone: "no" });
    expect(s.quantityLimit).toEqual({ text: "104 of 123 plans", tone: "some" });
  });
  it("counts plans where a limit covers only some forms apart", () => {
    const some = partDRow(match, formularies, [listing("A", "1", true), listing("A", "2", false), listing("B", "1", true)]);
    expect(payerSummary(group("partd", "Medicare Part D", [some]), copays()).quantityLimit).toEqual({ text: "19 of 123 plans; some forms on 104", tone: "some" });
    const only = partDRow(match, formularies, [listing("A", "1", true), listing("A", "2", false), listing("B", "1", false)]);
    expect(payerSummary(group("partd", "Medicare Part D", [only]), copays()).quantityLimit).toEqual({ text: "Some forms on 104 of 123 plans", tone: "some" });
    const every = partDRow(match, formularies, [listing("A", "1", true), listing("A", "2", false)]);
    expect(payerSummary(group("partd", "Medicare Part D", [every]), copays()).quantityLimit).toEqual({ text: "Some forms", tone: "some" });
  });
  it("shows a dash, not 'No', for limits and cost when no plan lists the drug", () => {
    const s = payerSummary(group("partd", "Medicare Part D", [partDRow(match, formularies, [])]), copays());
    expect(s.listed).toEqual({ text: "No (0 of 125 plans)", tone: "no" });
    for (const cell of [s.priorAuth, s.stepTherapy, s.quantityLimit]) expect(cell).toEqual({ text: "—", tone: "none" });
    expect(s).toMatchObject({ tier: "—", cost: "—" });
  });
  it("says every plan lists it when they all do", () => {
    const s = payerSummary(group("partd", "Medicare Part D", [partDRow(match, formularies.slice(0, 1), [listing("A", "1", true)])]), copays());
    expect(s.listed).toEqual({ text: "All 104 plans", tone: "yes" });
  });
});

describe("exchange plans, one row per plan", () => {
  const plans = ["P1", "P2", "P3"].map((planId) => ({ planId, name: planId, costs: {} }));
  const listing = (planId: string, tier: string, pa: boolean) => ({ planId, tier, pa, st: false, ql: true });
  it("counts plans and reads the tier codes in plain words, once each", () => {
    const rows = exchangeRows(match, plans, [listing("P1", "PREFERREDBRAND", true), listing("P2", "PREFERRED-BRAND", false)]);
    const s = payerSummary(group("exchange_ambetter", "Ambetter", rows), copays({ rows: [cost({ group: "exchange", insurer: "Ambetter" }), cost({ group: "exchange", insurer: "Other", sort: { rank: 0, amount: 900 } })] }));
    expect(s).toMatchObject({ listed: { text: "2 of 3 plans", tone: "yes" }, tier: "Preferred brand", priorAuth: { text: "1 of 2 plans", tone: "some" }, stepTherapy: { text: "No" }, quantityLimit: { text: "Yes" } });
    expect(s.cost).toBe("$47 copay");
  });
  it("shows no tier or limits when no plan lists it", () => {
    expect(payerSummary(group("exchange_cambia", "Regence/BridgeSpan", exchangeRows(match, plans, [])), copays())).toMatchObject({ listed: { text: "No (0 of 3 plans)", tone: "no" }, tier: "—", priorAuth: { text: "—" } });
  });
});

describe("Apple Health", () => {
  const summary = (rows: PdlRow[]) => payerSummary(group("apple_health", "Apple Health", [appleHealthRow(match, rows)]), copays());
  it("says the list does not state step therapy, quantity limits, or cost", () => {
    expect(summary([pdl({})])).toEqual({ listed: { text: "Yes", tone: "yes" }, tier: "Preferred", priorAuth: { text: "Yes", tone: "yes" }, stepTherapy: { text: "Not in list", tone: "unknown" }, quantityLimit: { text: "Not in list", tone: "unknown" }, cost: "Not stated" });
  });
  it("does not turn a PA that differs by product into yes or no", () => {
    expect(summary([pdl({}), pdl({ pharmacyPa: "N" })]).priorAuth).toEqual({ text: "Varies or not stated", tone: "unknown" });
  });
  it("is unknown, not 'no', when the list does not name the drug", () => {
    expect(summary([])).toMatchObject({ listed: { text: "Unknown", tone: "unknown" }, priorAuth: { text: "Unknown", tone: "unknown" } });
    expect(summary([pdl({ coverage: "NC", nonCoveredReason: "WGHT" })])).toMatchObject({ listed: { text: "No", tone: "no" }, priorAuth: { text: "—" } });
  });
});

describe("a source that is not loaded", () => {
  it("is not read as not covered", () => {
    expect(payerSummary(group("partd", "Medicare Part D", [], "missing"), copays())).toMatchObject({ listed: { text: "Not loaded yet", tone: "unknown" }, tier: "—", cost: "—" });
  });
});

describe("stated cost range", () => {
  it("gives copays and percents apart, and a single value once", () => {
    const rows = [cost({ sort: { rank: 0, amount: 0 } }), cost({}), cost({ cost: "15% coinsurance", sort: { rank: 1, amount: 0.15 } }), cost({ cost: "25% coinsurance", sort: { rank: 1, amount: 0.25 } })];
    expect(costRange(rows, "none")).toBe("$0–$47 copay, or 15–25%");
    expect(costRange([cost({ sort: { rank: 0, amount: 12.5 } })], "none")).toBe("$12.50 copay");
    expect(costRange([cost({ sort: { rank: 1, amount: 0.3 }, cost: "30% coinsurance" })], "none")).toBe("30%");
  });
  it("does not hide a copay charged on top of a percent", () => {
    expect(costRange([cost({ cost: "$20.00 copay + 10% coinsurance", sort: { rank: 1, amount: 0.1 } })], "none")).toBe("10%, plus a copay on some plans");
  });
  it("gives insulin's cap, never the tier's general copay", () => {
    expect(costRange([cost({ sort: { rank: 0, amount: 10 } }), cost({ cost: "At most $35.00 per one-month supply (Medicare cap)", sort: { rank: 0, amount: 35 } })], "all")).toBe("Up to $35 a month (insulin cap)");
  });
  it("says so when no plan states an amount", () => {
    expect(costRange([cost({ cost: "Not stated in CMS's cost file", sort: { rank: 2, amount: 0 } })], "none")).toBe("Not stated");
    expect(costRange([cost({ cost: "Not loaded yet", sort: { rank: 2, amount: 0 } })], "none")).toBe("Not loaded yet");
    expect(costRange([], "none")).toBe("Not stated");
  });
});

describe("tier names", () => {
  it("spells out the insurers' tier codes and leaves anything else as published", () => {
    expect(tierLabel("PREFERREDBRAND")).toBe("Preferred brand");
    expect(tierLabel("NON-PREFERRED-GENERIC")).toBe("Non-preferred generic");
    expect(tierLabel("NON-PREFERREDGENERIC-NON-PREFERREDBRAND")).toBe("Non-preferred generic or brand");
    expect(tierLabel("GENERIC / SPECIALTYDRUGS")).toBe("Generic / Specialty");
    expect(tierLabel("Tier 1–6")).toBe("Tier 1–6");
    expect(tierLabel("Preferred / Non-preferred")).toBe("Preferred / Non-preferred");
    expect(tierLabel("SOMETHING-NEW")).toBe("SOMETHING-NEW");
  });
});

describe("finding a plan", () => {
  const rows = [
    { plan: "Kaiser Permanente Medicare Advantage Optimal (HMO)", insurer: "Medicare Advantage with drugs (MA-PD)", planId: "H5050-004-000" },
    { plan: "Ambetter Secure Care 5", insurer: "Ambetter", planId: "61836WA0050008" },
  ];
  it("needs every typed word in the name, insurer, or plan ID, in any order and case", () => {
    expect(searchPlans(rows, "optimal KAISER")).toEqual([rows[0]]);
    expect(searchPlans(rows, "h5050-004")).toEqual([rows[0]]);
    expect(searchPlans(rows, "61836wa")).toEqual([rows[1]]);
    expect(searchPlans(rows, "kaiser secure")).toEqual([]);
  });
  it("keeps everything for a blank search", () => {
    expect(searchPlans(rows, "  ")).toEqual(rows);
  });
});
