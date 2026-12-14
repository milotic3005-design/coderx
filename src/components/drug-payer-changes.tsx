/**
 * Washington payers' upcoming policy and formulary changes for one drug, in the Coverage and policy section of drug and
 * HCPCS code pages: the rows of /tools/payer-changes that name it, behind the same password. The check and the data sit
 * together here so a page cannot show one without the other; a locked page says nothing about what the alert holds.
 */
import { ChevronDown, CircleAlert } from "lucide-react";
import Link from "next/link";
import { BenchmarkLockButton, BenchmarkUnlockForm } from "@/components/benchmark-lock";
import { LandOnSection } from "@/components/client-bits";
import { Callout, NoData } from "@/components/layout-bits";
import { ChangeDetails, StatusChips } from "@/components/tools/payer-change-details";
import { PreferredTable } from "@/components/tools/preferred-biosimilars";
import { benchmarkUnlocked } from "@/lib/benchmark-access";
import { formatDate } from "@/lib/format";
import { biosimilarMap, payerChanges } from "@/lib/payer-changes/data";
import { matchChanges, preferredColumns, type DrugMatch, type DrugNames } from "@/lib/payer-changes/match";
import { STALE_AFTER_DAYS, daysBetween, isUnconfirmed, todayPacific, whenLabel } from "@/lib/payer-changes/view";

const TOOL = "/tools/payer-changes";
const SUMMARY = "-outline-offset-2 relative cursor-pointer list-none px-4 py-3 hover:bg-brand-tint/40 [&::-webkit-details-marker]:hidden";
const CHEVRON = "absolute top-3.5 right-4 h-5 w-5 text-ink-muted transition-transform group-open:rotate-180 motion-reduce:transition-none";
const list = new Intl.ListFormat("en-US", { type: "conjunction" });

function ChangeRow({ match: { change: c, because, groupOnly }, subject, today }: { match: DrugMatch; subject: string; today: string }) {
  const days = daysBetween(today, c.effective);
  return (
    <li className="border-t hairline first:border-t-0">
      <details className="group">
        <summary className={`${SUMMARY} grid gap-x-4 gap-y-1.5 pr-12 sm:grid-cols-[8.5rem_minmax(0,1fr)_minmax(0,1.5fr)]`}>
          <span className="block text-sm">
            <span className="font-semibold whitespace-nowrap text-ink">{formatDate(c.effective)}</span>
            <span className={`block text-xs ${days <= 0 ? "text-accent" : "text-ink-muted"}`}>{whenLabel(days)}</span>
          </span>
          <span className="block min-w-0 text-sm">
            <span className="font-semibold text-ink">{c.payer}</span>
            {c.plans ? <span className="block text-xs text-ink-muted">{c.plans}</span> : null}
          </span>
          <span className="block min-w-0 text-sm break-words">
            <span className="block text-xs text-ink-muted">{c.drug}</span>
            <span className="text-ink">{c.new}</span>
            {groupOnly ? <span className="mt-1 block text-xs font-semibold text-ink">Names a drug group: check that it covers {subject}</span> : null}
            {isUnconfirmed(c) ? (
              <span className="mt-1 flex items-center gap-1 text-xs font-semibold text-ink">
                <CircleAlert aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-accent" /> Still to confirm with the payer
              </span>
            ) : null}
          </span>
          <ChevronDown aria-hidden="true" className={CHEVRON} />
        </summary>
        <div className="border-t hairline px-4 pt-3 pb-4">
          <StatusChips c={c} edition={payerChanges.edition} />
          <ChangeDetails c={c} />
          <p className="mt-2 text-xs text-ink-muted">Shown here because it names {list.format(because)}.</p>
        </div>
      </details>
    </li>
  );
}

export async function DrugPayerChanges({
  subject,
  drugs,
  codes,
  path,
  denied,
}: {
  /** What the page is about, as a reader would say it: "Prolia", "J0897". */
  subject: string;
  drugs: DrugNames[];
  codes: string[];
  /** This page's address, to come back to after unlocking. */
  path: string;
  /** The last password entered was wrong. */
  denied: boolean;
}) {
  // "coverage" is the id of the section both pages put this in.
  const next = `${path}#coverage`;
  const heading = (
    <h3 className="text-base font-semibold text-ink">
      Washington payer policy and formulary changes
      <LandOnSection id="coverage" />
    </h3>
  );
  if (!(await benchmarkUnlocked())) {
    return (
      <div>
        {heading}
        <div className="mt-3 max-w-xl">
          <BenchmarkUnlockForm next={next} denied={denied} compact label="Unlock payer policy and formulary changes" title="Payer policy and formulary changes are password protected" />
        </div>
      </div>
    );
  }

  const today = todayPacific();
  const { edition, changes, sources } = payerChanges;
  const matches = matchChanges(changes, drugs, codes);
  const columns = preferredColumns(drugs);
  const age = daysBetween(edition, today);
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {heading}
        <BenchmarkLockButton next={next} />
      </div>
      <p className="mt-1 max-w-3xl text-sm text-ink-muted">
        {matches.length ? (
          <>
            <span className="font-semibold text-ink">
              {matches.length} {matches.length === 1 ? "change" : "changes"} may affect {subject}
            </span>
            , soonest first. Open one for who is affected and what to do.{" "}
          </>
        ) : null}
        From the WA Infusion Coverage Alert of {formatDate(edition)}.
      </p>
      {age > STALE_AFTER_DAYS ? (
        <div className="mt-3">
          <Callout tone="warning" title="This list may be out of date">
            The newest alert here is {age} days old; a new one runs on the 8th and 22nd.
          </Callout>
        </div>
      ) : null}

      <div className="mt-4">
        {matches.length ? (
          <ul aria-label={`Payer changes for ${subject}`} className="overflow-hidden rounded-xl border border-rule-strong bg-surface">
            {matches.map((m) => (
              <ChangeRow key={changes.indexOf(m.change)} match={m} subject={subject} today={today} />
            ))}
          </ul>
        ) : (
          <NoData>
            The alert names no change for {subject}. That is not proof that nothing changed: it could fully check only {sources.filter((x) => x.status === "CHECKED").length} of its {sources.length} payer sources.
          </NoData>
        )}
      </div>

      {columns.length ? (
        <details className="group mt-3 rounded-xl border border-rule-strong bg-surface">
          <summary className={`${SUMMARY} rounded-xl pr-12 text-sm font-semibold text-ink`}>
            Which products each payer prefers from January 1, 2027
            <span className="block text-xs font-normal text-ink-muted">Checked against the payers&apos; own documents on {formatDate(biosimilarMap.asOf)}</span>
            <ChevronDown aria-hidden="true" className={CHEVRON} />
          </summary>
          <div className="px-4 pb-4">
            <PreferredTable map={biosimilarMap} columns={columns} />
            <p className="mt-2 text-sm">
              <Link href={`${TOOL}#biosimilars`} className="font-semibold text-brand underline">
                Sources, cautions and patients already on a product
              </Link>
            </p>
          </div>
        </details>
      ) : null}

      <p className="mt-3 max-w-3xl text-xs text-ink-muted">
        Matched by name, so check each row&apos;s drug line for the product and form. Changes to billing or payment for all drugs (340B rates, for example) are only in the full list. A planning aid from payers&apos; notices, not a coverage determination: confirm with the payer before acting.
      </p>
      <p className="mt-2 text-sm">
        <Link href={`${TOOL}?when=all`} className="font-semibold text-brand underline">
          See all {changes.length} changes and what the alert checked
        </Link>
      </p>
    </div>
  );
}
