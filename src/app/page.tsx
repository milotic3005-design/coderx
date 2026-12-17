import { ArrowRight, BookOpenCheck, Calculator, FileSearch, GitCompareArrows, History, Layers, Link2, ScanLine, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { headers } from "next/headers";
import { AeroMotion } from "@/components/aero-motion";
import { DataStatusBadge, FamilyBadge } from "@/components/badges";
import { RecentlyViewed } from "@/components/client-bits";
import { Disclaimer } from "@/components/layout-bits";
import { SearchCombobox } from "@/components/search-combobox";
import { ToolsBento } from "@/components/tools-bento";
import { cachedHomeData } from "@/lib/data/cached";
import { formatDate, formatDateTime, formatPeriod } from "@/lib/format";
import { SITE } from "@/lib/site";

// Trimmed from 8 to 5 high-signal examples so the KPI row sits above the fold.
const EXAMPLES = [
  { q: "Keytruda", note: "brand" },
  { q: "rituximab", note: "biosimilars" },
  { q: "J9312", note: "HCPCS" },
  { q: "0006-3026-02", note: "NDC" },
  { q: "IVIG", note: "abbreviation" },
];

const STEPS = [
  { icon: FileSearch, title: "Search anything", body: "Brand or generic name, any HCPCS code, an NDC in any format, or a manufacturer. Suggestions explain why they matched." },
  { icon: ScanLine, title: "Read the coding", body: "See the descriptor, billing unit, code family, effective dates, NDC packages with billable units, and Medicare payment limits." },
  { icon: ShieldCheck, title: "Verify the source", body: "Every section names the CMS or FDA file, effective period, publish date, and links straight to the original." },
];

const FEATURES = [
  { icon: Link2, title: "Official NDC ↔ HCPCS links only", body: "Package-to-code relationships come from CMS crosswalk rows — never inferred from similar names." },
  { icon: History, title: "Quarterly history since 2021", body: "Part B payment limits, CMS revisions to posted quarters, and HCPCS changes and terminations." },
  { icon: GitCompareArrows, title: "Biosimilars and references", body: "Biosimilar and interchangeable products linked to their reference biologic via FDA Purple Book." },
  { icon: Calculator, title: "Tools that show their work", body: "Unit calculator with CMS MUE check, JW/JZ claim lines, vial optimizer, audit, margin, and change reports." },
  { icon: Layers, title: "Every code family", body: "J, Q, C, A, P, and S codes with billing context — including non-Medicare S-codes and NOC codes." },
  { icon: BookOpenCheck, title: "Honest about gaps", body: "When no authoritative public data exists for a field, CodeRx says so instead of guessing." },
];

export default async function HomePage() {
  const data = await cachedHomeData();
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE.name,
    url: SITE.url,
    description: SITE.description,
    potentialAction: { "@type": "SearchAction", target: `${SITE.url}/search?q={search_term_string}`, "query-input": "required name=search_term_string" },
  };

  const stats = [
    { label: "HCPCS Level II codes", value: data.counts.codes, note: `${data.counts.drug_codes.toLocaleString()} drug-related` },
    { label: "Drugs indexed", value: data.counts.drugs, note: "FDA NDC Directory" },
    { label: "NDC packages", value: data.counts.packages, note: "listed & CMS-crosswalked" },
    { label: "Part B payment limits", value: data.counts.paid, note: data.paymentPeriod ? `effective ${formatPeriod(data.paymentPeriod)}` : "" },
  ];

  return (
    <AeroMotion>
      <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />

      {/* Centered, airy Apple-style hero pulled tighter above the fold */}
      <section aria-labelledby="hero-title" className="ledger relative -mx-4 px-4 pt-12 pb-10 sm:-mx-6 sm:px-6 sm:pt-16 sm:pb-12 lg:-mx-8 lg:px-8">
        <div className="mx-auto max-w-3xl text-center">
          <p data-aero-hero className="inline-flex items-center gap-2 rounded-full border hairline bg-surface/85 px-3.5 py-1 text-xs font-semibold text-brand shadow-xs backdrop-blur">
            <span className="code-chip rounded-full bg-brand-tint px-2 py-0.5">{data.paymentPeriod ? formatPeriod(data.paymentPeriod) : "CMS & FDA"}</span>
            Public CMS &amp; FDA data, traced to the source
          </p>

          <h1 id="hero-title" data-aero-hero className="mt-5 font-display text-[2.45rem] leading-[1.06] font-bold tracking-tight text-ink sm:text-5xl lg:text-[3.75rem]">
            Find the code. Count the units.{" "}
            <span className="text-brand">Trace every number.</span>
          </h1>

          <p data-aero-hero className="mx-auto mt-4 max-w-2xl text-base text-ink-muted sm:text-lg">
            {SITE.tagline} HCPCS codes, NDC billing units, CMS crosswalks, and Medicare Part B payment limits for clinician-administered drugs.
          </p>

          <div data-aero-hero className="relative z-20 mx-auto mt-7 max-w-2xl text-left">
            <SearchCombobox size="hero" globalShortcut />
          </div>

          <ul data-aero-hero className="mt-5 flex flex-wrap items-center justify-center gap-2">
            {EXAMPLES.map((e) => (
              <li key={e.q}>
                <Link
                  href={`/search?q=${encodeURIComponent(e.q)}`}
                  className="aero-link group inline-flex min-h-9 items-center gap-1.5 rounded-full border hairline bg-surface/90 px-3.5 text-sm shadow-xs hover:border-brand/50"
                >
                  <span className="code-chip font-semibold text-ink group-hover:text-brand">{e.q}</span>
                  <span className="text-xs text-ink-faint">{e.note}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>

        {/* Rounded Bento KPI strip sitting directly above the fold */}
        <dl data-aero-group className="mx-auto mt-10 grid max-w-6xl grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
          {stats.map((s) => (
            <div key={s.label} data-aero-card className="aero-card px-5 py-4 sm:px-6 sm:py-5">
              <dt className="text-[0.72rem] font-semibold tracking-wide text-ink-faint uppercase">{s.label}</dt>
              <dd className="mt-1.5 font-display text-2xl font-bold text-ink num sm:text-3xl">{s.value.toLocaleString()}</dd>
              <dd className="mt-0.5 text-xs text-ink-muted">{s.note}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="mx-auto mt-6 max-w-7xl">
        <RecentlyViewed />
      </div>

      <section aria-labelledby="tools-title" className="mx-auto mt-12 max-w-7xl">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 id="tools-title" className="font-display text-3xl font-bold tracking-tight text-ink">
              Tools for the infusion workflow
            </h2>
            <p className="mt-2 max-w-2xl text-ink-muted">From the chair to the chargemaster: units and claim lines, then audits, margins, biosimilars, and quarterly changes.</p>
          </div>
          <Link
            href="/tools"
            className="btn-magnetic bg-brand px-5 py-2.5 text-sm font-semibold text-white dark:text-paper-sunken shadow-xs"
          >
            <span className="btn-slide bg-brand-strong" aria-hidden="true" />
            <span className="btn-label">
              All tools <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </span>
          </Link>
        </div>
        <div className="mt-6">
          <ToolsBento headingLevel={3} />
        </div>
      </section>

      <section aria-labelledby="steps-title" className="mx-auto mt-16 max-w-7xl">
        <h2 id="steps-title" className="font-display text-3xl font-bold tracking-tight text-ink">How CodeRx works</h2>
        <ol data-aero-group className="mt-6 grid gap-4 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} data-aero-card className="aero-card relative p-7">
              <span aria-hidden="true" className="code-chip absolute top-6 right-6 rounded-full bg-paper-sunken px-2.5 py-0.5 text-xs font-medium text-ink-faint">
                0{i + 1}
              </span>
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-tint text-brand">
                <s.icon aria-hidden="true" className="h-5 w-5" />
              </span>
              <h3 className="mt-5 font-display text-lg font-semibold text-ink">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-muted">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <div className="mx-auto mt-16 grid max-w-7xl gap-6 lg:grid-cols-[1.2fr_1fr]">
        <section aria-labelledby="features-title" className="aero-card p-7 sm:p-8">
          <h2 id="features-title" className="font-display text-2xl font-bold tracking-tight text-ink sm:text-3xl">Built for people who submit the claim</h2>
          <p className="mt-2 max-w-2xl text-sm text-ink-muted sm:text-base">Pharmacists, infusion centers, coders, revenue-cycle and prior-authorization teams — anyone who needs the code, the unit, and the evidence.</p>
          <ul className="mt-7 grid gap-x-8 gap-y-6 sm:grid-cols-2">
            {FEATURES.map((f) => (
              <li key={f.title} className="flex gap-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-brand-tint/80 text-brand">
                  <f.icon aria-hidden="true" className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-ink">{f.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-ink-muted">{f.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="new-title" className="aero-card p-7 sm:p-8">
          <h2 id="new-title" className="font-display text-2xl font-bold tracking-tight text-ink">
            New drug codes {data.hcpcsPeriod ? <span className="text-brand">{formatPeriod(data.hcpcsPeriod)}</span> : null}
          </h2>
          <p className="mt-1 text-sm text-ink-muted">Drug-related codes added in the latest CMS HCPCS quarterly file.</p>
          {data.newCodes.length ? (
            <ul className="mt-5 divide-y divide-rule">
              {data.newCodes.map((c) => (
                <li key={c.code}>
                  <Link href={`/hcpcs/${c.code}`} className="aero-link group flex min-h-12 items-start gap-3 py-3">
                    <span className="code-chip w-14 shrink-0 font-semibold text-brand group-hover:underline">{c.code}</span>
                    <span className="min-w-0 text-sm text-ink">
                      {c.longDescription}
                      <span className="block text-xs text-ink-faint">Added {formatDate(c.addedDate)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-5 text-sm text-ink-muted">No drug codes were added in the latest quarter, or the HCPCS file has not been imported yet.</p>
          )}
          <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2">
            <Link href="/tools/changes" className="aero-link inline-flex min-h-9 items-center gap-1 text-sm font-semibold text-brand hover:underline">
              Everything that changed <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
            <Link href="/codes/j" className="aero-link inline-flex min-h-9 items-center gap-1 text-sm font-semibold text-brand hover:underline">
              Browse all J-codes <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
          </div>
        </section>
      </div>

      <section aria-labelledby="sources-title" className="mx-auto mt-16 max-w-7xl">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="sources-title" className="font-display text-3xl font-bold tracking-tight text-ink">Where the data comes from</h2>
            <p className="mt-2 max-w-2xl text-ink-muted">Government publications only, imported on a schedule that matches each publisher. No AWP, WAC, or commercial payer rates.</p>
          </div>
          <Link href="/sources" className="aero-link inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-brand hover:underline">
            Every release and checksum <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </Link>
        </div>
        <ul data-aero-group className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.sources.map((s) => (
            <li key={s.sourceKey} data-aero-card className="aero-card flex flex-col p-6">
              <div className="flex items-center justify-between gap-2">
                <DataStatusBadge status={s.status} />
                {s.period ? <span className="code-chip text-xs text-ink-muted">{formatPeriod(s.period)}</span> : null}
              </div>
              <h3 className="mt-3.5 font-display text-base font-semibold text-ink">{s.dataset}</h3>
              <p className="mt-1 text-xs text-ink-muted">
                {s.organization} · published {s.publicationLabel ?? formatDate(s.publicationDate)} · imported {formatDateTime(s.importedAt)}
              </p>
            </li>
          ))}
        </ul>
        {!data.sources.length ? <p className="mt-4 text-sm text-ink-muted">No data has been imported yet. See the README for ingestion instructions.</p> : null}
      </section>

      <section aria-labelledby="families-title" className="mx-auto mt-16 max-w-7xl">
        <h2 id="families-title" className="font-display text-2xl font-bold tracking-tight text-ink">Jump to a code family</h2>
        <ul className="mt-4 flex flex-wrap gap-2.5">
          {["J", "Q", "C", "A", "P", "S"].map((f) => (
            <li key={f}>
              <Link
                href={`/codes/${f.toLowerCase()}`}
                className="aero-link inline-flex min-h-11 items-center gap-2 rounded-full border hairline bg-surface px-4 shadow-xs hover:border-brand/50"
              >
                <FamilyBadge code={f} size="md" />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <div className="mx-auto mt-14 max-w-7xl">
        <Disclaimer />
      </div>
    </AeroMotion>
  );
}
