/** Finding the alert rows that concern one drug, for the Coverage and policy section of drug and HCPCS code pages. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { drugTerms, matchChanges, preferredColumns, type DrugNames } from "@/lib/payer-changes/match";
import { parseAlert } from "@/lib/payer-changes/parse-alert";
import type { PayerChange } from "@/lib/payer-changes/types";

// The saved Dec 11 alert, so these tests do not change when a new alert is imported. Drug names are as CodeRx stores them.
const { changes } = parseAlert(readFileSync(resolve(__dirname, "../fixtures/payer-alert-2026-12-11.txt"), "utf8")).file;
const drug = (displayName: string, genericName: string | null, activeIngredients: string[], brandName: string | null = displayName, pharmClasses: string[] = []): DrugNames => ({ displayName, brandName, genericName, activeIngredients, pharmClasses });

const HERCEPTIN = drug("Herceptin", "Trastuzumab", ["trastuzumab"]);
const KANJINTI = drug("Kanjinti", "trastuzumab-anns", ["trastuzumab"]);
const HYLECTA = drug("Herceptin Hylecta", "Trastuzumab and hyaluronidase-oysk", ["hyaluronidase (human recombinant)", "trastuzumab"]);
const PHESGO = drug("Phesgo", "pertuzumab, trastuzumab, and hyaluronidase-zzxf", ["hyaluronidase (human recombinant)", "pertuzumab", "trastuzumab"]);
const KADCYLA = drug("Kadcyla", "ADO-TRASTUZUMAB EMTANSINE", ["trastuzumab emtansine"]);
const ZALTRAP = drug("Zaltrap", "ziv-aflibercept", ["aflibercept"]); // a cancer drug, not the eye injection
const PROLIA = drug("Prolia", "denosumab", ["denosumab"]);
const MONOFERRIC = drug("Monoferric", "Ferric derisomaltose", ["ferric derisomaltose"]);

const rows = (drugs: DrugNames[], codes: string[] = []) => matchChanges(changes, drugs, codes);
const labels = (drugs: DrugNames[], codes: string[] = []) => rows(drugs, codes).map((m) => `${m.change.payer} | ${m.change.drug}`);
const row = (over: Partial<PayerChange>): PayerChange => ({ effective: "2027-01-01", payer: "Test", plans: "", drug: "x", codes: [], old: "", new: "y", currentPatients: "", action: "", status: "NEW", links: [], ...over });

describe("names a drug is looked up by", () => {
  it("uses the brand, and the ingredient without its salt or biosimilar suffix", () => {
    expect(drugTerms(KANJINTI)).toEqual(["kanjinti", "trastuzumab"]);
    expect(drugTerms(drug("Eligard", "Leuprolide Acetate", ["leuprolide acetate"]))).toEqual(["eligard", "leuprolide"]);
    expect(drugTerms(drug("Axtle", "pemetrexed", ["pemetrexed dipotassium"]))).toContain("pemetrexed");
    expect(drugTerms(drug("Cimzia", "certolizumab pegol", ["certolizumab pegol"]))).toEqual(["cimzia", "certolizumab"]);
  });

  it("falls back to the generic name when FDA lists no ingredient", () => {
    expect(drugTerms(drug("Sandostatin LAR Depot", "octreotide acetate", []))).toEqual(["sandostatin lar depot", "octreotide"]);
  });

  it("never shortens a mineral or electrolyte to its first word", () => {
    expect(drugTerms(drug("Sodium Chloride", "Sodium Chloride", ["sodium chloride"], null))).toEqual(["sodium chloride"]);
    expect(drugTerms(drug("Infed", "Iron Dextran", ["iron dextran"]))).toEqual(["infed", "iron dextran"]);
  });

  it("keeps an ester apart from its sister drugs", () => {
    expect(drugTerms(drug("Depo-Estradiol", "estradiol cypionate", ["estradiol cypionate"]))).toEqual(["depo-estradiol", "estradiol cypionate"]);
  });

  it("drops a name's parenthetical", () => {
    expect(drugTerms(drug("VENOFER (IRON SUCROSE)", "VENOFER (IRON SUCROSE)", ["iron sucrose"], null))).toEqual(["venofer", "iron sucrose"]);
  });

  it("reads a product with hyaluronidase as its one drug, but a true combination only by its own name", () => {
    expect(drugTerms(HYLECTA)).toEqual(["herceptin hylecta", "trastuzumab"]);
    expect(drugTerms(PHESGO)).toEqual(["phesgo"]);
    expect(drugTerms(drug("Piperacillin and Tazobactam", "Piperacillin and Tazobactam", ["piperacillin sodium", "tazobactam sodium"], null))).toEqual(["piperacillin and tazobactam"]);
    expect(drugTerms(drug("Hylenex Recombinant", "hyaluronidase (human recombinant)", ["hyaluronidase (human recombinant)"]))).toEqual(["hylenex recombinant", "hyaluronidase"]);
  });

  it("reads one drug that FDA lists in several forms as one drug", () => {
    expect(drugTerms(drug("Meropenem", "Meropenem", ["meropenem", "meropenem anhydrous"], null))).toEqual(["meropenem"]);
    expect(drugTerms(drug("Vancomycin Hydrochloride", "Vancomycin Hydrochloride", ["vancomycin", "vancomycin hydrochloride"], null))).toEqual(["vancomycin"]);
    expect(drugTerms(drug("Pemetrexed", "Pemetrexed", ["pemetrexed disodium", "pemetrexed disodium hemipentahydrate", "pemetrexed monohydrate"], null))).toEqual(["pemetrexed"]);
    expect(drugTerms(drug("Alymsys", "bevacizumab-maly", ["bevacizumab", "bevacizumab-maly"]))).toEqual(["alymsys", "bevacizumab"]);
  });

  it("keeps a product with a naming prefix apart from the drug it resembles", () => {
    expect(drugTerms(ZALTRAP)).toEqual(["zaltrap", "ziv-aflibercept"]);
    expect(drugTerms(drug("Granix", "tbo-filgrastim", ["filgrastim"]))).toEqual(["granix", "tbo-filgrastim"]);
    expect(drugTerms(KADCYLA)).toEqual(["kadcyla", "ado-trastuzumab emtansine"]);
  });
});

describe("rows for a drug", () => {
  it("finds rows that name only the ingredient and rows that name only the brand", () => {
    const found = labels([KANJINTI]);
    expect(found).toContain("Premera/LifeWise | trastuzumab: Kanjinti");
    expect(found).toContain("Humana (Medicare Advantage) | Part B step list: denosumab, rituximab, trastuzumab, ustekinumab, IV iron");
    expect(found).toContain("Ambetter (Exchange formulary) | Infused cancer drugs incl. Mvasi, Zirabev, Ogivri, Trazimera, Kanjinti, Yervoy, Kyprolis, paclitaxel");
    // Herceptin is not on Ambetter's list of removed brands.
    expect(labels([HERCEPTIN])).not.toContain("Ambetter (Exchange formulary) | Infused cancer drugs incl. Mvasi, Zirabev, Ogivri, Trazimera, Kanjinti, Yervoy, Kyprolis, paclitaxel");
  });

  it("finds a drug the row names only as the product to use, or only in the to-do", () => {
    expect(labels([drug("Venofer", "iron sucrose", ["iron sucrose"])])).toContain("UnitedHealthcare (Commercial) | IV iron: Injectafer, Monoferric");
    expect(labels([drug("Eligard", "Leuprolide Acetate", ["leuprolide acetate"])]).some((l) => l.startsWith("Cigna | Belrapzo"))).toBe(true);
  });

  it("says why each row is there", () => {
    const kanjinti = rows([KANJINTI]).find((m) => m.change.drug === "trastuzumab: Kanjinti")!;
    expect(kanjinti.because).toEqual(["Kanjinti", "trastuzumab"]);
    expect(rows([], ["J3399"])[0].because).toEqual(["J3399"]);
  });

  it("does not show trastuzumab rows for its antibody-drug conjugates, or the reverse", () => {
    expect(labels([KADCYLA])).toEqual([]);
    const conjugate = [row({ drug: "fam-trastuzumab deruxtecan: Enhertu" }), row({ drug: "trastuzumab deruxtecan" }), row({ drug: "ado-trastuzumab emtansine" })];
    expect(matchChanges(conjugate, [HERCEPTIN], [])).toEqual([]);
  });

  it("matches whole words only", () => {
    expect(matchChanges([row({ drug: "fluoroestradiol" }), row({ new: "Proliant scanner" })], [PROLIA, drug("Estradiol", "estradiol", ["estradiol"])], [])).toEqual([]);
    expect(matchChanges([row({ drug: "adalimumab-ryvk" })], [drug("Humira", "adalimumab", ["adalimumab"])], [])).toHaveLength(1);
  });

  it("finds rows that name only the drug's group", () => {
    const found = rows([MONOFERRIC]);
    const humana = found.find((m) => m.change.payer.startsWith("Humana"))!;
    expect(humana.because).toEqual(["IV iron as a group"]);
    expect(humana.groupOnly).toBe(true);
    // This row also names Monoferric itself.
    expect(found[0]).toMatchObject({ because: ["Monoferric", "IV iron as a group"], groupOnly: false });
    expect(found.filter((m) => m.because.includes("IV iron as a group")).map((m) => m.change.payer)).toEqual([
      "UnitedHealthcare (Commercial)",
      "Humana (Medicare Advantage)",
      "UnitedHealthcare (Community Plan)",
      "UnitedHealthcare (Medicare Advantage)",
    ]);
    expect(labels([drug("Rystiggo", "ROZANOLIXIZUMAB", ["rozanolixizumab"])])).toEqual(["UnitedHealthcare (Community Plan) | denosumab, FcRn blockers, Saphnelo (revised); IV iron, omalizumab (revised Dec 1)"]);
    expect(labels([drug("Neulasta", "pegfilgrastim", ["pegfilgrastim"])]).some((l) => l.includes("G-CSFs"))).toBe(true);
    expect(labels([drug("Vabysmo", "Faricimab", ["faricimab"])]).some((l) => l.includes("ophthalmic VEGF"))).toBe(true);
    expect(labels([drug("Granix", "tbo-filgrastim", ["filgrastim"])]).some((l) => l.includes("G-CSFs"))).toBe(true);
    expect(labels([drug("Ryzneuta", "efbemalenograstim alfa-vuxw", ["efbemalenograstim alfa"])]).some((l) => l.includes("G-CSFs"))).toBe(true);
    // FDA files Leukine under G-CSFs too, but it is a GM-CSF.
    expect(labels([drug("Leukine", "SARGRAMOSTIM", ["sargramostim"], "Leukine", ["Granulocyte Colony-Stimulating Factor [CS]", "Granulocyte-Macrophage Colony-Stimulating Factor [CS]"])])).toEqual([]);
    // Zaltrap and Avastin are VEGF drugs, but not eye drugs.
    expect(labels([ZALTRAP])).toEqual([]);
    expect(rows([drug("Avastin", "bevacizumab", ["bevacizumab"])]).some((m) => m.groupOnly)).toBe(false);
  });

  it("finds an antibiotic or antifungal by its FDA class, or by name when FDA gives no class", () => {
    const row = ["CHPW (Apple Health) | Many parenteral antibiotics and antifungals"];
    const vancomycin = drug("Vancomycin", "Vancomycin", ["vancomycin"], null, ["Glycopeptide Antibacterial [EPC]", "Glycopeptides [CS]"]);
    expect(labels([vancomycin])).toEqual(row);
    expect(rows([vancomycin])[0]).toMatchObject({ because: ["antibiotics as a group"], groupOnly: true });
    expect(labels([drug("Azithromycin", "azithromycin", ["azithromycin"], null, ["Macrolide Antimicrobial [EPC]"])])).toEqual(row);
    expect(labels([drug("Doxy 100", "doxycycline", ["doxycycline hyclate"], "Doxy 100", ["Tetracycline-class Drug [EPC]"])])).toEqual(row);
    expect(labels([drug("Levofloxacin", "Levofloxacin", ["levofloxacin"], null)])).toEqual(row);
    expect(rows([drug("Cancidas", "caspofungin acetate", ["caspofungin acetate"], "Cancidas", ["Echinocandin Antifungal [EPC]"])])[0].because).toEqual(["antifungals as a group"]);
    // "-mycin" chemotherapy is not an antibiotic here.
    expect(labels([drug("Bleomycin", "bleomycin", ["bleomycin sulfate"], null, ["Cytoprotective Agent [EPC]"])])).toEqual([]);
  });

  it("finds rows by HCPCS code when no drug is linked to the code", () => {
    expect(labels([], ["J9279"])).toEqual([
      "Molina | New drug PA codes (Marketplace adds 13, incl. J3242, J9279)",
      "Premera/LifeWise | Otarmeni (gene therapy, OTOF hearing loss); oncology code J9279",
    ]);
  });

  it("returns each row once, soonest first", () => {
    const found = rows([PROLIA, drug("Xgeva", "denosumab", ["denosumab"])], ["J0897"]);
    expect(new Set(found.map((m) => m.change)).size).toBe(found.length);
    expect(found.map((m) => m.change.effective)).toEqual([...found.map((m) => m.change.effective)].sort());
    expect(found.length).toBeGreaterThan(5);
  });

  it("finds nothing for a drug the alert does not name", () => {
    expect(rows([drug("Entyvio", "vedolizumab", ["vedolizumab"])], ["J3380"])).toEqual([]);
    expect(matchChanges(changes, [], [])).toEqual([]);
  });
});

describe("preferred biosimilar columns", () => {
  it("picks the table's columns for the drug's ingredient", () => {
    expect(preferredColumns([HERCEPTIN])).toEqual(["trastuzumab"]);
    expect(preferredColumns([HYLECTA])).toEqual(["trastuzumab"]);
    // The same ingredient in two strengths: both columns, each labeled with its use.
    expect(preferredColumns([PROLIA])).toEqual(["denosumab60", "denosumab120"]);
    expect(preferredColumns([KADCYLA, PHESGO, MONOFERRIC])).toEqual([]);
  });
});
