import { Check, Minus } from "lucide-react";
import type { Metadata } from "next";
import { Breadcrumbs, Callout, Disclaimer, PageHeader, TableScroll, td, th } from "@/components/layout-bits";
import { PRO_DRAFT_PRICES, PRO_LIMITS } from "@/lib/pro-plan";
import { proGatingOn, proPlan } from "@/lib/pro";

export const metadata: Metadata = {
  title: "CodeRx Pro (preview)",
  description: "Draft of the CodeRx Pro plan: bigger chargemaster audits, spreadsheet exports, and a larger watchlist.",
  alternates: { canonical: "/pro" },
  robots: { index: false, follow: false },
};

const PATH = "/pro";

const ROWS: { feature: string; free: string | boolean; pro: string | boolean }[] = [
  { feature: "Drug, HCPCS and NDC lookups", free: true, pro: true },
  { feature: "Billing-unit calculator and vial scanner", free: true, pro: true },
  { feature: "Referral intake cards", free: true, pro: true },
  { feature: "Chargemaster & formulary audit", free: `${PRO_LIMITS.auditLines.free} lines per run`, pro: `${PRO_LIMITS.auditLines.pro} lines per run` },
  { feature: "Spreadsheet (CSV) export of audits and payment-limit changes", free: PRO_LIMITS.csvExport.free, pro: PRO_LIMITS.csvExport.pro },
  { feature: "Watchlist of codes with quarterly changes and RSS feed", free: `${PRO_LIMITS.watchlistCodes.free} codes`, pro: `${PRO_LIMITS.watchlistCodes.pro} codes` },
];

function Cell({ value }: { value: string | boolean }) {
  if (value === true) return <Check aria-label="Included" className="h-4 w-4 text-ok" />;
  if (value === false) return <Minus aria-label="Not included" className="h-4 w-4 text-ink-faint" />;
  return <span className="text-ink">{value}</span>;
}

function PreviewSwitch({ plan }: { plan: "free" | "pro" }) {
  const button = (target: "free" | "pro", label: string) => (
    <form action="/api/pro-preview" method="post" className="inline">
      <input type="hidden" name="plan" value={target} />
      <input type="hidden" name="next" value={PATH} />
      <button
        type="submit"
        aria-pressed={plan === target}
        className={`inline-flex min-h-11 items-center rounded-lg px-4 text-sm font-semibold ${plan === target ? "bg-brand text-paper dark:text-paper-sunken" : "border border-rule-strong text-ink hover:border-brand hover:text-brand"}`}
      >
        {label}
      </button>
    </form>
  );
  return (
    <section aria-labelledby="preview-switch" className="rounded-xl border hairline bg-surface p-5 sm:p-6">
      <h2 id="preview-switch" className="font-display text-xl font-semibold text-ink">
        Try both plans
      </h2>
      <p className="mt-1 text-sm text-ink-muted">
        You are viewing the site as a <strong className="text-ink">{plan === "pro" ? "Pro" : "free"}</strong> user. Switch, then open the chargemaster audit or the quarterly changes page to see the difference. This switch only exists on preview sites; it stands in for sign-in and payment, which are not built yet.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {button("free", "View as free user")}
        {button("pro", "View as Pro user")}
      </div>
    </section>
  );
}

export default async function ProPage() {
  const gating = proGatingOn();
  const plan = await proPlan();
  const p = PRO_DRAFT_PRICES;
  return (
    <>
      <PageHeader
        eyebrow={<Breadcrumbs items={[{ href: "/tools", label: "Tools" }, { label: "Pro" }]} />}
        title="CodeRx Pro"
        subtitle="For billing, revenue integrity and pharmacy teams who check whole chargemasters and formularies, not one code at a time. Lookups and the calculator stay free."
      />
      <div className="space-y-8">
        <Callout tone="warning" title="Draft for review">
          Pro is not for sale yet. Payments are not set up, and the prices below are placeholders.
        </Callout>

        {gating ? <PreviewSwitch plan={plan} /> : null}

        <section aria-labelledby="plans" className="grid gap-4 md:grid-cols-3">
          <h2 id="plans" className="sr-only">
            Plans
          </h2>
          {[
            { name: "Free", price: "$0", note: "Lookups, calculator, scanner, intake cards, small audits." },
            { name: "Pro", price: `$${p.proMonthly} a month`, note: `Or $${p.proYearly} a year. One person.` },
            { name: "Team", price: `$${p.teamMonthly} a month`, note: `Up to ${p.teamSeats} people.` },
          ].map((tier) => (
            <div key={tier.name} className="rounded-xl border hairline bg-surface p-5">
              <p className="text-sm font-semibold tracking-wide text-ink-faint uppercase">{tier.name}</p>
              <p className="mt-2 font-display text-3xl font-semibold text-ink">{tier.price}</p>
              <p className="mt-2 text-sm text-ink-muted">{tier.note}</p>
              {tier.name !== "Free" ? <p className="mt-3 text-xs font-semibold text-accent">Draft price, not charged</p> : null}
            </div>
          ))}
        </section>

        <TableScroll label="What each plan includes">
          <table className="w-full min-w-[36rem] border-collapse">
            <caption className="sr-only">What each plan includes</caption>
            <thead>
              <tr>
                <th scope="col" className={th}>
                  Feature
                </th>
                <th scope="col" className={th}>
                  Free
                </th>
                <th scope="col" className={th}>
                  Pro and Team
                </th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map((r) => (
                <tr key={r.feature}>
                  <th scope="row" className={`${td} text-left font-semibold text-ink`}>
                    {r.feature}
                  </th>
                  <td className={td}>
                    <Cell value={r.free} />
                  </td>
                  <td className={td}>
                    <Cell value={r.pro} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>

        <p className="max-w-3xl text-sm text-ink-muted">
          Every number in CodeRx comes from public CMS and FDA files, and nothing you enter is stored. Pro adds capacity, not different data. Codes and NDCs only: never enter patient information.
        </p>
      </div>
      <div className="mt-10">
        <Disclaimer />
      </div>
    </>
  );
}
