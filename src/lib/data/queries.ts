/**
 * Read models for pages and API routes. Every block carries the source releases it
 * came from so the UI can render provenance next to the data.
 */
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { parseCmsDosage, parseDescriptorDosage, type ParsedDosage } from "@/lib/billing";
import { getDb, rowsOf, type Database } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { todayUs } from "@/lib/dates";
import { clinicalFor } from "@/lib/clinical";
import { CODE_FAMILIES, familyOf, isCodeActive } from "@/lib/hcpcs";
import type { MedicaidInfo } from "@/lib/medicaid";
import { type MueEntry, type MueServiceType } from "@/lib/mue";
import { formatNdc11 } from "@/lib/ndc";
import { isClottingFactorFlag, PER_DIEM_CODES, perDiemDescriptor, perDiemFor } from "@/lib/per-diem";
import { MUE_SOURCES, RETIRED_SOURCE_KEYS, STATE_FEE_SOURCES, type MueSourceKey, type StateFeeSourceKey } from "@/ingest/sources";
import { loadReleases, toProvenance, type Provenance, type ReleaseRow } from "./provenance";

const today = () => todayUs();

/* ------------------------------------------------------------------ */
/* Shared pieces                                                       */
/* ------------------------------------------------------------------ */

export interface PaymentPeriod {
  period: string;
  effectiveStart: string;
  effectiveEnd: string;
  paymentLimit: string | null;
  paymentLimitText: string | null;
  dosageDescriptor: string | null;
  coinsurancePct: string | null;
  vaccineAwpPct: string | null;
  vaccineLimit: string | null;
  bloodAwpPct: string | null;
  bloodLimit: string | null;
  clottingFactor: string | null;
  notes: string | null;
  methodology: string | null;
  aspDataPeriod: string | null;
  releaseId: number;
  revisions: { releaseId: number; paymentLimit: string | null; publicationLabel: string | null; importedAt: string }[];
}

async function paymentHistory(db: Database, codes: string[], releases: Map<number, ReleaseRow>): Promise<Map<string, PaymentPeriod[]>> {
  const out = new Map<string, PaymentPeriod[]>();
  if (!codes.length) return out;
  const rows = await db
    .select()
    .from(t.paymentLimits)
    .where(inArray(t.paymentLimits.hcpcsCode, codes))
    .orderBy(asc(t.paymentLimits.hcpcsCode), desc(t.paymentLimits.period), desc(t.paymentLimits.sourceReleaseId));
  const byCodePeriod = new Map<string, typeof rows>();
  for (const r of rows) {
    if (!releases.has(r.sourceReleaseId)) continue;
    const k = `${r.hcpcsCode}|${r.period}`;
    byCodePeriod.set(k, [...(byCodePeriod.get(k) ?? []), r]);
  }
  for (const [k, list] of byCodePeriod) {
    const [code] = k.split("|");
    const current = list.find((r) => releases.get(r.sourceReleaseId)?.isCurrent) ?? list[0];
    const revisions = list
      .filter((r) => r !== current && Number(r.paymentLimit) !== Number(current.paymentLimit))
      .map((r) => {
        const rel = releases.get(r.sourceReleaseId)!;
        return { releaseId: r.sourceReleaseId, paymentLimit: r.paymentLimit, publicationLabel: rel.publicationLabel, importedAt: rel.importedAt };
      });
    const entry: PaymentPeriod = {
      period: current.period,
      effectiveStart: current.effectiveStart,
      effectiveEnd: current.effectiveEnd,
      paymentLimit: current.paymentLimit,
      paymentLimitText: current.paymentLimitText,
      dosageDescriptor: current.dosageDescriptor,
      coinsurancePct: current.coinsurancePct,
      vaccineAwpPct: current.vaccineAwpPct,
      vaccineLimit: current.vaccineLimit,
      bloodAwpPct: current.bloodAwpPct,
      bloodLimit: current.bloodLimit,
      clottingFactor: current.clottingFactor,
      notes: current.notes,
      methodology: current.methodology,
      aspDataPeriod: current.aspDataPeriod,
      releaseId: current.sourceReleaseId,
      revisions,
    };
    out.set(code, [...(out.get(code) ?? []), entry].sort((a, b) => b.period.localeCompare(a.period)));
  }
  return out;
}

const started = (period: string, latestPeriod: string | null) => latestPeriod !== null && period <= latestPeriod;

/**
 * Splits a code's history (newest first) at the quarter in effect: `payment` is the newest limit that
 * has started, `upcomingPayment` the next quarter's when CMS has already posted it.
 */
function paymentNow(payments: PaymentPeriod[], latestPeriod: string | null) {
  return {
    payment: payments.find((p) => started(p.period, latestPeriod)) ?? null,
    upcomingPayment: payments.filter((p) => !started(p.period, latestPeriod)).at(-1) ?? null,
  };
}

/** Links are stored at import time from the newest crosswalk, so read them again for the quarter in effect. */
function linkNow(link: typeof t.codeRelationships.$inferSelect | undefined, latestPeriod: string | null) {
  const periods = (link?.evidence as { periods?: string[] } | null | undefined)?.periods;
  if (!link || !periods?.length || !latestPeriod) return { relationship: link ?? null, isUpcoming: false };
  return { relationship: { ...link, isCurrent: periods.includes(latestPeriod) }, isUpcoming: !periods.some((p) => started(p, latestPeriod)) };
}

/** The date a code CMS has announced can first be used; null once it has arrived. */
const startsOn = (addedDate: string | null) => (addedDate && addedDate > today() ? addedDate : null);

/** Published MUE values for the quarter in effect of each MUE table. */
export async function mueFor(db: Database, codes: string[], latest: Map<string, ReleaseRow>): Promise<Map<string, MueEntry[]>> {
  const out = new Map<string, MueEntry[]>();
  const releaseIds = (Object.keys(MUE_SOURCES) as MueSourceKey[]).map((k) => latest.get(k)?.id).filter((id): id is number => typeof id === "number");
  if (!codes.length || !releaseIds.length) return out;
  const rows = await db
    .select()
    .from(t.mueValues)
    .where(and(inArray(t.mueValues.hcpcsCode, codes), inArray(t.mueValues.sourceReleaseId, releaseIds)));
  const order: MueServiceType[] = ["practitioner", "outpatient_hospital", "dme_supplier"];
  for (const r of rows) {
    const entry: MueEntry = {
      serviceType: r.serviceType as MueServiceType,
      value: r.mueValue,
      adjudicationIndicator: r.adjudicationIndicator,
      adjudicationText: r.adjudicationText,
      rationale: r.rationale,
      period: r.period,
      releaseId: r.sourceReleaseId,
    };
    out.set(r.hcpcsCode, [...(out.get(r.hcpcsCode) ?? []), entry].sort((a, b) => order.indexOf(a.serviceType) - order.indexOf(b.serviceType)));
  }
  return out;
}

