"use client";

/** 事故详情：GET /platform/ops/incidents/:id + POST /:id/transitions（真实 operationId）。 */
import { use, useState } from "react";
import { Badge, Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { ResourceState } from "@/components/ui/ResourceState";
import { AsyncButton } from "@/components/ui/AsyncButton";
import { DetailScaffold, DetailSection, FieldList } from "@/components/domain/DetailScaffold";
import { useApiDetail } from "@/lib/use-api-list";
import { API_PATHS, apiPost, csrfHeaders, endpoint } from "@/lib/api-client";

const STATES = ["DETECTED", "ACKNOWLEDGED", "INVESTIGATING", "MITIGATING", "RESOLVED", "POSTMORTEM", "CLOSED"] as const;

export default function IncidentDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const detail = useApiDetail<Record<string, unknown>>(endpoint(API_PATHS.incident.platform_ops_incidents_id_get, { id }));
  const [to, setTo] = useState<(typeof STATES)[number]>("ACKNOWLEDGED");
  const [reason, setReason] = useState("");

  return (
    <DetailScaffold
      backHref="/platform/incidents" backLabel="返回事故列表"
      title={String(detail.data?.title ?? `事故 ${id}`)}
      desc="GET /platform/ops/incidents/:id · SLA 状态由服务端计算"
      breadcrumb={["平台后台", "事故中心", id]}
      status={<Badge tone="slate">{String(detail.data?.status ?? "—")}</Badge>}
      main={
        <ResourceState status={detail.status} error={detail.error} requestId={detail.requestId ?? undefined} onRetry={detail.reload} emptyLabel={`未找到事故 ${id}`}>
          <>
            <DetailSection title="事故事实" desc="仅显示服务端返回字段">
              <Card><CardBody><FieldList rows={[
                { k: "事故 ID", v: id },
                ...Object.entries(detail.data ?? {}).filter(([, v]) => v === null || ["string", "number", "boolean"].includes(typeof v)).map(([k, v]) => ({ k, v: String(v) })),
              ]} /></CardBody></Card>
            </DetailSection>
            <DetailSection title="状态流转" desc="POST /platform/ops/incidents/:id/transitions">
              <Card><CardBody className="space-y-3">
                <select value={to} onChange={(e) => setTo(e.target.value as typeof to)} className="h-10 w-full rounded-lg border border-surface-line px-3 text-sm">
                  {STATES.map((s) => <option key={s}>{s}</option>)}
                </select>
                <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="流转理由" className="h-10 w-full rounded-lg border border-surface-line px-3 text-sm" />
                <AsyncButton disabled={reason.trim().length < 2} action={() => apiPost(endpoint(API_PATHS.incident.platform_ops_incidents_id_transitions_post, { id }), { to, reason }, csrfHeaders())} onSuccess={() => detail.reload()}>应用流转</AsyncButton>
              </CardBody></Card>
            </DetailSection>
          </>
        </ResourceState>
      }
      aside={<Card><CardHeader title="请求追踪" /><CardBody className="font-mono text-[11px] text-slate-500">request_id: {detail.requestId ?? "client"}</CardBody></Card>}
    />
  );
}
