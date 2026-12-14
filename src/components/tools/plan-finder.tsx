"use client";

import { Search } from "lucide-react";
import { useId, useState } from "react";
import { StackTable } from "@/components/stack-table";
import type { CopayGroup, CopayRow, UnlistedPlan } from "@/lib/copay-compare";
import { searchPlans, tierLabel } from "@/lib/coverage-summary";
import type { YesNoUnknown } from "@/lib/wa-coverage";

export type PlanFilter = "all" | CopayGroup;
const FILTERS: { key: PlanFilter; label: string }[] = [
  { key: "all", label: "All plans" },
  { key: "partd", label: "Medicare Part D" },
  { key: "exchange", label: "Exchange plans" },
];
const DEDUCTIBLE: Record<YesNoUnknown, string> = { yes: "Yes", no: "No", unknown: "Not stated" };
/** Rows shown before "Show all": enough to see the lowest costs without burying the rest of the page. */
const FIRST = 10;

const planCount = (rows: { planId: string }[]) => new Set(rows.map((r) => r.planId)).size;
const plans = (n: number) => `${n} ${n === 1 ? "plan" : "plans"}`;

const Plan = ({ row }: { row: UnlistedPlan }) => (
  <>
    {row.plan}
    <span className="block text-xs font-normal text-ink-muted">
      {row.insurer} · <span className="code-chip">{row.planId}</span>
    </span>
  </>
);

/** Every plan's stated cost for the drug, narrowed as you type. Plans that do not list the drug answer a search too. */
export function PlanFinder({ rows, unlisted, initialFilter }: { rows: CopayRow[]; unlisted: UnlistedPlan[]; initialFilter: PlanFilter }) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<PlanFilter>(initialFilter);
  const [all, setAll] = useState(false);

  const inFilter = (r: { group: CopayGroup }) => filter === "all" || r.group === filter;
  const searching = query.trim() !== "";
  const listed = searchPlans(rows.filter(inFilter), query);
  const missing = searching ? searchPlans(unlisted.filter(inFilter), query) : [];
  const total = listed.length + missing.length;
  const limit = all ? total : FIRST;

  const status = searching
    ? total
      ? `${plans(planCount(listed))} matching “${query.trim()}” ${planCount(listed) === 1 ? "lists" : "list"} this drug${missing.length ? `; ${plans(planCount(missing))} ${planCount(missing) === 1 ? "does" : "do"} not` : ""}.`
      : `No plan matches “${query.trim()}”${filter === "all" ? "" : " in this group; try All plans"}. CodeRx has Washington's Medicare Part D plans and the Ambetter and Regence/BridgeSpan exchange plans.`
    : listed.length
      ? `${plans(planCount(listed))} ${planCount(listed) === 1 ? "lists" : "list"} this drug. Flat copays come first, lowest to highest, then percentages.`
      : `No plan in these files lists this drug${filter === "all" ? "" : " in this group"}.`;

  return (
    <>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-96">
          <label htmlFor={`${id}-q`} className="text-sm font-semibold text-ink">
            Plan name or ID
          </label>
          <div className="relative mt-1">
            <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input
              id={`${id}-q`}
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setAll(false);
              }}
              placeholder="e.g. Kaiser or H5050"
              autoComplete="off"
              maxLength={100}
              className="block min-h-11 w-full rounded-lg border border-rule-strong bg-surface-raised pr-3 pl-9 text-base text-ink"
            />
          </div>
        </div>
        <div role="group" aria-label="Which plans to show" className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={f.key === filter}
              onClick={() => {
                setFilter(f.key);
                setAll(false);
              }}
              className={`inline-flex min-h-11 items-center rounded-full border px-3 text-sm ${f.key === filter ? "border-brand bg-brand-tint font-semibold text-brand" : "border-rule-strong text-ink hover:border-brand hover:text-brand"}`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>
      <p role="status" className="mb-3 text-sm text-ink">
        {status}
      </p>
      {total ? (
        <div role="region" aria-label="Plans" tabIndex={0} className={`table-scroll rounded-lg border hairline bg-surface ${all ? "md:max-h-[75vh] md:overflow-y-auto" : ""}`}>
          <StackTable
            caption="Stated cost sharing for this drug by plan: flat copays lowest first, then coinsurance"
            columns={["Plan", "Tier", "Stated cost per fill", "Deductible first", "Restrictions", "Other options"]}
            rows={[
              ...listed.map((r) => ({
                key: `${r.group}|${r.planId}|${r.tier}`,
                cells: [
                  <Plan key="plan" row={r} />,
                  tierLabel(r.tier),
                  <span key="cost">
                    <span className={r.sort.rank === 2 ? "text-ink-muted" : "font-semibold text-ink"}>{r.cost}</span>
                    <span className="block text-xs text-ink-muted">{r.supply}</span>
                  </span>,
                  <span key="deductible">
                    <span className={r.deductibleFirst === "unknown" ? "text-ink-muted" : "text-ink"}>{DEDUCTIBLE[r.deductibleFirst]}</span>
                    {r.deductibleNote ? <span className="block text-xs text-ink-muted">{r.deductibleNote}</span> : null}
                  </span>,
                  r.restrictions.charAt(0).toUpperCase() + r.restrictions.slice(1),
                  <span key="other" className="text-xs text-ink-muted">{r.other.length ? r.other.join("; ") : "—"}</span>,
                ],
              })),
              ...missing.map((r) => ({
                key: `missing|${r.group}|${r.planId}`,
                cells: [<Plan key="plan" row={r} />, "—", <span key="cost" className="font-semibold text-ink">Not on this plan&apos;s formulary</span>, "—", "—", "—"],
              })),
            ].slice(0, limit)}
          />
        </div>
      ) : null}
      {total > FIRST ? (
        <button type="button" onClick={() => setAll(!all)} className="mt-3 inline-flex min-h-11 items-center rounded-lg border border-rule-strong bg-surface px-4 text-sm font-semibold text-ink hover:border-brand hover:text-brand">
          {all ? `Show the first ${FIRST}` : `Show all ${total}`}
        </button>
      ) : null}
    </>
  );
}