export function mueReleases(latest: Map<string, ReleaseRow>): Provenance[] {
  return (Object.keys(MUE_SOURCES) as MueSourceKey[]).map((k) => latest.get(k)).filter((r): r is ReleaseRow => !!r).map((r) => toProvenance(r));
}

/** Medicaid Drug Rebate Program product rows (newest imported quarter) for these NDCs. */
export async function medicaidFor(db: Database, ndc11s: string[]): Promise<Map<string, MedicaidInfo>> {
  const out = new Map<string, MedicaidInfo>();
  if (!ndc11s.length) return out;
  const rows = await db.select().from(t.mdrpProducts).where(inArray(t.mdrpProducts.ndc11, ndc11s));
  for (const r of rows) {
    const prev = out.get(r.ndc11);
    if (prev && prev.period >= r.period) continue;
    out.set(r.ndc11, {
      period: r.period,
      unitType: r.unitType,
      unitsPerPackage: r.unitsPerPackage,
      drugCategory: r.drugCategory,
      codStatus: r.codStatus,
      terminationDate: r.terminationDate,
      labelerName: r.labelerName,
      releaseId: r.sourceReleaseId,
    });
  }
  return out;
}

export interface CrosswalkEntry {
  ndcRaw: string;
  ndc11: string | null;
  ndcFormatted: string;
  hcpcsCode: string | null;
  nocGenericName: string | null;
  labelerName: string | null;
  drugName: string | null;
  hcpcsDosage: string | null;
  packageSize: string | null;
  packageQuantity: string | null;
  billUnitsPerItem: string | null;
  billUnitsPerPackage: string | null;
  types: string[];
  periods: string[];
  latestPeriod: string;
  isCurrent: boolean;
  /** Only in a crosswalk CMS has posted but that has not started. */
  isUpcoming: boolean;
  releaseId: number;
  fda: { listingStatus: string; packageDescription: string | null; drugSlug: string | null; drugName: string | null; marketingEnd: string | null } | null;
  /** CMS Medicaid Drug Rebate Program product data for this NDC, when present. */
  medicaid: MedicaidInfo | null;
}

async function crosswalkEntries(db: Database, where: { codes?: string[]; ndc11s?: string[] }, latestPeriod: string | null): Promise<CrosswalkEntry[]> {
  const conds = [];
  if (where.codes?.length) conds.push(inArray(t.ndcHcpcsCrosswalk.hcpcsCode, where.codes));
  if (where.ndc11s?.length) conds.push(inArray(t.ndcHcpcsCrosswalk.ndc11, where.ndc11s));
  if (!conds.length) return [];
  const rows = await db
    .select({ x: t.ndcHcpcsCrosswalk })
    .from(t.ndcHcpcsCrosswalk)
    .innerJoin(t.sourceReleases, and(eq(t.sourceReleases.id, t.ndcHcpcsCrosswalk.sourceReleaseId), eq(t.sourceReleases.isCurrent, true)))
    .where(conds.length === 1 ? conds[0] : and(...conds));
  const groups = new Map<string, (typeof rows)[number]["x"][]>();
  for (const { x } of rows) {
    const k = `${x.hcpcsCode ?? "NOC"}|${x.ndcRaw}`;
    groups.set(k, [...(groups.get(k) ?? []), x]);
  }
  const ndcs = [...new Set(rows.map((r) => r.x.ndc11).filter((n): n is string => !!n))];
  const fdaRows = ndcs.length
    ? await db
        .select({
          ndc11: t.ndcPackages.ndc11,
          listingStatus: t.ndcPackages.listingStatus,
          description: t.ndcPackages.description,
          marketingEnd: t.ndcPackages.marketingEnd,
          drugSlug: t.drugs.slug,
          drugName: t.drugs.displayName,
        })
        .from(t.ndcPackages)
        .innerJoin(t.ndcProducts, eq(t.ndcProducts.productId, t.ndcPackages.productId))
        .leftJoin(t.drugs, eq(t.drugs.id, t.ndcProducts.drugId))
        .where(inArray(t.ndcPackages.ndc11, ndcs))
    : [];
  const fdaByNdc = new Map(fdaRows.map((f) => [f.ndc11, f]));
  const medicaid = await medicaidFor(db, ndcs);
  return [...groups.values()]
    .map((list) => {
      const all = [...list].sort((a, b) => b.period.localeCompare(a.period));
      const inEffect = all.filter((x) => started(x.period, latestPeriod));
      const ordered = inEffect.length ? inEffect : all;
      const latest = ordered[0];
      const fda = latest.ndc11 ? fdaByNdc.get(latest.ndc11) : undefined;
      return {
        ndcRaw: latest.ndcRaw,
        ndc11: latest.ndc11,
        ndcFormatted: latest.ndc11 ? formatNdc11(latest.ndc11) : latest.ndcRaw,
        hcpcsCode: latest.hcpcsCode,
        nocGenericName: latest.nocGenericName,
        labelerName: latest.labelerName,
        drugName: latest.drugName,
        hcpcsDosage: latest.hcpcsDosage,
        packageSize: latest.packageSize,
        packageQuantity: latest.packageQuantity,
        billUnitsPerItem: latest.billUnitsPerItem,
        billUnitsPerPackage: latest.billUnitsPerPackage,
        types: [...new Set(list.filter((x) => x.period === latest.period).map((x) => x.crosswalkType))],
        periods: [...new Set(ordered.map((x) => x.period))].sort(),
        latestPeriod: latest.period,
        isCurrent: latest.period === latestPeriod,
        isUpcoming: !inEffect.length,
        releaseId: latest.sourceReleaseId,
        fda: fda
          ? { listingStatus: fda.listingStatus, packageDescription: fda.description, drugSlug: fda.drugSlug, drugName: fda.drugName, marketingEnd: fda.marketingEnd }
          : null,
        medicaid: latest.ndc11 ? (medicaid.get(latest.ndc11) ?? null) : null,
      };
    })
    .sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent) || Number(b.isUpcoming) - Number(a.isUpcoming) || (a.labelerName ?? "").localeCompare(b.labelerName ?? "") || a.ndcFormatted.localeCompare(b.ndcFormatted));
}

export interface BillingUnitInfo {
  /** Text as published (CMS dosage column) or descriptor-derived. */
  text: string | null;
  parsed: ParsedDosage | null;
  source: "cms_payment_limits" | "hcpcs_descriptor" | null;
  period: string | null;
}

