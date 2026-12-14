/** The hand-checked list of payers' current IV iron policies, shown in the Coverage and policy section of drug and code pages. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { currentPolicies, currentPoliciesSchema } from "@/lib/payer-changes/current-policies";
import type { DrugNames } from "@/lib/payer-changes/match";

const raw = JSON.parse(readFileSync(resolve(__dirname, "../../data/iv-iron-policies.json"), "utf8"));
const file = currentPoliciesSchema.parse(raw);

// Names as CodeRx stores them from the FDA NDC Directory.
const drug = (displayName: string, brandName: string | null, genericName: string | null, activeIngredients: string[]): DrugNames => ({ displayName, brandName, genericName, activeIngredients, pharmClasses: [] });
const MONOFERRIC = drug("Monoferric", "Monoferric", "Ferric derisomaltose", ["ferric derisomaltose"]);
const INJECTAFER = drug("Injectafer", "Injectafer", "Ferric Carboxymaltose Injection", ["ferric carboxymaltose"]);
const FERAHEME = drug("Feraheme", "Feraheme", "ferumoxytol", ["ferumoxytol non-stoichiometric magnetite"]);
const FERABRIGHT = drug("FeraBright", "FeraBright", "Ferumoxytol", ["ferumoxytol"]);
const products = (...drugs: DrugNames[]) => currentPolicies(file, drugs).map((p) => p.product);
const row = (d: DrugNames, payer: string) => {
  const hits = currentPolicies(file, [d])[0].rows.filter((r) => r.payer === payer);
  expect(hits).toHaveLength(1);
  return hits[0];
};

describe("which drugs get a current policy list", () => {
  it("finds each IV iron by the names FDA lists, brand or generic", () => {
    expect(products(MONOFERRIC)).toEqual(["Monoferric (ferric derisomaltose)"]);
    expect(products(INJECTAFER)).toEqual(["Injectafer (ferric carboxymaltose)"]);
    expect(products(FERAHEME)).toEqual(["Feraheme (ferumoxytol)"]);
    expect(products(drug("VENOFER (IRON SUCROSE)", null, "VENOFER (IRON SUCROSE)", ["iron sucrose"]))).toEqual(["Venofer (iron sucrose)"]);
    expect(products(drug("Sodium Ferric Gluconate Complex in Sucrose", null, "Sodium Ferric Gluconate Complex in Sucrose", ["sodium ferric gluconate complex"]))).toEqual(["Ferrlecit (sodium ferric gluconate)"]);
    // FDA lists no generic name or ingredient for this one.
    expect(products(drug("Sodium Ferric Gluconate Complex", "Sodium Ferric Gluconate Complex", null, []))).toEqual(["Ferrlecit (sodium ferric gluconate)"]);
    expect(products(drug("Infed", "INFED", "Iron Dextran", ["iron dextran"]))).toEqual(["INFeD (iron dextran)"]);
  });

  it("lists a product once when a code has both its brand and generic", () => {
    expect(products(FERAHEME, drug("Ferumoxytol", null, "ferumoxytol", ["ferumoxytol non-stoichiometric magnetite"]))).toEqual(["Feraheme (ferumoxytol)"]);
  });

  it("leaves out FeraBright, an imaging agent with the same ingredient, and drugs that are not IV irons", () => {
    expect(products(FERABRIGHT)).toEqual([]);
    expect(products(drug("Prolia", "Prolia", "denosumab", ["denosumab"]))).toEqual([]);
    expect(products(drug("Ferrous Sulfate", null, "Ferrous Sulfate", ["ferrous sulfate"]))).toEqual([]);
    expect(products()).toEqual([]);
  });
});

describe("what each row says", () => {
  it("gives every payer an answer for every product, and a source unless the answer is unknown", () => {
    for (const d of [MONOFERRIC, INJECTAFER, FERAHEME]) expect(currentPolicies(file, [d])[0].rows.map((r) => r.payer)).toEqual(file.payers.map((p) => p.payer));
    for (const p of file.payers) for (const r of Object.values(p.rules)) expect(Boolean(r.source ?? p.source) || r.status === "unknown").toBe(true);
  });

  it("uses the product's own policy when a payer has one per drug", () => {
    expect(row(MONOFERRIC, "Cigna").source?.document).toContain("IP0749");
    expect(row(INJECTAFER, "Cigna").source?.document).toContain("IP0748");
    expect(row(FERAHEME, "Cigna").source?.document).toContain("IP0750");
  });

  it("keeps the clinic and pharmacy answers of Apple Health apart", () => {
    // The state's list gives two prior approval columns: none for the medical benefit, required for the pharmacy benefit.
    expect(row(MONOFERRIC, "Apple Health")).toMatchObject({ status: "preferred" });
    expect(row(MONOFERRIC, "Apple Health").rule).toMatch(/medical benefit.*no prior approval.*pharmacy benefit.*prior approval/i);
  });

  it("says no public policy was found for Regence, with what was checked, instead of guessing", () => {
    const r = row(MONOFERRIC, "Regence");
    expect(r.status).toBe("unknown");
    expect(r.rule).toMatch(/no public policy found/i);
    expect(r.rule).toMatch(/dru408/);
  });
});

describe("the file's shape", () => {
  const broken = (change: (f: typeof raw) => void) => {
    const copy = structuredClone(raw);
    change(copy);
    return currentPoliciesSchema.safeParse(copy).success;
  };
  it("refuses a rule with no source, a product with no rule, and a date that is not one", () => {
    expect(broken(() => {})).toBe(true);
    expect(broken((f) => delete f.payers.find((p: { payer: string }) => p.payer === "Aetna").source)).toBe(false);
    expect(broken((f) => delete f.payers[0].rules.monoferric)).toBe(false);
    expect(broken((f) => (f.payers[0].checked = "December 2026"))).toBe(false);
  });
});
