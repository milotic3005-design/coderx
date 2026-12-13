import type { Metadata } from "next";
import { CircleAlert, CircleCheck } from "lucide-react";
import { BenchmarkLockButton, BenchmarkUnlockForm } from "@/components/benchmark-lock";
import { Breadcrumbs, Callout, Disclaimer, PageHeader, Section, SectionNav, TableScroll, td, th } from "@/components/layout-bits";
import { PayerChangesExplorer } from "@/components/tools/payer-changes-explorer";
import { PreferredBiosimilars } from "@/components/tools/preferred-biosimilars";
import { benchmarkUnlocked } from "@/lib/benchmark-access";
import { biosimilarMap, payerChanges } from "@/lib/payer-changes/data";
import type { SourceStatus } from "@/lib/payer-changes/types";
import { daysBetween, parseFilters, payerFamily } from "@/lib/payer-changes/view";

/** Today in Washington: days until a change are counted for the Pacific time zone. */
const todayPacific = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date());
const fmt = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
/** The alert runs on the 8th and 22nd; past this many days since the last edition, one was missed. */
const STALE_AFTER_DAYS = 18;

export const metadata: Metadata = {
  title: "Payer policy & formulary changes",
  description: "Password-protected: upcoming Washington payer policy and formulary changes for infused drugs, what to do about each, and preferred biosimilars by payer.",
  alternates: { canonical: "/tools/payer-changes" },
  robots: { index: false, follow: false },
};

type SP = Promise<Record<string, string | string[] | undefined>>;
const PATH = "/tools/payer-changes";
const chip = "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold";
const SOURCE_STATUS: Record<SourceStatus, { label: string; className: string }> = {
  CHECKED: { label: "Checked", className: "bg-ok-tint text-ok" },
  PARTLY: { label: "Partly checked", className: "bg-accent-tint text-ink" },
  "NOT CHECKED": { label: "Not checked", className: "bg-paper-sunken text-ink-muted" },
};

const NAV = [
  { id: "changes", label: "Changes" },
  { id: "biosimilars", label: "Preferred biosimilars" },
  { id: "checked", label: "What the alert checked" },
];

export default async function PayerChangesPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const header = (
    <PageHeader
      eyebrow={<Breadcrumbs items={[{ href: "/tools", label: "Tools" }, { label: "Payer policy & formulary changes" }]} />}
      title="Payer policy & formulary changes"
      subtitle="Upcoming changes to Washington payers' rules for infused drugs: what changes and when, whether current patients are affected, and what to do. Search by drug, brand or HCPCS code."
    />
  );
  if (!(await benchmarkUnlocked())) {
    return (
      <>
        {header}
        <BenchmarkUnlockForm
          next={PATH}
          denied={sp.access === "denied"}
          label="Unlock payer policy and formulary changes"
          title="Payer policy and formulary changes are password protected"
          description="Enter the CodeRx password (the same one as the site-of-care denial check)."
        />
      </>
    );
  }

  const today = todayPacific();
  const { edition, changes, flags, sources, coverage } = payerChanges;
  const payers = [...new Set(changes.map((c) => payerFamily(c.payer)))].sort((a, b) => a.localeCompare(b));
  const age = daysBetween(edition, today);
  return (
    <>
      {header}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-muted">
          From the WA Infusion Coverage Alert of <span className="font-semibold text-ink">{fmt(edition)}</span>. Updated after each alert (the 8th and 22nd of the month).
        </p>
        <BenchmarkLockButton next={PATH} />
      </div>
      {age > STALE_AFTER_DAYS ? (
        <div className="mb-6">
          <Callout tone="warning" title="This list may be out of date">
            The newest alert here is {age} days old; a new one runs on the 8th and 22nd. Check that the update after the last alert was approved.
          </Callout>
        </div>
      ) : null}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[13rem_1fr]">
        <div>
          <SectionNav items={NAV} />
        </div>
        <div className="min-w-0">
          <Section id="changes" number="01" title="Changes" description="Soonest first. Select a count to see those changes, or search and filter below. No patient information is shown or saved here.">
            <PayerChangesExplorer changes={changes} today={today} edition={edition} payers={payers} initial={parseFilters(sp, payers)} />
          </Section>

          <Section
            id="biosimilars"
            number="02"
            title="Preferred biosimilars by payer"
            description={`Trastuzumab, bevacizumab and denosumab products each payer prefers from January 1, 2027, checked against the payers' own documents on ${fmt(biosimilarMap.asOf)}. Regence's posted policies still show the 2026 products.`}
          >
            <PreferredBiosimilars map={biosimilarMap} />
          </Section>

          <Section id="checked" number="03" title="What the alert checked" description={`Which payer sources the ${fmt(edition)} alert opened (${coverage}), and where payer websites disagreed.`}>
            {flags.length ? (
              <div className="mb-6">
                <Callout tone="warning" title="Where sources disagreed">
                  <ul className="list-disc space-y-1 pl-5">
                    {flags.map((f, i) => (
                      <li key={i}>{f}</li>
                    ))}
                  </ul>
                </Callout>
              </div>
            ) : null}
            <TableScroll label="Sources the alert checked">
              <table className="w-full min-w-[44rem] border-collapse">
                <thead>
                  <tr>
                    <th scope="col" className={th}>
                      Payer source
                    </th>
                    <th scope="col" className={th}>
                      Status
                    </th>
                    <th scope="col" className={th}>
                      Newest item seen
                    </th>
                    <th scope="col" className={th}>
                      Note
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sources.map((s, i) => {
                    const st = SOURCE_STATUS[s.status];
                    return (
                      <tr key={i}>
                        <th scope="row" className={`${td} text-left font-semibold text-ink`}>
                          {s.payer}
                        </th>
                        <td className={td}>
                          <span className={`${chip} ${st.className} whitespace-nowrap`}>
                            {s.status === "CHECKED" ? <CircleCheck aria-hidden="true" className="h-3 w-3" /> : s.status === "PARTLY" ? <CircleAlert aria-hidden="true" className="h-3 w-3" /> : null}
                            {st.label}
                          </span>
                        </td>
                        <td className={`${td} text-ink-muted`}>{s.newest || "—"}</td>
                        <td className={`${td} text-ink-muted`}>{s.note}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableScroll>
          </Section>

          <div className="mt-10 space-y-3">
            <p className="text-sm font-semibold text-ink">
              A planning aid built from the payers&apos; published notices by an automated twice-monthly check, not a coverage determination. Follow-up notes are research checks, not a pharmacist&apos;s review. Confirm with the payer for the member&apos;s plan before acting.
            </p>
            <Disclaimer />
          </div>
        </div>
      </div>
    </>
  );
}
