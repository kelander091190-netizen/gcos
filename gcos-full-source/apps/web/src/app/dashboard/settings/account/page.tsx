"use client";

/** 账户安全：GET /auth/me + 真实 MFA/会话端点；邮箱变更与 Owner 交接无后端端点，明确 BLOCKED。 */
import { useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardHeader, CardBody, Badge } from "@/components/ui/primitives";
import { ResourceState } from "@/components/ui/ResourceState";
import { AsyncButton } from "@/components/ui/AsyncButton";
import { Tabs } from "@/components/ui/Tabs";
import { apiPost, API_PATHS } from "@/lib/api-client";
import { useApiDetail } from "@/lib/use-api-list";

export default function AccountPage() {
  const me = useApiDetail<Record<string, unknown>>(API_PATHS.auth.auth_me_get);
  const [code, setCode] = useState("");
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
          id: "blocked", label: "邮箱 / Owner 交接", content: (
            <Card className="border-amber-200">
              <CardHeader title="BLOCKED：无对应真实后端端点" desc="不提供假保存按钮" action={<Badge tone="amber">BLOCKED</Badge>} />
              <CardBody className="space-y-2 text-[12px] leading-6 text-amber-800">
                <p>邮箱变更：当前 auth 契约仅提供 email-verification/request 与 confirm，未提供已登录用户的换绑端点。</p>
                <p>Owner 交接：团队契约仅支持 STAFF / FINANCE 改角色与移除，OWNER 不可通过接口授予。</p>
                <p>上述能力在后端补齐并经权限矩阵验证前，本页不提供可点击的模拟操作。</p>
              </CardBody>
            </Card>
          ),
        },
      ]} />
    </>
  );
}