function billingUnit(code: { longDescription: string; isDrug: boolean }, latest: PaymentPeriod | null): BillingUnitInfo {
  if (latest?.dosageDescriptor) {
    return { text: latest.dosageDescriptor, parsed: parseCmsDosage(latest.dosageDescriptor), source: "cms_payment_limits", period: latest.period };
  }
  // Only drug codes: an amount in a visit or quality-measure descriptor is not a billing unit.
  const parsed = code.isDrug ? parseDescriptorDosage(code.longDescription) : null;
  return { text: parsed ? `${parsed.amount} ${parsed.unit}` : null, parsed, source: parsed ? "hcpcs_descriptor" : null, period: null };
}

/* ------------------------------------------------------------------ */
/* HCPCS                                                               */
/* ------------------------------------------------------------------ */

/** OPPS Addendum B row for each code in the quarter in effect. */
export async function oppsFor(db: Database, codes: string[], latest: Map<string, ReleaseRow>) {
  const rel = latest.get("cms_opps_addendum_b");
  if (!rel || !codes.length) return new Map<string, typeof t.oppsRates.$inferSelect>();
  const rows = await db.select().from(t.oppsRates).where(and(eq(t.oppsRates.sourceReleaseId, rel.id), inArray(t.oppsRates.hcpcsCode, codes)));
  return new Map(rows.map((r) => [r.hcpcsCode, r]));
}

/** Washington Apple Health professional administered drug fee schedule rows for these codes. */
export async function stateDrugFeesFor(db: Database, codes: string[], latest: Map<string, ReleaseRow>) {
  const rel = latest.get("wa_hca_professional_drugs");
  if (!rel || !codes.length) return { release: null, rows: [] as (typeof t.stateFeeSchedule.$inferSelect)[] };
  const rows = await db
    .select()
    .from(t.stateFeeSchedule)
    .where(and(eq(t.stateFeeSchedule.sourceReleaseId, rel.id), inArray(t.stateFeeSchedule.hcpcsCode, codes)))
    .orderBy(asc(t.stateFeeSchedule.hcpcsCode), asc(t.stateFeeSchedule.modifier));
  return { release: rel, rows };
}

/** The home state whose Medicare A/B MAC articles are listed first. */
export const HOME_STATE = "WA";

type ArticleRow = typeof t.mcdArticles.$inferSelect;
const contractorSummary = (a: ArticleRow) => {
  const names = [...new Set(a.contractors.map((c) => c.name).filter((n): n is string => !!n))];
  return { contractors: names, contractorNumbers: [...new Set(a.contractors.map((c) => c.number).filter((n): n is string => !!n))].sort() };
};

/**
 * Medicare Coverage Database articles that list any of these HCPCS codes, home-state
 * (Washington) articles first with their covered ICD-10-CM codes; others as summaries.
 */
export async function coverageArticlesFor(db: Database, codes: string[], latest: Map<string, ReleaseRow>) {
  const rel = latest.get("cms_mcd_articles");
  if (!rel || !codes.length) return { release: null, articles: [] };
  const links = await db
    .select({ articleId: t.mcdArticleHcpcs.articleId, version: t.mcdArticleHcpcs.version, code: t.mcdArticleHcpcs.hcpcsCode })
    .from(t.mcdArticleHcpcs)
    .where(and(eq(t.mcdArticleHcpcs.sourceReleaseId, rel.id), inArray(t.mcdArticleHcpcs.hcpcsCode, codes)));
  const ids = [...new Set(links.map((l) => l.articleId))];
  if (!ids.length) return { release: toProvenance(rel), articles: [] };
  const [articles, counts] = await Promise.all([
    db.select().from(t.mcdArticles).where(and(eq(t.mcdArticles.sourceReleaseId, rel.id), inArray(t.mcdArticles.articleId, ids))),
    db
      .select({ articleId: t.mcdArticleIcd10.articleId, n: sql<number>`count(*)::int` })
      .from(t.mcdArticleIcd10)
      .where(and(eq(t.mcdArticleIcd10.sourceReleaseId, rel.id), inArray(t.mcdArticleIcd10.articleId, ids)))
      .groupBy(t.mcdArticleIcd10.articleId),
  ]);
  const home = articles.filter((a) => a.states.includes(HOME_STATE));
  const homeCodes = home.length
    ? await db
        .select()
        .from(t.mcdArticleIcd10)
        .where(and(eq(t.mcdArticleIcd10.sourceReleaseId, rel.id), inArray(t.mcdArticleIcd10.articleId, home.map((a) => a.articleId))))
        .orderBy(asc(t.mcdArticleIcd10.articleId), asc(t.mcdArticleIcd10.codeGroup), asc(t.mcdArticleIcd10.sortOrder), asc(t.mcdArticleIcd10.code))
    : [];
  return {
    release: toProvenance(rel),
    articles: articles
      .map((a) => ({
        articleId: a.articleId,
        version: a.version,
        displayId: a.displayId,
        title: a.title,
        effectiveDate: a.effectiveDate,
        states: a.states,
        ...contractorSummary(a),
        codes: [...new Set(links.filter((l) => l.articleId === a.articleId).map((l) => l.code))].sort(),
        icd10Count: counts.find((c) => c.articleId === a.articleId)?.n ?? 0,
        isHomeState: a.states.includes(HOME_STATE),
        icd10: a.states.includes(HOME_STATE) ? homeCodes.filter((c) => c.articleId === a.articleId).map((c) => ({ code: c.code, group: c.codeGroup, description: c.description, asterisk: c.asterisk })) : [],
      }))
      .sort((x, y) => Number(y.isHomeState) - Number(x.isHomeState) || y.icd10Count - x.icd10Count || x.title.localeCompare(y.title)),
  };
}

/** One MCD article with its drug codes and every covered ICD-10-CM code. */
export async function getCoverageArticle(displayId: string, dbArg?: Database) {
  const db = dbArg ?? (await getDb());
  const { latest } = await loadReleases(db);
  const rel = latest.get("cms_mcd_articles");
  if (!rel) return null;
  const [a] = await db.select().from(t.mcdArticles).where(and(eq(t.mcdArticles.sourceReleaseId, rel.id), eq(t.mcdArticles.displayId, displayId)));
  if (!a) return null;
  const [codes, icd10] = await Promise.all([
    db
      .select({ code: t.mcdArticleHcpcs.hcpcsCode, description: t.hcpcsCodes.shortDescription })
      .from(t.mcdArticleHcpcs)
      .leftJoin(t.hcpcsCodes, eq(t.hcpcsCodes.code, t.mcdArticleHcpcs.hcpcsCode))
      .where(and(eq(t.mcdArticleHcpcs.sourceReleaseId, rel.id), eq(t.mcdArticleHcpcs.articleId, a.articleId)))
      .orderBy(asc(t.mcdArticleHcpcs.hcpcsCode)),
    db
      .select({ code: t.mcdArticleIcd10.code, group: t.mcdArticleIcd10.codeGroup, description: t.mcdArticleIcd10.description, asterisk: t.mcdArticleIcd10.asterisk })
      .from(t.mcdArticleIcd10)
      .where(and(eq(t.mcdArticleIcd10.sourceReleaseId, rel.id), eq(t.mcdArticleIcd10.articleId, a.articleId)))
      .orderBy(asc(t.mcdArticleIcd10.codeGroup), asc(t.mcdArticleIcd10.sortOrder), asc(t.mcdArticleIcd10.code)),
  ]);
  return {
    article: { articleId: a.articleId, version: a.version, displayId: a.displayId, title: a.title, effectiveDate: a.effectiveDate, endDate: a.endDate, states: a.states, ...contractorSummary(a), isHomeState: a.states.includes(HOME_STATE) },
    codes: [...new Map(codes.map((c) => [c.code, c])).values()],
    icd10,
    release: toProvenance(rel),
  };
}

