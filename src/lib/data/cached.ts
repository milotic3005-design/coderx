/**
 * Cross-request caching for read models. Inside the Next.js server the results are
 * stored in the Data Cache (tag `coderx-data`, invalidated after every import);
 * elsewhere (CLI, tests) the functions run uncached.
 *
 * When the database cannot answer (Neon over its plan quota, a dropped connection),
 * each reader falls back to the most recent earlier day's copy still in the cache, so
 * pages people already visited keep working through an outage.
 */
import { unstable_cache } from "next/cache";
import { todayUs } from "@/lib/dates";
import { isDatabaseUnavailable, pauseDatabase } from "@/lib/db/availability";
import { getCoverageArticle, getDrugDetail, getFamilyCounts, getFamilyListing, getHcpcsDetail, getHomeData, getManufacturerDetail, getNdcDetail, getSitemapEntries, getSourcesOverview } from "./queries";
import { benefitData } from "./benefit";
import { biosimilarGroups, quarterlyChanges, siteOfCareData } from "./tools";
import { matchRxNorm, RXNAV_CACHE_SECONDS } from "@/lib/rxnorm";
import { socData } from "./soc";
import { waCoverage } from "./wa-coverage";

export const DATA_TAG = "coderx-data";
const SIX_HOURS = 6 * 60 * 60;
/** How far back an outage may reach for a saved copy (Neon's free quota resets monthly). */
export const FALLBACK_DAYS = 31;

function cached<A extends unknown[], R>(fn: (...args: A) => Promise<R>, key: string): (...args: A) => Promise<R> {
  if (!process.env.NEXT_RUNTIME || process.env.CODERX_DISABLE_DATA_CACHE === "1") return fn;
  // The day is part of the cache key so active/terminated status, and the quarter in effect, turn over at midnight.
  // v5: earlier copies name a posted quarter as current before it starts.
  const store = unstable_cache((_day: string, ...args: A) => fn(...args), [`coderx:${key}:v5`], { tags: [DATA_TAG], revalidate: SIX_HOURS });
  return (...args: A) => readThrough(store, args, key);
}

/** YYYY-MM-DD for the `count` days before `day`, newest first. */
export function previousDays(day: string, count: number): string[] {
  const t = Date.parse(`${day}T00:00:00Z`);
  return Array.from({ length: count }, (_, i) => new Date(t - (i + 1) * 86_400_000).toISOString().slice(0, 10));
}

/** Today's copy; if the database is unavailable, the newest earlier day's copy (stale but real data), else the error. */
export async function readThrough<A extends unknown[], R>(store: (day: string, ...args: A) => Promise<R>, args: A, key: string, today = todayUs()): Promise<R> {
  try {
    return await store(today, ...args);
  } catch (error) {
    if (!isDatabaseUnavailable(error)) throw error;
    // Later misses in this process now fail at once instead of reaching the database again.
    pauseDatabase();
    for (const day of previousDays(today, FALLBACK_DAYS)) {
      try {
        const value = await store(day, ...args);
        console.warn(JSON.stringify({ level: "warn", scope: "data.cache", message: `Database unavailable; served the ${key} copy from ${day}.` }));
        return value;
      } catch {
        // No copy saved that day.
      }
    }
    throw error;
  }
}

// v2: linked drugs carry their brand name, ingredients and FDA classes. Copies saved by earlier deploys lack them, so they must not be reused.
export const cachedHcpcsDetail = cached((code: string) => getHcpcsDetail(code), "hcpcs:v2");
export const cachedDrugDetail = cached((slug: string) => getDrugDetail(slug), "drug");
export const cachedNdcDetail = cached((ndc11: string) => getNdcDetail(ndc11), "ndc");
export const cachedManufacturerDetail = cached((id: string) => getManufacturerDetail(id), "manufacturer");
export const cachedHomeData = cached(() => getHomeData(), "home");
export const cachedSources = cached(() => getSourcesOverview(), "sources");
export const cachedFamilyCounts = cached(() => getFamilyCounts(), "family-counts");
export const cachedFamilyListing = cached(
  (letter: string, page: number, pageSize: number, status: "active" | "inactive" | "all", drugOnly: boolean) =>
    getFamilyListing(letter, { page, pageSize, status, drugOnly }),
  "family-listing",
);
export const cachedBiosimilarGroups = cached(() => biosimilarGroups(), "biosimilars");
export const cachedQuarterlyChanges = cached((period: string | null) => quarterlyChanges(period), "changes");
export const cachedSiteOfCare = cached((code: string) => siteOfCareData(code), "site-of-care");
export const cachedBenefit = cached((code: string, slug: string) => benefitData({ code: code || undefined, slug: slug || undefined }), "benefit");
export const cachedSitemapEntries = cached(() => getSitemapEntries(), "sitemap");
export const cachedCoverageArticle = cached((displayId: string) => getCoverageArticle(displayId), "coverage-article");
/** RxNorm answers, cached for a day on their own (NLM's guidance) so that outage fallbacks for earlier days do not call RxNav again. */
const cachedRxNorm = !process.env.NEXT_RUNTIME || process.env.CODERX_DISABLE_DATA_CACHE === "1" ? matchRxNorm : unstable_cache(matchRxNorm, ["coderx:rxnorm:v2"], { revalidate: RXNAV_CACHE_SECONDS });
/** Payer site-of-care policies (behind the password); the key names the shape, bump it when SocPayerView changes. */
// v2: the future version carries its own entries and criteria.
export const cachedSoc = cached(() => socData(), "soc:v2");
// The key names the result's shape: bump it whenever WaCoverageData changes, so older cached copies are never reused
// (Next's data cache outlives deploys). v4: payer names, plan counts, and the plans that do not list the drug.
export const cachedWaCoverage = cached((query: string) => waCoverage(query, { lookup: cachedRxNorm }), "wa-coverage:v4");
