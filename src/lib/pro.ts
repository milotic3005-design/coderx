/**
 * Server side of CodeRx Pro (draft).
 *
 * Gating is OFF unless this is a Vercel preview deployment or CODERX_PRO_GATING=1. With gating off,
 * every visitor gets the full site exactly as before, so merging this code changes nothing on
 * production by itself.
 *
 * There are no accounts or payments yet. On a preview, a cookie set from the /pro page lets the
 * owner switch between "free" and "pro" to see both experiences. When payments are added, the
 * cookie check in proPlan() is the one place to replace with a real subscription check.
 */
import { cookies } from "next/headers";
import type { ProPlan } from "./pro-plan";

export const PRO_PREVIEW_COOKIE = "coderx_pro_preview";
export const PRO_PREVIEW_MAX_AGE = 7 * 24 * 60 * 60;

export function proGatingOn(): boolean {
  return process.env.VERCEL_ENV === "preview" || process.env.CODERX_PRO_GATING === "1";
}

/** The plan this request gets. Gating off: always "pro" (no limits), without reading cookies. */
export async function proPlan(): Promise<ProPlan> {
  if (!proGatingOn()) return "pro";
  return (await cookies()).get(PRO_PREVIEW_COOKIE)?.value === "pro" ? "pro" : "free";
}

/** The plan for an API request (route handlers read the Cookie header directly). */
export function proPlanFromRequest(request: Request): ProPlan {
  if (!proGatingOn()) return "pro";
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.split(/;\s*/).find((c) => c.startsWith(`${PRO_PREVIEW_COOKIE}=`));
  return match?.slice(PRO_PREVIEW_COOKIE.length + 1) === "pro" ? "pro" : "free";
}
