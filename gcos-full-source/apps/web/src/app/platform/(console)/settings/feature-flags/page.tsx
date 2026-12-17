"use client";

/**
 * 平台 Feature Flag 生命周期（ADM-006）。
 *
 * 后端权威：`apps/api/src/ops/feature-flag.controller.ts`
 * - `GET  /platform/ops/feature-flags`                 → FeatureFlag[]
 * - `POST /platform/ops/feature-flags`                 → create（默认关闭，需 role:manage + step-up）
 * - `POST /platform/ops/feature-flags/mutations`        → SUBMIT/APPROVE/REJECT/ENABLE/DISABLE/ROLLBACK/ARCHIVE
 * - `GET  /platform/ops/feature-flags/:key/events`      → append-only 事件
 * - `GET  /platform/ops/feature-flags/:key/evaluation`  → 五维 scope 生效验证
 * - `POST /platform/auth/mfa/step-up/challenge`         → `{operation:'feature_flag_change', code}` → `{token, operation, expiresAt}`
 *   写请求头 `x-step-up-token: <token>`（令牌只存本页内存，不写入浏览器持久存储，也不进入 URL）。
 *
 * 口径：不再用通用 settings 布尔键冒充 flag；`GET/PUT /platform/ops/settings` 仍由 `/platform/settings` 页面提供，其功能未删除。
 * 服务端未绑定持久化仓储时写入 fail-closed，错误按服务端返回展示，不伪造成功。
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge, Button, Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { PermissionDeniedState, ResourceState } from "@/components/ui/ResourceState";
import { apiGet, apiPost, apiPut, API_PATHS, csrfHeaders, endpoint } from "@/lib/api-client";
import { useApiList } from "@/lib/use-api-list";
import { AsyncButton } from "@/components/ui/AsyncButton";
import { hasPermission, isPermissionDenied, usePlatformPermissions } from "@/lib/platform-permissions";

type Row = Record<string, unknown>;
type Status = "loading" | "error" | "empty" | "ready";

const FLAG_MODULES = ["CHECKOUT", "PAYMENT", "PROVIDER", "FEE", "WEBSITE", "ONBOARDING", "OPS"] as const;
const FLAG_KINDS = ["BOOLEAN", "ROLLOUT_PERCENT", "KILL_SWITCH"] as const;
const FLAG_MUTATIONS = ["SUBMIT", "APPROVE", "REJECT", "ENABLE", "DISABLE", "ROLLBACK", "ARCHIVE"] as const;
const MANAGE_BIT = "platform:role:manage";

function text(row: Row | null, key: string): string {
  if (!row || !Object.prototype.hasOwnProperty.call(row, key) || row[key] === undefined) return "服务端未返回";
  const value = row[key];
  if (value === null) return "null";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

function asArray(data: unknown): Row[] | null {
  if (Array.isArray(data)) return data as Row[];
  if (data && typeof data === "object" && Array.isArray((data as Row).items)) return (data as Row).items as Row[];
  return null;
}

export default function FeatureFlagsPage() {
  const identity = usePlatformPermissions();
  const [flags, setFlags] = useState<Row[]>([]);
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState("");
  const [requestId, setRequestId] = useState("");
  const [denied, setDenied] = useState(false);
  const [nonce, setNonce] = useState(0);

  const [selectedKey, setSelectedKey] = useState("");
  const [events, setEvents] = useState<Row[]>([]);
  const [eventsRid, setEventsRid] = useState("");
  const [eventsError, setEventsError] = useState("");
  const [evaluation, setEvaluation] = useState<unknown>(null);
  const [evaluationRid, setEvaluationRid] = useState("");
  const [evaluationError, setEvaluationError] = useState("");

  const [mfaCode, setMfaCode] = useState("");
  const [stepUpToken, setStepUpToken] = useState("");
  const [stepUpExpiry, setStepUpExpiry] = useState("");
  const [stepUpError, setStepUpError] = useState("");

  const [createForm, setCreateForm] = useState({ key: "", description: "", module: "OPS", kind: "BOOLEAN", defaultEnabled: "false", reason: "" });
  const [mutationForm, setMutationForm] = useState({ key: "", action: "SUBMIT", expectedVersion: "", reason: "" });
  const [actionError, setActionError] = useState("");
  const [actionResult, setActionResult] = useState<unknown>(null);
  const [actionRid, setActionRid] = useState("");
  const [busy, setBusy] = useState(false);

  const canManage = hasPermission(identity.identity, MANAGE_BIT);

  const load = useCallback(() => {
    let cancelled = false;
    setStatus("loading");
    setError("");
    setDenied(false);
    void apiGet<unknown>("/platform/ops/feature-flags").then((result) => {
      if (cancelled) return;
      if (!result.ok) {
        if (isPermissionDenied(result)) setDenied(true);
        setStatus("error");
        setError(`${result.error.code}: ${result.error.message}`);
        setRequestId(result.error.request_id);
        return;
      }
      const list = asArray(result.data);
      if (!list) {
        setStatus("error");
        setError("契约不符：特征开关列表未返回数组（fail-closed）");
        setRequestId(result.request_id);
        return;
      }
      setFlags(list);
      setRequestId(result.request_id);
      setStatus(list.length === 0 ? "empty" : "ready");
    });
    return () => { cancelled = true; };
  }, [nonce]);

  useEffect(load, [load]);

  const challenge = async () => {
    setStepUpError("");
    if (!/^\d{6}$/.test(mfaCode.trim())) {
      setStepUpError("请输入 6 位 MFA 验证码。");
      throw new Error("MFA 验证码格式错误");
    }
    const result = await apiPost<{ token?: string; expiresAt?: string }>(
      "/platform/auth/mfa/step-up/challenge",
      { operation: "feature_flag_change", code: mfaCode.trim() },
      csrfHeaders(),
    );
    if (!result.ok || typeof result.data?.token !== "string") {
      const message = result.ok ? "step-up 响应未返回 token（fail-closed）" : `${result.error.code}: ${result.error.message}`;
      setStepUpError(message);
      throw new Error(message);
    }
    setStepUpToken(result.data.token);
    setStepUpExpiry(result.data.expiresAt ?? "服务端未返回");
    setMfaCode("");
  };

  const write = async (path: string, body: Row) => {
    if (!stepUpToken) {
      const msg = "请先完成 MFA step-up 并在本页取得令牌后再提交写操作。";
      setActionError(msg);
      throw new Error(msg);
    }
    setBusy(true);
    setActionError("");
    const result = await apiPost(path, body, { ...csrfHeaders(), "x-step-up-token": stepUpToken });
    setBusy(false);
    if (!result.ok) {
      setActionError(`${result.error.code}: ${result.error.message}（request_id: ${result.error.request_id}）`);
      throw new Error(result.error.message);
    }
    setActionResult(result.data);
    setActionRid(result.request_id);
    setNonce((n) => n + 1);
  };

  const loadEvents = async (key: string) => {
    setEventsError("");
    const result = await apiGet<unknown>(`/platform/ops/feature-flags/${encodeURIComponent(key)}/events`);
    if (!result.ok) {
      setEventsError(`${result.error.code}: ${result.error.message}（request_id: ${result.error.request_id}）`);
      return;
    }
    const list = asArray(result.data);
    if (!list) {
      setEventsError("契约不符：事件列表未返回数组（fail-closed）");
      return;
    }
    setEvents(list);
    setEventsRid(result.request_id);
  };

  const evaluate = async (key: string, dims: Record<string, string>) => {
    setEvaluationError("");
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(dims)) if (v.trim()) params.set(k, v.trim());
    const qs = params.toString();
    const result = await apiGet<unknown>(`/platform/ops/feature-flags/${encodeURIComponent(key)}/evaluation${qs ? `?${qs}` : ""}`);
    if (!result.ok) {
      setEvaluationError(`${result.error.code}: ${result.error.message}（request_id: ${result.error.request_id}）`);
      return;
    }
    setEvaluation(result.data);
    setEvaluationRid(result.request_id);
  };

  if (identity.status === "denied") {
    return (
      <>
        <PageHeader title="功能开关" desc="仅平台身份可访问；权限由服务端 PlatformGuard 裁决。" breadcrumb={["平台后台", "系统", "功能开关"]} />
        <PermissionDeniedState error={identity.error} requestId={identity.requestId ?? undefined} hint="当前会话不是有效的平台身份（商户或匿名会话不能访问平台功能开关）。" onRetry={identity.reload} />
      </>
    );
  }

  const selected = flags.find((flag) => text(flag, "key") === selectedKey) ?? null;

  if (denied) {
    return (
      <>
        <PageHeader title="功能开关" desc="服务端拒绝：当前会话无权读取 feature flag。" breadcrumb={["平台后台", "系统", "功能开关"]} />
        <PermissionDeniedState error={error} requestId={requestId} hint="当前会话缺少 platform:dashboard:read（或平台身份无效）；请切换具备平台权限的账号。" onRetry={() => setNonce((n) => n + 1)} />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="功能开关"
        desc="真实 Feature Flag 生命周期：列表 / 创建 / 状态变更 / 事件 / 五维评估；通用系统配置见 /platform/settings。"
        breadcrumb={["平台后台", "系统", "功能开关"]}
        actions={<Link href="/platform/settings"><Button size="sm" variant="secondary">系统配置</Button></Link>}
      />
      {!canManage && identity.status === "ready" && (
        <p role="status" className="mb-3 text-xs text-amber-700">当前会话缺少 {MANAGE_BIT}，创建/变更入口不可用（只读）。</p>
      )}
      {stepUpError && <p role="alert" className="mb-3 text-xs text-red-700">{stepUpError}</p>}
      {actionError && <p role="alert" className="mb-3 text-xs text-red-700">{actionError}</p>}

      <Card>
        <CardHeader title="MFA step-up（写操作前置）" desc="POST /platform/auth/mfa/step-up/challenge · operation=feature_flag_change；令牌只保存在本页内存" />
        <CardBody>
          <div className="flex flex-wrap items-end gap-2">
            <label className="block">
              <span className="mb-1 block text-xs font-medium">6 位 MFA 验证码</span>
              <input className="h-10 rounded border border-surface-line px-2 text-sm" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} maxLength={6} inputMode="numeric" autoComplete="one-time-code" />
            </label>
            <Button size="sm" disabled={!mfaCode} onClick={() => void challenge()}>获取 step-up 令牌</Button>
            <Badge tone={stepUpToken ? "green" : "slate"}>{stepUpToken ? `已取得 · 有效期 ${stepUpExpiry}` : "未取得令牌"}</Badge>
          </div>
        </CardBody>
      </Card>

      <div className="mt-4">
        <ResourceState status={status} error={error} requestId={requestId} onRetry={() => setNonce((n) => n + 1)} emptyLabel="服务端暂无 feature flag">
          <Card>
            <CardHeader title="Feature Flag 列表" desc={`共 ${flags.length} 条；字段全部来自 /platform/ops/feature-flags`} />
            <CardBody>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-slate-400"><th>key</th><th>模块</th><th>类型</th><th>状态</th><th>版本</th><th>默认</th><th>操作</th></tr></thead>
                  <tbody>
                    {flags.map((flag) => {
                      const key = text(flag, "key");
                      return (
                        <tr key={key} className="border-t border-surface-line">
                          <td className="py-2 pr-3 font-mono text-xs">{key}</td>
                          <td className="pr-3">{text(flag, "module")}</td>
                          <td className="pr-3">{text(flag, "kind")}</td>
                          <td className="pr-3"><Badge tone={text(flag, "state") === "ENABLED" ? "green" : text(flag, "state") === "DISABLED" ? "red" : "amber"}>{text(flag, "state")}</Badge></td>
                          <td className="pr-3">{text(flag, "version")}</td>
                          <td className="pr-3">{text(flag, "defaultEnabled")}</td>
                          <td>
                            <div className="flex flex-wrap gap-2">
                              <Button size="sm" variant="secondary" onClick={() => { setSelectedKey(key); setMutationForm((f) => ({ ...f, key, expectedVersion: text(flag, "version") === "服务端未返回" ? "" : text(flag, "version") })); }}>选择</Button>
                              <Button size="sm" variant="secondary" onClick={() => void loadEvents(key)}>事件</Button>
                              <Button size="sm" variant="secondary" onClick={() => void evaluate(key, {})}>评估</Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {requestId && requestId !== "client" && <p className="mt-2 font-mono text-[10px] text-slate-400">request_id: {requestId}</p>}
            </CardBody>
          </Card>
        </ResourceState>
      </div>

      <Card className="mt-4">
        <CardHeader title="创建 flag" desc="POST /platform/ops/feature-flags · 默认关闭；需 role:manage + step-up，reason 3–500 字符" />
        <CardBody>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block"><span className="mb-1 block text-xs">key *</span><input className="h-10 w-full rounded border border-surface-line px-2 text-sm" value={createForm.key} onChange={(e) => setCreateForm({ ...createForm, key: e.target.value })} placeholder="checkout.new_gate" /></label>
            <label className="block"><span className="mb-1 block text-xs">模块 *</span><select className="h-10 w-full rounded border border-surface-line px-2 text-sm" value={createForm.module} onChange={(e) => setCreateForm({ ...createForm, module: e.target.value })}>{FLAG_MODULES.map((m) => <option key={m}>{m}</option>)}</select></label>
            <label className="block"><span className="mb-1 block text-xs">类型 *</span><select className="h-10 w-full rounded border border-surface-line px-2 text-sm" value={createForm.kind} onChange={(e) => setCreateForm({ ...createForm, kind: e.target.value })}>{FLAG_KINDS.map((k) => <option key={k}>{k}</option>)}</select></label>
            <label className="block"><span className="mb-1 block text-xs">defaultEnabled *</span><select className="h-10 w-full rounded border border-surface-line px-2 text-sm" value={createForm.defaultEnabled} onChange={(e) => setCreateForm({ ...createForm, defaultEnabled: e.target.value })}><option value="false">false（生产要求）</option><option value="true">true</option></select></label>
            <label className="block sm:col-span-2"><span className="mb-1 block text-xs">描述 *</span><input className="h-10 w-full rounded border border-surface-line px-2 text-sm" value={createForm.description} onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })} /></label>
            <label className="block sm:col-span-2"><span className="mb-1 block text-xs">变更理由 *（3–500）</span><input className="h-10 w-full rounded border border-surface-line px-2 text-sm" value={createForm.reason} onChange={(e) => setCreateForm({ ...createForm, reason: e.target.value })} /></label>
          </div>
          <div className="mt-3">
            <Button loading={busy} disabled={busy || !canManage || !stepUpToken || createForm.reason.trim().length < 3} onClick={() => void write("/platform/ops/feature-flags", {
              key: createForm.key.trim(),
              description: createForm.description.trim(),
              module: createForm.module,
              kind: createForm.kind,
              defaultEnabled: createForm.defaultEnabled === "true",
              reason: createForm.reason.trim(),
            })}>创建</Button>
          </div>
        </CardBody>
      </Card>

      <Card className="mt-4">
        <CardHeader title="状态变更" desc="POST /platform/ops/feature-flags/mutations · 双人批准 + MFA；expectedVersion 乐观锁" />
        <CardBody>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block"><span className="mb-1 block text-xs">key *</span><input className="h-10 w-full rounded border border-surface-line px-2 text-sm" value={mutationForm.key} onChange={(e) => setMutationForm({ ...mutationForm, key: e.target.value })} /></label>
            <label className="block"><span className="mb-1 block text-xs">动作 *</span><select className="h-10 w-full rounded border border-surface-line px-2 text-sm" value={mutationForm.action} onChange={(e) => setMutationForm({ ...mutationForm, action: e.target.value })}>{FLAG_MUTATIONS.map((a) => <option key={a}>{a}</option>)}</select></label>
            <label className="block"><span className="mb-1 block text-xs">expectedVersion *</span><input className="h-10 w-full rounded border border-surface-line px-2 text-sm" value={mutationForm.expectedVersion} onChange={(e) => setMutationForm({ ...mutationForm, expectedVersion: e.target.value })} inputMode="numeric" /></label>
            <label className="block"><span className="mb-1 block text-xs">变更理由 *（3–500）</span><input className="h-10 w-full rounded border border-surface-line px-2 text-sm" value={mutationForm.reason} onChange={(e) => setMutationForm({ ...mutationForm, reason: e.target.value })} /></label>
          </div>
          <div className="mt-3">
            <Button loading={busy} disabled={busy || !canManage || !stepUpToken || mutationForm.reason.trim().length < 3 || !/^\d+$/.test(mutationForm.expectedVersion)} onClick={() => void write("/platform/ops/feature-flags/mutations", {
              key: mutationForm.key.trim(),
              action: mutationForm.action,
              expectedVersion: Number(mutationForm.expectedVersion),
              reason: mutationForm.reason.trim(),
            })}>提交变更</Button>
          </div>
        </CardBody>
      </Card>

      {selected && (
        <Card className="mt-4">
          <CardHeader title={`五维评估 · ${text(selected, "key")}`} desc="GET /platform/ops/feature-flags/:key/evaluation · 维度留空表示不过滤" />
          <CardBody>
            <EvaluationForm onSubmit={(dims) => void evaluate(text(selected, "key"), dims)} busy={busy} />
            {evaluationError && <p role="alert" className="mt-2 text-xs text-red-700">{evaluationError}</p>}
            {evaluation !== null && <pre className="mt-2 overflow-auto rounded bg-slate-950 p-3 text-[11px] text-slate-100">{JSON.stringify(evaluation, null, 2)}</pre>}
            {evaluationRid && <p className="mt-1 font-mono text-[10px] text-slate-500">request_id: {evaluationRid}</p>}
          </CardBody>
        </Card>
      )}

      {events.length > 0 && (
        <Card className="mt-4">
          <CardHeader title="审计事件" desc={`GET /platform/ops/feature-flags/${encodeURIComponent(selectedKey)}/events`} />
          <CardBody>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead><tr className="text-left text-slate-400"><th>事件</th><th>状态迁移</th><th>操作者</th><th>理由</th><th>时间</th></tr></thead>
                <tbody>
                  {events.map((event, index) => (
                    <tr key={`${text(event, "id")}-${index}`} className="border-t border-surface-line">
                      <td className="py-2">{text(event, "event")}</td>
                      <td>{text(event, "fromState")} → {text(event, "toState")}</td>
                      <td>{text(event, "actorId")} / {text(event, "actorRole")}</td>
                      <td>{text(event, "reason")}</td>
                      <td>{text(event, "occurredAt")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {eventsRid && <p className="mt-2 font-mono text-[10px] text-slate-400">request_id: {eventsRid}</p>}
          </CardBody>
        </Card>
      )}
      {eventsError && <p role="alert" className="mt-2 text-xs text-red-700">{eventsError}</p>}

      {actionResult !== null && (
        <Card className="mt-4 border-emerald-200">
          <CardBody>
            <p role="status" className="mb-2 text-xs text-emerald-700">写入成功（服务端返回）</p>
            <pre className="overflow-auto rounded bg-slate-950 p-3 text-[11px] text-slate-100">{JSON.stringify(actionResult, null, 2)}</pre>
            {actionRid && <p className="mt-1 font-mono text-[10px] text-slate-500">request_id: {actionRid}</p>}
          </CardBody>
        </Card>
      )}

      <LegacySettingsSection />
    </>
  );
}

/**
 * 原功能保留：通用系统配置布尔键仍可在 /platform/settings 与本页折叠区切换，
 * 不把非布尔键写成布尔串。Feature Flag 生命周期由上方真实端点承载。
 */
