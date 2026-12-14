/**
 * "Coverage at a glance" on /tools/wa-coverage: one row per payer, which opens to its notes, plans, and source.
 * Native <details>, so it works without JavaScript. Below lg each row is a card that names its own fields.
 */
import { ChevronDown, ExternalLink } from "lucide-react";
import type { ReactNode } from "react";
import { TableScroll } from "@/components/layout-bits";
import { ProvenanceFooter } from "@/components/provenance";
import { StackTable } from "@/components/stack-table";
import { costMix, costRuleLabel, payerSummary, planRestrictions, tierLabel, type Cell } from "@/lib/coverage-summary";
import { UMP_PDL_URL, type CoverageGroup, type WaCoverageData } from "@/lib/data/wa-coverage";
import { formatDate, formatPeriod } from "@/lib/format";
import { PUBLISHED, type CoverageRow } from "@/lib/wa-coverage";

const COLUMNS = ["Payer", "On formulary", "Tier or status", "Prior auth (PA)", "Step therapy", "Quantity limit", "Stated cost per fill"];
const GRID = "grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1.15fr)_minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.35fr)_1.25rem] lg:items-center lg:gap-x-3";
const BENEFIT: Record<CoverageRow["benefitType"], string> = { pharmacy: "Pharmacy", medical: "Medical", unknown: "Unknown" };

const CHIP = "inline-block rounded-md px-2 py-0.5 font-semibold";
/** On the formulary is the good news (green); a restriction is the catch (amber). Every state also says so in words. */
const LISTED: Record<Cell["tone"], string> = { yes: `${CHIP} bg-ok-tint text-ok`, some: `${CHIP} bg-ok-tint text-ok`, no: `${CHIP} bg-paper-sunken text-ink`, unknown: `${CHIP} bg-paper-sunken text-ink-muted`, none: "text-ink-muted" };
const RESTRICTION: Record<Cell["tone"], string> = { yes: `${CHIP} bg-accent-tint text-accent`, some: `${CHIP} bg-accent-tint text-accent`, no: "text-ink", unknown: "text-ink-muted", none: "text-ink-muted" };

const Restriction = ({ cell }: { cell: Cell }) => <span className={RESTRICTION[cell.tone]}>{cell.text}</span>;

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="block min-w-0 text-sm leading-5 break-words">
      <span className="mb-0.5 block text-xs text-ink-muted lg:sr-only">{label}: </span>
      {children}
    </span>
  );
}

/** The date a reader needs before opening anything: which list, quarter, or plan year this is. */
function asOf(group: CoverageGroup): string | null {
  const p = group.provenance[0];
  if (!p) return null;
  if (group.key === "apple_health") return `List effective ${formatDate(p.effectiveStart)}`;
  if (group.key === "partd") return p.period ? `CMS file, ${formatPeriod(p.period)}` : null;
  return p.effectiveStart ? `Plan year ${p.effectiveStart.slice(0, 4)}` : null;
}

function PlanTable({ group }: { group: CoverageGroup }) {
  // Every listed row ends with the same caution, so it is said once above the table; a row keeps only its own notes.
  const note = (r: CoverageRow) => r.reason.replace(PUBLISHED, "").trim();
  const notes = group.rows.some((r) => note(r));
  return (
    <>
      <p className="mb-2">{PUBLISHED.replace("As published in the plan's file", "As published in each plan's file")}</p>
      <TableScroll label={`${group.name} plans`} className="md:max-h-[60vh]">
        <StackTable
          caption={`${group.title}: coverage by plan`}
          columns={["Plan", "On formulary", "Tier", "PA", "Step therapy", "Quantity limit", "Cost-sharing rule", ...(notes ? ["Notes"] : [])]}
          rows={group.rows.map((r) => {
            const c = planRestrictions(r);
            return {
              key: r.plan,
              cells: [
                r.plan,
                r.covered === "yes" ? "Yes" : "No",
                r.tier ? tierLabel(r.tier) : "—",
                <Restriction key="pa" cell={c.priorAuth} />,
                <Restriction key="st" cell={c.stepTherapy} />,
                <Restriction key="ql" cell={c.quantityLimit} />,
                r.costSharing ? costRuleLabel(r.costSharing) : r.covered === "yes" ? "Not stated" : "—",
                ...(notes ? [<span key="notes" className="text-xs text-ink-muted">{note(r) || "—"}</span>] : []),
              ],
            };
          })}
        />
      </TableScroll>
    </>
  );
}

