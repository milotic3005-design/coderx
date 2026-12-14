import { inArray } from "drizzle-orm";
import type { Database } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { RETIRED_SOURCE_KEYS, SOURCES, type SourceKey } from "@/ingest/sources";
import { todayUs } from "@/lib/dates";

import type { DataStatus } from "./status";

export { STATUS_LABELS, type DataStatus } from "./status";

export interface Provenance {
  releaseId: number;
  sourceKey: string;
  organization: string;
  dataset: string;
  period: string | null;
  publicationDate: string | null;
  publicationLabel: string | null;
  effectiveStart: string | null;
  effectiveEnd: string | null;
  importedAt: string;
  url: string;
  landingPageUrl: string | null;
  checksum: string | null;
  isCurrent: boolean;
  status: DataStatus;
}

export type ReleaseRow = typeof t.sourceReleases.$inferSelect;

export function toProvenance(r: ReleaseRow, status?: DataStatus): Provenance {
  const def = SOURCES[r.sourceKey as SourceKey];
  return {
    releaseId: r.id,
    sourceKey: r.sourceKey,
    organization: r.organization,
    dataset: r.dataset,
    period: r.periodLabel,
    publicationDate: r.publicationDate,
    publicationLabel: r.publicationLabel,
    effectiveStart: r.effectiveStart,
    effectiveEnd: r.effectiveEnd,
    importedAt: r.importedAt,
    url: r.downloadUrl,
    landingPageUrl: r.landingPageUrl ?? def?.landingPageUrl ?? null,
    checksum: r.checksumSha256,
    isCurrent: r.isCurrent,
    status: status ?? (def?.badge ?? "verification-needed"),
  };
}

/** Each import merges these files into one table, so pages show, and must cite, the newest file. */
const MERGED_SOURCE_KEYS = new Set<string>(["cms_hcpcs"] satisfies SourceKey[]);

/**
 * All successful releases keyed by id, plus two per source (retired sources skipped):
 * `latest`, the newest release already in effect, and `upcoming`, the next one that is not.
 * CMS posts each quarter's files weeks early, so the newest file is not always today's.
 */
export async function loadReleases(db: Database) {
  const all = (await db.select().from(t.sourceReleases).where(inArray(t.sourceReleases.status, ["succeeded", "superseded"]))).filter((r) => !RETIRED_SOURCE_KEYS.has(r.sourceKey));
  const rows = all.filter((r) => r.status === "succeeded");
  const byId = new Map<number, ReleaseRow>(all.map((r) => [r.id, r]));
  const latest = new Map<string, ReleaseRow>();
  const upcoming = new Map<string, ReleaseRow>();
  const today = todayUs();
  for (const r of rows) {
    if (!r.isCurrent) continue;
    if (r.effectiveStart && r.effectiveStart > today && !MERGED_SOURCE_KEYS.has(r.sourceKey)) {
      const next = upcoming.get(r.sourceKey);
      if (!next || r.effectiveStart < next.effectiveStart!) upcoming.set(r.sourceKey, r);
      continue;
    }
    const prev = latest.get(r.sourceKey);
    if (!prev || (r.periodLabel ?? "") > (prev.periodLabel ?? "")) latest.set(r.sourceKey, r);
  }
  return { byId, latest, upcoming };
}
