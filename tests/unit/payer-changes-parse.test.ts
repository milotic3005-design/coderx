/** Converting the WA Infusion Coverage Alert's plain-text email into data/payer-changes.json. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { carryReviews, linkLabel, parseAlert, unwrapLink } from "@/lib/payer-changes/parse-alert";
import { payerChangesFileSchema, type PayerChange, type PayerChangesFile } from "@/lib/payer-changes/types";

const alert = readFileSync(new URL("../fixtures/payer-alert-2026-12-11.txt", import.meta.url), "utf8");

describe("parseAlert on the Dec 11, 2026 alert", () => {
  const { file, warnings } = parseAlert(alert);

  it("reads the edition, coverage and every change, and nothing is skipped", () => {
    expect(warnings).toEqual([]);
    expect(file.edition).toBe("2026-12-11");
    expect(file.alertSubject).toBe("WA Infusion Coverage Alert - December 11, 2026 - 37 changes within 45 days");
    expect(file.coverage).toBe("2 checked | 15 partly | 17 not checked, of 34 payers");
    expect(file.changes).toHaveLength(48);
    expect(payerChangesFileSchema.safeParse(file).success).toBe(true);
  });

  it("splits each line into its fields", () => {
    expect(file.changes[0]).toMatchObject({
      effective: "2026-12-01",
      payer: "UnitedHealthcare (Commercial)",
      plans: "Commercial",
      drug: "IV iron: Injectafer, Monoferric",
      old: "Criteria counted 3 preferred irons",
      new: "Counts 4 (Venofer, Feraheme, Ferrlecit, Infed); Monoferric not medically necessary",
      currentPatients: "Yes: renewals",
      action: "Check renewals for documented failure of preferred irons.",
      status: "NOT RE-CHECKED",
    });
    expect(file.changes.at(-1)).toMatchObject({ effective: "2027-04-01", payer: "Aetna", plans: "Commercial pharmacy drug lists", status: "NEW" });
  });

  it("keeps parentheses that belong to the payer and takes the last group as the plans", () => {
    const ambetter = file.changes.find((c) => c.drug.startsWith("Infused cancer drugs"));
    expect(ambetter).toMatchObject({ payer: "Ambetter (Exchange formulary)", plans: "Exchange" });
    const individual = file.changes.find((c) => c.drug === "All medical-benefit services and drugs");
    expect(individual).toMatchObject({ payer: "Premera/LifeWise", plans: "Premera individual (not HMO)" });
    const molina = file.changes.find((c) => c.payer === "Molina");
    expect(molina?.plans).toBe("Apple Health: J0644, J9192. Marketplace: other codes");
  });

  it("unwraps Gmail's redirect links to the payer's own address", () => {
    const ambetter = file.changes.find((c) => c.drug.startsWith("Infused cancer drugs"));
    expect(ambetter?.links.map((l) => l.url)).toEqual(["https://www.ambetterhealth.com/content/dam/centene/Coordinated%20Care/ambetter/PDFs/WA-Formulary-Change-2027.pdf"]);
    expect(file.changes.flatMap((c) => c.links).every((l) => !l.url.includes("google.com/url"))).toBe(true);
    expect(file.flags[3]).toContain("(http://www-uat2.asuris.com)");
  });

  it("collects the HCPCS codes a row names", () => {
    expect(file.changes.find((c) => c.drug.startsWith("onasemnogene"))?.codes).toEqual(["J3399", "J3405"]);
    expect(file.changes.find((c) => c.payer === "Molina")?.codes).toEqual(["J0644", "J9192", "J3242", "J9279"]);
    expect(file.changes[0].codes).toEqual([]);
  });

  it("reads the flags and the source log, and leaves out the summary and revenue notes", () => {
    expect(file.flags).toHaveLength(6);
    expect(file.sources).toHaveLength(34);
    expect(file.sources[0]).toEqual({ payer: "Washington Medicaid: HCA fee-for-service / PDL", status: "PARTLY", newest: "PDL page, Dec 2026", note: "Page shows no dated changes; drug list file not opened" });
    expect(file.sources.find((s) => s.payer === "Medicare Part B: Noridian JF")?.status).toBe("CHECKED");
    expect(file.sources.find((s) => s.payer === "BridgeSpan")).toMatchObject({ status: "NOT CHECKED", newest: "" });
    expect(JSON.stringify(file)).not.toContain("Director summary removed");
    expect(JSON.stringify(file)).not.toContain("Revenue analysis removed");
  });
});

describe("parseAlert on damaged input", () => {
  it("refuses text that is not an alert", () => {
    expect(() => parseAlert("Hello\nnot an alert")).toThrow(/WA Infusion Coverage Alert/);
  });

  it("reports a change line it cannot read instead of guessing", () => {
    const broken = alert.replace("| Current patients: Yes: renewals |", "| renewals |");
    const { file, warnings } = parseAlert(broken);
    expect(file.changes).toHaveLength(47);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/^Skipped a change line/);
  });
});

describe("link helpers", () => {
  it("leaves links that are not Gmail redirects alone", () => {
    expect(unwrapLink("https://www.chpw.org/bulletin-board/formulary-changes")).toBe("https://www.chpw.org/bulletin-board/formulary-changes");
  });
  it("labels a link with the payer and the document's name", () => {
    expect(linkLabel("https://www.premera.com/medicalpolicies/5.01.514_2027-01-01.pdf")).toBe("Premera · 5.01.514 (2027-01-01)");
    expect(linkLabel("https://www.chpw.org/bulletin-board/formulary-changes")).toBe("CHPW · Formulary changes");
    expect(linkLabel("https://www.premera.com/wa/provider/news/medical-policies/policy-updates/")).toBe("Premera · Policy updates");
    expect(linkLabel("https://example.org/a/very-long-document-name-that-goes-on-and-on-and-on.pdf").length).toBeLessThanOrEqual(48);
  });
});

describe("carryReviews", () => {
  const row = (over: Partial<PayerChange> = {}): PayerChange => ({ effective: "2027-01-01", payer: "Regence/Asuris", plans: "Commercial", drug: "denosumab, cancer: Xgeva", codes: [], old: "a", new: "b", currentPatients: "Yes", action: "x", status: "NOT RE-CHECKED", links: [], ...over });
  const file = (changes: PayerChange[]): PayerChangesFile => ({ edition: "2026-12-22", alertSubject: "WA Infusion Coverage Alert - December 22, 2026", coverage: "", changes, flags: [], sources: [] });
  const review = { date: "2026-12-11", verdict: "Partly confirmed" as const, text: "Named in BridgeSpan's notice." };

  it("keeps a follow-up note on the row with the same payer, drug and date", () => {
    const next = file([row(), row({ drug: "other" })]);
    expect(carryReviews(next, file([row({ review })]))).toEqual({ carried: 1, dropped: [] });
    expect(next.changes[0].review).toEqual(review);
    expect(next.changes[1].review).toBeUndefined();
  });

  it("lists a note whose row is gone, and never overwrites a newer note", () => {
    const newer = { date: "2026-12-20", verdict: "Confirmed" as const, text: "Shown on Regence's page." };
    const next = file([row({ review: newer })]);
    const out = carryReviews(next, file([row({ review }), row({ drug: "gone", review })]));
    expect(out).toEqual({ carried: 0, dropped: ["Regence/Asuris · gone (2027-01-01)"] });
    expect(next.changes[0].review).toEqual(newer);
  });

  it("does nothing without a previous file", () => {
    expect(carryReviews(file([row()]), null)).toEqual({ carried: 0, dropped: [] });
  });
});
