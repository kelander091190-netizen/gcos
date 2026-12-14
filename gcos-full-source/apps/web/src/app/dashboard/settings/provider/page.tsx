"use client";

/** Provider 账户：GET account/binding/capabilities + POST binding/activate（真实端点，OWNER + step-up 由服务端裁决）。 */
import { useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardHeader, CardBody, Badge } from "@/components/ui/primitives";
import { CapabilityBanner } from "@/components/ui/Capability";
import { ResourceState } from "@/components/ui/ResourceState";
import { AsyncButton } from "@/components/ui/AsyncButton";
import { ApiTable } from "@/components/domain/ApiTable";
import { apiPost, API_PATHS } from "@/lib/api-client";
import { useApiDetail } from "@/lib/use-api-list";

function Facts({ data }: { data: Record<string, unknown> }) {
  const entries = Object.entries(data).filter(([, v]) => v === null || ["string", "number", "boolean"].includes(typeof v));
  return entries.length === 0 ? <div className="text-[12px] text-slate-400">服务端未返回可展示字段</div> : (
    <div className="space-y-2">
      {entries.map(([k, v]) => (
        <div key={k} className="flex justify-between border-b border-surface-line/60 pb-2 last:border-0">
          <span className="font-mono text-[11px] text-slate-500">{k}</span><span className="text-[12px] text-ink">{String(v)}</span>
        </div>
      ))}
    </div>
  );
}

export default function ProviderPage() {
  const account = useApiDetail<Record<string, unknown>>(API_PATHS.providers.merchant_provider_account_get);
  const binding = useApiDetail<Record<string, unknown>>(API_PATHS.providers.merchant_provider_account_binding_get);
  const [accountId, setAccountId] = useState("");
  const [evidence, setEvidence] = useState("");

  return (
    <>
      <PageHeader title="Provider 账户" desc="Provider 权威状态由服务端返回；前端不复制证件、不自行推导能力。" breadcrumb={["商户后台", "设置", "Provider 账户"]} />
      <CapabilityBanner cap="PROVIDER" detail="绑定与沙盒激活受 OWNER 与高风险 step-up 约束。成功/失败以真实 API 响应为准。" />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="账户状态" desc="GET /merchant/provider-account/" />
          <ResourceState status={account.status} error={account.error} requestId={account.requestId ?? undefined} onRetry={account.reload}>
            <CardBody>{account.data && <Facts data={account.data} />}</CardBody>
          </ResourceState>
        </Card>
        <Card>
          <CardHeader title="当前绑定" desc="GET /merchant/provider-account/binding" />
          <ResourceState status={binding.status} error={binding.error} requestId={binding.requestId ?? undefined} onRetry={binding.reload}>
            <CardBody>{binding.data && <Facts data={binding.data} />}</CardBody>
          </ResourceState>
        </Card>
      </div>

      <Card className="mt-5">
        <CardHeader title="沙盒绑定激活" desc="POST /merchant/provider-account/binding/activate · evidenceSha256 为审批证据摘要" action={<Badge tone="amber">高风险</Badge>} />
        <CardBody className="space-y-3">
          <label className="block"><span className="mb-1 block text-xs font-medium text-slate-700">Provider account id</span>
            <input value={accountId} onChange={(e) => setAccountId(e.target.value)} className="h-10 w-full rounded-lg border border-surface-line px-3 text-sm" placeholder="来自账户状态或 Provider 控制台" />
          </label>
          <label className="block"><span className="mb-1 block text-xs font-medium text-slate-700">审批证据 SHA-256</span>
            <input value={evidence} onChange={(e) => setEvidence(e.target.value)} className="h-10 w-full rounded-lg border border-surface-line px-3 font-mono text-sm" placeholder="64 位小写十六进制" />
          </label>
          <AsyncButton action={() => apiPost(API_PATHS.providers.merchant_provider_account_binding_activate_post, {
            providerId: "airwallex", providerAccountId: accountId, environment: "SANDBOX", evidenceSha256: evidence,
          })} onSuccess={() => { setEvidence(""); binding.reload(); account.reload(); }}>
            提交沙盒激活
          </AsyncButton>
          <div className="text-[11px] text-slate-400">服务端执行 OWNER、step-up 与证据校验；这里不模拟激活成功。</div>
        </CardBody>
      </Card>

      <div className="mt-5">
        <ApiTable title="能力清单" desc="GET /merchant/provider-account/capabilities" path="/merchant/provider-account/capabilities"
          labels={["能力", "状态", "来源"]} fields={["capability", "status", "source"]} />
      </div>
    </>
  );
}
