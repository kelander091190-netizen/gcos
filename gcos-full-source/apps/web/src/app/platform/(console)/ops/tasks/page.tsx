"use client";

/**
 * 平台任务中心列表：GET /platform/ops/tasks（真实 0048 ops_task）。
 * 只接受 server DTO 允许的 state/priority/assigneeRef/limit/offset；
 * slaOverdue 由服务端派生，前端不按时间自算，也不渲染任何静态任务数组。
 */
import Link from "next/link";
import { useState } from "react";
import { AlertTriangle, Inbox } from "lucide-react";
import { API_PATHS, endpoint } from "@/lib/api-client";
import { useApiList } from "@/lib/use-api-list";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge, Button, Card, CardBody } from "@/components/ui/primitives";
import { PermissionDeniedState, ResourceState } from "@/components/ui/ResourceState";
import { CapabilityBanner } from "@/components/ui/Capability";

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
  dueAt: string | null;
  slaOverdue: boolean;
  createdAt: string;
  updatedAt: string;
}

const STATES = ["OPEN", "ASSIGNED", "IN_PROGRESS", "DONE", "CANCELLED"] as const;
const PRIORITIES = ["LOW", "NORMAL", "HIGH", "URGENT"] as const;
const PAGE_SIZE = 20;

function isPermissionError(error: string | null): boolean {
  const e = (error ?? "").toUpperCase();
  return ["FORBIDDEN", "PERMISSION", "UNAUTHORIZED", "403"].some((k) => e.includes(k));
}

function stateTone(state: string): "slate" | "brand" | "green" | "amber" | "red" {
  if (state === "DONE") return "green";
  if (state === "CANCELLED") return "red";
  if (state === "IN_PROGRESS") return "brand";
  if (state === "ASSIGNED") return "amber";
  return "slate";
}

export default function OpsTasksPage() {
  const [state, setState] = useState("");
  const [priority, setPriority] = useState("");
  const [assigneeRef, setAssigneeRef] = useState("");
  const [offset, setOffset] = useState(0);

  const params = new URLSearchParams();
  if (state) params.set("state", state);
  if (priority) params.set("priority", priority);
  if (assigneeRef.trim().length === 26) params.set("assigneeRef", assigneeRef.trim());
  params.set("limit", String(PAGE_SIZE));
  params.set("offset", String(offset));
  const path = `${API_PATHS.ops.platform_ops_tasks_get}?${params.toString()}`;

  const { rows, status, error, requestId, reload } = useApiList<OpsTaskView>(path);
  const hasMore = rows.length === PAGE_SIZE;

  return (
    <>
      <PageHeader
        title="任务中心"
        desc="真实 ops_task 列表与服务端派生 SLA 超时标识；可按状态/优先级筛选并分页。"
        breadcrumb={["平台后台", "治理与运维", "任务中心"]}
        cap="OPS"
        actions={<Badge tone="slate">0048 ops_task</Badge>}
      />
      <CapabilityBanner cap="OPS" detail="任务 SLA 超时由服务端 slaOverdue 派生；本页不自行计算超时，不展示示例任务。" />

      <Card className="mt-5">
        <CardBody>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-700">状态</span>
              <select value={state} onChange={(e) => { setState(e.target.value); setOffset(0); }} className="h-10 w-full rounded-lg border border-surface-line px-3 text-[13px]">
                <option value="">全部状态</option>
                {STATES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-700">优先级</span>
              <select value={priority} onChange={(e) => { setPriority(e.target.value); setOffset(0); }} className="h-10 w-full rounded-lg border border-surface-line px-3 text-[13px]">
                <option value="">全部优先级</option>
                {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-700">分派对象（26 位 ULID，可选）</span>
              <input
                value={assigneeRef}
                onChange={(e) => { setAssigneeRef(e.target.value); setOffset(0); }}
                maxLength={26}
                placeholder="留空不过滤"
                className="h-10 w-full rounded-lg border border-surface-line px-3 font-mono text-[12px]"
              />
              {assigneeRef.trim() && assigneeRef.trim().length !== 26 && (
                <span className="mt-1 block text-[10.5px] text-amber-600">长度不足 26 位时不会作为筛选条件发送</span>
              )}
            </label>
            <div className="flex items-end gap-2">
              <Button variant="secondary" onClick={reload}>刷新</Button>
              <Button variant="secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>上一页</Button>
              <Button variant="secondary" disabled={!hasMore} onClick={() => setOffset(offset + PAGE_SIZE)}>下一页</Button>
            </div>
          </div>
        </CardBody>
      </Card>

      {isPermissionError(error) ? (
        <div className="mt-5">
          <PermissionDeniedState
            error={error}
            requestId={requestId ?? undefined}
            onRetry={reload}
            hint="任务中心列表需要平台 DISPUTE_READ 权限；当前会话无权查看，未展示任何任务记录。"
          />
        </div>
      ) : (
        <ResourceState status={status} error={error} requestId={requestId ?? undefined} onRetry={reload} emptyLabel="服务端未返回任务（或当前筛选条件下没有任务）">
          {rows.length === 0 ? (
            <Card className="mt-5"><CardBody className="flex flex-col items-center gap-2 py-12 text-slate-400"><Inbox className="h-6 w-6" /><span className="text-[12px]">当前条件下暂无任务</span></CardBody></Card>
          ) : (
            <Card className="mt-5"><CardBody className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-[12px]">
                <thead className="border-b border-surface-line text-[11px] text-slate-400">
                  <tr><th className="px-3 py-2">任务</th><th className="px-3 py-2">类型</th><th className="px-3 py-2">状态</th><th className="px-3 py-2">优先级</th><th className="px-3 py-2">分派</th><th className="px-3 py-2">SLA</th><th className="px-3 py-2">更新</th></tr>
                </thead>
                <tbody className="divide-y divide-surface-line">
                  {rows.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50/60">
                      <td className="px-3 py-3">
                        <Link href={`/platform/ops/tasks/${encodeURIComponent(t.id)}`} className="text-[12.5px] font-medium text-brand-600 hover:underline">{t.title}</Link>
                        <div className="mt-0.5 font-mono text-[10px] text-slate-400">{t.id}</div>
                      </td>
                      <td className="px-3 py-3 text-slate-600">{t.taskType}</td>
                      <td className="px-3 py-3"><Badge tone={stateTone(t.state)}>{t.state}</Badge></td>
                      <td className="px-3 py-3 text-slate-600">{t.priority}</td>
                      <td className="px-3 py-3 font-mono text-[10.5px] text-slate-500">{t.assigneeRef ?? "—"}</td>
                      <td className="px-3 py-3">
                        {t.slaOverdue ? <Badge tone="red">已超时</Badge> : <span className="text-[11px] text-slate-400">{t.dueAt ? "未超时" : "无截止"}</span>}
                      </td>
                      <td className="px-3 py-3 text-[11px] text-slate-400">{t.updatedAt}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                <span>offset {offset} · 本页 {rows.length} 条</span>
                <span>数据源：{endpoint(API_PATHS.ops.platform_ops_tasks_get, {})}</span>
              </div>
            </CardBody></Card>
          )}
        </ResourceState>
      )}

      <div className="mt-4 flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-[11px] leading-5 text-slate-500">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>权限不足时显示权限态而非空列表；所有状态流转仅在详情页由服务端裁决，本页不提供批量伪造操作。</span>
      </div>
    </>
  );
}