export async function getHcpcsDetail(code: string, dbArg?: Database) {
  const db = dbArg ?? (await getDb());
  const [row] = await db.select().from(t.hcpcsCodes).where(eq(t.hcpcsCodes.code, code));
  if (!row) return null;
  const { byId, latest } = await loadReleases(db);
  const [history, payments, notPayable, crossRefs, linkedDrugs, opps, appleHealth] = await Promise.all([
    db.select().from(t.hcpcsCodeHistory).where(eq(t.hcpcsCodeHistory.code, code)).orderBy(desc(t.hcpcsCodeHistory.period)),
    paymentHistory(db, [code], byId),
    db
      .select({ np: t.partBNotPayable })
      .from(t.partBNotPayable)
      .innerJoin(t.sourceReleases, and(eq(t.sourceReleases.id, t.partBNotPayable.sourceReleaseId), eq(t.sourceReleases.isCurrent, true)))
      .where(eq(t.partBNotPayable.hcpcsCode, code))
      .orderBy(desc(t.partBNotPayable.period)),
    db
      .select()
      .from(t.codeRelationships)
      .where(and(eq(t.codeRelationships.kind, "HCPCS_CROSS_REFERENCE"), sql`(${t.codeRelationships.hcpcsCode} = ${code} OR ${t.codeRelationships.relatedHcpcsCode} = ${code})`)),
    db
      .select({
        id: t.drugs.id,
        referenceDrugId: t.drugs.referenceDrugId,
        slug: t.drugs.slug,
        displayName: t.drugs.displayName,
        brandName: t.drugs.brandName,
        genericName: t.drugs.genericName,
        activeIngredients: t.drugs.activeIngredients,
        pharmClasses: t.drugs.pharmClasses,
        productClass: t.drugs.productClass,
        biosimilarStatus: t.drugs.biosimilarStatus,
        isListed: t.drugs.isListed,
        activeUntil: t.drugs.activeUntil,
        relationship: t.codeRelationships,
      })
      .from(t.codeRelationships)
      .innerJoin(t.drugs, eq(t.drugs.id, t.codeRelationships.drugId))
      .where(and(eq(t.codeRelationships.kind, "DRUG_HCPCS"), eq(t.codeRelationships.hcpcsCode, code)))
      .orderBy(desc(t.codeRelationships.isCurrent), asc(t.drugs.displayName)),
    oppsFor(db, [code], latest),
    stateDrugFeesFor(db, [code], latest),
  ]);
  const latestCrosswalk = latest.get("cms_ndc_hcpcs")?.periodLabel ?? null;
  const [crosswalk, mue] = await Promise.all([crosswalkEntries(db, { codes: [code] }, latestCrosswalk), mueFor(db, [code], latest)]);
  const codeMue = mue.get(code) ?? [];
  const relatedCodes = [...new Set(crossRefs.flatMap((r) => [r.hcpcsCode!, r.relatedHcpcsCode!]).filter((c) => c !== code))];
  const relatedRows = relatedCodes.length
    ? await db
        .select({ code: t.hcpcsCodes.code, longDescription: t.hcpcsCodes.longDescription, terminationDate: t.hcpcsCodes.terminationDate })
        .from(t.hcpcsCodes)
        .where(inArray(t.hcpcsCodes.code, relatedCodes))
    : [];
  // Biosimilar ↔ reference products of the drugs billed with this code (FDA Purple Book links).
  const linkedIds = linkedDrugs.map((d) => d.id);
  const refIds = linkedDrugs.map((d) => d.referenceDrugId).filter((id): id is number => typeof id === "number");
  const relatedBiologics =
    linkedIds.length || refIds.length
      ? await db
          .select({
            id: t.drugs.id,
            slug: t.drugs.slug,
            displayName: t.drugs.displayName,
            genericName: t.drugs.genericName,
            biosimilarStatus: t.drugs.biosimilarStatus,
            hcpcsCodes: t.drugs.hcpcsCodes,
            referenceDrugId: t.drugs.referenceDrugId,
          })
          .from(t.drugs)
          .where(
            sql`(${linkedIds.length ? sql`${t.drugs.referenceDrugId} IN (${sql.join(linkedIds.map((i) => sql`${i}`), sql`, `)})` : sql`FALSE`})
              OR (${refIds.length ? sql`${t.drugs.id} IN (${sql.join(refIds.map((i) => sql`${i}`), sql`, `)})` : sql`FALSE`})`,
          )
          .orderBy(asc(t.drugs.displayName))
      : [];
  const codePayments = payments.get(code) ?? [];
  const latestPaymentPeriod = latest.get("cms_payment_limits")?.periodLabel ?? null;
  const { payment, upcomingPayment } = paymentNow(codePayments, latestPaymentPeriod);
  const shownPayment = payment ?? upcomingPayment;
  const paymentRelease = shownPayment ? byId.get(shownPayment.releaseId)! : null;
  const provenance: Provenance[] = [];
  const hcpcsRelease = byId.get(row.sourceReleaseId);
  if (hcpcsRelease) provenance.push(toProvenance(hcpcsRelease));
  if (paymentRelease) provenance.push(toProvenance(paymentRelease));
  const xwRelease = latest.get("cms_ndc_hcpcs");
  if (crosswalk.length && xwRelease) provenance.push(toProvenance(xwRelease));
  const mueProvenance = mueReleases(latest).filter((p) => codeMue.some((m) => m.releaseId === p.releaseId));
  provenance.push(...mueProvenance);

  return {
    code: row,
    mue: codeMue,
    mueReleases: mueReleases(latest),
    family: familyOf(code) ?? null,
    isActive: isCodeActive(row.terminationDate, today()),
    startsOn: startsOn(row.addedDate),
    history,
    /** Every quarter imported, newest first, including one that has not started. */
    payments: codePayments,
    payment,
    upcomingPayment,
    latestPaymentPeriod,
    // The quarter in effect first, then older ones, then one that has not started.
    notPayable: notPayable.map((n) => n.np).sort((a, b) => Number(started(b.period, latestPaymentPeriod)) - Number(started(a.period, latestPaymentPeriod))),
    billingUnit: billingUnit(row, shownPayment),
    crosswalk,
    latestCrosswalkPeriod: latestCrosswalk,
    crossReferences: crossRefs.map((r) => {
      const other = r.hcpcsCode === code ? r.relatedHcpcsCode! : r.hcpcsCode!;
      const info = relatedRows.find((x) => x.code === other);
      return { direction: r.hcpcsCode === code ? ("to" as const) : ("from" as const), code: other, description: info?.longDescription ?? null, terminationDate: info?.terminationDate ?? null, inFile: !!info };
    }),
    linkedDrugs: linkedDrugs
      .map((d) => ({ ...d, relationship: linkNow(d.relationship, latestCrosswalk).relationship!, isActive: d.isListed && (!d.activeUntil || d.activeUntil >= today()) }))
      .sort((a, b) => Number(b.relationship.isCurrent) - Number(a.relationship.isCurrent)),
    relatedBiologics: relatedBiologics
      .filter((d) => !linkedIds.includes(d.id))
      .map((d) => ({ ...d, relation: refIds.includes(d.id) ? ("reference" as const) : ("biosimilar" as const) })),
    purpleBookRelease: latest.get("fda_purple_book") ? toProvenance(latest.get("fda_purple_book")!) : null,
    opps: opps.get(code) ?? null,
    appleHealthDrugFees: appleHealth.rows,
    releases: {
      hcpcs: hcpcsRelease ? toProvenance(hcpcsRelease) : null,
      payment: paymentRelease ? toProvenance(paymentRelease) : null,
      crosswalk: xwRelease ? toProvenance(xwRelease) : null,
      opps: latest.get("cms_opps_addendum_b") ? toProvenance(latest.get("cms_opps_addendum_b")!) : null,
      appleHealthDrugs: appleHealth.release ? toProvenance(appleHealth.release) : null,
    },
    provenance,
  };
}

