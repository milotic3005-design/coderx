/**
 * Reads the plain-text copy of the WA Infusion Coverage Alert email (the alert's own report.txt, as Gmail returns
 * it) into the PayerChangesFile shape. The alert renders every change on one line:
 *
 *   - Jan 1, 2027 (21 days away) | Payer (plans) | drug | old -> new | Current patients: … | PA: … | STATUS | links
 *
 * The director summary and revenue watch are skipped on purpose. A line that does not fit is reported, never guessed.
 */
import { CHANGE_STATUSES, SOURCE_STATUSES, type ChangeStatus, type PayerChange, type PayerChangesFile, type PayerLink, type SourceRow, type SourceStatus } from "./types";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n: number) => String(n).padStart(2, "0");

/** "Jan 1, 2027" or "December 11, 2026" → "2027-01-01"; null otherwise. */
function isoDate(s: string): string | null {
  const m = /^([A-Za-z]{3,9}) (\d{1,2}), (\d{4})$/.exec(s.trim());
  const month = m ? MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1 : 0;
  return m && month ? `${m[3]}-${pad(month)}-${pad(Number(m[2]))}` : null;
}

const GOOGLE_REDIRECT = /^https?:\/\/www\.google\.com\/url\?/;

/** Gmail shows links as google.com/url?q=<real address>; this returns the real address. */
export function unwrapLink(url: string): string {
  if (!GOOGLE_REDIRECT.test(url)) return url;
  try {
    return new URL(url).searchParams.get("q") || url;
  } catch {
    return url;
  }
}

/** Unwraps every Gmail redirect inside a piece of text. */
const unwrapIn = (s: string) => s.replace(/https?:\/\/www\.google\.com\/url\?q=[^\s)]+/g, unwrapLink);

const ORGS: [RegExp, string][] = [
  [/premera\.com$/, "Premera"],
  [/lifewisewa\.com$/, "LifeWise"],
  [/uhcprovider\.com$/, "UHC"],
  [/aetna\.com$/, "Aetna"],
  [/chpw\.org$/, "CHPW"],
  [/ambetterhealth\.com$/, "Ambetter"],
  [/cigna\.com$/, "Cigna"],
  [/coordinatedcarehealth\.com$/, "Coordinated Care"],
  [/humana\.com$/, "Humana"],
  [/cms\.gov$/, "CMS"],
  [/molinahealthcare\.com$/, "Molina"],
  [/regence\.com$|myprime\.com$/, "Regence"],
  [/asuris\.com$/, "Asuris"],
  [/noridianmedicare\.com$/, "Noridian"],
  [/kaiserpermanente\.org$/, "Kaiser"],
  [/hca\.wa\.gov$/, "HCA"],
];
const LABEL_MAX = 48;

/** A short readable name for a link: who publishes it and the document's own name, e.g. "Premera · 5.01.514 (2027-01-01)". */
export function linkLabel(url: string): string {
  let host = "";
  let base = "";
  try {
    const u = new URL(url);
    host = u.hostname.replace(/^www\./, "");
    const segments = u.pathname.split("/").filter(Boolean);
    base = decodeURIComponent(segments.at(-1) ?? "");
  } catch {
    return "Source";
  }
  const org = ORGS.find(([re]) => re.test(host))?.[1] ?? host;
  base = base
    .replace(/\.(pdf|html?|aspx?)$/i, "")
    .replace(/_(\d{4}-\d{2}-\d{2})$/, " ($1)")
    .replace(/[_+]/g, " ")
    .replace(/(?<=[A-Za-z])-|-(?=[A-Za-z])/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!base) return org;
  base = base[0].toUpperCase() + base.slice(1);
  const label = `${org} · ${base}`;
  return label.length <= LABEL_MAX ? label : `${label.slice(0, LABEL_MAX - 1).trimEnd()}…`;
}

/** "Payer (plans)" → payer and plans; the last balanced parenthesised group is the plans, earlier ones stay in the payer. */
function splitPayer(s: string): { payer: string; plans: string } {
  const t = s.trim();
  if (!t.endsWith(")")) return { payer: t, plans: "" };
  let depth = 0;
  for (let i = t.length - 1; i >= 0; i--) {
    if (t[i] === ")") depth++;
    else if (t[i] === "(" && --depth === 0) {
      const payer = t.slice(0, i).trim();
      return payer ? { payer, plans: t.slice(i + 1, -1).trim() } : { payer: t, plans: "" };
    }
  }
  return { payer: t, plans: "" };
}

const CODE = /\b[A-Z]\d{4}\b/g;

