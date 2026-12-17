"use client";

/**
 * 商户售后工单（真实写操作）。
 *
 * 后端权威：`apps/api/src/ops/merchant-ops.controller.ts`
 * - `GET  /merchant/ops/tickets`             → 本店工单列表（ownerScope=MERCHANT）
 * - `GET  /merchant/ops/tickets/:id`         → 本店工单详情（含 replies[]）
 * - `POST /merchant/ops/tickets`             → body `{subject(2..200), body(3..4000), idempotencyKey?}`
 * - `POST /merchant/ops/tickets/:id/reply`   → body `{body(1..4000)}`
 * - `POST /merchant/ops/tickets/:id/reopen`  → body `{reason(3..500)}`
 * 全部走商户 cookie session；写操作带 CSRF header；服务端按 RLS 限定本店。
 *
 * TicketView: { id, ownerScope, subject, body, status, assigneeId, replies[], createdAt, updatedAt }
 * 状态：OPEN/ASSIGNED/IN_PROGRESS/WAITING_CUSTOMER/RESOLVED/CLOSED/REOPEN；重开仅 RESOLVED/CLOSED 显示。
 */
import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge, Button, Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { PermissionDeniedState, ResourceState } from "@/components/ui/ResourceState";
import { StatusBadge } from "@/components/media/MediaKit";
import { apiGet, apiPost, csrfHeaders } from "@/lib/api-client";
import { isPermissionDenied } from "@/lib/platform-permissions";

type Row = Record<string, unknown>;
type Status = "loading" | "error" | "empty" | "ready";