export type HcpcsDetail = NonNullable<Awaited<ReturnType<typeof getHcpcsDetail>>>;

/* ------------------------------------------------------------------ */
/* Drugs                                                               */
/* ------------------------------------------------------------------ */

export async function getDrugDetail(slug: string, dbArg?: Database) {
  const db = dbArg ?? (await getDb());
  const [drug] = await db.select().from(t.drugs).where(eq(t.drugs.slug, slug));
  if (!drug) return null;
  const { byId, latest } = await loadReleases(db);
  const stateReleases = (Object.keys(STATE_FEE_SOURCES) as StateFeeSourceKey[]).flatMap((key) => {
    if (STATE_FEE_SOURCES[key].kind !== "home_infusion") return [];
    const rel = latest.get(key);
    return rel ? [{ key, rel }] : [];
  });

  const [products, aliases, relationships, biosimilars, reference, stateFeeRows, coverageArticles] = await Promise.all([
    db
      .select({ p: t.ndcProducts, mfrSlug: t.manufacturers.slug, mfrName: t.manufacturers.name })
      .from(t.ndcProducts)
      .leftJoin(t.manufacturers, eq(t.manufacturers.id, t.ndcProducts.manufacturerId))
      .where(eq(t.ndcProducts.drugId, drug.id))
      .orderBy(asc(t.ndcProducts.productNdc)),
    db.select().from(t.drugAliases).where(eq(t.drugAliases.drugId, drug.id)),
    db.select().from(t.codeRelationships).where(eq(t.codeRelationships.drugId, drug.id)),
    db
      .select({ slug: t.drugs.slug, displayName: t.drugs.displayName, genericName: t.drugs.genericName, biosimilarStatus: t.drugs.biosimilarStatus, hcpcsCodes: t.drugs.hcpcsCodes })
      .from(t.drugs)
      .where(eq(t.drugs.referenceDrugId, drug.id))
      .orderBy(asc(t.drugs.displayName)),
    drug.referenceDrugId
      ? db
          .select({ slug: t.drugs.slug, displayName: t.drugs.displayName, genericName: t.drugs.genericName, hcpcsCodes: t.drugs.hcpcsCodes })
          .from(t.drugs)
          .where(eq(t.drugs.id, drug.referenceDrugId))
      : Promise.resolve([]),
    // State Medicaid fee schedules (small, drug-independent): what the state pays for home infusion instead of, or alongside, S-codes.
    stateReleases.length
      ? db
          .select({ row: t.stateFeeSchedule, shortDescription: t.hcpcsCodes.shortDescription })
          .from(t.stateFeeSchedule)
          .leftJoin(t.hcpcsCodes, eq(t.hcpcsCodes.code, t.stateFeeSchedule.hcpcsCode))
          .where(inArray(t.stateFeeSchedule.sourceReleaseId, stateReleases.map((s) => s.rel.id)))
          .orderBy(asc(t.stateFeeSchedule.hcpcsCode), asc(t.stateFeeSchedule.modifier))
      : Promise.resolve([]),
    coverageArticlesFor(db, drug.hcpcsCodes, latest),
  ]);

  const productIds = products.map((p) => p.p.productId);
  const packages = productIds.length
    ? await db.select().from(t.ndcPackages).where(inArray(t.ndcPackages.productId, productIds)).orderBy(asc(t.ndcPackages.ndc11))
    : [];
  const ndc11s = packages.map((k) => k.ndc11);
  const latestCrosswalk = latest.get("cms_ndc_hcpcs")?.periodLabel ?? null;
  const crosswalk = ndc11s.length ? await crosswalkEntries(db, { ndc11s }, latestCrosswalk) : [];
  const codes = drug.hcpcsCodes;
  // One query for the drug's own codes and the home infusion per diem descriptors.
  const lookupRows = await db.select().from(t.hcpcsCodes).where(inArray(t.hcpcsCodes.code, [...codes, ...PER_DIEM_CODES]));
  const codeRows = lookupRows.filter((c) => codes.includes(c.code));
  const perDiemRows = new Map(lookupRows.filter((c) => PER_DIEM_CODES.includes(c.code)).map((c) => [c.code, c]));
  // Per diem codes ride along so the page can state from the CMS file itself whether any carries a Part B limit.
  const payments = await paymentHistory(db, [...codes, ...PER_DIEM_CODES], byId);
  const perDiem = perDiemFor({
    pharmClasses: drug.pharmClasses,
    routes: drug.routes,
    clottingFactorCodes: codes.filter((c) => (payments.get(c) ?? []).some((p) => isClottingFactorFlag(p.clottingFactor))),
  });
  const productById = new Map(products.map((p) => [p.p.productId, p]));
  const [codeHistory, sameCodeDrugs] = codes.length
    ? await Promise.all([
        db.select().from(t.hcpcsCodeHistory).where(inArray(t.hcpcsCodeHistory.code, codes)).orderBy(asc(t.hcpcsCodeHistory.code), desc(t.hcpcsCodeHistory.period)),
        db
          .select({ slug: t.drugs.slug, displayName: t.drugs.displayName, genericName: t.drugs.genericName, hcpcsCodes: t.drugs.hcpcsCodes, productClass: t.drugs.productClass })
          .from(t.drugs)
          .where(and(sql`${t.drugs.hcpcsCodes} && ${sql`ARRAY[${sql.join(codes.map((c) => sql`${c}`), sql`, `)}]::text[]`}`, sql`${t.drugs.id} <> ${drug.id}`))
          .orderBy(asc(t.drugs.displayName))
          .limit(24),
      ])
    : [[], []];

  const fdaRelease = latest.get("fda_ndc");
  const provenance: Provenance[] = [];
  if (fdaRelease) provenance.push(toProvenance(fdaRelease));
  const excludedRelease = latest.get("fda_ndc_excluded");
  if (excludedRelease && products.some((p) => p.p.listingStatus === "excluded")) provenance.push(toProvenance(excludedRelease));
  const xwRelease = latest.get("cms_ndc_hcpcs");
  if (crosswalk.length && xwRelease) provenance.push(toProvenance(xwRelease));
  const payRelease = latest.get("cms_payment_limits");
  const latestPaymentPeriod = payRelease?.periodLabel ?? null;
  if ([...payments.values()].some((p) => p.length) && payRelease) provenance.push(toProvenance(payRelease));
  const hcpcsRelease = latest.get("cms_hcpcs");
  if ((codeRows.length || (perDiem.matches.length && perDiemRows.size)) && hcpcsRelease) provenance.push(toProvenance(hcpcsRelease));
  const pbRelease = latest.get("fda_purple_book");
  if ((drug.biosimilarStatus || biosimilars.length) && pbRelease) provenance.push(toProvenance(pbRelease));
  if (perDiem.matches.length) for (const s of stateReleases) provenance.push(toProvenance(s.rel));

  return {
    drug,
    isActive: drug.isListed && (!drug.activeUntil || drug.activeUntil >= today()),
    reference: reference[0] ?? null,
    biosimilars,
    aliases,
    products: products.map((p) => ({ ...p.p, manufacturerSlug: p.mfrSlug, manufacturerName: p.mfrName })),
    packages: packages.map((k) => {
      const prod = productById.get(k.productId)?.p;
      return {
        ...k,
        ndcFormatted: formatNdc11(k.ndc11),
        productNdc: prod?.productNdc ?? null,
        strength: prod?.strengths.join("; ") ?? null,
        dosageForm: prod?.dosageForm ?? null,
        routes: prod?.routes ?? [],
        labelerName: prod?.labelerName ?? null,
        isActive: k.listingStatus === "listed" && (!k.marketingEnd || k.marketingEnd >= today()),
        crosswalk: crosswalk.filter((x) => x.ndc11 === k.ndc11),
      };
    }),
    codes: codeRows
      .map((c) => {
        const rel = relationships.find((r) => r.kind === "DRUG_HCPCS" && r.hcpcsCode === c.code);
        const pay = payments.get(c.code) ?? [];
        const now = paymentNow(pay, latestPaymentPeriod);
        return {
          ...c,
          family: familyOf(c.code) ?? null,
          isActive: isCodeActive(c.terminationDate, today()),
          startsOn: startsOn(c.addedDate),
          ...linkNow(rel, latestCrosswalk),
          payments: pay,
          ...now,
          billingUnit: billingUnit(c, now.payment ?? now.upcomingPayment),
        };
      })
      .sort((a, b) => Number(b.relationship?.isCurrent ?? false) - Number(a.relationship?.isCurrent ?? false) || Number(b.isUpcoming) - Number(a.isUpcoming) || a.code.localeCompare(b.code)),
    perDiem: {
      ...perDiem,
      matches: perDiem.matches.map((m) => ({
        ...m,
        codes: m.codes.map((c) => {
          const row = perDiemRows.get(c.code);
          return {
            ...c,
            description: row ? perDiemDescriptor(row.longDescription) : null,
            isActive: row ? isCodeActive(row.terminationDate, today()) : null,
            coverageCode: row?.coverageCode ?? null,
            pricingIndicators: row?.pricingIndicators ?? [],
            payment: paymentNow(payments.get(c.code) ?? [], latestPaymentPeriod).payment,
          };
        }),
      })),
    },
    coverageArticles,
    stateFeeSchedules: stateReleases.map(({ key, rel }) => ({
      ...STATE_FEE_SOURCES[key],
      effectiveDate: rel.effectiveStart ?? rel.periodLabel,
      release: toProvenance(rel),
      rows: stateFeeRows
        .filter((r) => r.row.sourceReleaseId === rel.id)
        .map(({ row, shortDescription }) => ({
          hcpcsCode: row.hcpcsCode,
          modifier: row.modifier,
          shortDescription,
          statusIndicator: row.statusIndicator,
          fees: row.fees,
          priorAuth: row.priorAuth,
          comments: row.comments,
        })),
    })),
    codeHistory,
    sameCodeDrugs,
    /** Pharmacist-reviewed indications, ICD-10-CM codes, and typical dose for this drug's codes (empty until reviewed). */
    clinical: clinicalFor(codes),
    nocRelationship: relationships.find((r) => r.kind === "DRUG_NOC") ?? null,
    biosimilarRelationship: relationships.find((r) => r.kind === "BIOSIMILAR_REFERENCE") ?? null,
    latestCrosswalkPeriod: latestCrosswalk,
    latestPaymentPeriod,
    releases: {
      fda: fdaRelease ? toProvenance(fdaRelease) : null,
      fdaExcluded: excludedRelease ? toProvenance(excludedRelease) : null,
      crosswalk: xwRelease ? toProvenance(xwRelease) : null,
      payment: payRelease ? toProvenance(payRelease) : null,
      hcpcs: hcpcsRelease ? toProvenance(hcpcsRelease) : null,
      purpleBook: pbRelease ? toProvenance(pbRelease) : null,
    },
    provenance,
  };
}

