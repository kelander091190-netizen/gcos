"use client";

/** 平台操作审计：GET /platform/ops/audit（append-only，平台权限）。 */
import Link from "next/link";
import { AlertTriangle, ScrollText } from "lucide-react";
import { API_PATHS } from "@/lib/api-client";
import { useApiList } from "@/lib/use-api-list";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardBody } from "@/components/ui/primitives";
import { ResourceState } from "@/components/ui/ResourceState";
import { CapabilityBanner } from "@/components/ui/Capability";

export default function OperationsAuditPage() {
  const { rows, status, error, requestId, reload } = useApiList<Record<string, unknown>>(
    API_PATHS.ops.platform_ops_audit_get,
  );
  const fields = ["createdAt", "actorScope", "actorId", "action", "targetId", "outcome", "reason"];
  return (
    <>
      <PageHeader
        title="操作审计"
        desc="平台内部运营 append-only 审计条目；只展示服务端返回的字段，不聚合、不改写。"
        breadcrumb={["平台后台", "治理与运维", "操作审计"]}
        cap="AUDIT"
      />
      <CapabilityBanner cap="AUDIT" detail="审计条目为 append-only 事实；权限不足时显示权限态，不伪装为空列表。" />
      <ResourceState status={status} error={error} requestId={requestId ?? undefined} onRetry={reload} emptyLabel="服务端未返回审计条目">
        {rows.length === 0 ? (
          <Card className="mt-5"><CardBody className="flex flex-col items-center gap-2 py-12 text-slate-400"><ScrollText className="h-6 w-6" /><span className="text-[12px]">暂无审计条目</span></CardBody></Card>
        ) : (
          <Card className="mt-5"><CardBody className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-[12px]">
              <thead className="border-b border-surface-line text-[11px] text-slate-400">
                <tr>{fields.map((f) => <th key={f} className="px-3 py-2 font-medium">{f}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-surface-line">
                {rows.map((r, i) => (
                  <tr key={i} className="align-top">
                    {fields.map((f) => <td key={f} className="px-3 py-2 font-mono text-[11px] text-slate-600">{r[f] === undefined || r[f] === null ? "—" : String(r[f])}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </CardBody></Card>
        )}
      </ResourceState>
      <div className="mt-4 flex items-center gap-2 text-[10.5px] text-slate-400"><AlertTriangle className="h-3.5 w-3.5" /> 数据源：GET /platform/ops/audit · 权限不足态由 ResourceState/平台守卫呈现<Link href="/platform/audit" className="ml-2 text-brand-600 hover:underline">查看权限审计</Link></div>
    </>
  );
}
