"use client";

/**
 * 平台商户准入审核（Migration 0026 M26-A）。
 *
 * 后端权威：
 * - `GET /platform/merchant-reviews` → @RequirePlatform('platform:merchant:read')
 *   DEFINER 函数 `gcos_platform_merchant_review_list(tokenHash, limit)` 投影：
 *   tenantId / state / reasonCode / reviewerUserId / reviewedAt / policyVersion / createdAt / updatedAt。
 * - `POST /platform/merchant-reviews/:tenantId/decide` → @RequirePlatform('platform:merchant:suspend')
 *   body `{ decision, reasonCode?, confirmPassword }`，DB 侧校验密码 step-up + 状态机白名单并写审计。
 *   decision ∈ PENDING | APPROVED | REJECTED | NEEDS_INFO；终态不可再改；APPROVED 不会自动启用商户。
 *
 * 口径：无任何硬编码商户；401/403 → 统一拒绝态；字段缺失显示「服务端未返回」；
 * 操作后重新拉取权威列表并展示 request_id。
 */
import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge, Button, Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { PermissionDeniedState, ResourceState } from "@/components/ui/ResourceState";
import { StatusBadge } from "@/components/media/MediaKit";
import { apiGet, apiPost, csrfHeaders } from "@/lib/api-client";
import { hasPermission, isPermissionDenied, usePlatformPermissions } from "@/lib/platform-permissions";

type Row = Record<string, unknown>;

const READ_BIT = "platform:merchant:read";
const DECIDE_BIT = "platform:merchant:suspend";

const DECISIONS: Readonly<Record<string, readonly string[]>> = {
  NOT_SUBMITTED: ["PENDING"],
  PENDING: ["APPROVED", "REJECTED", "NEEDS_INFO"],
  NEEDS_INFO: ["PENDING"],
  APPROVED: [],
  REJECTED: [],
};

