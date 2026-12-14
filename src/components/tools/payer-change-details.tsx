/**
 * The parts of one payer policy change, shared by /tools/payer-changes and the Coverage and policy section of drug and
 * HCPCS code pages. Show them only behind the password check (benchmarkUnlocked).
 */
import { CircleAlert, CircleCheck, ExternalLink } from "lucide-react";
import { formatDate } from "@/lib/format";
import type { PayerChange } from "@/lib/payer-changes/types";
import { CHANGE_TYPES, affectsCurrent, changeTypes, isUnconfirmed, type ChangeType } from "@/lib/payer-changes/view";

const chip = "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold";
const TYPE_LABEL = Object.fromEntries(CHANGE_TYPES.map((t) => [t.id, t.label])) as Record<ChangeType, string>;

/** Whether the alert re-checked the row, and whether a follow-up confirmed it. */
export function StatusChips({ c, edition }: { c: PayerChange; edition: string }) {
  const status =
    c.status === "NEW" ? (
      <span className={`${chip} bg-brand-tint text-ink`}>New in the {formatDate(edition)} alert</span>
    ) : c.status === "REPEAT" ? (
      <span className={`${chip} bg-ok-tint text-ok`}>
        <CircleCheck aria-hidden="true" className="h-3 w-3" /> Re-checked {formatDate(edition)}
      </span>
    ) : c.status === "UNVERIFIED" ? (
      <span className={`${chip} bg-accent-tint text-ink`}>
        <CircleAlert aria-hidden="true" className="h-3 w-3" /> Alert could not verify
      </span>
    ) : (
      <span className={`${chip} bg-paper-sunken text-ink-muted`}>Not re-checked in this alert</span>
    );
  return (
    <div className="flex flex-wrap gap-1.5">
      {status}
      {isUnconfirmed(c) && c.status !== "UNVERIFIED" ? (
        <span className={`${chip} bg-accent-tint text-ink`}>
          <CircleAlert aria-hidden="true" className="h-3 w-3" /> {c.review?.verdict ?? "Not confirmed"}
        </span>
      ) : null}
    </div>
  );
}

/** Before, now, who is affected, what to do, any follow-up check, and the sources. */
export function ChangeDetails({ c }: { c: PayerChange }) {
  const current = affectsCurrent(c);
  return (
    <>
      <dl className="mt-3 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs font-semibold tracking-wide text-ink-faint uppercase">Before</dt>
          <dd className="text-ink-muted">{c.old}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold tracking-wide text-ink-faint uppercase">Now</dt>
          <dd className="font-semibold text-ink">{c.new}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold tracking-wide text-ink-faint uppercase">Current patients</dt>
          <dd className={current ? "font-semibold text-ink" : "text-ink-muted"}>{c.currentPatients}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold tracking-wide text-ink-faint uppercase">To do</dt>
          <dd className="text-ink">{c.action}</dd>
        </div>
      </dl>
      {c.review ? (
        <div className={`mt-3 rounded-lg border px-3 py-2 text-sm ${c.review.verdict === "Confirmed" ? "border-ok/40 bg-ok-tint/50" : "border-accent/40 bg-accent-tint/50"}`}>
          <p className="font-semibold text-ink">
            Follow-up check, {formatDate(c.review.date)}: {c.review.verdict}
          </p>
          <p className="mt-0.5 text-ink">{c.review.text}</p>
          {c.review.source ? (
            <a href={c.review.source.url} rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 font-semibold text-brand underline">
              {c.review.source.label} <ExternalLink aria-hidden="true" className="h-3 w-3" />
            </a>
          ) : null}
        </div>
      ) : null}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t hairline pt-3 text-xs">
        <span className="text-ink-muted">{changeTypes(c).map((t) => TYPE_LABEL[t]).join(" · ")}</span>
        {c.codes.length ? (
          <span className="flex flex-wrap gap-1">
            {c.codes.map((code) => (
              <span key={code} className="code-chip rounded bg-paper-sunken px-1.5 py-0.5 text-ink">
                {code}
              </span>
            ))}
          </span>
        ) : null}
        {c.links.length ? (
          <span className="flex flex-wrap gap-x-3 gap-y-1">
            {c.links.map((l) => (
              <a key={l.url} href={l.url} rel="noopener noreferrer" className="inline-flex min-h-6 items-center gap-1 font-semibold text-brand underline">
                {l.label} <ExternalLink aria-hidden="true" className="h-3 w-3" />
              </a>
            ))}
          </span>
        ) : (
          <span className="text-ink-faint">No payer link in the alert</span>
        )}
      </div>
    </>
  );
}