function parseChange(line: string): PayerChange | null {
  const parts = line.replace(/^- /, "").split(" | ");
  const i4 = parts.findIndex((p) => p.startsWith("Current patients: "));
  if (parts.length < 8 || i4 < 4 || !parts[i4 + 1]?.startsWith("PA: ") || i4 + 1 > parts.length - 3) return null;
  const effective = isoDate(/^(.+?) \(/.exec(parts[0])?.[1] ?? "");
  const oldNew = parts[i4 - 1];
  const arrow = oldNew.indexOf(" -> ");
  const status = parts.at(-2) as ChangeStatus;
  if (!effective || arrow < 0 || !CHANGE_STATUSES.includes(status)) return null;
  const { payer, plans } = splitPayer(parts[1]);
  const drug = parts.slice(2, i4 - 1).join(" | ");
  const old = oldNew.slice(0, arrow).trim();
  const next = oldNew.slice(arrow + 4).trim();
  const action = parts.slice(i4 + 1, -2).join(" | ").slice(4).trim();
  const linkField = parts.at(-1)!.trim();
  const links: PayerLink[] = linkField === "no link" ? [] : linkField.split(/\s+/).map(unwrapLink).filter((u) => /^https?:\/\/[^/\s]+/.test(u)).map((url) => ({ label: linkLabel(url), url }));
  const codes = [...new Set([plans, drug, old, next, action].join(" ").match(CODE) ?? [])];
  return { effective, payer, plans, drug, codes, old, new: next, currentPatients: parts[i4].slice("Current patients: ".length).trim(), action, status, links };
}

function parseSource(line: string): SourceRow | null {
  const m = /^- (.+): (NOT CHECKED|CHECKED|PARTLY) \(([^)]*)\)\s*(.*)$/.exec(line);
  if (!m || !SOURCE_STATUSES.includes(m[2] as SourceStatus)) return null;
  return { payer: m[1].trim(), status: m[2] as SourceStatus, newest: m[3].trim() === "-" ? "" : m[3].trim(), note: unwrapIn(m[4].trim()) };
}

type Section = "summary" | "changes" | "revenue" | "flags" | "sources" | null;
const HEADINGS: [RegExp, Section][] = [
  [/^DIRECTOR SUMMARY$/, "summary"],
  [/^ACT NOW\b/, "changes"],
  [/^COMING LATER$/, "changes"],
  [/^REVENUE WATCH\b/, "revenue"],
  [/^WEBSITE MISMATCHES$/, "flags"],
  [/^SOURCE LOG$/, "sources"],
];

/**
 * Parses the alert. Throws when the text is not an alert at all; returns warnings for lines it could not read, so the
 * caller can refuse to publish a partial edition.
 */
export function parseAlert(text: string): { file: PayerChangesFile; warnings: string[] } {
  const lines = text.replace(/\r/g, "").split("\n").map((l) => l.trimEnd());
  const subject = lines.find((l) => l.trim())?.trim() ?? "";
  const m = /^WA Infusion Coverage Alert - ([A-Za-z]+ \d{1,2}, \d{4})\b/.exec(subject);
  const edition = m ? isoDate(m[1]) : null;
  if (!edition) throw new Error(`Not a WA Infusion Coverage Alert: the first line should read "WA Infusion Coverage Alert - <Month D, YYYY> - …", not "${subject.slice(0, 80)}".`);

  const file: PayerChangesFile = { edition, alertSubject: subject, coverage: "", changes: [], flags: [], sources: [] };
  const warnings: string[] = [];
  let section: Section = null;
  for (const line of lines) {
    if (line.startsWith("Coverage: ")) {
      file.coverage = line.slice("Coverage: ".length).trim();
      continue;
    }
    const heading = HEADINGS.find(([re]) => re.test(line));
    if (heading) {
      section = heading[1];
      continue;
    }
    if (!line.startsWith("- ") || /^- None found$/.test(line)) continue;
    if (section === "changes") {
      const change = parseChange(line);
      if (change) file.changes.push(change);
      else warnings.push(`Skipped a change line it could not read: ${line.slice(0, 160)}`);
    } else if (section === "flags") {
      file.flags.push(unwrapIn(line.slice(2).trim()));
    } else if (section === "sources") {
      const source = parseSource(line);
      if (source) file.sources.push(source);
      else warnings.push(`Skipped a source log line it could not read: ${line.slice(0, 160)}`);
    }
  }
  return { file, warnings };
}

const reviewKey = (c: PayerChange) => `${c.payer}|${c.effective}|${c.drug}`.toLowerCase();

/**
 * Copies follow-up notes from the previous edition onto the same rows (same payer, drug and date) in the new one, unless
 * the new row already has a note. Returns how many were carried and which notes no longer have a row.
 */
export function carryReviews(next: PayerChangesFile, prev: PayerChangesFile | null): { carried: number; dropped: string[] } {
  if (!prev) return { carried: 0, dropped: [] };
  const byKey = new Map(next.changes.map((c) => [reviewKey(c), c]));
  let carried = 0;
  const dropped: string[] = [];
  for (const old of prev.changes) {
    if (!old.review) continue;
    const match = byKey.get(reviewKey(old));
    if (!match) dropped.push(`${old.payer} · ${old.drug} (${old.effective})`);
    else if (!match.review) {
      match.review = old.review;
      carried++;
    }
  }
  return { carried, dropped };
}
