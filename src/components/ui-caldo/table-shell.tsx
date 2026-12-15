import type { ReactNode } from "react";

export type Column = {
  label: ReactNode;
  /** `hide-s` (hidden under 760px), `nw` (no wrap), `num`. */
  className?: string;
};

/** Table in a panel (app-v3.html `.panel > table.tbl`). Children are the body `<tr>`s. */
export function TableShell({
  columns,
  label,
  children,
}: {
  columns: Column[];
  /** Accessible name of the table. */
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="panel tbl-p">
      <table className="tbl" aria-label={label}>
        <thead>
          <tr>
            {columns.map((c, i) => (
              <th key={i} className={c.className} scope="col">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
