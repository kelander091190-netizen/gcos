"use client";

/** 账户安全：GET /auth/me + 真实 MFA/会话/邮箱变更/改密/限制申诉端点（AUTH-006/007）。 */
import { useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardHeader, CardBody } from "@/components/ui/primitives";
import { ResourceState } from "@/components/ui/ResourceState";
import { AsyncButton } from "@/components/ui/AsyncButton";
import { Tabs } from "@/components/ui/Tabs";
import { apiPost, API_PATHS } from "@/lib/api-client";
import { useApiDetail } from "@/lib/use-api-list";

export default function AccountPage() {
  const me = useApiDetail<Record<string, unknown>>(API_PATHS.auth.auth_me_get);
  const restriction = useApiDetail<Record<string, unknown>>("/auth/account/restriction/status");
  const [code, setCode] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [emailPassword, setEmailPassword] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [appealReason, setAppealReason] = useState("");
  return (
    <>
      <PageHeader title="账户安全" desc="MFA 与会话由真实 auth 端点管理；高风险操作需 step-up。" breadcrumb={["商户后台", "管理", "账户安全"]} />
      <Tabs items={[
        {
          id: "mfa", label: "安全 / MFA", content: (
            <div className="space-y-5">
              <Card>
                <CardHeader title="当前登录身份" desc="GET /auth/me" />
                <ResourceState status={me.status} error={me.error} requestId={me.requestId ?? undefined} onRetry={me.reload}>
                  <CardBody className="space-y-2">
                    {Object.entries(me.data ?? {}).filter(([, v]) => v === null || ["string", "number", "boolean"].includes(typeof v)).map(([k, v]) => (
                      <div key={k} className="flex justify-between border-b border-surface-line/60 pb-2 last:border-0"><span className="font-mono text-[11px] text-slate-500">{k}</span><span className="text-[12px] text-ink">{String(v)}</span></div>
                    ))}
                  </CardBody>
                </ResourceState>
              </Card>
              <Card>
                <CardHeader title="MFA 操作" desc="POST /auth/mfa/enroll · /auth/mfa/confirm · /auth/mfa/unbind" />
                <CardBody className="space-y-3">
                  <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="TOTP 验证码" className="h-10 w-full max-w-xs rounded-lg border border-surface-line px-3 text-sm" />
                  <div className="flex flex-wrap gap-3">
                    <AsyncButton action={() => apiPost(API_PATHS.auth.auth_mfa_enroll_post, {})} onSuccess={() => me.reload()}>申请绑定</AsyncButton>
                    <AsyncButton variant="secondary" action={() => apiPost(API_PATHS.auth.auth_mfa_confirm_post, { code })} onSuccess={() => { setCode(""); me.reload(); }}>确认绑定</AsyncButton>
                    <AsyncButton variant="danger" confirmText="确认解绑 MFA？" action={() => apiPost(API_PATHS.auth.auth_mfa_unbind_post, { code })} onSuccess={() => me.reload()}>解绑</AsyncButton>
                    <AsyncButton variant="secondary" action={() => apiPost(API_PATHS.auth.auth_sessions_revoke_all_post, {})} onSuccess={() => me.reload()}>撤销全部会话</AsyncButton>
                  </div>
                  <div className="text-[11px] text-slate-400">请求体字段以服务端 DTO 为准；错误码与 request_id 由 AsyncButton 原样呈现。</div>
                </CardBody>
              </Card>
            </div>
          ),
        },
        {
          id: "credentials", label: "邮箱 / 密码", content: (
            <div className="space-y-5">
              <Card>
                <CardHeader title="变更登录邮箱" desc="POST /auth/email/change · 需当前密码，成功后撤销全部会话" />
                <CardBody className="space-y-3">
                  <input value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="新邮箱" className="h-10 w-full max-w-sm rounded-lg border border-surface-line px-3 text-sm" />
                  <input type="password" value={emailPassword} onChange={(e) => setEmailPassword(e.target.value)} placeholder="当前密码" className="h-10 w-full max-w-sm rounded-lg border border-surface-line px-3 text-sm" />
                  <AsyncButton action={() => apiPost("/auth/email/change", { newEmail, currentPassword: emailPassword })} onSuccess={() => { setNewEmail(""); setEmailPassword(""); me.reload(); }}>确认换绑</AsyncButton>
                </CardBody>
              </Card>
              <Card>
                <CardHeader title="主动修改密码" desc="POST /auth/password/change · 需当前密码，成功后撤销全部会话" />
                <CardBody className="space-y-3">
                  <input type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} placeholder="当前密码" className="h-10 w-full max-w-sm rounded-lg border border-surface-line px-3 text-sm" />
                  <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="新密码（至少 8 位）" className="h-10 w-full max-w-sm rounded-lg border border-surface-line px-3 text-sm" />
                  <AsyncButton variant="danger" confirmText="改密后将退出所有设备，确认？" action={() => apiPost("/auth/password/change", { currentPassword, newPassword })} onSuccess={() => { setCurrentPassword(""); setNewPassword(""); me.reload(); }}>修改密码</AsyncButton>
                </CardBody>
              </Card>
            </div>
          ),
        },
        {
          id: "restriction", label: "账户限制 / 申诉", content: (
            <div className="space-y-5">
              <Card>
                <CardHeader title="当前限制状态" desc="POST /auth/account/restriction/status" />
                <ResourceState status={restriction.status} error={restriction.error} requestId={restriction.requestId ?? undefined} onRetry={restriction.reload}>
                  <CardBody className="space-y-2">
                    {Object.entries(restriction.data ?? {}).filter(([, v]) => v === null || ["string", "number", "boolean"].includes(typeof v)).map(([k, v]) => (
                      <div key={k} className="flex justify-between border-b border-surface-line/60 pb-2 last:border-0"><span className="font-mono text-[11px] text-slate-500">{k}</span><span className="text-[12px] text-ink">{String(v)}</span></div>
                    ))}
                  </CardBody>
                </ResourceState>
              </Card>
              <Card>
                <CardHeader title="提交限制申诉" desc="POST /auth/account/restriction/appeal · 由平台复核（职责分离）" />
                <CardBody className="space-y-3">
                  <input value={appealReason} onChange={(e) => setAppealReason(e.target.value)} placeholder="申诉理由" className="h-10 w-full max-w-sm rounded-lg border border-surface-line px-3 text-sm" />
                  <AsyncButton action={() => apiPost("/auth/account/restriction/appeal", { reason: appealReason })} onSuccess={() => { setAppealReason(""); restriction.reload(); }}>提交申诉</AsyncButton>
                </CardBody>
              </Card>
            </div>
          ),
        },
      ]} />
    </>
  );
}
