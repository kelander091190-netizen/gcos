"use client";

import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button, Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { PermissionDeniedState } from "@/components/ui/ResourceState";
import { ConfirmButton, DetailFields, JsonView, MediaState, ResultNotice, StatusBadge } from "@/components/media/MediaKit";
import { itemsOf } from "@/lib/media-format";
import { errorMessage, platformGet, platformRequest } from "@/lib/media-api";
import {
  DELIVERY_ATTEMPT_STATUSES,
  OUTBOX_STATUSES,
  REASON_MAX_LENGTH,
  canReplay,
  outboxRowFields,
  readDeliveryAttempts,
  readOutboxHealthSignals,
  validateReason,
  type Row,
} from "@/lib/ops-outbox-view";
import {
  PLATFORM_PERMISSION_BITS,
  isPermissionDenied,
  missingPermissionHint,
  usePlatformPermissions,
} from "@/lib/platform-permissions";

const READ_BITS = [PLATFORM_PERMISSION_BITS.OUTBOX_READ] as const;
const MANAGE_BITS = [PLATFORM_PERMISSION_BITS.OUTBOX_MANAGE] as const;

export default function OutboxPage() {
  const identity = usePlatformPermissions();
  const canManage = identity.can(PLATFORM_PERMISSION_BITS.OUTBOX_MANAGE);
  const [status, setStatus] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [health, setHealth] = useState<Row | null>(null);
  const [detail, setDetail] = useState<Row | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [denied, setDenied] = useState(false);
  const [rid, setRid] = useState("");
  const [nonce, setNonce] = useState(0);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<unknown>(null);
  const [resultRequestId, setResultRequestId] = useState("");
  const [actionError, setActionError] = useState("");
  const [replayTarget, setReplayTarget] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  const load = useCallback(() => {
    setLoading(true);
    setError("");
    setDenied(false);
    Promise.all([
      platformGet<Row>("/outbox" + (status ? `?status=${encodeURIComponent(status)}` : "")),
      platformGet<Row>("/outbox/health"),
    ])
      .then(([list, healthResult]) => {
        const failure = !list.ok ? list : !healthResult.ok ? healthResult : null;
        if (failure && !failure.ok) {
          if (isPermissionDenied(failure)) setDenied(true);
          setError(`${failure.error.code}: ${failure.error.message}`);
          setRid(failure.error.request_id);
          return;
        }
        if (list.ok) setRows(itemsOf<Row>(list.data));
        if (healthResult.ok) setHealth(healthResult.data);
      })
      .finally(() => setLoading(false));
  }, [status]);

  useEffect(load, [load, nonce]);

  const runWorker = async () => {
    setBusy(true);
    setActionError("");
    const r = await platformRequest("/outbox/worker/run-once", "POST");
    setBusy(false);
    if (!r.ok) {
      setActionError(errorMessage(r));
      throw new Error(errorMessage(r));
    }
    setResult(r.data);
    setResultRequestId(r.request_id);
    load();
  };

  const open = async (id: string) => {
    const r = await platformGet<Row>(`/outbox/${encodeURIComponent(id)}`);
    if (!r.ok) {
      setActionError(errorMessage(r));
      return;
    }
    setDetail(r.data);
  };

  const replay = async (id: string) => {
    const invalid = validateReason(reason);
    if (invalid) {
      setActionError(invalid);
      throw new Error(invalid);
    }
    const r = await platformRequest(`/outbox/${encodeURIComponent(id)}/replay`, "POST", {
      reason: reason.trim(),
    });
    if (!r.ok) {
      setActionError(errorMessage(r));
      throw new Error(errorMessage(r));
    }
    setActionError("");
    setResult(r.data);
    setResultRequestId(r.request_id);
    setReplayTarget(null);
    setReason("");
    setDetail(null);
    load();
  };

  if (identity.status === "denied") {
    return (
      <>
        <PageHeader
          title="Outbox 自动化"
          desc="仅平台身份可访问；权限由服务端 PlatformGuard 裁决。"
          breadcrumb={["平台后台", "治理与运维", "Outbox"]}
        />
        <PermissionDeniedState
          error={identity.error}
          requestId={identity.requestId ?? undefined}
          hint="当前会话不是有效的平台身份（商户或匿名会话不能访问平台 Outbox）。"
          onRetry={identity.reload}
        />
      </>
    );
  }

  const attempts = readDeliveryAttempts(detail);
  const signals = readOutboxHealthSignals(health);

  return (
    <>
      <PageHeader
        title="Outbox 自动化"
        desc="平台会话授权；死信重放必须填写原因，Worker 手动扫描与重放均调用真实平台 API。"
        breadcrumb={["平台后台", "治理与运维", "Outbox"]}
        actions={
          <ConfirmButton
            label="运行 Worker 一次"
            disabled={!canManage}
            onConfirm={runWorker}
          />
        }
      />
      {!canManage && identity.status === "ready" && (
        <p className="mb-3 text-xs text-amber-700" role="status">
          {missingPermissionHint(MANAGE_BITS)}（只读视图仍按服务端返回展示）
        </p>
      )}
      {identity.status === "error" && (
        <p className="mb-3 text-xs text-amber-700" role="alert">
          平台身份读取失败（{identity.error}），写操作入口保持禁用。
        </p>
      )}
      {actionError && (
        <p role="alert" className="mb-3 text-xs text-red-700">
          {actionError}
        </p>
      )}
      <MediaState
        loading={loading}
        error={denied ? null : error}
        requestId={rid}
        onRetry={() => setNonce((x) => x + 1)}
        empty={!rows.length && !health}
      >
        {denied && (
          <div className="mb-4">
            <PermissionDeniedState
              error={error}
              requestId={rid}
              hint={missingPermissionHint(READ_BITS)}
              onRetry={() => setNonce((x) => x + 1)}
            />
          </div>
        )}
        <Card>
          <CardHeader
            title="Worker 健康与积压"
            action={
              <Button size="sm" variant="secondary" loading={busy} onClick={() => load()}>
                刷新
              </Button>
            }
          />
          <CardBody>
            <DetailFields
              data={health}
              fields={["running", "worker_id", "last_run_at", "last_error", "backlog", "metrics"]}
            />
            <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {signals.map((signal) => (
                <div key={signal.key} className="min-w-0">
                  <dt className="text-[11px] text-slate-400">{signal.label}</dt>
                  <dd
                    className={
                      signal.available ? "text-sm text-ink" : "text-sm text-amber-700"
                    }
                  >
                    {signal.value}
                  </dd>
                </div>
              ))}
            </dl>
            <details className="mt-3">
              <summary className="cursor-pointer text-xs text-brand-600">完整健康指标</summary>
              <JsonView value={health} />
            </details>
          </CardBody>
        </Card>

        <Card className="mt-4">
          <CardHeader
            title="Outbox 条目"
            action={
              <select
                aria-label="Outbox 状态"
                className="h-9 rounded border border-surface-line px-3 text-sm"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="">全部</option>
                {OUTBOX_STATUSES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            }
          />
          <CardBody>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-slate-400">
                    <th>ID</th>
                    <th>类型</th>
                    <th>状态</th>
                    <th>尝试</th>
                    <th>创建时间</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const fields = outboxRowFields(row);
                    return (
                      <tr key={fields.id} className="border-t border-surface-line">
                        <td className="py-3 font-mono text-xs">{fields.id}</td>
                        <td>{fields.type}</td>
                        <td>
                          <StatusBadge status={fields.status} />
                        </td>
                        <td>{fields.attempts}</td>
                        <td>{fields.createdAt}</td>
                        <td>
                          <div className="flex flex-wrap gap-2">
                            <Button size="sm" variant="secondary" onClick={() => open(fields.id)}>
                              详情
                            </Button>
                            {canReplay(row.status) && (
                              <Button
                                size="sm"
                                variant="danger"
                                disabled={!canManage}
                                onClick={() => {
                                  setActionError("");
                                  setReplayTarget(fields.id);
                                }}
                              >
                                重放死信
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </CardBody>
        </Card>

        {replayTarget && (
          <Card className="mt-4 border-amber-200">
            <CardHeader title="重放死信（必须填写原因）" desc={`目标条目：${replayTarget}`} />
            <CardBody>
              <label className="block">
                <span className="mb-1.5 block text-xs font-medium text-slate-700">
                  重放原因 *
                </span>
                <textarea
                  aria-label="重放原因"
                  className="w-full rounded-lg border border-surface-line px-3 py-2 text-sm focus:border-brand-400 focus:outline-none"
                  rows={3}
                  maxLength={REASON_MAX_LENGTH}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              <p className="mt-1 text-[11px] text-slate-400">
                原因会随重放请求提交（3–{REASON_MAX_LENGTH} 字符）；服务端审计结果以返回体为准。
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <ConfirmButton
                  label="提交重放"
                  destructive
                  onConfirm={() => replay(replayTarget)}
                />
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setReplayTarget(null);
                    setReason("");
                    setActionError("");
                  }}
                >
                  取消
                </Button>
              </div>
            </CardBody>
          </Card>
        )}

        {detail && (
          <Card className="mt-4">
            <CardHeader
              title="条目详情"
              action={
                <Button size="sm" variant="ghost" onClick={() => setDetail(null)}>
                  关闭
                </Button>
              }
            />
            <CardBody>
              <DetailFields
                data={detail}
                fields={[
                  "id",
                  "dedupeKey",
                  "scope",
                  "principalId",
                  "type",
                  "status",
                  "attempts",
                  "lastError",
                  "createdAt",
                  "updatedAt",
                ]}
              />
              <div className="mt-4">
                <h3 className="text-xs font-medium text-slate-700">投递尝试记录</h3>
                {attempts.available ? (
                  attempts.rows.length ? (
                    <div className="mt-2 overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="text-left text-xs text-slate-400">
                            <th>尝试</th>
                            <th>结果</th>
                            <th>幂等键</th>
                            <th>代次</th>
                            <th>外部引用</th>
                            <th>时间</th>
                            <th>错误</th>
                          </tr>
                        </thead>
                        <tbody>
                          {attempts.rows.map((attempt) => (
                            <tr key={attempt.id} className="border-t border-surface-line">
                              <td className="py-2 font-mono text-xs">{attempt.id}</td>
                              <td>
                                <StatusBadge status={attempt.status} />
                              </td>
                              <td className="font-mono text-xs">{attempt.idempotencyKey ?? "—"}</td>
                              <td className="font-mono text-xs">{attempt.generation ?? "—"}</td>
                              <td className="font-mono text-xs">{attempt.externalRef ?? "—"}</td>
                              <td className="text-xs">{attempt.createdAt ?? "—"}</td>
                              <td className="text-xs text-red-700">{attempt.error ?? "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-slate-500">
                      服务端返回了投递尝试列表，但当前为空。
                    </p>
                  )
                ) : (
                  <p className="mt-2 text-xs text-amber-700" role="status">
                    服务端未返回投递尝试记录（等待后端字段：delivery_attempts[].status ∈{" "}
                    {DELIVERY_ATTEMPT_STATUSES.join(" / ")}、idempotency_key、generation、
                    external_ref）。不展示「无失败」之类结论。
                  </p>
                )}
              </div>
              <details className="mt-3">
                <summary className="cursor-pointer text-xs text-brand-600">原始详情</summary>
                <JsonView value={detail} />
              </details>
            </CardBody>
          </Card>
        )}

        {result !== null && (
          <div className="mt-3">
            <ResultNotice result={result} />
            {resultRequestId && (
              <p className="mt-1 font-mono text-[10px] text-slate-500">
                request_id: {resultRequestId}
              </p>
            )}
          </div>
        )}
      </MediaState>
    </>
  );
}