function PayerDetails({ group, data }: { group: CoverageGroup; data: WaCoverageData }) {
  const first = group.rows[0];
  const mix = costMix(group, data.copays);
  const perPlan = group.key.startsWith("exchange_") && group.rows.some((r) => r.covered === "yes");
  return (
    <div className="border-t hairline px-4 pt-3 pb-4 text-sm text-ink-muted">
      {group.note ? <p className="mb-2">{group.note}</p> : null}
      {first && !perPlan ? <p className="mb-2 max-w-4xl">{first.reason}</p> : null}
      {first && !perPlan && first.covered !== "no" ? (
        <p className="mb-2">
          Benefit: <span className="text-ink">{BENEFIT[first.benefitType]}</span>
        </p>
      ) : null}
      {mix ? (
        <p className="mb-2">
          {mix}{" "}
          <a href="#copays" className="font-semibold text-brand underline">
            Find a plan
          </a>
        </p>
      ) : null}
      {perPlan ? <PlanTable group={group} /> : null}
      <ProvenanceFooter sources={group.provenance} />
    </div>
  );
}

function PayerName({ group }: { group: CoverageGroup }) {
  const date = asOf(group);
  return (
    <span className="col-span-2 block min-w-0 pr-8 sm:col-span-3 lg:col-span-1 lg:pr-0">
      <span className="block font-semibold text-ink">{group.name}</span>
      {date ? <span className="block text-xs text-ink-muted">{date}</span> : null}
    </span>
  );
}

function PayerRow({ group, data }: { group: CoverageGroup; data: WaCoverageData }) {
  if (group.state === "link-only") {
    return (
      <li id={`payer-${group.key}`} className={`${GRID} border-t hairline px-4 py-3`}>
        <PayerName group={group} />
        <div className="col-span-2 text-sm text-ink-muted sm:col-span-3 lg:col-span-7">
          <a href={UMP_PDL_URL} className="inline-flex items-center gap-1 font-semibold text-brand underline" rel="noopener noreferrer">
            UMP preferred drug list (PDF, HCA) <ExternalLink aria-hidden="true" className="h-3 w-3" />
          </a>
          <p className="mt-1 text-xs">{group.note}</p>
        </div>
      </li>
    );
  }
  const s = payerSummary(group, data.copays);
  return (
    <li id={`payer-${group.key}`} className="border-t hairline">
      {/* An answer of "unknown" or "not loaded" starts open, so its reason is never hidden. */}
      <details className="group" open={s.listed.tone === "unknown"}>
        <summary className={`${GRID} relative cursor-pointer list-none px-4 py-3 -outline-offset-2 hover:bg-brand-tint/40 [&::-webkit-details-marker]:hidden`}>
          <PayerName group={group} />
          <Field label={COLUMNS[1]}>
            <span className={LISTED[s.listed.tone]}>{s.listed.text}</span>
          </Field>
          <Field label={COLUMNS[2]}>{s.tier}</Field>
          <Field label={COLUMNS[3]}>
            <Restriction cell={s.priorAuth} />
          </Field>
          <Field label={COLUMNS[4]}>
            <Restriction cell={s.stepTherapy} />
          </Field>
          <Field label={COLUMNS[5]}>
            <Restriction cell={s.quantityLimit} />
          </Field>
          <Field label={COLUMNS[6]}>
            {/* A range such as "15–25%" stays on one line. */}
            {s.cost.split(" ").map((word, i) => (
              <span key={i} className="whitespace-nowrap">{`${i ? " " : ""}${word}`}</span>
            ))}
          </Field>
          <ChevronDown aria-hidden="true" className="absolute top-3.5 right-4 h-5 w-5 text-ink-muted transition-transform group-open:rotate-180 motion-reduce:transition-none lg:static" />
        </summary>
        <PayerDetails group={group} data={data} />
      </details>
    </li>
  );
}

export function PayerBoard({ data }: { data: WaCoverageData }) {
  const notListed = data.groups.some((g) => g.state === "ok" && payerSummary(g, data.copays).listed.tone === "no");
  return (
    <>
      <div className="overflow-hidden rounded-xl border border-rule-strong bg-surface">
        <div aria-hidden="true" className={`${GRID} bg-paper-sunken px-4 py-2.5 text-xs font-semibold text-ink-muted max-lg:hidden`}>
          {COLUMNS.map((c) => (
            <span key={c}>{c}</span>
          ))}
        </div>
        <ul aria-label="Coverage by payer" className="max-lg:[&>li:first-child]:border-t-0">
          {data.groups.map((g) => (
            <PayerRow key={g.key} group={g} data={data} />
          ))}
        </ul>
      </div>
      {notListed ? (
        <p className="mt-3 max-w-4xl text-sm text-ink">
          &ldquo;No&rdquo; means the drug list leaves the drug out or marks it not covered; open the payer to see which. A drug given in a clinic may still be paid under the medical benefit (Part B for Medicare).
        </p>
      ) : null}
      <p className="mt-3 max-w-4xl text-sm text-ink-muted">Open a payer for its notes, plans, and source. A stated cost is what the plans&apos; files give for the drug&apos;s tier, not what a patient will pay.</p>
    </>
  );
}
