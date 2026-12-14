/**
 * One line per payer for the Washington drug coverage page (pure; no database or network): how many plans list the
 * drug, its tier, restrictions, and stated cost, read from the rows in wa-coverage.ts and copay-compare.ts. Adds no
 * rules of its own: where plans differ it gives the count, and where a source cannot answer it says so.
 */
import type { CopayRow, InsulinKind } from "./copay-compare";
import type { CoverageGroup, WaCoverageData } from "./data/wa-coverage";
import type { CoverageRow, PlanCounts, Split, YesNoUnknown } from "./wa-coverage";

/** "none": the question does not apply (no plan lists the drug). "unknown": the source does not answer it. */
export interface Cell {
  text: string;
  tone: "yes" | "no" | "some" | "unknown" | "none";
}

export interface PayerSummary {
  listed: Cell;
  tier: string;
  priorAuth: Cell;
  stepTherapy: Cell;
  quantityLimit: Cell;
  cost: string;
}

const DASH = "—";
const NOT_APPLICABLE: Cell = { text: DASH, tone: "none" };

/* ------------------------------------------------------------------ */
/* Tier names                                                          */
/* ------------------------------------------------------------------ */

/** The insurers' tier codes in plain words, keyed without hyphens (their files spell the same tier both ways). */
const TIER_NAMES: Record<string, string> = {
  GENERIC: "Generic",
  PREFERREDGENERIC: "Preferred generic",
  NONPREFERREDGENERIC: "Non-preferred generic",
  BRAND: "Brand",
  PREFERREDBRAND: "Preferred brand",
  NONPREFERREDBRAND: "Non-preferred brand",
  NONPREFERREDGENERICNONPREFERREDBRAND: "Non-preferred generic or brand",
  SPECIALTY: "Specialty",
  SPECIALTYDRUGS: "Specialty drugs",
  PREFERREDSPECIALTY: "Preferred specialty",
  NONPREFERREDSPECIALTY: "Non-preferred specialty",
  ZEROCOSTSHAREPREVENTIVEDRUGS: "Preventive, no cost share",
  MEDICALSERVICE: "Medical service",
};

/** "PREFERREDBRAND" -> "Preferred brand". A code not in the list, or a name already in words, stays as published. */
export function tierLabel(tier: string): string {
  return tier
    .split(" / ")
    .map((t) => (t === t.toUpperCase() ? (TIER_NAMES[t.replaceAll("-", "")] ?? t) : t))
    .join(" / ");
}

/** An exchange row's cost rule with its tier codes in words ("GENERIC: $10 copay | SPECIALTY: 30% coinsurance"). */
export const costRuleLabel = (rule: string): string =>
  rule
    .split(" | ")
    .map((part) => part.replace(/^([A-Z-]+): /, (_, t: string) => `${tierLabel(t)}: `))
    .join("; ");

/* ------------------------------------------------------------------ */
/* Stated cost                                                         */
/* ------------------------------------------------------------------ */

const usd = (n: number) => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`);
const pct = (f: number) => Math.round(f * 1000) / 10;

/** "$0–$47 copay, or 15–25%" across one payer's copay rows. */
export function costRange(rows: CopayRow[], insulin: InsulinKind): string {
  const amounts = (rank: 0 | 1) => rows.filter((r) => r.sort.rank === rank).map((r) => r.sort.amount);
  const copays = amounts(0);
  const percents = amounts(1).map(pct);
  // Insulin rows carry Medicare's or Washington's cap, or a lower copay; the highest of them is the most anyone is asked for.
  if (insulin === "all" && copays.length) return `Up to ${usd(Math.max(...copays))} a month (insulin cap)`;
  const range = (values: number[], low: (n: number) => string, high: (n: number) => string) => {
    const [min, max] = [Math.min(...values), Math.max(...values)];
    return min === max ? high(max) : `${low(min)}–${high(max)}`;
  };
  const parts = [
    copays.length ? `${range(copays, usd, usd)} copay` : "",
    percents.length ? `${range(percents, String, (n) => `${n}%`)}${rows.some((r) => r.sort.rank === 1 && r.cost.includes(" copay + ")) ? ", plus a copay on some plans" : ""}` : "",
  ].filter(Boolean);
  if (parts.length) return `${parts.join(", or ")}${rows.some((r) => r.sort.rank === 2) ? " (some not stated)" : ""}`;
  if (rows.length && rows.every((r) => r.cost === "Not loaded yet")) return "Not loaded yet";
  return insulin === "some" && rows.length ? "Not shown (insulin combination)" : "Not stated";
}

const payerCopays = (group: CoverageGroup, rows: CopayRow[]) => rows.filter((r) => (group.key === "partd" ? r.group === "partd" : r.group === "exchange" && r.insurer === group.name));

/** "49 plans state a flat copay, 74 a percent." for one payer; null when its plans state nothing or insulin's cap applies. */
export function costMix(group: CoverageGroup, copays: WaCoverageData["copays"]): string | null {
  if (copays.insulin !== "none") return null;
  const plans = (rank: 0 | 1 | 2) => new Set(payerCopays(group, copays.rows).filter((r) => r.sort.rank === rank).map((r) => r.planId)).size;
  const [flat, percent, none] = [plans(0), plans(1), plans(2)];
  if (!flat && !percent) return null;
  const parts = [flat ? `${flat} with a flat copay` : "", percent ? `${percent} with a percent of the price` : "", none ? `${none} with no amount for at least one of the drug's tiers` : ""].filter(Boolean);
  return `Stated cost, by plan: ${parts.join(", ")}.`;
}

