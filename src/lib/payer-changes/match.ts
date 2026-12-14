/**
 * Which rows of the payer policy alert concern one drug: what the Coverage and policy section of a drug or HCPCS code
 * page shows. The alert is free text with no drug identifiers, so a row matches when its words name the drug's brand,
 * its ingredient, one of its HCPCS codes, or a drug group in GROUPS; each match says which. Pure functions, no I/O.
 */
import type { BiosimilarColumn } from "./biosimilars";
import type { PayerChange } from "./types";

/** The fields of a CodeRx drug record that say what it is (FDA NDC Directory). */
export type DrugNames = { displayName: string; brandName: string | null; genericName: string | null; activeIngredients: string[]; pharmClasses: string[] };
/** An alert row and the words in it that name the drug. `groupOnly`: it names just a group the drug belongs to, so it may not cover this drug. */
export type DrugMatch = { change: PayerChange; because: string[]; groupOnly: boolean };

/** Salts and biologic suffix words that the alert leaves off: "leuprolide acetate" is "leuprolide" there. */
const SALT =
  /\s+(?:acetate|hydrochloride|hcl|sodium|disodium|potassium|dipotassium|calcium|sulfate|phosphate|citrate|mesylate|tartrate|maleate|fumarate|succinate|besylate|tosylate|bromide|chloride|lactate|tromethamine|ditromethamine|dimeglumine|monohydrate|dihydrate|trihydrate|hemipentahydrate|heptahydrate|anhydrous|alfa|beta|pegol)$/;
/** In these names the first word is a mineral or electrolyte, not the drug: "sodium chloride", "iron sucrose". */
const MINERAL = /^(?:sodium|potassium|calcium|magnesium|zinc|iron|ferric|ferrous|ammonium|aluminum)\b/;
/** FDA's naming prefix marks a different product: ziv-aflibercept (Zaltrap) is not the eye injection aflibercept. */
const PREFIXED = /^(?:ado|fam|tbo|ziv)-/;
/** Added to other drugs so they can be given under the skin; not what a payer rule is about. */
const HYALURONIDASE = /hyaluronidase/;

/** Groups the alert names instead of their drugs. Members come from FDA's drug class where it fits; `ingredients` lists the rest by hand. */
const GROUPS: { label: string; test: RegExp; classes?: RegExp; ingredients: string[] }[] = [
  { label: "IV iron", test: /\biv iron\b/, classes: /^Parenteral Iron Replacement/, ingredients: ["ferric carboxymaltose", "ferric derisomaltose"] },
  // FDA's G-CSF class also holds Leukine (a GM-CSF) and lacks Ryzneuta, so the drugs are listed.
  { label: "G-CSFs", test: /\bg-csfs?\b/, ingredients: ["filgrastim", "pegfilgrastim", "tbo-filgrastim", "eflapegrastim", "efbemalenograstim"] },
  { label: "FcRn blockers", test: /\bfcrn\b/, classes: /^Neonatal Fc Receptor Blocker/, ingredients: ["efgartigimod", "rozanolixizumab", "nipocalimab"] },
  // FDA's VEGF class also holds cancer drugs (Avastin), so the eye drugs are listed.
  { label: "ophthalmic VEGF drugs", test: /\bophthalmic (?:anti-)?vegf\b/, ingredients: ["aflibercept", "ranibizumab", "faricimab", "brolucizumab"] },
  { label: "antibiotics", test: /\bantibiotics?\b/, classes: /Antibacterial|Antimicrobial|^Tetracycline-class/, ingredients: ["levofloxacin", "lincomycin", "plazomicin", "fosfomycin"] },
  { label: "antifungals", test: /\bantifungals?\b/, classes: /Antifungal/, ingredients: [] },
];

const COLUMN_INGREDIENT: Record<BiosimilarColumn, string> = { trastuzumab: "trastuzumab", bevacizumab: "bevacizumab", denosumab60: "denosumab", denosumab120: "denosumab" };

