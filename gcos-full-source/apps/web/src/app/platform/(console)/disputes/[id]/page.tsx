"use client";

/** 平台争议详情：GET /platform/ops/disputes/:id + 真实状态流转端点。 */
import { use, useState } from "react";
import { Badge, Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { ResourceState } from "@/components/ui/ResourceState";
import { AsyncButton } from "@/components/ui/AsyncButton";
import { DetailScaffold, DetailSection, FieldList } from "@/components/domain/DetailScaffold";
import { useApiDetail } from "@/lib/use-api-list";
import { API_PATHS, endpoint, apiPost } from "@/lib/api-client";

export default function DisputeDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const detail = useApiDetail<Record<string, unknown>>(endpoint(API_PATHS.ops.platform_ops_disputes_id_get, { id }));
  const [reason, setReason] = useState("");
  const [tenantId, setTenantId] = useState("");
  const [decision, setDecision] = useState<"RESOLVED_BUYER" | "RESOLVED_MERCHANT">("RESOLVED_BUYER");

  return (
    <DetailScaffold
      backHref="/platform/disputes" backLabel="返回争议列表"
      title={`争议 ${id}`} desc="真实争议记录与证据链；裁决受服务端状态机约束。"
      breadcrumb={["平台后台", "争议处理", id]}
      status={<Badge tone="slate">{String(detail.data?.status ?? "—")}</Badge>}
      main={
        <ResourceState status={detail.status} error={detail.error} requestId={detail.requestId ?? undefined} onRetry={detail.reload} emptyLabel={`未找到争议 ${id}`}>
          <>
            <DetailSection title="服务端事实" desc="GET /platform/ops/disputes/:id">
              <Card><CardBody><FieldList rows={[
                { k: "争议 ID", v: id },
                ...Object.entries(detail.data ?? {}).filter(([, v]) => v === null || ["string", "number", "boolean"].includes(typeof v)).map(([k, v]) => ({ k, v: String(v) })),
              ]} /></CardBody></Card>
            </DetailSection>
            <DetailSection title="证据审核" desc="GET 详情 evidence[] + POST .../request-evidence（要求补充）">
              <Card><CardBody className="space-y-3">
                {Array.isArray(detail.data?.evidence) && detail.data.evidence.length > 0 ? (
                  <ul className="space-y-2">
                    {(detail.data.evidence as Array<Record<string, unknown>>).map((e, i) => (
                      <li key={i} className="rounded-lg border border-surface-line p-3 text-[11.5px] leading-5 text-slate-600">
                        <div className="flex flex-wrap justify-between gap-2">
                          <span className="font-medium text-ink">{String(e.authorScope ?? "—")}</span>
                          <span className="font-mono text-[10px] text-slate-400">{String(e.createdAt ?? "—")} · {String(e.sha256 ?? "").slice(0, 16)}…</span>
                        </div>
                        <div className="mt-1 whitespace-pre-wrap">{String(e.content ?? "")}</div>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-[12px] text-slate-400">服务端未返回证据记录。</p>}
                <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="要求补充证据的理由（至少 3 字符）" className="h-10 w-full rounded-lg border border-surface-line px-3 text-sm" />
                <AsyncButton variant="secondary" disabled={reason.trim().length < 3} action={() => apiPost(endpoint(API_PATHS.ops.platform_ops_disputes_id_request_evidence_post, { id }), { reason })} onSuccess={() => detail.reload()}>要求补充证据</AsyncButton>
              </CardBody></Card>
            </DetailSection>
            <DetailSection title="关联租户" desc="POST /platform/ops/disputes/:id/link-tenant">
              <Card><CardBody className="space-y-3">
                <input value={tenantId} onChange={(e) => setTenantId(e.target.value)} placeholder="tenantId" className="h-10 w-full rounded-lg border border-surface-line px-3 text-sm" />
                <AsyncButton variant="secondary" disabled={tenantId.trim().length === 0 || reason.trim().length < 3} action={() => apiPost(endpoint(API_PATHS.ops.platform_ops_disputes_id_link_tenant_post, { id }), { tenantId: tenantId.trim(), reason })} onSuccess={() => detail.reload()}>关联租户</AsyncButton>
              </CardBody></Card>
            </DetailSection>
            <DetailSection title="状态流转" desc="POST /platform/ops/disputes/:id/{under-review|resolve|close}">
              <Card><CardBody className="space-y-3">
                <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="理由（至少 3 字符）" className="h-10 w-full rounded-lg border border-surface-line px-3 text-sm" />
                <select value={decision} onChange={(e) => setDecision(e.target.value as typeof decision)} className="h-10 w-full rounded-lg border border-surface-line px-3 text-sm">
                  <option value="RESOLVED_BUYER">RESOLVED_BUYER</option>
                  <option value="RESOLVED_MERCHANT">RESOLVED_MERCHANT</option>
                </select>
                <div className="flex flex-wrap gap-3">
                  <AsyncButton variant="secondary" action={() => apiPost(endpoint(API_PATHS.ops.platform_ops_disputes_id_under_review_post, { id }), { reason })} onSuccess={() => detail.reload()}>进入复核</AsyncButton>
                  <AsyncButton action={() => apiPost(endpoint(API_PATHS.ops.platform_ops_disputes_id_resolve_post, { id }), { reason, decision })} onSuccess={() => detail.reload()}>裁决</AsyncButton>
                  <AsyncButton variant="danger" action={() => apiPost(endpoint(API_PATHS.ops.platform_ops_disputes_id_close_post, { id }), { reason })} onSuccess={() => detail.reload()}>关闭</AsyncButton>
                </div>
              </CardBody></Card>
            </DetailSection>
          </>
        </ResourceState>
      }
      aside={<Card><CardHeader title="边界" /><CardBody className="text-[12px] text-slate-500">终态不可变；任何非法流转由服务端拒绝，前端不预演结果。</CardBody></Card>}
    />
  );
}
