/**
 * CodeRx Pro: what the free and Pro plans include, shared by server and browser code.
 *
 * DRAFT. Payments are not set up, nothing is for sale, and the prices below are placeholders
 * for review. The limits only apply where Pro gating is switched on (see src/lib/pro.ts), which
 * is never the production site unless CODERX_PRO_GATING=1 is set there on purpose.
 */
export const PRO_LIMITS = {
  /** Lines checked per chargemaster audit run. */
  auditLines: { free: 25, pro: 500 },
  /** HCPCS codes on the personal watchlist. */
  watchlistCodes: { free: 5, pro: 200 },
  /** Spreadsheet (CSV) downloads of audit results and payment-limit changes. */
  csvExport: { free: false, pro: true },
} as const;

/** Placeholder prices for review only. Not charged anywhere. */
export const PRO_DRAFT_PRICES = {
  proMonthly: 19,
  proYearly: 190,
  teamMonthly: 49,
  teamSeats: 5,
} as const;

export type ProPlan = "free" | "pro";

export function auditLineLimit(plan: ProPlan): number {
  return PRO_LIMITS.auditLines[plan];
}

export function watchlistLimit(plan: ProPlan): number {
  return PRO_LIMITS.watchlistCodes[plan];
}

export function canExportCsv(plan: ProPlan): boolean {
  return PRO_LIMITS.csvExport[plan];
}
