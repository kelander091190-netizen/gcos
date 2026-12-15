"use client";

/** 平台任务详情：GET /platform/ops/tasks/:id + assign/start/complete/cancel 真实流转。 */
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, AlertTriangle, CheckCircle2 } from "lucide-react";
import { apiPost, csrfHeaders, API_PATHS, endpoint } from "@/lib/api-client";
import { useApiDetail } from "@/lib/use-api-list";
import { AsyncButton } from "@/components/ui/AsyncButton";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge, Card, CardBody } from "@/components/ui/primitives";
import { PermissionDeniedState, ResourceState } from "@/components/ui/ResourceState";

interface OpsTaskView {
  id: string;
  scope: string;
  taskType: string;
  title: string;
  state: string;
  priority: string;
  createdByRef: string;
  assigneeRef: string | null;
  source: string | null;
  relatedDisputeId: string | null;
  relatedRefundId: string | null;
  payload: Record<string, unknown>;
  dueAt: string | null;
  slaOverdue: boolean;
  createdAt: string;
  updatedAt: string;
}

function isPermissionError(error: string | null): boolean {
  const e = (error ?? "").toUpperCase();
  return ["FORBIDDEN", "PERMISSION", "UNAUTHORIZED", "403"].some((k) => e.includes(k));
}

export default function OpsTaskDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? "";
  const detail = useApiDetail<OpsTaskView>(
    id ? endpoint(API_PATHS.ops.platform_ops_tasks_id_get, { id }) : null,
  );
  const [assigneeRef, setAssigneeRef] = useState("");
  const [actionOk, setActionOk] = useState<string | null>(null);
  const t = detail.data;
  const path = (key: string) => endpoint(key, { id });

  const onSuccess = (label: string) => () => {
    setActionOk(`${label}已由服务端接受，任务事实已刷新。`);
    detail.reload();
  };

  return (
    <>
      <PageHeader
        title="任务详情"
        desc="真实 ops_task 事实与状态流转；每次动作写入 append-only 任务事件审计。"
        breadcrumb={["平台后台", "治理与运维", "任务中心", id]}
        cap="OPS"
      />
      <div className="mb-4">
        <Link href="/platform/ops/tasks" className="inline-flex items-center gap-1.5 text-[12px] text-slate-500 hover:text-ink"><ArrowLeft className="h-3.5 w-3.5" /> 返回任务中心</Link>
      </div>

      {detail.status === "error" && isPermissionError(detail.error) ? (
        <PermissionDeniedState
          error={detail.error}
          requestId={detail.requestId ?? undefined}
          onRetry={detail.reload}
          hint="读取任务需要平台 DISPUTE_READ 权限；当前会话无权查看，未展示任何任务事实。"
        />
      ) : (
        <ResourceState status={detail.status} error={detail.error} requestId={detail.requestId ?? undefined} onRetry={detail.reload} emptyLabel="服务端未返回该任务（不存在或无权访问）">
          {t && (
            <>
              <Card className="mt-5"><CardBody>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h1 className="text-lg font-bold text-ink">{t.title}</h1>
                  <div className="flex flex-wrap gap-2">
                    <Badge tone="slate">{t.state}</Badge>
                    <Badge tone={t.priority === "URGENT" || t.priority === "HIGH" ? "amber" : "slate"}>{t.priority}</Badge>
                    {t.slaOverdue && <Badge tone="red">SLA 已超时（服务端派生）</Badge>}
                  </div>
                </div>
                <div className="mt-4 grid gap-3 text-[12px] sm:grid-cols-2 lg:grid-cols-4">
                  {[
                    ["任务 ID", t.id], ["类型", t.taskType], ["作用域", t.scope], ["来源", t.source ?? "—"],
                    ["创建者", t.createdByRef], ["分派对象", t.assigneeRef ?? "—"], ["截止 (UTC)", t.dueAt ?? "—"], ["更新时间", t.updatedAt],
                  ].map(([k, v]) => (
                    <div key={k} className="rounded-lg bg-slate-50 p-3"><div className="text-[10.5px] text-slate-400">{k}</div><div className="mt-0.5 break-all font-mono text-[11.5px] text-ink">{v}</div></div>
                  ))}
                </div>
                <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-slate-500">
                  {t.relatedDisputeId && <Link href={`/platform/disputes/${encodeURIComponent(t.relatedDisputeId)}`} className="text-brand-600 hover:underline">关联争议 {t.relatedDisputeId}</Link>}
                  {t.relatedRefundId && <span>关联退款 {t.relatedRefundId}</span>}
                </div>
              </CardBody></Card>

              <Card className="mt-4"><CardBody>
                <h2 className="text-[13px] font-semibold text-ink">任务载荷（服务端原样）</h2>
                <pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-slate-50 p-3 text-[10.5px] leading-5 text-slate-600">
                  {JSON.stringify(t.payload, null, 2)}
                </pre>
              </CardBody></Card>

              <Card className="mt-4"><CardBody>
                <div className="flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-slate-400" /><h2 className="text-[13px] font-semibold text-ink">状态流转</h2></div>
                <p className="mt-1 text-[11px] leading-5 text-slate-500">动作需要平台 PLATFORM_DECIDE 权限；合法流转由服务端状态机裁决，非法流转或权限不足会显示服务端错误，不会伪造成功。</p>
                <label className="mt-3 block">
                  <span className="mb-1 block text-xs font-medium text-slate-700">分派对象（26 位 ULID）*</span>
                  <input
                    value={assigneeRef}
                    onChange={(e) => setAssigneeRef(e.target.value)}
                    minLength={26}
                    maxLength={26}
                    placeholder="服务端已知 app_user id"
                    className="h-10 w-full rounded-lg border border-surface-line px-3 font-mono text-[12px]"
                  />
                </label>
                <div className="mt-3 flex flex-wrap gap-3">
                  <AsyncButton
                    variant="secondary"
                    disabled={assigneeRef.trim().length !== 26}
                    action={() => apiPost(path(API_PATHS.ops.platform_ops_tasks_id_assign_post), { assigneeRef: assigneeRef.trim() }, csrfHeaders())}
                    onSuccess={onSuccess("分派")}
                  >分派 / 领取</AsyncButton>
                  <AsyncButton variant="secondary" action={() => apiPost(path(API_PATHS.ops.platform_ops_tasks_id_start_post), {}, csrfHeaders())} onSuccess={onSuccess("开始处理")}>开始处理</AsyncButton>
                  <AsyncButton action={() => apiPost(path(API_PATHS.ops.platform_ops_tasks_id_complete_post), {}, csrfHeaders())} onSuccess={onSuccess("完成")}>完成任务</AsyncButton>
                  <AsyncButton
                    variant="danger"
                    confirmText="确认取消该任务？"
                    action={() => apiPost(path(API_PATHS.ops.platform_ops_tasks_id_cancel_post), {}, csrfHeaders())}
                    onSuccess={onSuccess("取消")}
                  >取消任务</AsyncButton>
                </div>
                {actionOk && (
                  <div className="mt-3 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-[11.5px] leading-5 text-emerald-800" role="status">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {actionOk}
                  </div>
                )}
              </CardBody></Card>
            </>
          )}
        </ResourceState>
      )}
    </>
  );
}