export type DrugDetail = NonNullable<Awaited<ReturnType<typeof getDrugDetail>>>;

/* ------------------------------------------------------------------ */
/* NDC                                                                 */
/* ------------------------------------------------------------------ */

export async function getNdcDetail(ndc11: string, dbArg?: Database) {
  const db = dbArg ?? (await getDb());
  const { byId, latest } = await loadReleases(db);
  const fda = await db
    .select({ k: t.ndcPackages, p: t.ndcProducts, drugSlug: t.drugs.slug, drugName: t.drugs.displayName, mfrSlug: t.manufacturers.slug, mfrName: t.manufacturers.name })
    .from(t.ndcPackages)
    .innerJoin(t.ndcProducts, eq(t.ndcProducts.productId, t.ndcPackages.productId))
    .leftJoin(t.drugs, eq(t.drugs.id, t.ndcProducts.drugId))
    .leftJoin(t.manufacturers, eq(t.manufacturers.id, t.ndcProducts.manufacturerId))
    .where(eq(t.ndcPackages.ndc11, ndc11));
  const latestCrosswalk = latest.get("cms_ndc_hcpcs")?.periodLabel ?? null;
  const crosswalk = await crosswalkEntries(db, { ndc11s: [ndc11] }, latestCrosswalk);
  if (!fda.length && !crosswalk.length) return null;
  const codes = [...new Set(crosswalk.map((x) => x.hcpcsCode).filter((c): c is string => !!c))];
  const codeRows = codes.length ? await db.select().from(t.hcpcsCodes).where(inArray(t.hcpcsCodes.code, codes)) : [];
  const payments = await paymentHistory(db, codes, byId);
  const medicaid = (await medicaidFor(db, [ndc11])).get(ndc11) ?? null;
  const mdrpRelease = latest.get("cms_mdrp_products");

  const provenance: Provenance[] = [];
  if (medicaid && byId.get(medicaid.releaseId)) provenance.push(toProvenance(byId.get(medicaid.releaseId)!));
  const listing = fda.map((f) => f.k.sourceReleaseId);
  for (const id of new Set(listing)) if (byId.get(id)) provenance.push(toProvenance(byId.get(id)!));
  const xwRelease = latest.get("cms_ndc_hcpcs");
  if (crosswalk.length && xwRelease) provenance.push(toProvenance(xwRelease));
  const payRelease = latest.get("cms_payment_limits");
  if (codes.some((c) => payments.get(c)?.length) && payRelease) provenance.push(toProvenance(payRelease));

  return {
    ndc11,
    formatted: formatNdc11(ndc11),
    fda: fda.map((f) => ({
      package: f.k,
      product: f.p,
      drugSlug: f.drugSlug,
      drugName: f.drugName,
      manufacturerSlug: f.mfrSlug,
      manufacturerName: f.mfrName,
      isActive: f.k.listingStatus === "listed" && (!f.k.marketingEnd || f.k.marketingEnd >= today()),
    })),
    crosswalk,
    codes: codeRows.map((c) => {
      const pay = payments.get(c.code) ?? [];
      const now = paymentNow(pay, payRelease?.periodLabel ?? null);
      const xw = crosswalk.find((x) => x.hcpcsCode === c.code && x.isCurrent) ?? crosswalk.find((x) => x.hcpcsCode === c.code);
      return { ...c, family: familyOf(c.code) ?? null, isActive: isCodeActive(c.terminationDate, today()), payments: pay, ...now, billingUnit: billingUnit(c, now.payment ?? now.upcomingPayment), crosswalk: xw ?? null };
    }),
    latestCrosswalkPeriod: latestCrosswalk,
    latestPaymentPeriod: payRelease?.periodLabel ?? null,
    medicaid,
    medicaidPeriod: mdrpRelease?.periodLabel ?? null,
    releases: {
      medicaid: mdrpRelease ? toProvenance(mdrpRelease) : null,
      fda: latest.get("fda_ndc") ? toProvenance(latest.get("fda_ndc")!) : null,
      fdaExcluded: latest.get("fda_ndc_excluded") ? toProvenance(latest.get("fda_ndc_excluded")!) : null,
      crosswalk: xwRelease ? toProvenance(xwRelease) : null,
      payment: payRelease ? toProvenance(payRelease) : null,
    },
    provenance,
  };
}

