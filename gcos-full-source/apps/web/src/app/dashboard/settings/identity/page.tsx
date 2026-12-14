"use client";

/**
 * 身份认证：GET /merchant/kyb/status + GET /merchant/kyb/history，全部只读服务端事实。
 *
 * Phase36 CR-18：更正原有「Provider authoritative」误导文案。后端事实为
 * apps/api/src/identity/identity.types.ts:40-42：
 *   VERIFICATION_MODE = INTERNAL_SIMULATION
 *   PROVIDER_VERIFICATION = NOT_PERFORMED
 *   REVIEW_AUTHORITY_LABEL = PLATFORM_INTERNAL_SIMULATION
 * 本页展示的是服务端事实标记，不代表任何真实 Provider 权威核验已完成。
 */
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardHeader, CardBody, Badge } from "@/components/ui/primitives";
import { CapabilityBanner } from "@/components/ui/Capability";
import { ResourceState } from "@/components/ui/ResourceState";
import { ApiTable } from "@/components/domain/ApiTable";
import { useApiDetail } from "@/lib/use-api-list";
import { API_PATHS } from "@/lib/api-client";

export default function IdentityPage() {
  const status = useApiDetail<Record<string, unknown>>(API_PATHS.identity.merchant_kyb_status_get);
  return (
    <>
      <PageHeader
        title="身份认证"
        desc="身份状态来自服务端事实标记；当前为 INTERNAL_SIMULATION，Provider 权威核验 NOT_PERFORMED。"
        breadcrumb={["商户后台", "设置", "身份认证"]}
        cap="KYC_KYB"
      />
      <CapabilityBanner
        cap="KYC_KYB"
        detail="核验模式为 INTERNAL_SIMULATION，provider_verification = NOT_PERFORMED，review authority = PLATFORM_INTERNAL_SIMULATION（identity.types.ts:40-42）。本页不复制 PII、不发假审核按钮，不把模拟状态标为 Provider 权威结论。"
      />
      <Card className="max-w-2xl">
        <CardHeader
          title="当前 KYB 状态"
          desc="GET /merchant/kyb/status · 服务端事实字段"
          action={
            <span className="flex flex-wrap gap-2">
              <Badge tone="amber">INTERNAL_SIMULATION</Badge>
              <Badge tone="slate">NOT_PERFORMED</Badge>
              <Badge tone="slate">NOT_LIVE</Badge>
            </span>
          }
        />
        <ResourceState status={status.status} error={status.error} requestId={status.requestId ?? undefined} onRetry={status.reload}>
          <CardBody className="space-y-2">
            {Object.entries(status.data ?? {}).filter(([, v]) => v === null || ["string", "number", "boolean"].includes(typeof v)).map(([k, v]) => (
              <div key={k} className="flex justify-between border-b border-surface-line/60 pb-2 last:border-0">
                <span className="font-mono text-[11px] text-slate-500">{k}</span><span className="text-[12px] text-ink">{String(v)}</span>
              </div>
            ))}
          </CardBody>
        </ResourceState>
        <CardBody className="border-t border-surface-line/60 pt-2 text-[11px] leading-5 text-slate-500">
          页面不将任何字段推断为「Provider 已权威核验」。真实 Provider KYC/KYB 需合同、Sandbox 与法律授权后单独接入（BLOCKED_EXTERNAL）。
        </CardBody>
      </Card>
      <div className="mt-5">
        <ApiTable title="状态历史" desc="GET /merchant/kyb/history" path="/merchant/kyb/history"
          labels={["事件", "状态", "来源", "时间"]} fields={["event", "status", "source", "created_at"]} />
      </div>
    </>
  );
}
