/**
 * The payer policy and formulary changes shown on /tools/payer-changes. One file, data/payer-changes.json, holds the
 * current edition of the WA Infusion Coverage Alert (a scheduled Claude report emailed on the 8th and 22nd),
 * converted by scripts/import-payer-changes.ts. Git history keeps the earlier editions.
 */
import { z } from "zod";

/** How the alert labels a change: first seen this run, re-checked this run, no source opened, or carried unchecked. */
export const CHANGE_STATUSES = ["NEW", "REPEAT", "UNVERIFIED", "NOT RE-CHECKED"] as const;
/** How fully the alert checked a payer's pages in that run. */
export const SOURCE_STATUSES = ["CHECKED", "PARTLY", "NOT CHECKED"] as const;

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD");
const text = z.string().trim().min(1);

export const linkSchema = z.object({ label: text, url: z.url({ protocol: /^https?$/ }) });

/** A later check of a row (for example the Dec 11 Regence corrections), shown beside it. Carried to the next edition. */
export const REVIEW_VERDICTS = ["Confirmed", "Partly confirmed", "Not confirmed"] as const;
export const reviewSchema = z.object({ date: isoDate, verdict: z.enum(REVIEW_VERDICTS), text, source: linkSchema.optional() });

export const changeSchema = z.object({
  effective: isoDate,
  /** As the alert spells it, e.g. "UnitedHealthcare (Commercial)". */
  payer: text,
  /** Plan types affected, e.g. "Premera, HMO, LifeWise"; empty when the alert names none. */
  plans: z.string(),
  drug: text,
  /** HCPCS Level II codes the row's own words name (the alert has no code column). */
  codes: z.array(z.string().regex(/^[A-Z]\d{4}$/)),
  old: z.string(),
  new: text,
  currentPatients: z.string(),
  /** What prior-authorization staff should do ("PA:" in the alert). */
  action: z.string(),
  status: z.enum(CHANGE_STATUSES),
  links: z.array(linkSchema),
  review: reviewSchema.optional(),
});

export const sourceSchema = z.object({ payer: text, status: z.enum(SOURCE_STATUSES), newest: z.string(), note: z.string() });

export const payerChangesFileSchema = z.object({
  /** The alert's run date. */
  edition: isoDate,
  alertSubject: text,
  /** "2 checked | 15 partly | 17 not checked, of 34 payers" */
  coverage: z.string(),
  changes: z.array(changeSchema).min(1),
  /** Conflicts the alert found between payer pages (its "website mismatches"). */
  flags: z.array(z.string()),
  sources: z.array(sourceSchema),
});

export type PayerLink = z.infer<typeof linkSchema>;
export type ChangeReview = z.infer<typeof reviewSchema>;
export type ReviewVerdict = (typeof REVIEW_VERDICTS)[number];
export type PayerChange = z.infer<typeof changeSchema>;
export type ChangeStatus = PayerChange["status"];
export type SourceRow = z.infer<typeof sourceSchema>;
export type SourceStatus = SourceRow["status"];
export type PayerChangesFile = z.infer<typeof payerChangesFileSchema>;
