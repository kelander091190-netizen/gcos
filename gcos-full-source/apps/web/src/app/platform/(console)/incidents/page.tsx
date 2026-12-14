"use client";

/** 事故中心：GET /platform/ops/incidents + POST /platform/ops/incidents（真实 operationId）。 */
import { useState } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardHeader, CardBody, Badge } from "@/components/ui/primitives";
import { AsyncButton } from "@/components/ui/AsyncButton";
import { ApiTable } from "@/components/domain/ApiTable";
import { apiPost, API_PATHS, csrfHeaders } from "@/lib/api-client";

const SEVERITIES = ["SEV1", "SEV2", "SEV3", "SEV4"] as const;

export default function IncidentsPage() {
  const [title, setTitle] = useState("");
  const [severity, setSeverity] = useState<(typeof SEVERITIES)[number]>("SEV3");
  const [reason, setReason] = useState("");
  const [createdId, setCreatedId] = useState("");

  return (
    <>
      <PageHeader title="事故中心" desc="事故列表与创建来自 GET/POST /platform/ops/incidents。" breadcrumb={["平台后台", "系统", "事故中心"]} cap="OPS" />
      <Card className="mb-5">
        <CardHeader title="登记事故" desc="POST /platform/ops/incidents · 需要写角色与 CSRF" />
        <CardBody className="space-y-3">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="事故标题" className="h-10 w-full rounded-lg border border-surface-line px-3 text-sm" />
          <div className="flex flex-wrap gap-3">
            <select value={severity} onChange={(e) => setSeverity(e.target.value as typeof severity)} className="h-10 rounded-lg border border-surface-line px-3 text-sm">
              {SEVERITIES.map((s) => <option key={s}>{s}</option>)}
            </select>
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="登记理由（可选）" className="h-10 flex-1 rounded-lg border border-surface-line px-3 text-sm" />
            <AsyncButton action={() => apiPost<{ id?: string; incident_id?: string }>(API_PATHS.incident.platform_ops_incidents_post, { title, severity, reason }, csrfHeaders())
              .then((res) => {
                if (res.ok) { setCreatedId(String(res.data?.id ?? res.data?.incident_id ?? "")); setTitle(""); }
                return res;
              })}>登记</AsyncButton>
          </div>
          {createdId && <div className="text-[12px] text-down">已创建事故 <Link href={`/platform/incidents/${encodeURIComponent(createdId)}`} className="text-brand-600 hover:underline">{createdId}</Link></div>}
        </CardBody>
      </Card>
      <ApiTable
        path={API_PATHS.incident.platform_ops_incidents_get}
        labels={["编号", "标题", "等级", "状态", "检测时间"]}
        fields={["id", "title", "severity", "status", "detected_at"]}
        onRowClick={(row) => { window.location.href = `/platform/incidents/${encodeURIComponent(String(row.id ?? row.incident_id ?? ""))}`; }}
      />
      <div className="mt-4 flex gap-2 text-[11px] text-slate-400"><Badge tone="slate">DETECTED</Badge><Badge tone="amber">INVESTIGATING</Badge><Badge tone="green">RESOLVED</Badge> 状态以服务端为准。</div>
    </>
  );
}