function text(row: Row | null, key: string): string {
  if (!row || !Object.prototype.hasOwnProperty.call(row, key) || row[key] === undefined) return "服务端未返回";
  const value = row[key];
  if (value === null) return "null";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

export default function MerchantReviewPage() {
  const identity = usePlatformPermissions();
  const [rows, setRows] = useState<Row[]>([]);
  const [status, setStatus] = useState<"loading" | "error" | "empty" | "ready">("loading");
  const [error, setError] = useState("");
  const [requestId, setRequestId] = useState("");
  const [denied, setDenied] = useState(false);
  const [selected, setSelected] = useState<Row | null>(null);
  const [decision, setDecision] = useState("");
  const [reasonCode, setReasonCode] = useState("");
  const [password, setPassword] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [stepUpToken, setStepUpToken] = useState("");
  const [stepUpExpiry, setStepUpExpiry] = useState("");
  const [stepUpError, setStepUpError] = useState("");
  const [stepUpDenied, setStepUpDenied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [actionResult, setActionResult] = useState<unknown>(null);
  const [actionRequestId, setActionRequestId] = useState("");
  const [nonce, setNonce] = useState(0);

  const load = useCallback(() => {
    let cancelled = false;
    setStatus("loading");
    setError("");
    setDenied(false);
    void apiGet<unknown>("/platform/merchant-reviews").then((result) => {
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
        setError("契约不符：服务端未返回商户审核列表数组（fail-closed）");
        setRequestId(result.request_id);
        return;
      }
      if (list.some((row) => !row || typeof row !== "object" || Array.isArray(row))) {
        setStatus("error");
        setError("契约不符：审核列表包含非对象行（fail-closed）");
        setRequestId(result.request_id);
        return;
      }
      setRows(list as Row[]);
      setRequestId(result.request_id);
      setStatus(list.length === 0 ? "empty" : "ready");
    });
    return () => {
      cancelled = true;
    };
  }, [nonce]);

  useEffect(load, [load]);

  const canDecide = hasPermission(identity.identity, DECIDE_BIT);
  const available = selected ? DECISIONS[String(selected.state ?? "")] ?? [] : [];

  /** operation-bound MFA ticket: POST /platform/auth/mfa/step-up/challenge */
  const requestStepUp = async () => {
    setStepUpError("");
    setStepUpDenied(false);
    if (!/^\d{6}$/.test(mfaCode.trim())) {
      setStepUpError("请输入 6 位 MFA 验证码后再申请审核票据。");
      throw new Error("MFA 验证码格式错误");
    }
    const result = await apiPost<{ token?: string; expiresAt?: string }>(
      "/platform/auth/mfa/step-up/challenge",
      { operation: "merchant_review_decision", code: mfaCode.trim() },
      csrfHeaders(),
    );
    if (!result.ok || typeof result.data?.token !== "string") {
      const message = result.ok
        ? "step-up 响应未返回 token（fail-closed，不提交决策）"
        : `${result.error.code}: ${result.error.message}（request_id: ${result.error.request_id}）`;
      if (!result.ok && /MFA|UNAUTH|FORBIDDEN|PLATFORM_/i.test(result.error.code)) setStepUpDenied(true);
      setStepUpError(message);
      setStepUpToken("");
      throw new Error(message);
    }
    // 票据只保存在本页内存，不写入浏览器持久存储，也不进入 URL / 日志。
    setStepUpToken(result.data.token);
    setStepUpExpiry(result.data.expiresAt ?? "服务端未返回");
    setMfaCode("");
  };

  const submit = async () => {
    if (!selected || !decision || password.length === 0) {
      setActionError("请选择决策目标、决策项并输入当前登录密码（step-up）。");
      throw new Error("缺少必填字段");
    }
    if (!stepUpToken) {
      setActionError("请先完成 merchant_review_decision 的 MFA step-up 并取得票据，再提交决策（不绕过）。");
      setStepUpDenied(true);
      throw new Error("缺少 step-up 票据");
    }
    setBusy(true);
    setActionError("");
    const tenantId = text(selected, "tenantId");
    const result = await apiPost(`/platform/merchant-reviews/${encodeURIComponent(tenantId)}/decide`, {
      decision,
      ...(reasonCode.trim() ? { reasonCode: reasonCode.trim() } : {}),
      confirmPassword: password,
    }, { ...csrfHeaders(), "x-step-up-token": stepUpToken });
    setBusy(false);
    if (!result.ok) {
      setActionError(`${result.error.code}: ${result.error.message}（request_id: ${result.error.request_id}）`);
      if (/MFA|UNAUTH|FORBIDDEN|PLATFORM_/i.test(result.error.code)) {
        setStepUpDenied(true);
        setStepUpToken("");
      }
      throw new Error(result.error.message);
    }
    setActionResult(result.data);
    setActionRequestId(result.request_id);
    setPassword("");
    setDecision("");
    setReasonCode("");
    setStepUpToken("");
    setSelected(null);
    setNonce((n) => n + 1);
  };

  if (identity.status === "denied") {
    return (
      <>
        <PageHeader title="商户审核" desc="仅平台身份可访问；权限由服务端 PlatformGuard 裁决。" breadcrumb={["平台后台", "主体与合规", "商户审核"]} />
        <PermissionDeniedState error={identity.error} requestId={identity.requestId ?? undefined} hint="当前会话不是有效的平台身份（商户或匿名会话不能访问平台审核）。" onRetry={identity.reload} />
      </>
    );
  }

  if (denied) {
    return (
      <>
        <PageHeader title="商户审核" desc="服务端拒绝：当前会话无权读取商户审核列表。" breadcrumb={["平台后台", "主体与合规", "商户审核"]} />
        <PermissionDeniedState error={error} requestId={requestId} hint="当前会话缺少 platform:merchant:read（或平台身份无效）；请切换具备审核权限的平台账号。" onRetry={() => setNonce((n) => n + 1)} />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="商户审核"
        desc="真实 DEFINER 投影：GET /platform/merchant-reviews；决策 POST /platform/merchant-reviews/:tenantId/decide（密码 step-up + 状态机 + 审计）。"
        breadcrumb={["平台后台", "主体与合规", "商户审核"]}
      />
      {identity.status === "ready" && !hasPermission(identity.identity, READ_BIT) && (
        <p role="status" className="mb-3 text-xs text-amber-700">当前会话缺少 {READ_BIT}，列表可能返回 403（服务端最终裁决）。</p>
      )}
      {identity.status === "ready" && !canDecide && (
        <p role="status" className="mb-3 text-xs text-amber-700">当前会话缺少 {DECIDE_BIT}，审核决策不可用（只读）。</p>
      )}
      <Card className="mb-4">
        <CardHeader title="MFA step-up 票据（审核决策前置）" desc="POST /platform/auth/mfa/step-up/challenge · operation=merchant_review_decision；票据只保存在本页内存" />
        <CardBody>
          <div className="flex flex-wrap items-end gap-2">
            <label className="block">
              <span className="mb-1 block text-xs font-medium">6 位 MFA 验证码</span>
              <input
                className="h-10 rounded border border-surface-line px-2 text-sm"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                maxLength={6}
                inputMode="numeric"
                autoComplete="one-time-code"
                aria-label="MFA 验证码"
              />
            </label>
            <Button size="sm" loading={busy} disabled={busy || !mfaCode} onClick={() => void requestStepUp()}>获取审核票据</Button>
            <Badge tone={stepUpToken ? "green" : "slate"}>
              {stepUpToken ? `已取得 · 有效期 ${stepUpExpiry}` : "未取得票据（不可提交决策）"}
            </Badge>
          </div>
          {stepUpError && <p role="alert" className="mt-2 text-xs text-red-700">{stepUpError}</p>}
          {stepUpDenied && (
            <div className="mt-3">
              <PermissionDeniedState
                error={stepUpError || actionError}
                hint="MFA step-up 未通过或票据无效；请重新完成验证后再提交审核决策。前端不绕过该流程。"
                onRetry={() => { setStepUpDenied(false); setStepUpError(""); setStepUpToken(""); }}
              />
            </div>
          )}
        </CardBody>
      </Card>
      {actionError && <p role="alert" className="mb-3 text-xs text-red-700">{actionError}</p>}
      <ResourceState status={status} error={error} requestId={requestId} onRetry={() => setNonce((n) => n + 1)} emptyLabel="服务端暂无待审记录">
        <Card>
          <CardHeader title="商户审核状态" desc={`共 ${rows.length} 条；字段全部来自服务端投影`} />
          <CardBody>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-slate-400">
                    <th className="pr-3">租户</th><th className="pr-3">状态</th><th className="pr-3">原因码</th>
                    <th className="pr-3">审核人</th><th className="pr-3">审核时间</th><th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={text(row, "tenantId")} className="border-t border-surface-line">
                      <td className="py-2 pr-3 font-mono text-xs">{text(row, "tenantId")}</td>
                      <td className="pr-3"><StatusBadge status={text(row, "state")} /></td>
                      <td className="pr-3">{text(row, "reasonCode")}</td>
                      <td className="pr-3 font-mono text-xs">{text(row, "reviewerUserId")}</td>
                      <td className="pr-3">{text(row, "reviewedAt")}</td>
                      <td>
                        <Button size="sm" variant="secondary" onClick={() => { setSelected(row); setDecision(""); setReasonCode(""); setActionError(""); }}>
                          详情 / 决策
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {requestId && requestId !== "client" && <p className="mt-2 font-mono text-[10px] text-slate-400">request_id: {requestId}</p>}
          </CardBody>
        </Card>
      </ResourceState>

      {selected && (
        <Card className="mt-4">
          <CardHeader title={`审核详情 · ${text(selected, "tenantId")}`} action={<Button size="sm" variant="ghost" onClick={() => setSelected(null)}>关闭</Button>} />
          <CardBody>
            <dl className="grid gap-2 text-xs sm:grid-cols-2">
              {["state", "reasonCode", "reviewerUserId", "reviewedAt", "policyVersion", "createdAt", "updatedAt"].map((key) => (
                <div key={key}><dt className="text-[11px] text-slate-400">{key}</dt><dd className="break-words text-ink">{text(selected, key)}</dd></div>
              ))}
            </dl>
            <div className="mt-4 space-y-3 border-t border-surface-line pt-3">
              <label className="block">
                <span className="mb-1 block text-xs font-medium">决策 *</span>
                <select aria-label="审核决策" className="h-10 rounded border border-surface-line px-2 text-sm" value={decision} onChange={(e) => setDecision(e.target.value)}>
                  <option value="">请选择</option>
                  {available.map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium">原因码（可选，写入审核记录）</span>
                <input className="h-10 w-full rounded border border-surface-line px-2 text-sm" value={reasonCode} onChange={(e) => setReasonCode(e.target.value)} maxLength={200} />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium">当前登录密码（step-up）*</span>
                <input type="password" autoComplete="current-password" className="h-10 w-full rounded border border-surface-line px-2 text-sm" value={password} onChange={(e) => setPassword(e.target.value)} />
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <Button loading={busy} disabled={busy || !canDecide || available.length === 0 || !decision || !password || !stepUpToken} onClick={() => void submit()}>提交决策</Button>
                {available.length === 0 && <Badge tone="slate">当前状态为终态，服务端不允许再变更（APPROVED 不会自动启用商户）。</Badge>}
                {!canDecide && <span className="text-xs text-amber-700">需要 {DECIDE_BIT} 权限位。</span>}
              </div>
            </div>
          </CardBody>
        </Card>
      )}

      {actionResult !== null && (
        <Card className="mt-4 border-emerald-200">
          <CardBody>
            <p role="status" className="mb-2 text-xs text-emerald-700">服务端已接受决策；结果以返回体为准。</p>
            <pre className="overflow-auto rounded bg-slate-950 p-3 text-[11px] text-slate-100">{JSON.stringify(actionResult, null, 2)}</pre>
            {actionRequestId && <p className="mt-1 font-mono text-[10px] text-slate-500">request_id: {actionRequestId}</p>}
          </CardBody>
        </Card>
      )}
    </>
  );
}
