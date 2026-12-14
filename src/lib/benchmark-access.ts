/**
 * Password gate for CodeRx's protected tools (the site-of-care check, and the payer policy and
 * formulary changes, on their own page and on drug and code pages). The names say "benchmark" because the gate was built for the retired
 * MultiCare price benchmark; the environment variable and cookie keep those names so the
 * password and existing sign-ins carry over. The password lives in the CODERX_BENCHMARK_PASSWORD
 * environment variable; a correct entry sets an httpOnly cookie holding an HMAC derived from it,
 * so changing the password signs everyone out. Protected content renders only when the cookie is
 * valid; with no password configured it stays locked.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

export const BENCHMARK_COOKIE = "coderx_benchmark";
export const BENCHMARK_COOKIE_MAX_AGE = 30 * 24 * 60 * 60;

const configured = () => process.env.CODERX_BENCHMARK_PASSWORD || null;
const digest = (s: string) => createHash("sha256").update(s).digest();

export function benchmarkToken(password: string): string {
  return createHmac("sha256", password).update("coderx-benchmark-access-v1").digest("base64url");
}

export function benchmarkPasswordMatches(input: string): boolean {
  const password = configured();
  return !!password && timingSafeEqual(digest(input), digest(password));
}

export function benchmarkCookieValid(value: string | undefined): boolean {
  const password = configured();
  return !!password && !!value && timingSafeEqual(digest(value), digest(benchmarkToken(password)));
}

/** True when this request carries a valid benchmark cookie. */
export async function benchmarkUnlocked(): Promise<boolean> {
  return benchmarkCookieValid((await cookies()).get(BENCHMARK_COOKIE)?.value);
}

/** A same-site path to return to after unlocking ("/tools/payer-changes?q=J0897"); anything else falls back. */
export function safeNext(next: string | null | undefined, fallback = "/tools"): string {
  return next && /^\/(?!\/)[^\s\\]*$/.test(next) ? next : fallback;
}
