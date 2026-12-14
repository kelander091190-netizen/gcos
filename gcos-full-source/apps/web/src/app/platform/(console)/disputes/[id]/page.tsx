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
