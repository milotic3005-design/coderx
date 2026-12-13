"use client";

/**
 * The searchable list of payer policy and formulary changes. Filters run in the browser and are kept in the page
 * address (replaceState), so a filtered view can be bookmarked or sent to a colleague who has the password.
 */
import { CircleAlert, CircleCheck, ExternalLink, Search } from "lucide-react";
import { useMemo, useState } from "react";
import type { PayerChange } from "@/lib/payer-changes/types";
import {
  CHANGE_TYPES,
  DEFAULT_FILTERS,
  WINDOWS,
  affectsCurrent,
  changeTypes,
  daysBetween,
  filterChanges,
  filtersToQuery,
  isUnconfirmed,
  tiles,
  whenLabel,
  type ChangeType,
  type Filters,
  type Tiles,
  type Window,
} from "@/lib/payer-changes/view";

const field = "mt-1 block min-h-11 w-full rounded-lg border border-rule-strong bg-surface-raised px-3 text-base text-ink";
const chip = "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold";
const fmt = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const TYPE_LABEL = Object.fromEntries(CHANGE_TYPES.map((t) => [t.id, t.label])) as Record<ChangeType, string>;

const PRESETS: { key: keyof Tiles; label: string; caption: string; filters: Filters }[] = [
  { key: "within14", label: "Due within 14 days", caption: "Includes changes already in effect", filters: { ...DEFAULT_FILTERS, window: "14" } },
  { key: "within30", label: "Due within 30 days", caption: "Includes changes already in effect", filters: { ...DEFAULT_FILTERS, window: "30" } },
  { key: "current", label: "Affect current patients", caption: "Any date", filters: { ...DEFAULT_FILTERS, window: "all", current: true } },
  { key: "unconfirmed", label: "Still to confirm", caption: "Check in the payer's portal", filters: { ...DEFAULT_FILTERS, window: "all", unconfirmed: true } },
];
const same = (a: Filters, b: Filters) => (Object.keys(a) as (keyof Filters)[]).every((k) => a[k] === b[k]);

