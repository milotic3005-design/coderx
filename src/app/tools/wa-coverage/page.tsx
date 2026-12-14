import { ChevronDown } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Breadcrumbs, Callout, Disclaimer, PageHeader } from "@/components/layout-bits";
import { ProvenanceFooter } from "@/components/provenance";
import { StackTable } from "@/components/stack-table";
import { PayerBoard } from "@/components/tools/payer-board";
import { PlanFinder, type PlanFilter } from "@/components/tools/plan-finder";
import { MEDICARE_INSULIN_URL, WA_INSULIN_CAP_URL } from "@/lib/copay-compare";
import { cachedWaCoverage } from "@/lib/data/cached";
import type { WaCoverageData } from "@/lib/data/wa-coverage";
import { plural } from "@/lib/format";
import { MAX_PRODUCTS } from "@/lib/rxnorm";
import { NADAC_LABEL, type DrugMatch } from "@/lib/wa-coverage";

export const metadata: Metadata = {
  title: "Washington drug coverage",
  description: "Is a drug on Washington Apple Health, Medicare Part D, and exchange plan formularies, at what tier, and with what prior authorization, step therapy, and quantity limits — matched by RxNorm codes, with each source's date and the NADAC reference price.",
  alternates: { canonical: "/tools/wa-coverage" },
};

type SP = Promise<Record<string, string | string[] | undefined>>;

const PATH = "/tools/wa-coverage";
const EXAMPLES = [
  { q: "atorvastatin", label: "generic" },
  { q: "Ozempic", label: "brand with PA" },
  { q: "Enbrel", label: "biologic" },
  { q: "Viagra", label: "often not covered" },
  { q: "Remicade", label: "infusion" },
];