const clean = (s: string) => s.toLowerCase().replace(/\s*\(.*$/, "").replace(/\s+/g, " ").trim();

/** An ingredient as the alert would write it: no salt, no biosimilar suffix ("trastuzumab-anns" → "trastuzumab"). */
function ingredientName(name: string): string {
  let s = clean(name).replace(/-[a-z]{4}$/, "");
  while (!MINERAL.test(s) && SALT.test(s)) s = s.replace(SALT, "");
  return s;
}

/**
 * The names of the drug's one ingredient: its generic name and FDA's listing, which can give several forms of it
 * ("meropenem", "meropenem anhydrous"). A true combination, or a drug with a naming prefix, goes only by its generic name.
 */
function ingredients(d: DrugNames): string[] {
  const listed = [...new Set(d.activeIngredients.map(ingredientName))];
  const main = listed.filter((i) => !HYALURONIDASE.test(i));
  const generic = [d.genericName, d.brandName ? null : d.displayName]
    .filter((n): n is string => !!n)
    .map(ingredientName)
    // "trastuzumab and hyaluronidase" describes the product; its drug is in the listing.
    .filter((n) => n && !(main.length && HYALURONIDASE.test(n)));
  const ownNameOnly = main.length > 1 || generic.some((n) => PREFIXED.test(n));
  return [...new Set(ownNameOnly ? generic : [...generic, ...(main.length ? main : listed)])];
}

type Term = { text: string; label: string };
function terms(d: DrugNames): Term[] {
  const brand = d.brandName ? [{ text: clean(d.displayName), label: d.displayName.replace(/\s*\(.*$/, "") }] : [];
  const all = [...brand, ...ingredients(d).map((text) => ({ text, label: text }))].filter((t) => t.text);
  return all.filter((t, i) => all.findIndex((x) => x.text === t.text) === i);
}

/** The lower-case names a drug is looked up by: its brand, then its ingredient. */
export const drugTerms = (d: DrugNames): string[] => terms(d).map((t) => t.text);

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Whole words only, and never the antibody inside a conjugate ("ado-trastuzumab emtansine" is not trastuzumab). */
const named = (text: string) => new RegExp(`(?<![\\w-])${escape(text)}(?!\\w)(?!\\s+\\w*(?:tansine|tecan|dotin)\\b)`);

const words = (c: PayerChange) => [c.drug, c.old, c.new, c.currentPatients, c.action, c.review?.text ?? ""].join(" \n ").toLowerCase();

/** The rows that name any of these drugs or codes, soonest first, each with the words that matched. */
export function matchChanges(changes: PayerChange[], drugs: DrugNames[], codes: string[]): DrugMatch[] {
  const all = drugs.flatMap(terms);
  const names = all.filter((t, i) => all.findIndex((x) => x.text === t.text) === i).map((t) => ({ label: t.label, test: named(t.text) }));
  const classes = drugs.flatMap((d) => d.pharmClasses);
  const groups = GROUPS.filter((g) => all.some((t) => g.ingredients.includes(t.text)) || classes.some((c) => g.classes?.test(c)));
  return changes
    .map((change) => {
      const text = words(change);
      const direct = [...names.filter((n) => n.test.test(text)).map((n) => n.label), ...codes.filter((c) => change.codes.includes(c))];
      const group = groups.filter((g) => g.test.test(text)).map((g) => `${g.label} as a group`);
      return { change, because: [...direct, ...group], groupOnly: !direct.length };
    })
    .filter((m) => m.because.length)
    .sort((a, b) => a.change.effective.localeCompare(b.change.effective));
}

/** The columns of the preferred biosimilar table that cover these drugs. */
export function preferredColumns(drugs: DrugNames[]): BiosimilarColumn[] {
  const found = new Set(drugs.flatMap(ingredients));
  return (Object.keys(COLUMN_INGREDIENT) as BiosimilarColumn[]).filter((id) => found.has(COLUMN_INGREDIENT[id]));
}