export function PayerChangesExplorer({ changes, today, edition, payers, initial }: { changes: PayerChange[]; today: string; edition: string; payers: string[]; initial: Filters }) {
  const [f, setF] = useState<Filters>(initial);
  const update = (next: Filters) => {
    setF(next);
    const query = filtersToQuery(next);
    window.history.replaceState(null, "", query ? `?${query}` : window.location.pathname);
  };
  const set = (over: Partial<Filters>) => update({ ...f, ...over });

  // A row's position in the file is its key: two rows may share payer, drug and date.
  const ids = useMemo(() => new Map(changes.map((c, i) => [c, i])), [changes]);
  const counts = useMemo(() => tiles(changes, today), [changes, today]);
  const shown = useMemo(() => filterChanges(changes, f, today), [changes, f, today]);
  const groups = useMemo(() => {
    const byDate = new Map<string, PayerChange[]>();
    for (const c of shown) byDate.set(c.effective, [...(byDate.get(c.effective) ?? []), c]);
    return [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [shown]);
  const filtered = !same(f, DEFAULT_FILTERS);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {PRESETS.map((p) => {
          const pressed = same(f, p.filters);
          const warn = p.key === "unconfirmed" && counts.unconfirmed > 0;
          return (
            <button
              key={p.key}
              type="button"
              aria-pressed={pressed}
              onClick={() => update(pressed ? DEFAULT_FILTERS : p.filters)}
              className={`rounded-xl border bg-surface p-4 text-left transition-colors hover:border-brand ${pressed ? "border-brand ring-2 ring-brand/30" : "hairline"}`}
            >
              <span className="flex items-center gap-1.5 text-sm text-ink-muted">
                {warn ? <CircleAlert aria-hidden="true" className="h-4 w-4 shrink-0 text-accent" /> : null}
                {p.label}
              </span>
              <span className="mt-1 block text-3xl font-semibold text-ink">{counts[p.key]}</span>
              <span className="mt-1 block text-xs text-ink-faint">{pressed ? "Showing these below. Select again to reset." : p.caption}</span>
            </button>
          );
        })}
      </div>

      <form role="search" aria-label="Filter the changes" onSubmit={(e) => e.preventDefault()} className="rounded-xl border hairline bg-surface p-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block text-sm font-semibold text-ink sm:col-span-2 lg:col-span-4">
            Search drug, brand, HCPCS code or payer
            <span className="relative block">
              <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 mt-0.5 h-4 w-4 -translate-y-1/2 text-ink-faint" />
              <input type="search" className={`${field} pl-9`} value={f.q} onChange={(e) => set({ q: e.target.value })} placeholder="e.g. Kanjinti, denosumab, J9279" autoComplete="off" />
            </span>
          </label>
          <label className="block text-sm font-semibold text-ink">
            Payer
            <select className={field} value={f.payer} onChange={(e) => set({ payer: e.target.value })}>
              <option value="">All payers</option>
              {payers.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-semibold text-ink">
            When
            <select className={field} value={f.window} onChange={(e) => set({ window: e.target.value as Window })}>
              {WINDOWS.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.label}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-xs font-normal text-ink-muted">Includes changes already in effect.</span>
          </label>
          <label className="block text-sm font-semibold text-ink">
            Kind of change
            <select className={field} value={f.type} onChange={(e) => set({ type: e.target.value as ChangeType | "" })}>
              <option value="">Any kind</option>
              {CHANGE_TYPES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          <fieldset className="space-y-2 text-sm text-ink">
            <legend className="font-semibold">Show only</legend>
            <label className="flex items-center gap-2">
              <input type="checkbox" className="h-4 w-4" checked={f.current} onChange={(e) => set({ current: e.target.checked })} />
              Affects current patients
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" className="h-4 w-4" checked={f.unconfirmed} onChange={(e) => set({ unconfirmed: e.target.checked })} />
              Still to confirm
            </label>
          </fieldset>
        </div>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p aria-live="polite" className="text-sm text-ink-muted">
          Showing <span className="font-semibold text-ink">{shown.length}</span> of {changes.length} changes
        </p>
        {filtered ? (
          <button type="button" onClick={() => update(DEFAULT_FILTERS)} className="min-h-11 rounded-lg border border-rule-strong px-3 text-sm font-semibold text-brand hover:bg-paper-sunken">
            Clear filters
          </button>
        ) : null}
      </div>

      {groups.length ? (
        groups.map(([date, rows]) => {
          const days = daysBetween(today, date);
          return (
            <section key={date} aria-labelledby={`d-${date}`}>
              <h3 id={`d-${date}`} className="sticky top-16 z-10 mb-3 border-b hairline bg-paper/95 py-2 text-lg font-semibold text-ink backdrop-blur">
                {fmt(date)} <span className={`font-normal ${days <= 0 ? "text-accent" : "text-ink-muted"}`}>· {whenLabel(days)}</span>{" "}
                <span className="text-sm font-normal text-ink-faint">
                  ({rows.length} {rows.length === 1 ? "change" : "changes"})
                </span>
              </h3>
              <ul className="space-y-3">
                {rows.map((c) => (
                  <li key={ids.get(c)}>
                    <ChangeCard c={c} edition={edition} />
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      ) : (
        <div className="rounded-xl border border-dashed border-rule-strong bg-paper-sunken/60 p-6 text-center text-sm text-ink-muted">
          <p className="font-semibold text-ink">No changes match these filters.</p>
          <p className="mt-1">{f.window !== "all" ? "The change may be further out: try “Any date”, or " : "Try "}fewer words in the search.</p>
          <button type="button" onClick={() => update(DEFAULT_FILTERS)} className="mt-3 min-h-11 rounded-lg border border-rule-strong px-3 font-semibold text-brand hover:bg-surface">
            Clear filters
          </button>
        </div>
      )}
    </div>
  );
}

function StatusChips({ c, edition }: { c: PayerChange; edition: string }) {
  const status =
    c.status === "NEW" ? (
      <span className={`${chip} bg-brand-tint text-ink`}>New in the {fmt(edition)} alert</span>
    ) : c.status === "REPEAT" ? (
      <span className={`${chip} bg-ok-tint text-ok`}>
        <CircleCheck aria-hidden="true" className="h-3 w-3" /> Re-checked {fmt(edition)}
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

function ChangeCard({ c, edition }: { c: PayerChange; edition: string }) {
  const current = affectsCurrent(c);
  return (
    <article className="rounded-xl border hairline bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink">
            {c.payer} <span className="font-normal text-ink-muted">· {c.plans}</span>
          </p>
          <h4 className="mt-0.5 text-base font-semibold text-ink">{c.drug}</h4>
        </div>
        <StatusChips c={c} edition={edition} />
      </div>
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
            Follow-up check, {fmt(c.review.date)}: {c.review.verdict}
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
              <a key={l.url} href={l.url} rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-brand underline">
                {l.label} <ExternalLink aria-hidden="true" className="h-3 w-3" />
              </a>
            ))}
          </span>
        ) : (
          <span className="text-ink-faint">No payer link in the alert</span>
        )}
      </div>
    </article>
  );
}
