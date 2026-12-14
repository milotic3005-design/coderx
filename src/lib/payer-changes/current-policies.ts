/**
 * Shape of data/iv-iron-policies.json: what each payer's policy says today about each IV iron, written by hand from the
 * payer's own document. The alert names only what is changing; this says what already applies. It does not update
 * itself: when a payer's document changes, edit the JSON and its `checked` date. Pure functions, no I/O.
 */
import { z } from "zod";
import { drugTerms, type DrugNames } from "./match";
import { isoDate, linkSchema } from "./types";

/** `names`: how FDA's listing spells the ingredient. */
const PRODUCTS = [
  { id: "injectafer", label: "Injectafer (ferric carboxymaltose)", names: ["ferric carboxymaltose"] },
  { id: "monoferric", label: "Monoferric (ferric derisomaltose)", names: ["ferric derisomaltose"] },
  { id: "feraheme", label: "Feraheme (ferumoxytol)", names: ["ferumoxytol"] },
  { id: "venofer", label: "Venofer (iron sucrose)", names: ["iron sucrose"] },
  { id: "ferrlecit", label: "Ferrlecit (sodium ferric gluconate)", names: ["sodium ferric gluconate complex", "sodium ferric gluconate complex in sucrose"] },
  { id: "infed", label: "INFeD (iron dextran)", names: ["iron dextran"] },
] as const;
/** Ferumoxytol sold for MRI (HCPCS A9574): not an iron treatment, so these policies are not about it. */
const IMAGING = "ferabright";

/**
 * "no approval needed": the payer's own lookup tool or drug list says so. "not on approval list": the payer publishes the
 * list of drugs that need approval and this one is not on it, which is weaker, so the rule tells the reader to confirm.
 */
export const POLICY_STATUSES = ["preferred", "no approval needed", "not on approval list", "needs approval", "after other irons", "brand and generic differ", "not covered", "unknown"] as const;
export type PolicyStatus = (typeof POLICY_STATUSES)[number];

const text = z.string().trim().min(1);
const sourceSchema = z.object({
  document: text,
  /** The date the document shows, as it words it; "" when it shows none. */
  effective: z.string().trim(),
  link: linkSchema,
});
const ruleSchema = z.object({
  status: z.enum(POLICY_STATUSES),
  /** The rule in plain words; for "unknown", what was checked. */
  rule: text,
  /** Set when the payer has a separate policy for this product. */
  source: sourceSchema.optional(),
});

export const currentPoliciesSchema = z.object({
  /** A pharmacist has read the wording against the payers' documents. */
  reviewed: z.boolean(),
  payers: z
    .array(
      z
        .object({
          payer: text,
          plans: text,
          /** When the document was last opened on the payer's site. */
          checked: isoDate,
          source: sourceSchema.optional(),
          rules: z.object({ injectafer: ruleSchema, monoferric: ruleSchema, feraheme: ruleSchema, venofer: ruleSchema, ferrlecit: ruleSchema, infed: ruleSchema }),
        })
        .refine((p) => Object.values(p.rules).every((r) => r.source ?? p.source), "Every rule needs a source, its own or the payer's"),
    )
    .min(1),
  notChecked: text,
});

export type CurrentPolicies = z.infer<typeof currentPoliciesSchema>;
export type PolicySource = z.infer<typeof sourceSchema>;
export type PolicyRow = { payer: string; plans: string; checked: string; status: PolicyStatus; rule: string; source?: PolicySource };

/** The IV irons among these drugs, each with every payer's rule for it. */
export function currentPolicies(file: CurrentPolicies, drugs: DrugNames[]): { product: string; rows: PolicyRow[] }[] {
  const names = new Set(drugs.map(drugTerms).filter((t) => !t.includes(IMAGING)).flat());
  return PRODUCTS.filter((p) => p.names.some((n) => names.has(n))).map((p) => ({
    product: p.label,
    rows: file.payers.map(({ payer, plans, checked, source, rules }) => ({ payer, plans, checked, source, ...rules[p.id] })),
  }));
}
