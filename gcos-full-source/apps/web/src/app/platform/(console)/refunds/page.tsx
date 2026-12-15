"use client";

/** 平台退款审批：GET /platform/refunds/ + 真实 review/decision/submit/resolve-unknown 端点。 */
import { useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardHeader, CardBody, Badge } from "@/components/ui/primitives";
import { CapabilityBanner } from "@/components/ui/Capability";
import { AsyncButton } from "@/components/ui/AsyncButton";
import { ApiTable } from "@/components/domain/ApiTable";
import { apiGet, apiPost, API_PATHS, csrfHeaders, endpoint } from "@/lib/api-client";

export default function PlatformRefundsPage() {
  const [refundId, setRefundId] = useState("");
  const [password, setPassword] = useState("");
  const [reasonCode, setReasonCode] = useState("");
  const [evidenceSha256, setEvidenceSha256] = useState("");
  const [decision, setDecision] = useState<"APPROVED" | "REJECTED">("APPROVED");
  const [scenario, setScenario] = useState<"SUCCESS" | "FAIL" | "UNKNOWN" | "DUPLICATE" | "CONFLICT">("SUCCESS");
  const [expectedGeneration, setExpectedGeneration] = useState("");
  const [result, setResult] = useState<string | null>(null);

  return (
    <>
      <PageHeader title="退款审批" desc="退款记录与 Provider 结果均来自真实端点；审批需二次验证。" breadcrumb={["平台后台", "交易与信任", "退款审批"]} cap="REFUND" />
      <CapabilityBanner cap="REFUND" detail="退款全链受证据链与 step-up 约束；本页不伪造审批成功。" />
      <ApiTable
        path={API_PATHS.refund.platform_refunds_get}
        labels={["退款单", "订单", "金额(minor)", "币种", "状态", "创建时间"]}
        fields={["refundId", "orderNo", "amountMinor", "currency", "status", "createdAt"]}
        onRowClick={(row) => setRefundId(String(row.refundId ?? ""))}
      />
      <Card className="mt-5">
        <CardHeader title="审批操作" desc="POST /platform/refunds/:refundId/{review|decision|submit|resolve-unknown}" action={<Badge tone="amber">step-up</Badge>} />
        <CardBody className="space-y-3">
          <input value={refundId} onChange={(e) => setRefundId(e.target.value)} placeholder="点击上表行或输入退款单 ID" className="h-10 w-full rounded-lg border border-surface-line px-3 text-sm" />
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="当前登录密码" className="h-10 w-full rounded-lg border border-surface-line px-3 text-sm" />
          <input value={reasonCode} onChange={(e) => setReasonCode(e.target.value)} placeholder="理由代码" className="h-10 w-full rounded-lg border border-surface-line px-3 text-sm" />
          <input value={evidenceSha256} onChange={(e) => setEvidenceSha256(e.target.value)} placeholder="权威证据 SHA-256（64 位小写十六进制）" className="h-10 w-full rounded-lg border border-surface-line px-3 font-mono text-sm" />
          <select value={decision} onChange={(e) => setDecision(e.target.value as typeof decision)} className="h-10 w-full rounded-lg border border-surface-line px-3 text-sm">
            <option value="APPROVED">APPROVED</option><option value="REJECTED">REJECTED</option>
          </select>
          <select value={scenario} onChange={(e) => setScenario(e.target.value as typeof scenario)} className="h-10 w-full rounded-lg border border-surface-line px-3 text-sm">
            {["SUCCESS", "FAIL", "UNKNOWN", "DUPLICATE", "CONFLICT"].map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
          <input value={expectedGeneration} onChange={(e) => setExpectedGeneration(e.target.value)} placeholder="expectedGeneration（可选）" inputMode="numeric" className="h-10 w-full rounded-lg border border-surface-line px-3 text-sm" />
          <div className="flex flex-wrap gap-3">
            <AsyncButton variant="secondary" disabled={!refundId} action={() => apiPost(endpoint(API_PATHS.refund.platform_refunds_refundId_review_post, { refundId }), { confirmPassword: password }, csrfHeaders())}>复核</AsyncButton>
            <AsyncButton variant="secondary" disabled={!refundId} action={() => apiPost(endpoint(API_PATHS.refund.platform_refunds_refundId_decision_post, { refundId }), { decision, reasonCode, confirmPassword: password, ...(expectedGeneration ? { expectedGeneration: Number(expectedGeneration) } : {}) }, csrfHeaders())}>决议</AsyncButton>
            <AsyncButton variant="danger" disabled={!refundId} action={() => apiPost(endpoint(API_PATHS.refund.platform_refunds_refundId_resolve_unknown_post, { refundId }), { resolution: "PROCESSING", evidenceSha256, reasonCode, confirmPassword: password }, csrfHeaders())}>处理 UNKNOWN</AsyncButton>
            <AsyncButton variant="secondary" disabled={!refundId} action={() => apiPost(endpoint(API_PATHS.refund.platform_refunds_refundId_submit_post, { refundId }), { channel: "MOCK", scenario, confirmPassword: password, ...(expectedGeneration ? { expectedGeneration: Number(expectedGeneration) } : {}) }, csrfHeaders())}>提交 MOCK Provider</AsyncButton>
            <AsyncButton variant="secondary" disabled={!refundId} action={async () => { const res = await apiGet<Record<string, unknown>>(endpoint(API_PATHS.refund.platform_refunds_refundId_result_get, { refundId })); if (res.ok) setResult(JSON.stringify(res.data)); return res; }}>查询结果</AsyncButton>
          </div>
          {result && <pre className="max-h-48 overflow-auto rounded-lg bg-slate-50 p-3 text-[10.5px] leading-5 text-slate-600">{result}</pre>}
          <div className="text-[11px] text-amber-700">提交按钮调用真实端点但固定 channel=MOCK（MOCK_ONLY），不产生真实资金流；结果以服务端返回为准。</div>
        </CardBody>
      </Card>
    </>
  );
}
