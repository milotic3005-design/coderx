/**
 * What /tools/payer-changes derives from data/payer-changes.json: days until a change, the kind of change, the
 * filters (kept in the page address so a filtered view can be shared) and the count tiles. Pure functions, no I/O.
 */
import type { PayerChange } from "./types";

export const CHANGE_TYPES = [
  { id: "pa", label: "Prior authorization" },
  { id: "preferred", label: "Preferred drug or step" },
  { id: "site", label: "Site of care" },
  { id: "coverage", label: "Coverage removed" },
  { id: "billing", label: "Billing, payment or benefit" },
  { id: "criteria", label: "Criteria or policy update" },
] as const;
export type ChangeType = (typeof CHANGE_TYPES)[number]["id"];

/** "Within N days" also keeps changes already in effect, like the alert's own ACT NOW list (in effect or within 45 days). */
export const WINDOWS = [
  { id: "14", label: "Within 14 days" },
  { id: "30", label: "Within 30 days" },
  { id: "45", label: "Within 45 days" },
  { id: "90", label: "Within 90 days" },
  { id: "now", label: "Already in effect" },
  { id: "all", label: "Any date" },
] as const;
export type Window = (typeof WINDOWS)[number]["id"];

export type Filters = {
  /** Words to find in the drug, brand, HCPCS code, payer, plans or to-do; every word must match. */
  q: string;
  /** A payer family from payerFamily(), or "" for every payer. */
  payer: string;
  window: Window;
  type: ChangeType | "";
  /** Only rows whose current-patients column starts with "Yes". */
  current: boolean;
  /** Only rows still to be confirmed (see isUnconfirmed). */
  unconfirmed: boolean;
};
export const DEFAULT_FILTERS: Filters = { q: "", payer: "", window: "45", type: "", current: false, unconfirmed: false };

const DAY_MS = 86_400_000;
const utc = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));

/** Whole days from one ISO date to another; negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((utc(to) - utc(from)) / DAY_MS);
}

/** Today in Washington: days until a change are counted for the Pacific time zone. */
export const todayPacific = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date());

/** The alert runs on the 8th and 22nd; past this many days since the last edition, one was missed. */
export const STALE_AFTER_DAYS = 18;

export function whenLabel(days: number): string {
  const n = Math.abs(days);
  const unit = n === 1 ? "day" : "days";
  if (days < 0) return `In effect · ${n} ${unit} ago`;
  if (days === 0) return "Today";
  return `${n} ${unit} away`;
}

/** "UnitedHealthcare (Medicare Advantage)" → "UnitedHealthcare": the payer without its line of business. */
export function payerFamily(payer: string): string {
  return payer.replace(/\s*\([^()]*\)\s*$/, "").trim() || payer;
}

const RULES: { type: Exclude<ChangeType, "criteria">; test: (c: PayerChange) => boolean }[] = [
  { type: "pa", test: (c) => /\bpa\b|precert|prior authori[sz]ation/i.test(`${c.old} ${c.new}`) },
  { type: "preferred", test: (c) => /preferred|\bstep\b|\bfirst\b/i.test(`${c.drug} ${c.new}`) || /\bbefore\b/i.test(c.new) },
  { type: "site", test: (c) => /site[ -]of[ -]care|site review|non-hospital site/i.test(`${c.drug} ${c.new}`) },
  {
    type: "coverage",
    test: (c) => /removed from formulary|not covered|no longer covered|excluded|exclusion|not medically necessary/i.test(c.new),
  },
  {
    type: "billing",
    test: (c) =>
      /paid at|\basp\b|fee schedule|pricing|crosswalk|benefit only|billing/i.test(`${c.drug} ${c.new}`) ||
      /billing|payment/i.test(c.currentPatients),
  },
];

/** The kinds of change a row describes, read from its wording. A row that matches none is a criteria or policy update. */
export function changeTypes(c: PayerChange): ChangeType[] {
  const found: ChangeType[] = RULES.filter((r) => r.test(c)).map((r) => r.type);
  if (!found.length || /criteria|revised|defined|\bneeds\b/i.test(`${c.old} ${c.new}`)) found.push("criteria");
  return found;
}

/**
 * Still to be checked in the payer's portal: a follow-up note that is not "Confirmed", or, with no note, a row the
 * alert could not verify or calls unconfirmed.
 */
export function isUnconfirmed(c: PayerChange): boolean {
  if (c.review) return c.review.verdict !== "Confirmed";
  return c.status === "UNVERIFIED" || /\b(?:un|not )confirmed\b/i.test(`${c.new} ${c.currentPatients}`);
}

export const affectsCurrent = (c: PayerChange) => /^yes\b/i.test(c.currentPatients);

const haystack = (c: PayerChange) =>
  [c.payer, c.plans, c.drug, c.old, c.new, c.currentPatients, c.action, c.codes.join(" ")].join(" ").toLowerCase();

function inWindow(days: number, window: Window): boolean {
  if (window === "all") return true;
  if (window === "now") return days <= 0;
  return days <= Number(window);
}

/** The rows that pass every filter, in their original order (soonest first). */
export function filterChanges(rows: PayerChange[], f: Filters, today: string): PayerChange[] {
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((c) => {
    if (!inWindow(daysBetween(today, c.effective), f.window)) return false;
    if (f.payer && payerFamily(c.payer) !== f.payer) return false;
    if (f.type && !changeTypes(c).includes(f.type)) return false;
    if (f.current && !affectsCurrent(c)) return false;
    if (f.unconfirmed && !isUnconfirmed(c)) return false;
    if (words.length) {
      const text = haystack(c);
      if (!words.every((w) => text.includes(w))) return false;
    }
    return true;
  });
}

export type Tiles = { within14: number; within30: number; current: number; unconfirmed: number };

/** The four counts at the top of the page; each equals what its tile's filter shows (any payer, any date for the last two). */
export function tiles(rows: PayerChange[], today: string): Tiles {
  const count = (over: Partial<Filters>) => filterChanges(rows, { ...DEFAULT_FILTERS, ...over }, today).length;
  return {
    within14: count({ window: "14" }),
    within30: count({ window: "30" }),
    current: count({ window: "all", current: true }),
    unconfirmed: count({ window: "all", unconfirmed: true }),
  };
}

type SearchParams = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** Filters from the page address. Unknown values fall back to the defaults; `payers` lists the payer families on the page. */
export function parseFilters(sp: SearchParams, payers: string[]): Filters {
  const when = first(sp.when);
  const type = first(sp.type);
  const payer = first(sp.payer);
  return {
    q: first(sp.q).trim().slice(0, 100),
    payer: payers.includes(payer) ? payer : DEFAULT_FILTERS.payer,
    window: WINDOWS.some((w) => w.id === when) ? (when as Window) : DEFAULT_FILTERS.window,
    type: CHANGE_TYPES.some((t) => t.id === type) ? (type as ChangeType) : DEFAULT_FILTERS.type,
    current: first(sp.current) === "1",
    unconfirmed: first(sp.unconfirmed) === "1",
  };
}

/** The address query for a set of filters, without the "?"; only values that differ from the defaults. */
export function filtersToQuery(f: Filters): string {
  const p = new URLSearchParams();
  if (f.q.trim()) p.set("q", f.q.trim());
  if (f.payer) p.set("payer", f.payer);
  if (f.window !== DEFAULT_FILTERS.window) p.set("when", f.window);
  if (f.type) p.set("type", f.type);
  if (f.current) p.set("current", "1");
  if (f.unconfirmed) p.set("unconfirmed", "1");
  return p.toString();
}