type Setting = { key: string; value: string; updatedAt?: string; updatedBy?: string };

function isBooleanValue(value: string | undefined): boolean {
  return value === "true" || value === "false";
}

function LegacySettingsSection() {
  const settings = useApiList<Setting>(API_PATHS.ops.platform_ops_settings_get);
  const [reason, setReason] = useState("");
  const reasonOk = reason.trim().length >= 3;

  return (
    <details className="mt-4">
      <summary className="cursor-pointer text-xs text-brand-600">通用系统配置（原功能保留 · GET/PUT /platform/ops/settings）</summary>
      <Card className="mt-2">
        <CardHeader title="系统配置" desc="仅布尔字面量键提供切换；非布尔键只读，不提供写按钮" />
        <CardBody>
          <label className="mb-3 block">
            <span className="mb-1 block text-xs">写入理由（至少 3 字符，写入审计）</span>
            <input className="h-10 w-full max-w-lg rounded border border-surface-line px-2 text-sm" value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <ResourceState status={settings.status} error={settings.error} requestId={settings.requestId ?? undefined} onRetry={settings.reload} emptyLabel="服务端未返回配置项">
            <table className="w-full text-xs">
              <thead><tr className="text-left text-slate-400"><th>键</th><th>值</th><th>操作</th></tr></thead>
              <tbody>
                {settings.rows.map((s) => (
                  <tr key={s.key} className="border-t border-surface-line">
                    <td className="py-2 font-mono text-brand-700">{s.key}</td>
                    <td className="font-mono">{s.value}</td>
                    <td>
                      {isBooleanValue(s.value) ? (
                        <div className="flex gap-2">
                          {(["true", "false"] as const).map((v) => (
                            <AsyncButton key={v} size="sm" variant={v === "false" ? "danger" : "secondary"} disabled={!reasonOk || s.value === v}
                              action={() => apiPut(endpoint(API_PATHS.ops.platform_ops_settings_key_put, { key: s.key }), { value: v, reason: reason.trim() })}
                              onSuccess={() => settings.reload()}>设为 {v}</AsyncButton>
                          ))}
                        </div>
                      ) : <Badge tone="slate">非布尔键 · 只读</Badge>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ResourceState>
        </CardBody>
      </Card>
    </details>
  );
}

function EvaluationForm({ onSubmit, busy }: { onSubmit: (dims: Record<string, string>) => void; busy: boolean }) {
  const [dims, setDims] = useState({ environment: "", countryCode: "", tenantId: "", providerCode: "", module: "" });
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block"><span className="mb-1 block text-xs">environment</span><select className="h-10 w-full rounded border border-surface-line px-2 text-sm" value={dims.environment} onChange={(e) => setDims({ ...dims, environment: e.target.value })}><option value="">（不过滤）</option><option>development</option><option>preproduction</option><option>production</option></select></label>
      <label className="block"><span className="mb-1 block text-xs">countryCode</span><input className="h-10 w-full rounded border border-surface-line px-2 text-sm" value={dims.countryCode} onChange={(e) => setDims({ ...dims, countryCode: e.target.value })} maxLength={2} /></label>
      <label className="block"><span className="mb-1 block text-xs">tenantId</span><input className="h-10 w-full rounded border border-surface-line px-2 text-sm" value={dims.tenantId} onChange={(e) => setDims({ ...dims, tenantId: e.target.value })} /></label>
      <label className="block"><span className="mb-1 block text-xs">providerCode</span><input className="h-10 w-full rounded border border-surface-line px-2 text-sm" value={dims.providerCode} onChange={(e) => setDims({ ...dims, providerCode: e.target.value })} /></label>
      <label className="block"><span className="mb-1 block text-xs">module</span><select className="h-10 w-full rounded border border-surface-line px-2 text-sm" value={dims.module} onChange={(e) => setDims({ ...dims, module: e.target.value })}><option value="">（不过滤）</option>{FLAG_MODULES.map((m) => <option key={m}>{m}</option>)}</select></label>
      <div className="flex items-end"><Button size="sm" disabled={busy} onClick={() => onSubmit(dims)}>评估</Button></div>
    </div>
  );
}