export type NdcDetail = NonNullable<Awaited<ReturnType<typeof getNdcDetail>>>;

/* ------------------------------------------------------------------ */
/* Manufacturers                                                       */
/* ------------------------------------------------------------------ */

export async function getManufacturerDetail(idOrSlug: string, dbArg?: Database) {
  const db = dbArg ?? (await getDb());
  const isNumeric = /^\d+$/.test(idOrSlug);
  const [m] = await db
    .select()
    .from(t.manufacturers)
    .where(isNumeric ? eq(t.manufacturers.id, Number(idOrSlug)) : eq(t.manufacturers.slug, idOrSlug));
  if (!m) return null;
  const drugs = await db
    .select({
      slug: t.drugs.slug,
      displayName: t.drugs.displayName,
      genericName: t.drugs.genericName,
      productClass: t.drugs.productClass,
      biosimilarStatus: t.drugs.biosimilarStatus,
      hcpcsCodes: t.drugs.hcpcsCodes,
      hasPayment: t.drugs.hasPayment,
      isListed: t.drugs.isListed,
      activeUntil: t.drugs.activeUntil,
      dosageForms: t.drugs.dosageForms,
      routes: t.drugs.routes,
    })
    .from(t.drugs)
    .where(sql`${m.id} = ANY(${t.drugs.manufacturerIds})`)
    .orderBy(asc(t.drugs.displayName));
  const { latest, upcoming } = await loadReleases(db);
  const fdaRelease = latest.get("fda_ndc");
  // A manufacturer's code list is stored at import time from the newest crosswalk, started or not.
  const xwRelease = upcoming.get("cms_ndc_hcpcs") ?? latest.get("cms_ndc_hcpcs");
  return {
    manufacturer: m,
    drugs: drugs.map((d) => ({ ...d, isActive: d.isListed && (!d.activeUntil || d.activeUntil >= today()) })),
    provenance: [fdaRelease, m.hcpcsCodes.length ? xwRelease : undefined].filter((r): r is ReleaseRow => !!r).map((r) => toProvenance(r)),
  };
}

export type ManufacturerDetail = NonNullable<Awaited<ReturnType<typeof getManufacturerDetail>>>;

/* ------------------------------------------------------------------ */
/* Sources, home page, browse                                          */
/* ------------------------------------------------------------------ */

export async function getSourcesOverview(dbArg?: Database) {
  const db = dbArg ?? (await getDb());
  const releases = await db.select().from(t.sourceReleases).orderBy(asc(t.sourceReleases.sourceKey), desc(t.sourceReleases.periodLabel), desc(t.sourceReleases.id));
  return {
    releases: releases.filter((r) => !RETIRED_SOURCE_KEYS.has(r.sourceKey)).map((r) => ({
      ...toProvenance(r),
      fileName: r.fileName,
      byteSize: r.byteSize,
      recordCount: r.recordCount,
      releaseStatus: r.status,
      error: r.error,
      report: r.report as Record<string, unknown> | null,
    })),
  };
}

