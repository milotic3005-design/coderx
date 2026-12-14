/** Preferred trastuzumab, bevacizumab and denosumab products by payer, with how far each cell is confirmed. */
import { CircleAlert, CircleCheck, ExternalLink } from "lucide-react";
import { Callout, TableScroll, td, th } from "@/components/layout-bits";
import { BIOSIMILAR_DRUGS, type BiosimilarCell, type BiosimilarColumn, type BiosimilarMap, type CellStatus } from "@/lib/payer-changes/biosimilars";

const chip = "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap";
const STATUS: Record<CellStatus, { label: string; className: string; icon?: "ok" | "warn" }> = {
  confirmed: { label: "Confirmed", className: "bg-ok-tint text-ok", icon: "ok" },
  partly: { label: "Partly confirmed", className: "bg-accent-tint text-ink", icon: "warn" },
  "not confirmed": { label: "Not confirmed", className: "bg-accent-tint text-ink", icon: "warn" },
  "no source": { label: "No source", className: "bg-paper-sunken text-ink-muted" },
  "no change": { label: "No change listed", className: "bg-paper-sunken text-ink-muted" },
};

function StatusChip({ status }: { status: CellStatus }) {
  const s = STATUS[status];
  return (
    <span className={`${chip} ${s.className}`}>
      {s.icon === "ok" ? <CircleCheck aria-hidden="true" className="h-3 w-3" /> : s.icon === "warn" ? <CircleAlert aria-hidden="true" className="h-3 w-3" /> : null}
      {s.label}
    </span>
  );
}

function Cell({ cell }: { cell: BiosimilarCell }) {
  // Nothing to report: the note says so, without a "None named" line or a chip repeating it.
  if (cell.status === "no change" || cell.status === "no source") {
    return (
      <td className={td}>
        <p className="text-ink-faint">{cell.note}</p>
      </td>
    );
  }
  return (
    <td className={td}>
      <p className={cell.preferred ? "font-semibold text-ink" : "text-ink-faint"}>{cell.preferred || "No preferred product named"}</p>
      <p className="mt-1 text-xs text-ink-muted">{cell.note}</p>
      <p className="mt-1.5">
        <StatusChip status={cell.status} />
      </p>
    </td>
  );
}

/** The payer-by-product table; `columns` keeps only the drugs a page is about. */
export function PreferredTable({ map, columns }: { map: BiosimilarMap; columns?: BiosimilarColumn[] }) {
  const shown = columns ? BIOSIMILAR_DRUGS.filter((d) => columns.includes(d.id)) : BIOSIMILAR_DRUGS;
  return (
    <TableScroll label="Preferred biosimilars by payer">
      <table className={`w-full table-fixed border-collapse ${shown.length > 2 ? "min-w-[60rem]" : "min-w-[32rem]"}`}>
        <colgroup>
          <col className="w-44" />
          {shown.map((d) => (
            <col key={d.id} />
          ))}
        </colgroup>
        <caption className="sr-only">Preferred products by payer from January 1, 2027. Each cell gives the preferred products, what else the payer&apos;s document says, and whether it was confirmed.</caption>
        <thead>
          <tr>
            <th scope="col" className={th}>
              Payer (line)
            </th>
            {shown.map((d) => (
              <th key={d.id} scope="col" className={th}>
                {d.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {map.rows.map((r) => (
            <tr key={`${r.payer}|${r.scope ?? ""}`}>
              <th scope="row" className={`${td} text-left font-semibold text-ink`}>
                {r.payer}
                {r.scope ? <span className="mt-0.5 block text-xs font-normal text-ink-muted">{r.scope}</span> : null}
              </th>
              {shown.map((d) => (
                <Cell key={d.id} cell={r.cells[d.id]} />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}

export function PreferredBiosimilars({ map }: { map: BiosimilarMap }) {
  return (
    <div className="space-y-6">
      <PreferredTable map={map} />

      <Callout tone="info" title="Patients already on a product">
        {map.currentUsers}
      </Callout>

      {map.cautions.length ? (
        <Callout tone="warning" title="Payer documents that contradict themselves">
          <ul className="list-disc space-y-1 pl-5">
            {map.cautions.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </Callout>
      ) : null}

      <div>
        <h3 className="text-base font-semibold text-ink">Payers not in the table</h3>
        <ul className="mt-2 space-y-1.5 text-sm">
          {map.notMapped.map((n) => (
            <li key={n.payers}>
              <span className="font-semibold text-ink">{n.payers}:</span> <span className="text-ink-muted">{n.note}</span>
            </li>
          ))}
        </ul>
      </div>

      <div>
        <h3 className="text-base font-semibold text-ink">Sources</h3>
        <p className="mt-1 text-sm text-ink-muted">Opened on the payer&apos;s own site. Payer pages change; recheck a cell before acting on it.</p>
        <TableScroll label="Sources for the preferred biosimilar table" className="mt-2">
          <table className="w-full min-w-[40rem] border-collapse">
            <thead>
              <tr>
                <th scope="col" className={th}>
                  Payer
                </th>
                <th scope="col" className={th}>
                  Document
                </th>
                <th scope="col" className={th}>
                  Effective date shown
                </th>
              </tr>
            </thead>
            <tbody>
              {map.sources.map((s) => (
                <tr key={s.document}>
                  <td className={`${td} font-semibold text-ink`}>{s.payer}</td>
                  <td className={td}>
                    {s.link ? (
                      <a href={s.link.url} rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand underline">
                        {s.document} <ExternalLink aria-hidden="true" className="h-3 w-3 shrink-0" />
                      </a>
                    ) : (
                      <span className="text-ink">{s.document}</span>
                    )}
                  </td>
                  <td className={`${td} text-ink-muted`}>{s.effective}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </div>
    </div>
  );
}