/* ------------------------------------------------------------------ */
/* One payer                                                           */
/* ------------------------------------------------------------------ */

/** A restriction across the plans that list the drug: yes or no when they agree, otherwise how many have it. */
function restrictionCell({ yes, some, no }: Split): Cell {
  const listed = yes + some + no;
  if (!listed) return NOT_APPLICABLE;
  if (yes === listed) return { text: "Yes", tone: "yes" };
  if (no === listed) return { text: "No", tone: "no" };
  if (some === listed) return { text: "Some forms", tone: "some" };
  if (!yes) return { text: `Some forms on ${some} of ${listed} plans`, tone: "some" };
  return { text: `${yes} of ${listed} plans${some ? `; some forms on ${some}` : ""}`, tone: "some" };
}

/** An insurer's plans, one row each, counted the way Part D's single row counts them. */
function countPlans(rows: CoverageRow[]): PlanCounts {
  const listed = rows.filter((r) => r.covered === "yes");
  const split = (key: "priorAuth" | "stepTherapy" | "quantityLimit"): Split => {
    const n = (v: YesNoUnknown) => listed.filter((r) => r[key] === v).length;
    return { yes: n("yes"), some: n("unknown"), no: n("no") };
  };
  return { listed: listed.length, total: rows.length, priorAuth: split("priorAuth"), stepTherapy: split("stepTherapy"), quantityLimit: split("quantityLimit") };
}

/** One exchange plan's restrictions: an "unknown" on a plan that lists the drug means some of its forms only. */
export function planRestrictions(row: CoverageRow): Record<"priorAuth" | "stepTherapy" | "quantityLimit", Cell> {
  const c = countPlans([row]);
  return { priorAuth: restrictionCell(c.priorAuth), stepTherapy: restrictionCell(c.stepTherapy), quantityLimit: restrictionCell(c.quantityLimit) };
}

/** Apple Health is one list for every plan. It has no step therapy, quantity limits, or cost sharing to read. */
function appleHealthSummary(row: CoverageRow): PayerSummary {
  const unknown: Cell = { text: "Unknown", tone: "unknown" };
  if (row.covered !== "yes") {
    const rest = row.covered === "no" ? NOT_APPLICABLE : unknown;
    return { listed: row.covered === "no" ? { text: "No", tone: "no" } : unknown, tier: DASH, priorAuth: rest, stepTherapy: rest, quantityLimit: rest, cost: DASH };
  }
  const notInList: Cell = { text: "Not in list", tone: "unknown" };
  return {
    listed: { text: "Yes", tone: "yes" },
    tier: row.tier ?? "Not stated",
    priorAuth: row.priorAuth === "yes" ? { text: "Yes", tone: "yes" } : row.priorAuth === "no" ? { text: "No", tone: "no" } : { text: "Varies or not stated", tone: "unknown" },
    stepTherapy: notInList,
    quantityLimit: notInList,
    cost: "Not stated",
  };
}

export function payerSummary(group: CoverageGroup, copays: WaCoverageData["copays"]): PayerSummary {
  if (group.state !== "ok" || !group.rows.length) {
    return { listed: { text: group.state === "link-only" ? "Look up in its PDF" : "Not loaded yet", tone: "unknown" }, tier: DASH, priorAuth: NOT_APPLICABLE, stepTherapy: NOT_APPLICABLE, quantityLimit: NOT_APPLICABLE, cost: DASH };
  }
  if (group.key === "apple_health") return appleHealthSummary(group.rows[0]);
  const counts = group.rows[0].planCounts ?? countPlans(group.rows);
  if (!counts.listed) {
    return { listed: { text: `No (0 of ${counts.total} plans)`, tone: "no" }, tier: DASH, priorAuth: NOT_APPLICABLE, stepTherapy: NOT_APPLICABLE, quantityLimit: NOT_APPLICABLE, cost: DASH };
  }
  const tiers = [...new Set(group.rows.flatMap((r) => (r.tier ? tierLabel(r.tier).split(" / ") : [])))];
  return {
    listed: { text: counts.listed === counts.total ? `All ${counts.total} plans` : `${counts.listed} of ${counts.total} plans`, tone: "yes" },
    tier: tiers.join(" / ") || "Not stated",
    priorAuth: restrictionCell(counts.priorAuth),
    stepTherapy: restrictionCell(counts.stepTherapy),
    quantityLimit: restrictionCell(counts.quantityLimit),
    cost: costRange(payerCopays(group, copays.rows), copays.insulin),
  };
}

/* ------------------------------------------------------------------ */
/* Finding one plan                                                    */
/* ------------------------------------------------------------------ */

/** Plans whose name, insurer, or plan ID contains every typed word. */
export function searchPlans<T extends { plan: string; insurer: string; planId: string }>(rows: T[], query: string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return words.length ? rows.filter((r) => words.every((w) => `${r.plan} ${r.insurer} ${r.planId}`.toLowerCase().includes(w))) : rows;
}