const lookupHref = (q: string) => `${PATH}?q=${encodeURIComponent(q)}`;
const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 5 })}`;

function PageSection({ id, title, description, children }: { id: string; title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="mb-10 scroll-mt-32">
      <h2 id={`${id}-title`} className="font-display text-2xl font-semibold tracking-tight text-ink">
        {title}
      </h2>
      {description ? <p className="mt-1 max-w-3xl text-sm text-ink-muted">{description}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** Reference material, one line until opened. */
function Folded({ id, title, hint, children }: { id: string; title: string; hint: string; children: ReactNode }) {
  return (
    <details id={id} className="group mb-3 scroll-mt-32 rounded-xl border hairline bg-surface">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <h2 className="font-semibold text-ink">{title}</h2>
          <span className="block text-sm text-ink-muted">{hint}</span>
        </span>
        <ChevronDown aria-hidden="true" className="h-5 w-5 shrink-0 text-ink-muted transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="border-t hairline px-4 py-4">{children}</div>
    </details>
  );
}

function MatchLine({ match }: { match: DrugMatch }) {
  return (
    <details className="mb-8 text-sm text-ink-muted">
      <summary className="cursor-pointer py-1">
        Matched <strong className="font-semibold text-ink">{match.matchedName}</strong> in RxNorm: {plural(match.products.length, "product")}, {plural(match.ndcs.length, "NDC")}. <span className="font-semibold text-brand underline">Show products</span>
      </summary>
      <p className="mt-2">Coverage is looked up by these RxNorm product IDs (RxCUIs) and their NDCs, not by name.</p>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {match.products.map((p) => (
          <li key={p.rxcui}>
            {p.name} <span className="code-chip">RxCUI {p.rxcui}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function InsulinNote({ some }: { some: boolean }) {
  return (
    <div className="mb-4">
      <Callout title="Insulin has its own cost sharing">
        Medicare caps each Part D-covered insulin at $35 for a one-month supply, with no deductible (
        <a href={MEDICARE_INSULIN_URL} className="font-semibold text-brand underline" rel="noopener noreferrer">
          Medicare.gov
        </a>
        ); Part D rows show a plan&apos;s lower copay where CMS&apos;s insulin cost file lists one. On exchange plans, Washington law caps a covered insulin at $35 per 30-day supply with no deductible (
        <a href={WA_INSULIN_CAP_URL} className="font-semibold text-brand underline" rel="noopener noreferrer">
          RCW 48.43.780
        </a>
        ); a plan&apos;s lower tier copay is shown where it has one, and each row also shows the plan&apos;s general rule for the tier. The law&apos;s HSA exception applies only if the IRS removes insulin from HSA preventive care; HSA plans are marked.{some ? " This search includes an insulin combined with other drugs, so those amounts are not shown." : ""}
      </Callout>
    </div>
  );
}

function FindAPlan({ data, filter }: { data: WaCoverageData; filter: PlanFilter }) {
  const { copays } = data;
  const missing = [
    ...(copays.partdLoaded ? [] : ["Medicare Part D plan costs are not loaded yet; they arrive with the next Part D import."]),
    ...(copays.exchangeMissing.length ? [`Cost details for ${copays.exchangeMissing.join(" and ")} exchange plans are not loaded yet; they arrive with the next weekly upload.`] : []),
  ];
  return (
    <>
      {copays.insulin !== "none" ? <InsulinNote some={copays.insulin === "some"} /> : null}
      {missing.map((m) => (
        <div key={m} className="mb-3">
          <Callout tone="warning">{m}</Callout>
        </div>
      ))}
      <PlanFinder key={`${data.query}|${filter}`} rows={copays.rows} unlisted={copays.unlisted} initialFilter={filter} />
      <details className="mt-4 text-sm text-ink-muted">
        <summary className="cursor-pointer py-1 font-semibold text-brand">How to read these costs</summary>
        <ul className="mt-2 max-w-4xl list-disc space-y-1.5 pl-5">
          <li>Each amount is what the plan&apos;s file states for one fill at an in-network pharmacy for the drug&apos;s tier. It is not a quote.</li>
          <li>Coinsurance is a percent of the plan&apos;s price for the drug. Plans do not publish that price, so no dollar amount is shown.</li>
          <li>
            Deductible first &ldquo;Yes&rdquo; means the plan&apos;s price is paid until the yearly deductible is met; then the amount shown applies. Part D rows show the plan&apos;s deductible; exchange files do not state theirs.
          </li>
          <li>Medicare Part D amounts are for members without Extra Help (the low-income subsidy), in the initial coverage phase, 30-day supply. Insulin rows follow Medicare&apos;s $35 cap and CMS&apos;s insulin cost file.</li>
          <li>Washington law also caps cost sharing on these exchange plans for at least one covered asthma inhaler and for epinephrine autoinjectors (RCW 48.43.780); the table shows each tier&apos;s general rule for those.</li>
          <li>Regence/BridgeSpan&apos;s file says &ldquo;retail&rdquo; without a supply length.</li>
          <li>A plan that lists the drug on two tiers has a row for each. Plans that do not list it appear only when you search for them.</li>
        </ul>
        <ProvenanceFooter sources={copays.provenance} />
      </details>
    </>
  );
}

function Nadac({ reference }: { reference: WaCoverageData["reference"] }) {
  return (
    <Folded id="nadac" title="Reference price (NADAC)" hint={NADAC_LABEL}>
      {reference ? (
        <>
          {reference.prices.length ? (
            <div className="rounded-lg border hairline">
              <StackTable
                caption="NADAC per pricing unit by product"
                columns={["Product (NADAC description)", "Brand or generic", "NADAC per unit", "NDCs", "Effective"]}
                rows={reference.prices.map((p) => ({
                  key: `${p.product}|${p.unit}|${p.brandOrGeneric}|${p.nadacClass ?? ""}`,
                  cells: [
                    p.product,
                    p.brandOrGeneric === "unknown" ? `Unknown (class ${p.nadacClass})` : p.brandOrGeneric === "brand" ? "Brand" : "Generic",
                    <span key="price" className="font-mono">
                      {p.low === p.high ? money(p.low) : `${money(p.low)} – ${money(p.high)}`} per {p.unit}
                    </span>,
                    p.ndcCount,
                    p.effectiveDate,
                  ],
                }))}
              />
            </div>
          ) : null}
          <p className="mt-2 text-sm text-ink-muted">{reference.reason}</p>
          <ProvenanceFooter sources={reference.provenance} />
        </>
      ) : (
        <Callout tone="warning">NADAC is not loaded into CodeRx yet.</Callout>
      )}
    </Folded>
  );
}

function Results({ data, filter }: { data: WaCoverageData; filter: PlanFilter }) {
  const { lookup } = data;
  if (lookup.kind === "none") {
    return (
      <Callout tone="warning" title="RxNorm does not recognize this name">
        Check the spelling, or try the brand or generic name. CodeRx looks drugs up in RxNorm (the National Library of Medicine&apos;s drug vocabulary) and does not guess.
      </Callout>
    );
  }
  if (lookup.kind === "too-broad") {
    return (
      <Callout tone="warning" title="This name is too broad">
        RxNorm lists {lookup.products} products for it (the limit is {MAX_PRODUCTS}). Try a brand name or a more specific generic name, for example &ldquo;insulin glargine&rdquo; instead of &ldquo;insulin&rdquo;.
      </Callout>
    );
  }
  if (lookup.kind === "suggestions") {
    return (
      <div className="mb-10">
        <Callout tone="warning" title="No exact match in RxNorm">
          RxNorm has no drug by exactly this name. Its closest names are below; CodeRx does not pick one for you.
        </Callout>
        <ul aria-label="RxNorm's closest names" className="mt-3 flex flex-wrap gap-2">
          {lookup.suggestions.map((s) => (
            <li key={s}>
              <Link href={lookupHref(s)} className="inline-flex min-h-10 items-center rounded-full border border-rule-strong px-3 text-sm text-ink hover:border-brand hover:text-brand">
                {s}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <>
      <MatchLine match={lookup.match} />

      <PageSection id="coverage" title="Coverage at a glance">
        <PayerBoard data={data} />
      </PageSection>

      <PageSection id="copays" title="Find a plan" description="Type a plan's name or ID to see its stated cost for this drug.">
        <FindAPlan data={data} filter={filter} />
      </PageSection>

      <Nadac reference={data.reference} />

      <Folded id="method" title="How to read this" hint="What unknown, PA, and “not on the formulary” mean here.">
        <ul className="max-w-4xl list-disc space-y-1.5 pl-5 text-sm text-ink-muted">
          <li>&ldquo;Unknown&rdquo; means the source does not settle the answer; open the payer to see why. CodeRx shows unknown rather than guess.</li>
          <li>&ldquo;Not in list&rdquo; means the source has no such column. Apple Health&apos;s list does not give step therapy or quantity limits, so check its policy.</li>
          <li>PA, step therapy, and quantity limit read &ldquo;Yes&rdquo; only when every plan that lists the drug has it on every listed strength and form, and &ldquo;No&rdquo; only when none does. &ldquo;Some forms&rdquo; means it applies to some strengths or forms and not others.</li>
          <li>A drug not listed under any of its current RxNorm product IDs shows as not on the formulary. It may still be covered by a formulary exception, or under the medical benefit when given in a clinic.</li>
          <li>Exchange plans: Washington runs its own exchange, so insurers do not all publish machine-readable formularies. Only those that publish Washington plans this way are shown, for the plan year in their files.</li>
        </ul>
      </Folded>
    </>
  );
}

export default async function WaCoveragePage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const q = (typeof sp.q === "string" ? sp.q : "").trim().replace(/\s+/g, " ").slice(0, 100);
  const filter: PlanFilter = sp.compare === "partd" || sp.compare === "exchange" ? sp.compare : "all";
  let data: WaCoverageData | null = null;
  let failed = false;
  if (q) {
    try {
      data = await cachedWaCoverage(q);
    } catch (error) {
      console.error(JSON.stringify({ level: "error", scope: "tools.wa-coverage", message: error instanceof Error ? error.message : String(error) }));
      failed = true;
    }
  }

  return (
    <>
      <PageHeader
        eyebrow={<Breadcrumbs items={[{ href: "/tools", label: "Tools" }, { label: "Washington drug coverage" }]} />}
        title="Washington drug coverage"
        subtitle="See how Apple Health, Medicare Part D, and exchange plans in Washington cover a drug, with each source's date."
      />

      <form action={PATH} method="get" className="mb-4 flex flex-wrap items-end gap-2" aria-label="Choose a drug">
        <label className="w-full text-sm font-semibold text-ink sm:w-96">
          Drug name (brand or generic)
          <input name="q" defaultValue={q} placeholder="e.g. Ozempic or atorvastatin" autoComplete="off" maxLength={100} className="mt-1 block min-h-11 w-full rounded-lg border border-rule-strong bg-surface-raised px-3 text-base text-ink" />
        </label>
        <button type="submit" className="inline-flex min-h-11 items-center rounded-lg bg-brand px-4 font-semibold text-paper hover:bg-brand-strong dark:text-paper-sunken">
          Check coverage
        </button>
      </form>

      {!q ? (
        <>
          <p className="mb-2 text-sm font-semibold text-ink">Examples</p>
          <ul className="mb-10 flex flex-wrap gap-2">
            {EXAMPLES.map((e) => (
              <li key={e.q}>
                <Link href={lookupHref(e.q)} className="inline-flex min-h-10 items-center gap-2 rounded-full border border-rule-strong px-3 text-sm text-ink hover:border-brand hover:text-brand">
                  <span className="font-semibold">{e.q}</span> {e.label}
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {failed ? (
        <Callout tone="danger" title="The lookup could not finish">
          RxNorm (NLM) or the CodeRx database did not answer. Try again in a minute.
        </Callout>
      ) : null}
      {data ? <Results data={data} filter={filter} /> : null}

      <div className="mt-10 space-y-3">
        <p className="text-sm font-semibold text-ink">Formulary reference only, not a coverage determination or a patient&apos;s cost. Confirm with the plan.</p>
        <p className="text-xs text-ink-muted">
          This product uses publicly available data from the U.S. National Library of Medicine (NLM), National Institutes of Health, Department of Health and Human Services; NLM is not responsible for the product and does not endorse or recommend this or any other product.
        </p>
        <Disclaimer />
      </div>
    </>
  );
}
