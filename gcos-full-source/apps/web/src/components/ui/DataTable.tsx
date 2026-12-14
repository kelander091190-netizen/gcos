import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type ColumnDef = { key: string; label: string; className?: string } | string;

function normalize(columns: ColumnDef[]) {
  return columns.map((c, i) =>
    typeof c === "string" ? { key: `c-${i}-${c}`, label: c, className: undefined } : c
  );
}

export function DataTable({
  columns,
  children,
  empty,
}: {
  columns: ColumnDef[];
  children: ReactNode;
  empty?: ReactNode;
}) {
  const cols = normalize(columns);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-[13px]">
        <thead>
          <tr className="border-b border-surface-line bg-slate-50/70 text-[11px] font-medium text-slate-500">
            {cols.map((c) => (
              <th key={c.key} className={cn("px-5 py-2.5 whitespace-nowrap", c.className)}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {children}
        </tbody>
      </table>
      {empty && <div className="p-5">{empty}</div>}
    </div>
  );
}

export function TableRow({ children, className, onClick }: { children: ReactNode; className?: string; onClick?: () => void }) {
  return (
    <tr
      onClick={onClick}
      className={cn("border-b border-surface-line/70 last:border-0 hover:bg-slate-50/50 transition", onClick && "cursor-pointer", className)}
    >
      {children}
    </tr>
  );
}