export async function getHomeData(dbArg?: Database) {
  const db = dbArg ?? (await getDb());
  const { latest } = await loadReleases(db);
  const hcpcsPeriod = latest.get("cms_hcpcs")?.periodLabel ?? null;
  const paymentPeriod = latest.get("cms_payment_limits")?.periodLabel ?? null;
  const [counts] = rowsOf<{ codes: number; drug_codes: number; drugs: number; packages: number; paid: number }>(
    await db.execute(sql`SELECT
      (SELECT count(*)::int FROM hcpcs_codes) AS codes,
      (SELECT count(*)::int FROM hcpcs_codes WHERE is_drug) AS drug_codes,
      (SELECT count(*)::int FROM drugs) AS drugs,
      (SELECT count(*)::int FROM ndc_packages) AS packages,
      (SELECT count(DISTINCT hcpcs_code)::int FROM payment_limits WHERE period = ${paymentPeriod ?? ""}) AS paid`),
  );
  const newCodes = hcpcsPeriod
    ? await db
        .select({ code: t.hcpcsCodes.code, longDescription: t.hcpcsCodes.longDescription, addedDate: t.hcpcsCodes.addedDate })
        .from(t.hcpcsCodeHistory)
        .innerJoin(t.hcpcsCodes, eq(t.hcpcsCodes.code, t.hcpcsCodeHistory.code))
        .where(and(eq(t.hcpcsCodeHistory.period, hcpcsPeriod), eq(t.hcpcsCodeHistory.changeType, "added"), eq(t.hcpcsCodes.isDrug, true)))
        .orderBy(asc(t.hcpcsCodes.code))
        .limit(12)
    : [];
  return {
    hcpcsPeriod,
    paymentPeriod,
    counts: counts ?? { codes: 0, drug_codes: 0, drugs: 0, packages: 0, paid: 0 },
    newCodes,
    sources: [...latest.values()].map((r) => toProvenance(r)).sort((a, b) => a.sourceKey.localeCompare(b.sourceKey)),
  };
}

export async function getFamilyListing(letter: string, opts: { page: number; pageSize: number; status: "active" | "inactive" | "all"; drugOnly: boolean }, dbArg?: Database) {
  const db = dbArg ?? (await getDb());
  const family = CODE_FAMILIES[letter.toUpperCase()];
  if (!family) return null;
  const conds = [eq(t.hcpcsCodes.family, family.letter)];
  if (opts.status === "active") conds.push(sql`(${t.hcpcsCodes.terminationDate} IS NULL OR ${t.hcpcsCodes.terminationDate} >= CURRENT_DATE)`);
  if (opts.status === "inactive") conds.push(sql`(${t.hcpcsCodes.terminationDate} < CURRENT_DATE)`);
  if (opts.drugOnly) conds.push(eq(t.hcpcsCodes.isDrug, true));
  const where = and(...conds);
  const [{ n }] = rowsOf<{ n: number }>(await db.execute(sql`SELECT count(*)::int AS n FROM hcpcs_codes WHERE ${where}`));
  const rows = await db
    .select({
      code: t.hcpcsCodes.code,
      shortDescription: t.hcpcsCodes.shortDescription,
      longDescription: t.hcpcsCodes.longDescription,
      terminationDate: t.hcpcsCodes.terminationDate,
      addedDate: t.hcpcsCodes.addedDate,
      isNoc: t.hcpcsCodes.isNoc,
      isDrug: t.hcpcsCodes.isDrug,
    })
    .from(t.hcpcsCodes)
    .where(where)
    .orderBy(asc(t.hcpcsCodes.code))
    .limit(opts.pageSize)
    .offset((opts.page - 1) * opts.pageSize);
  const { byId, latest } = await loadReleases(db);
  const pay = await paymentHistory(db, rows.map((r) => r.code), byId);
  const paymentPeriod = latest.get("cms_payment_limits")?.periodLabel ?? null;
  return {
    family,
    total: n,
    rows: rows.map((r) => {
      const p = pay.get(r.code)?.find((x) => x.period === paymentPeriod) ?? null;
      return { ...r, isActive: isCodeActive(r.terminationDate, today()), paymentLimit: p?.paymentLimit ?? null, dosage: p?.dosageDescriptor ?? null };
    }),
    paymentPeriod,
    provenance: [latest.get("cms_hcpcs"), latest.get("cms_payment_limits")].filter((r): r is ReleaseRow => !!r).map((r) => toProvenance(r)),
  };
}

export async function getFamilyCounts(dbArg?: Database) {
  const db = dbArg ?? (await getDb());
  return rowsOf<{ family: string; total: number; active: number; drug: number }>(
    await db.execute(sql`SELECT family, count(*)::int AS total,
      count(*) FILTER (WHERE termination_date IS NULL OR termination_date >= CURRENT_DATE)::int AS active,
      count(*) FILTER (WHERE is_drug)::int AS drug
      FROM hcpcs_codes GROUP BY family ORDER BY family`),
  );
}

/** For the sitemap: indexable detail pages. */
export async function getSitemapEntries(dbArg?: Database) {
  const db = dbArg ?? (await getDb());
  const codes = await db.select({ code: t.hcpcsCodes.code }).from(t.hcpcsCodes).where(eq(t.hcpcsCodes.isDrug, true));
  // Only pages that carry CMS coding data are indexable (others are marked noindex).
  const drugs = await db.select({ slug: t.drugs.slug }).from(t.drugs).where(sql`cardinality(${t.drugs.hcpcsCodes}) > 0`);
  const mfrs = await db.select({ slug: t.manufacturers.slug }).from(t.manufacturers).where(sql`cardinality(${t.manufacturers.hcpcsCodes}) > 0`);
  return { codes: codes.map((c) => c.code), drugs: drugs.map((d) => d.slug), manufacturers: mfrs.map((m) => m.slug) };
}

export async function getHealth(dbArg?: Database) {
  const db = dbArg ?? (await getDb());
  const started = performance.now();
  const [row] = rowsOf<{ now: string; codes: number; drugs: number; releases: number }>(
    await db.execute(sql`SELECT now()::text AS now, (SELECT count(*)::int FROM hcpcs_codes) AS codes, (SELECT count(*)::int FROM drugs) AS drugs, (SELECT count(*)::int FROM source_releases WHERE status = 'succeeded') AS releases`),
  );
  const { latest, upcoming } = await loadReleases(db);
  const summary = (releases: Map<string, ReleaseRow>) => Object.fromEntries([...releases].map(([k, r]) => [k, { period: r.periodLabel, importedAt: r.importedAt, releaseId: r.id }]));
  return {
    dbLatencyMs: Math.round(performance.now() - started),
    counts: { hcpcsCodes: row.codes, drugs: row.drugs, releases: row.releases },
    latest: summary(latest),
    /** Imported files that have not taken effect yet. */
    upcoming: summary(upcoming),
  };
}
