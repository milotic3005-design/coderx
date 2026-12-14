/**
 * Shape of data/preferred-biosimilars.json: which trastuzumab, bevacizumab and denosumab products each payer prefers
 * from Jan 1, 2027, copied by hand from the "Preferred biosimilar map by payer" doc. Not refreshed by the alert
 * import; edit the JSON when a payer's list changes.
 */
import { z } from "zod";
import { linkSchema } from "./types";

export const BIOSIMILAR_DRUGS = [
  { id: "trastuzumab", label: "Trastuzumab" },
  { id: "bevacizumab", label: "Bevacizumab (oncology)" },
  { id: "denosumab60", label: "Denosumab, osteoporosis (60 mg)" },
  { id: "denosumab120", label: "Denosumab, oncology (120 mg)" },
] as const;
export type BiosimilarColumn = (typeof BIOSIMILAR_DRUGS)[number]["id"];

export const CELL_STATUSES = ["confirmed", "partly", "not confirmed", "no source", "no change"] as const;
export type CellStatus = (typeof CELL_STATUSES)[number];

const text = z.string().trim().min(1);
const cellSchema = z.object({
  /** The preferred products, or "" when none are named. */
  preferred: z.string().trim(),
  /** What else the source says: non-preferred products, steps, dates, policy number. */
  note: text,
  status: z.enum(CELL_STATUSES),
});

export const biosimilarMapSchema = z.object({
  asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  rows: z
    .array(
      z.object({
        payer: text,
        /** Lines of business the row is assumed to cover, said plainly. */
        scope: z.string().trim().optional(),
        cells: z.object({ trastuzumab: cellSchema, bevacizumab: cellSchema, denosumab60: cellSchema, denosumab120: cellSchema }),
      }),
    )
    .min(1),
  currentUsers: text,
  cautions: z.array(text),
  notMapped: z.array(z.object({ payers: text, note: text })),
  sources: z.array(z.object({ payer: text, document: text, effective: text, link: linkSchema.optional() })),
});

export type BiosimilarMap = z.infer<typeof biosimilarMapSchema>;
export type BiosimilarCell = BiosimilarMap["rows"][number]["cells"]["trastuzumab"];