function text(row: Row | null, key: string): string {
  if (!row || !Object.prototype.hasOwnProperty.call(row, key) || row[key] === undefined) return "服务端未返回";
  const value = row[key];
  if (value === null) return "null";
  if (Array.isArray(value)) return `${value.length} 条`;
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

function newIdempotencyKey(): string {
  const raw = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `merchant-ticket-${raw.replace(/[^A-Za-z0-9._:-]/g, "")}`.slice(0, 128);
}

export default function MerchantTicketsPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState("");
  const [requestId, setRequestId] = useState("");
  const [denied, setDenied] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [selected, setSelected] = useState<Row | null>(null);
  const [detailError, setDetailError] = useState("");
  const [replyBody, setReplyBody] = useState("");
  const [reopenReason, setReopenReason] = useState("");
  const [createForm, setCreateForm] = useState({ subject: "", body: "" });
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [actionResult, setActionResult] = useState<unknown>(null);
  const [actionRid, setActionRid] = useState("");

  const load = useCallback(() => {
    let cancelled = false;
    setStatus("loading");
    setError("");
    setDenied(false);
    void apiGet<unknown>("/merchant/ops/tickets").then((result) => {
      if (cancelled) return;
      if (!result.ok) {
        if (isPermissionDenied(result)) setDenied(true);
        setStatus("error");
        setError(`${result.error.code}: ${result.error.message}`);
        setRequestId(result.error.request_id);
        return;
      }
      const data = result.data;
      const list = Array.isArray(data) ? data : data && typeof data === "object" && Array.isArray((data as Row).items) ? ((data as Row).items as Row[]) : null;
      if (!list) {
        setStatus("error");
        setError("契约不符：工单列表未返回数组（fail-closed）");
        setRequestId(result.request_id);
        return;
      }
      setRows(list as Row[]);
      setRequestId(result.request_id);
      setStatus(list.length === 0 ? "empty" : "ready");
    });
    return () => { cancelled = true; };
  }, [nonce]);

  useEffect(load, [load]);

  const openDetail = async (id: string) => {
    setDetailError("");
    const result = await apiGet<unknown>(`/merchant/ops/tickets/${encodeURIComponent(id)}`);
    if (!result.ok) {
      setDetailError(`${result.error.code}: ${result.error.message}（request_id: ${result.error.request_id}）`);
      return;
    }
    setSelected(result.data as Row);
    setReplyBody("");
    setReopenReason("");
  };

  const write = async (path: string, body: Row) => {
    setBusy(true);
    setActionError("");
    const result = await apiPost(path, body, csrfHeaders());
    setBusy(false);
    if (!result.ok) {
      setActionError(`${result.error.code}: ${result.error.message}（request_id: ${result.error.request_id}）`);
      throw new Error(result.error.message);
    }
    setActionResult(result.data);
    setActionRid(result.request_id);
    setNonce((n) => n + 1);
  };

  const create = async () => {
    if (createForm.subject.trim().length < 2 || createForm.body.trim().length < 3) {
      setActionError("主题至少 2 字符，正文至少 3 字符。");
      throw new Error("表单校验失败");
    }
    await write("/merchant/ops/tickets", {
      subject: createForm.subject.trim(),
      body: createForm.body.trim(),
      idempotencyKey: newIdempotencyKey(),
    });
    setCreateForm({ subject: "", body: "" });
  };

  const reply = async (id: string) => {
    if (replyBody.trim().length === 0) {
      setActionError("回复内容不能为空。");
      throw new Error("表单校验失败");
    }
    await write(`/merchant/ops/tickets/${encodeURIComponent(id)}/reply`, { body: replyBody.trim() });
    setReplyBody("");
    await openDetail(id);
  };

  const reopen = async (id: string) => {
    if (reopenReason.trim().length < 3) {
      setActionError("重开原因至少 3 字符（写入审计）。");
      throw new Error("表单校验失败");
    }
    await write(`/merchant/ops/tickets/${encodeURIComponent(id)}/reopen`, { reason: reopenReason.trim() });
    setReopenReason("");
    await openDetail(id);
  };

  const canReopen = selected ? ["RESOLVED", "CLOSED"].includes(String(selected.status ?? "")) : false;

  return (
    <>
      <PageHeader
        title="售后工单"
        desc="真实商户工单：GET /merchant/ops/tickets，建单/回复/重开均调用服务端并持久化（CSRF + 本店 RLS）。"
        breadcrumb={["商户后台", "运营", "售后工单"]}
      />
      {denied && (
        <div className="mb-4">
          <PermissionDeniedState error={error} requestId={requestId} hint="当前会话无权访问商户工单（服务端按本店会话裁决）。" onRetry={() => setNonce((n) => n + 1)} />
        </div>
      )}
      {actionError && <p role="alert" className="mb-3 text-xs text-red-700">{actionError}</p>}
      {detailError && <p role="alert" className="mb-3 text-xs text-red-700">{detailError}</p>}

      <Card>
        <CardHeader title="新建工单" desc="POST /merchant/ops/tickets · idempotencyKey 由前端生成，服务端原子领取" />
        <CardBody>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block"><span className="mb-1 block text-xs">主题 *（2–200）</span><input className="h-10 w-full rounded border border-surface-line px-2 text-sm" value={createForm.subject} onChange={(e) => setCreateForm({ ...createForm, subject: e.target.value })} maxLength={200} /></label>
            <label className="block sm:col-span-2"><span className="mb-1 block text-xs">正文 *（3–4000）</span><textarea className="w-full rounded border border-surface-line px-2 py-2 text-sm" rows={3} value={createForm.body} onChange={(e) => setCreateForm({ ...createForm, body: e.target.value })} maxLength={4000} /></label>
          </div>
          <div className="mt-3"><Button loading={busy} disabled={busy || createForm.subject.trim().length < 2 || createForm.body.trim().length < 3} onClick={() => void create()}>创建工单</Button></div>
        </CardBody>
      </Card>

      <div className="mt-4">
        <ResourceState status={status} error={denied ? null : error} requestId={requestId} onRetry={() => setNonce((n) => n + 1)} emptyLabel="服务端暂无工单">
          <Card>
            <CardHeader title="工单列表" desc={`共 ${rows.length} 条；仅显示服务端返回字段`} />
            <CardBody>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-slate-400"><th>编号</th><th>主题</th><th>状态</th><th>回复</th><th>更新时间</th><th>操作</th></tr></thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={text(row, "id")} className="border-t border-surface-line">
                        <td className="py-2 pr-3 font-mono text-xs">{text(row, "id")}</td>
                        <td className="pr-3">{text(row, "subject")}</td>
                        <td className="pr-3"><StatusBadge status={text(row, "status")} /></td>
                        <td className="pr-3">{text(row, "replies")}</td>
                        <td className="pr-3">{text(row, "updatedAt")}</td>
                        <td><Button size="sm" variant="secondary" onClick={() => void openDetail(text(row, "id"))}>详情 / 回复</Button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {requestId && requestId !== "client" && <p className="mt-2 font-mono text-[10px] text-slate-400">request_id: {requestId}</p>}
            </CardBody>
          </Card>
        </ResourceState>
      </div>

      {selected && (
        <Card className="mt-4">
          <CardHeader
            title={`工单详情 · ${text(selected, "id")}`}
            action={<Button size="sm" variant="ghost" onClick={() => setSelected(null)}>关闭</Button>}
          />
          <CardBody>
            <dl className="grid gap-2 text-xs sm:grid-cols-2">
              {["id", "ownerScope", "subject", "body", "status", "assigneeId", "createdAt", "updatedAt"].map((key) => (
                <div key={key}><dt className="text-[11px] text-slate-400">{key}</dt><dd className="break-words text-ink">{text(selected, key)}</dd></div>
              ))}
            </dl>
            <div className="mt-4 border-t border-surface-line pt-3">
              <span className="text-xs font-medium">回复记录（服务端 append-only）</span>
              {Array.isArray(selected.replies) ? (
                selected.replies.length ? (
                  <ul className="mt-2 space-y-2">
                    {(selected.replies as Row[]).map((reply, index) => (
                      <li key={index} className="rounded border border-surface-line p-2 text-xs">
                        <span className="font-mono text-[10px] text-slate-400">{text(reply, "createdAt")} · {text(reply, "authorScope")}</span>
                        <p className="mt-1 break-words">{text(reply, "body")}</p>
                      </li>
                    ))}
                  </ul>
                ) : <p className="mt-2 text-xs text-slate-500">服务端返回空回复列表。</p>
              ) : <p className="mt-2 text-xs text-amber-700">服务端未返回回复列表（不推断为无回复）。</p>}
            </div>
            <div className="mt-4 space-y-3 border-t border-surface-line pt-3">
              <label className="block"><span className="mb-1 block text-xs">新增回复 *（POST /reply）</span><textarea className="w-full rounded border border-surface-line px-2 py-2 text-sm" rows={2} value={replyBody} onChange={(e) => setReplyBody(e.target.value)} maxLength={4000} /></label>
              <Button size="sm" loading={busy} disabled={busy || !replyBody.trim()} onClick={() => void reply(text(selected, "id"))}>提交回复</Button>
              {canReopen && (
                <>
                  <label className="block"><span className="mb-1 block text-xs">重开原因 *（POST /reopen，3–500，写入审计）</span><input className="h-10 w-full rounded border border-surface-line px-2 text-sm" value={reopenReason} onChange={(e) => setReopenReason(e.target.value)} maxLength={500} /></label>
                  <Button size="sm" variant="secondary" loading={busy} disabled={busy || reopenReason.trim().length < 3} onClick={() => void reopen(text(selected, "id"))}>重开工单</Button>
                </>
              )}
              {!canReopen && <Badge tone="slate">当前状态不支持商户重开（仅 RESOLVED / CLOSED）</Badge>}
            </div>
          </CardBody>
        </Card>
      )}

      {actionResult !== null && (
        <Card className="mt-4 border-emerald-200">
          <CardBody>
            <p role="status" className="mb-2 text-xs text-emerald-700">服务端已接受写操作；结果以返回体为准。</p>
            <pre className="overflow-auto rounded bg-slate-950 p-3 text-[11px] text-slate-100">{JSON.stringify(actionResult, null, 2)}</pre>
            {actionRid && <p className="mt-1 font-mono text-[10px] text-slate-500">request_id: {actionRid}</p>}
          </CardBody>
        </Card>
      )}
    </>
  );
}
