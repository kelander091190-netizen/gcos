"use client";

/** 统一真实 API 表格：四态 + 服务端字段，零示例数据。 */
import { Card, CardHeader, Badge } from "@/components/ui/primitives";
import { DataTable, TableRow } from "@/components/ui/DataTable";
import { ResourceState } from "@/components/ui/ResourceState";
import { useApiList } from "@/lib/use-api-list";

export function ApiTable({
  path,
  labels,
  fields,
  emptyLabel,
  onRowClick,
  title,
  desc,
}: {
  path: string;
  labels: string[];
  fields: string[];
  emptyLabel?: string;
  onRowClick?: (row: Record<string, unknown>) => void;
  title?: string;
  desc?: string;
}) {
  const { rows, status, error, requestId, reload } = useApiList<Record<string, unknown>>(path);
  const cell = (row: Record<string, unknown>, field: string) => {
    const v = row?.[field];
    if (v === undefined || v === null || v === "") return "—";
    if (typeof v === "object") return JSON.stringify(v).slice(0, 80);
    return String(v);
  };
  return (
    <Card>
      {title && <CardHeader title={title} desc={desc} />}
      <ResourceState
        status={rows.length === 0 && status === "ready" ? "empty" : status}
        error={error}
        requestId={requestId ?? undefined}
        onRetry={reload}
        emptyLabel={emptyLabel}
      >
        <DataTable columns={labels.map((label) => ({ key: label, label }))}>
          {rows.map((row, i) => (
            <TableRow key={i} onClick={onRowClick ? () => onRowClick(row) : undefined}>
              {fields.map((field, j) => (
                <td
                  key={field}
                  className={`whitespace-nowrap px-5 py-3 ${j === 0 ? "font-medium text-ink" : "text-slate-600"}`}
                >
                  {j === fields.length - 1 ? <Badge tone="slate">{cell(row, field)}</Badge> : cell(row, field)}
                </td>
              ))}
            </TableRow>
          ))}
        </DataTable>
      </ResourceState>
      <div className="border-t border-surface-line px-5 py-3 text-[11px] text-slate-400">
        真实后端数据 · GET {path} · 共 {rows.length} 条
      </div>
    </Card>
  );
}
