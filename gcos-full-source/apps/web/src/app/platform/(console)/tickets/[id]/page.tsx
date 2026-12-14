"use client";

/** 平台工单详情：GET /platform/ops/tickets/:id + 真实回复/分派/状态流转。 */
import { use, useState } from "react";
import { Badge, Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { ResourceState } from "@/components/ui/ResourceState";
import { AsyncButton } from "@/components/ui/AsyncButton";
import { DetailScaffold, DetailSection, FieldList } from "@/components/domain/DetailScaffold";
import { useApiDetail } from "@/lib/use-api-list";
import { API_PATHS, endpoint, apiPost } from "@/lib/api-client";

export default function PlatformTicketDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const detail = useApiDetail<Record<string, unknown>>(endpoint(API_PATHS.ops.platform_ops_tickets_id_get, { id }));
  const [body, setBody] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [reason, setReason] = useState("");

  return (
    <DetailScaffold
      backHref="/platform/tickets" backLabel="返回工单列表"
      title={`工单 ${id}`} desc="真实的跨角色工单视图；动作以服务端状态机为准。"
      breadcrumb={["平台后台", "工单处理", id]}
      status={<Badge tone="slate">{String(detail.data?.status ?? "—")}</Badge>}
      main={
        <ResourceState status={detail.status} error={detail.error} requestId={detail.requestId ?? undefined} onRetry={detail.reload} emptyLabel={`未找到工单 ${id}`}>
          <>
            <DetailSection title="工单事实" desc="GET /platform/ops/tickets/:id">
              <Card><CardBody><FieldList rows={[
                { k: "工单 ID", v: id },
                ...Object.entries(detail.data ?? {}).filter(([, v]) => v === null || ["string", "number", "boolean"].includes(typeof v)).map(([k, v]) => ({ k, v: String(v) })),
              ]} /></CardBody></Card>
            </DetailSection>
            <DetailSection title="处理动作" desc="POST /platform/ops/tickets/:id/{reply|assign|start|resolve|close|reopen}">
              <Card><CardBody className="space-y-3">
                <input value={body} onChange={(e) => setBody(e.target.value)} placeholder="回复内容" className="h-10 w-full rounded-lg border border-surface-line px-3 text-sm" />
                <input value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} placeholder="分派对象 userId" className="h-10 w-full rounded-lg border border-surface-line px-3 text-sm" />
                <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="理由（重开/解决/关闭）" className="h-10 w-full rounded-lg border border-surface-line px-3 text-sm" />
                <div className="flex flex-wrap gap-3">
                  <AsyncButton variant="secondary" action={() => apiPost(endpoint(API_PATHS.ops.platform_ops_tickets_id_reply_post, { id }), { body })} onSuccess={() => detail.reload()}>回复</AsyncButton>
                  <AsyncButton variant="secondary" action={() => apiPost(endpoint(API_PATHS.ops.platform_ops_tickets_id_assign_post, { id }), { assigneeId })} onSuccess={() => detail.reload()}>分派</AsyncButton>
                  <AsyncButton variant="secondary" action={() => apiPost(endpoint(API_PATHS.ops.platform_ops_tickets_id_start_post, { id }))} onSuccess={() => detail.reload()}>开始处理</AsyncButton>
                  <AsyncButton action={() => apiPost(endpoint(API_PATHS.ops.platform_ops_tickets_id_resolve_post, { id }), { reason })} onSuccess={() => detail.reload()}>解决</AsyncButton>
                  <AsyncButton variant="danger" action={() => apiPost(endpoint(API_PATHS.ops.platform_ops_tickets_id_close_post, { id }), { reason })} onSuccess={() => detail.reload()}>关闭</AsyncButton>
                  <AsyncButton variant="secondary" action={() => apiPost(endpoint(API_PATHS.ops.platform_ops_tickets_id_reopen_post, { id }), { reason })} onSuccess={() => detail.reload()}>重开</AsyncButton>
                </div>
              </CardBody></Card>
            </DetailSection>
          </>
        </ResourceState>
      }
      aside={<Card><CardHeader title="请求追踪" /><CardBody className="font-mono text-[11px] text-slate-500">request_id: {detail.requestId ?? "client"}</CardBody></Card>}
    />
  );
}
