import type { ReactNode } from "react";

/**
 * A table on wide screens; on a phone each row becomes a card that repeats its column names, so nothing scrolls
 * sideways. The explicit ARIA roles keep the table readable to screen readers where CSS stops displaying it as one.
 * The first cell of each row is its header.
 */
export function StackTable({ caption, columns, rows }: { caption: string; columns: string[]; rows: { key: string; cells: ReactNode[] }[] }) {
  return (
    <table role="table" className="block w-full border-collapse text-sm md:table">
      <caption className="sr-only">{caption}</caption>
      <thead role="rowgroup" className="hidden md:table-header-group">
        <tr role="row">
          {columns.map((c) => (
            <th key={c} role="columnheader" scope="col" className="sticky top-0 bg-paper-sunken px-3 py-2.5 text-left text-xs font-semibold text-ink-muted">
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup" className="block md:table-row-group">
        {rows.map((r) => (
          <tr key={r.key} role="row" className="block border-t hairline px-3 py-3 first:border-t-0 md:table-row md:p-0">
            <th role="rowheader" scope="row" className="block pb-1.5 text-left align-top font-semibold text-ink md:table-cell md:border-t md:border-rule md:px-3 md:py-2.5">
              {r.cells[0]}
            </th>
            {r.cells.slice(1).map((cell, i) => (
              <td key={columns[i + 1]} role="cell" className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2 py-0.5 align-top text-ink md:table-cell md:border-t md:border-rule md:px-3 md:py-2.5">
                <span className="text-xs leading-5 text-ink-muted md:hidden">{columns[i + 1]}</span>
                <span className="min-w-0 break-words">{cell}</span>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
