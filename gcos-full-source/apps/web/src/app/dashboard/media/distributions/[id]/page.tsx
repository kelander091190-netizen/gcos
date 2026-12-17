"use client";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { ConfirmButton, DetailFields, JsonView, MediaForm, MediaState, ResultNotice, SelectField, StatusBadge, TextAreaField, TextField } from "@/components/media/MediaKit";
import { ATTEMPT_STATUSES, canReconcile, formatDateTime, itemsOf, reconcilePayload } from "@/lib/media-format";
import { errorMessage, mediaGet, mediaRequest } from "@/lib/media-api";

type Row = Record<string, unknown>;

/** Server RETRYABLE_DISTRIBUTION_STATUSES; UNKNOWN_RESULT is explicitly excluded (must reconcile). */
const retryable = ["FAILED", "DEAD_LETTER", "CANCELLED"];
/** Server CANCELLABLE_DISTRIBUTION_STATUSES; UNKNOWN_RESULT / PROCESSING / PUBLISHING / SUCCEEDED are 409. */
const cancellable = ["DRAFT", "QUEUED", "RETRY_WAIT"];

export default function DistributionDetail() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<Row | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [rid, setRid] = useState("");
  const [result, setResult] = useState<unknown>(null);
  const [actionError, setActionError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [nonce, setNonce] = useState(0);

  const load = useCallback(() => {
    setLoading(true);
    setError("");
    mediaGet<Row>(`/distributions/${id}`).then((r) => {
      if (r.ok) { setData(r.data); setRid(r.request_id); }
      else { setError(errorMessage(r)); setRid(r.error.request_id); }
    }).finally(() => setLoading(false));
  }, [id]);
  useEffect(load, [load, nonce]);

  const act = async (action: string, body: unknown, successText: string) => {
    setActionError("");
    setFeedback("");
    const r = await mediaRequest(`/distributions/${id}/${action}`, "POST", body);
    if (!r.ok) { setActionError(errorMessage(r)); throw new Error(errorMessage(r)); }
    setResult(r.data);
    setFeedback(successText);
    load();
  };

  /** Only rendered when reconciliation_required === true (server-authoritative flag). */
  const reconcile = async (v: Record<string, string | number | boolean>) => {
    setActionError("");
    setFeedback("");
    const checked = reconcilePayload({ resolution: String(v.resolution ?? ""), external_id: String(v.external_id ?? ""), note: String(v.note ?? "") });
    if (!checked.ok) { setActionError(checked.message); return; }
    const r = await mediaRequest(`/distributions/${id}/reconcile`, "POST", checked.body);
    if (!r.ok) { setActionError(errorMessage(r)); return; }
    setResult(r.data);
    setFeedback("对账已提交：服务端已记录对账结论与审计条目。");
    load();
  };

  const attempts = itemsOf<Row>(data?.attempts);
  const status = String(data?.status ?? "");
  const reconcileRequired = canReconcile(data);
  const isUncertain = status === "UNKNOWN_RESULT";

  return <>
    <Link href="/dashboard/media/distributions" className="text-xs text-brand-600">← 返回分发中心</Link>
    <PageHeader title="分发详情" desc={id} actions={<StatusBadge status={status} />} />
    <MediaState loading={loading} error={error} requestId={rid} onRetry={() => setNonce((x) => x + 1)} empty={!data}>
      {isUncertain && <Card className="mb-4 border-amber-300 bg-amber-50"><CardBody><p role="status" className="text-sm font-medium text-amber-900">结果待核对</p><p className="mt-1 text-xs text-amber-800">外部请求可能已发出但结果未知。本状态不计为成功或失败；在服务端完成对账前，不提供重试或取消。</p></CardBody></Card>}

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="状态与外部结果" />
          <CardBody>
            <DetailFields data={data} fields={["id", "asset_id", "asset_title", "channel_account_id", "channel_display_name", "campaign_id", "status", "caption", "schedule_at", "generation", "idempotency_key", "provider_idempotency_key", "publish_intent_at", "external_request_id", "external_status", "reconciliation_required", "reconciled_at", "published_at", "last_attempt_id", "attempt_count", "max_attempts", "next_attempt_at", "error_code", "error_message", "platform_post_ref", "created_at", "updated_at"]} />
            <div className="mt-4 flex flex-wrap gap-2">
              {status === "DRAFT" && <ConfirmButton label="排队发布（DRAFT → QUEUED）" onConfirm={() => act("queue", {}, "已排队（QUEUED）；服务端门禁已通过")} />}
              {retryable.includes(status) && <ConfirmButton label="重试" onConfirm={() => act("retry", {}, "已提交重试")} />}
              {cancellable.includes(status) && <ConfirmButton label="取消" destructive onConfirm={() => act("cancel", {}, "已取消")} />}
            </div>
            {status === "DRAFT" && <p className="mt-3 text-xs text-slate-500">草稿阶段不做资产 CLEAN / 渠道 CONNECTED 门禁；点击“排队发布”后由服务端在同事务内执行全部门禁，不通过时返回 409/422。</p>}
            {(status === "PROCESSING" || status === "PUBLISHING") && <p className="mt-3 text-xs text-slate-500">该状态由服务端 Worker 推进中，页面不提供重试或取消。</p>}
            {feedback && <p role="status" className="mt-3 text-xs text-emerald-700">{feedback}</p>}
            {actionError && <p role="alert" className="mt-3 text-xs text-red-700">{actionError}</p>}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="结果载荷" desc="保留服务端原始响应，不在前端推导发布结果" />
          <CardBody><JsonView value={data?.result_payload ?? data?.result ?? null} /></CardBody>
        </Card>
      </div>

      {(reconcileRequired || isUncertain) && <Card className="mt-4 border-amber-200">
        <CardHeader title="人工对账" desc="仅服务端返回 reconciliation_required=true 时提供；结论写回服务端并记录 ops_audit_entry。" action={<StatusBadge status={reconcileRequired ? "RECONCILE_REQUIRED" : "WAITING_SERVER_FLAG"} />} />
        <CardBody>
          {reconcileRequired ? <>
            <p className="mb-3 text-xs text-amber-800">对账结论只能是 SUCCEEDED 或 FAILED；说明必填（3–500 字符），可附外部发布标识 external_id（1–120 位 [A-Za-z0-9._:-]）。SUCCEEDED 会写入 published_at；FAILED 会写入 error_code=MANUAL_RECONCILE_FAILED。若并发冲突（MEDIA_FENCING_REJECTED / 409）本次对账不会生效。</p>
            <MediaForm onSubmit={reconcile} error={actionError} submitLabel="提交对账结论">
              <SelectField label="对账结论 resolution" name="resolution" required options={[{ value: "SUCCEEDED", label: "SUCCEEDED（已发布）" }, { value: "FAILED", label: "FAILED（发布失败）" }]} />
              <TextField label="外部发布标识 external_id（可选）" name="external_id" placeholder="provider post id" />
              <TextAreaField label="对账说明 note（必填，3–500 字符）" name="note" required rows={3} />
            </MediaForm>
          </> : <p className="text-xs text-amber-800">当前 status=UNKNOWN_RESULT，但服务端尚未返回 reconciliation_required=true；本页不会凭状态猜测对账入口，也不会把未知结果改成成功或失败。请等待服务端标记或 Worker 对账。</p>}
        </CardBody>
      </Card>}

      <Card className="mt-4">
        <CardHeader title="尝试历史" desc="attempt_no 单调递增；attempt 状态仅 6 值：PROCESSING / SUCCEEDED / FAILED / TIMEOUT / UNKNOWN / FENCED（不含 PUBLISHING）。TIMEOUT = 本次调用明确超时；UNKNOWN = 尝试结果待核对；FENCED = 旧代次已被隔离。" />
        <CardBody>
          <div className="mb-3 flex flex-wrap gap-2 text-[11px] text-slate-500">{ATTEMPT_STATUSES.map((s) => <span key={s} className="inline-flex items-center gap-1"><StatusBadge status={s} /></span>)}</div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px] text-sm">
              <thead><tr className="text-left text-xs text-slate-400"><th className="py-2">尝试</th><th>代次</th><th>状态</th><th>幂等键</th><th>外部请求标识</th><th>外部状态</th><th>适配器</th><th>错误</th><th>开始 / 结束</th></tr></thead>
              <tbody>
                {attempts.map((a) => {
                  const attemptStatus = String(a.status ?? "");
                  return <tr key={String(a.id)} className="border-t border-surface-line align-top">
                    <td className="py-3 font-mono">#{String(a.attempt_no ?? "—")}</td>
                    <td>{String(a.generation ?? "—")}</td>
                    <td>
                      <StatusBadge status={attemptStatus} />
                      {attemptStatus === "TIMEOUT" && <div className="mt-1 text-[11px] text-slate-500">本次调用明确超时</div>}
                      {attemptStatus === "UNKNOWN" && <div className="mt-1 text-[11px] text-amber-700">结果待核对，需外部确认</div>}
                    </td>
                    <td className="max-w-40 break-all font-mono text-[11px]">{String(a.idempotency_key ?? "—")}</td>
                    <td className="max-w-40 break-all font-mono text-[11px]">{String(a.external_request_id ?? "—")}</td>
                    <td>{String(a.external_status ?? "—")}</td>
                    <td>{String(a.adapter_name ?? "—")}</td>
                    <td><div>{String(a.error_code ?? "—")}</div><div className="max-w-60 break-words text-xs text-slate-500">{String(a.error_message ?? "")}</div></td>
                    <td className="whitespace-nowrap"><div>{formatDateTime(String(a.started_at ?? ""))}</div><div className="text-xs text-slate-400">{formatDateTime(String(a.finished_at ?? ""))}</div></td>
                  </tr>;
                })}
              </tbody>
            </table>
            {!attempts.length && <p className="text-sm text-slate-400">暂无尝试记录。</p>}
          </div>
          <details className="mt-4"><summary className="cursor-pointer text-xs text-brand-600">查看完整尝试 JSON</summary><JsonView value={attempts} /></details>
        </CardBody>
      </Card>
      <ResultNotice result={result} />
    </MediaState>
  </>;
}
