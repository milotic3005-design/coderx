import { NextResponse } from "next/server";
import { safeNext } from "@/lib/benchmark-access";
import { PRO_PREVIEW_COOKIE, PRO_PREVIEW_MAX_AGE, proGatingOn } from "@/lib/pro";

export const dynamic = "force-dynamic";

/**
 * POST /api/pro-preview (HTML form): plan=free|pro + next → sets the preview plan cookie and returns to next.
 * Only works where Pro gating is on (Vercel previews); elsewhere it answers 404. This is a stand-in for
 * real sign-in and payment, which are not built. Rate-limited per IP by the proxy ("access" limiter).
 */
export async function POST(request: Request) {
  if (!proGatingOn()) return NextResponse.json({ error: { code: "NOT_FOUND", message: "Not found." } }, { status: 404 });
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: { code: "INVALID_PARAMETER", message: "Send the form fields plan and next." } }, { status: 400 });
  }
  const plan = form.get("plan") === "pro" ? "pro" : "free";
  const target = new URL(safeNext(String(form.get("next") ?? ""), "/pro"), request.url);
  const res = NextResponse.redirect(target, 303);
  res.cookies.set(PRO_PREVIEW_COOKIE, plan, { httpOnly: true, secure: target.protocol === "https:", sameSite: "lax", path: "/", maxAge: PRO_PREVIEW_MAX_AGE });
  return res;
}
