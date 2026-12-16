"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button, Card, CardBody, CardHeader, Input } from "@/components/ui/primitives";
import { ConfirmButton, MediaForm, MediaState, ResultNotice, SelectField, StatusBadge, TextAreaField } from "@/components/media/MediaKit";
import { DISTRIBUTION_STATUSES, formatDateTime, itemsOf, paginationOf } from "@/lib/media-format";
import { errorMessage, idempotencyKey, mediaGet, mediaRequest, queryString } from "@/lib/media-api";

type Row = Record<string, unknown>;

/** Mirrors server RETRYABLE_DISTRIBUTION_STATUSES; UNKNOWN_RESULT / PUBLISHING / PROCESSING are never retryable. */
const retryable = ["FAILED", "DEAD_LETTER", "CANCELLED"];
/** Mirrors server CANCELLABLE_DISTRIBUTION_STATUSES; UNKNOWN_RESULT must go through reconcile instead. */
const cancellable = ["DRAFT", "QUEUED", "RETRY_WAIT"];
const queueable = (status: string) => status === "DRAFT";

export default function DistributionsPage() {
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Row>({});
  const [assets, setAssets] = useState<Row[]>([]);
  const [channels, setChannels] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [rid, setRid] = useState("");
  const [nonce, setNonce] = useState(0);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [result, setResult] = useState<unknown>(null);
  const [idem, setIdem] = useState("");

  useEffect(() => { setIdem(idempotencyKey()); }, []);
  useEffect(() => {
    setLoading(true);
    setError("");
    // status now accepts all 10 server statuses (DISTRIBUTION_STATUSES), including PUBLISHING / UNKNOWN_RESULT.
    mediaGet<Row>("/distributions" + queryString({ status, page, page_size: 20 })).then((r) => {
      if (r.ok) { setData(r.data); setRid(r.request_id); }
      else { setError(`${r.error.code}: ${r.error.message}`); setRid(r.error.request_id); }
    }).finally(() => setLoading(false));
  }, [status, page, nonce]);
  useEffect(() => {
    Promise.all([mediaGet<{ items: Row[] }>("/assets?page_size=100"), mediaGet<{ items: Row[] }>("/channels?page_size=100")]).then(([a, c]) => {
      if (a.ok) setAssets((a.data.items ?? []).filter((x) => x.current_scan_status === "CLEAN"));
      if (c.ok) setChannels((c.data.items ?? []).filter((x) => x.status === "CONNECTED"));
    });
  }, [nonce]);

  const rows = itemsOf<Row>(data);
  const pagination = paginationOf(data);

  const act = async (id: string, action: string, body?: unknown, successText = "操作成功") => {
    setBusy(true);
    setFormError("");
    setFeedback("");
    const r = await mediaRequest(`/distributions/${id}/${action}`, "POST", body ?? {});
    setBusy(false);
    if (!r.ok) { setFormError(errorMessage(r)); throw new Error(errorMessage(r)); }
    setResult(r.data);
    setFeedback(successText);
    setNonce((x) => x + 1);
  };
  const dispatch = async () => {
    setBusy(true);
    setFormError("");
    const r = await mediaRequest("/distributions/dispatch", "POST", { limit: 20 });
    setBusy(false);
    if (!r.ok) { setFormError(errorMessage(r)); throw new Error(errorMessage(r)); }
    setResult(r.data);
    setFeedback("内部 Mock dispatch 已完成");
    setNonce((x) => x + 1);
  };
  const create = async (v: Record<string, string | number | boolean>) => {
    setBusy(true);
    setFormError("");
    setFeedback("");
    const body: Row = { ...v };
    if (typeof body.schedule_at === "string" && body.schedule_at) body.schedule_at = new Date(body.schedule_at).toISOString();
    if (idem) body.idempotency_key = idem;
    const r = await mediaRequest("/distributions", "POST", body, { "idempotency-key": idem });
    setBusy(false);
    if (!r.ok) { setFormError(errorMessage(r)); return; }
    const created = r.data && typeof r.data === "object" ? r.data as Row : {};
    // Server returns { distribution, created }; documented alias `idempotent_replay` is tolerated too.
    const replay = created.idempotent_replay === true || created.created === false;
    setResult(r.data);
    setFeedback(replay ? "幂等重放：服务端返回已存在的分发，未重复创建。" : "分发草稿已创建（DRAFT）；需“排队发布”并通过服务端门禁后才会进入 QUEUED。");
    setIdem(idempotencyKey());
    setNonce((x) => x + 1);
  };

  return <>
    <PageHeader
      title="分发中心"
      desc="创建即 DRAFT 草稿（不做 CLEAN/CONNECTED 门禁）；排队时服务端才校验资产 CLEAN/ACTIVE、渠道 CONNECTED 与排期能力。当前投递适配器为内部 Mock。UNKNOWN_RESULT 表示外部结果待核对，不计为成功或失败，必须走对账。"
      breadcrumb={["商户后台", "Media", "分发中心"]}
      actions={<ConfirmButton label="运行 Worker（内部 Mock dispatch）" onConfirm={dispatch} />}
    />
    <div className="grid gap-4 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader title="创建分发草稿" desc="提交后为 DRAFT；可在列表或详情点击“排队发布”进入 QUEUED。排期能力取决于渠道 capabilities.schedulable。" />
        <CardBody>
          <MediaForm onSubmit={create} busy={busy} error={formError} feedback={feedback} submitLabel="创建草稿（DRAFT）">
            <SelectField label="清洁资产" name="asset_id" required options={assets.map((a) => ({ value: String(a.id), label: String(a.title) }))} />
            <SelectField label="已连接渠道" name="channel_account_id" required options={channels.map((c) => ({ value: String(c.id), label: String(c.display_name) }))} />
            <TextAreaField label="文案" name="caption" />
            <label className="block"><span className="mb-1.5 block text-xs font-medium text-slate-700">计划时间（可选，服务端字段 schedule_at）</span><Input name="schedule_at" type="datetime-local" aria-label="计划时间" /></label>
            <div className="self-end text-xs text-slate-400">本次幂等键：<code className="break-all">{idem}</code></div>
          </MediaForm>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="状态语义" />
        <CardBody className="space-y-2 text-xs text-slate-500">
          {DISTRIBUTION_STATUSES.map((s) => <div key={s}><StatusBadge status={s} /></div>)}
          <p>DRAFT 可排队发布（POST /distributions/:id/queue）；FAILED / DEAD_LETTER / CANCELLED 可重试；DRAFT / QUEUED / RETRY_WAIT 可取消；PROCESSING / PUBLISHING / UNKNOWN_RESULT / SUCCEEDED 不可重试或取消，UNKNOWN_RESULT 必须先对账。</p>
        </CardBody>
      </Card>
    </div>
    <Card className="mt-4">
      <CardHeader
        title="分发记录"
        action={
          <select aria-label="分发状态筛选" className="h-9 rounded-lg border border-surface-line px-3 text-sm" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">全部状态</option>
            {DISTRIBUTION_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        }
      />
      <CardBody>
        <MediaState loading={loading} error={error} requestId={rid} onRetry={() => setNonce((x) => x + 1)} empty={!rows.length}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-slate-400"><th className="py-2">ID</th><th>资产 / 渠道</th><th>状态</th><th>排期 / 尝试</th><th>创建时间</th><th>操作</th></tr></thead>
              <tbody>
                {rows.map((r) => {
                  const st = String(r.status ?? "");
                  return <tr key={String(r.id)} className="border-t border-surface-line">
                    <td className="py-3 font-mono text-xs">{String(r.id)}</td>
                    <td>{String(r.asset_title ?? r.asset_id)}<div className="text-xs text-slate-400">{String(r.channel_display_name ?? r.channel_account_id)}</div></td>
                    <td>
                      <StatusBadge status={st} />
                      {st === "UNKNOWN_RESULT" && <p className="mt-1 text-[11px] text-amber-700">外部结果待核对：不可重试/取消，须在详情页对账。</p>}
                      {r.reconciliation_required === true && <p className="mt-1 text-[11px] text-amber-700">reconciliation_required=true</p>}
                    </td>
                    <td><div>{formatDateTime(String(r.schedule_at ?? ""))}</div><div className="text-xs text-slate-400">{String(r.attempt_count ?? 0)} / {String(r.max_attempts ?? 0)} 次</div></td>
                    <td>{formatDateTime(String(r.created_at ?? ""))}</td>
                    <td>
                      <div className="flex flex-wrap gap-2">
                        <Link className="text-xs text-brand-600" href={`/dashboard/media/distributions/${r.id}`}>{st === "UNKNOWN_RESULT" ? "详情 / 对账" : "详情"}</Link>
                        {queueable(st) && <ConfirmButton label="排队发布" disabled={busy} onConfirm={() => act(String(r.id), "queue", {}, "已排队（QUEUED）")} />}
                        {retryable.includes(st) && <ConfirmButton label="重试" disabled={busy} onConfirm={() => act(String(r.id), "retry")} />}
                        {cancellable.includes(st) && <ConfirmButton label="取消" destructive disabled={busy} onConfirm={() => act(String(r.id), "cancel")} />}
                      </div>
                    </td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex items-center gap-2">
            <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>上一页</Button>
            <Button size="sm" variant="secondary" disabled={!pagination.has_more} onClick={() => setPage((p) => p + 1)}>下一页</Button>
            <span className="text-xs text-slate-400">第 {pagination.page} 页 · 共 {pagination.total} 条</span>
          </div>
        </MediaState>
        {feedback && !loading && <p role="status" className="mt-3 text-xs text-emerald-700">{feedback}</p>}
        {formError && <p role="alert" className="mt-3 text-xs text-red-700">{formError}</p>}
      </CardBody>
    </Card>
    <ResultNotice result={result} />
  </>;
}
