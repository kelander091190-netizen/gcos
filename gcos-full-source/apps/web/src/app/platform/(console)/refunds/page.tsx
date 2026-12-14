"use client";

/** 平台退款审批：GET /platform/refunds/ + 真实 review/decision/submit/resolve-unknown 端点。 */
import { useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardHeader, CardBody, Badge } from "@/components/ui/primitives";
import { CapabilityBanner } from "@/components/ui/Capability";
import { AsyncButton } from "@/components/ui/AsyncButton";
import { ApiTable } from "@/components/domain/ApiTable";
import { apiPost, API_PATHS, endpoint } from "@/lib/api-client";

export default function PlatformRefundsPage() {
  const [refundId, setRefundId] = useState("");
  const [password, setPassword] = useState("");
  const [reasonCode, setReasonCode] = useState("");
  const [evidenceSha256, setEvidenceSha256] = useState("");
  const [decision, setDecision] = useState<"APPROVED" | "REJECTED">("APPROVED");

  return (
    <>
      <PageHeader title="退款审批" desc="退款记录与 Provider 结果均来自真实端点；审批需二次验证。" breadcrumb={["平台后台", "交易与信任", "退款审批"]} cap="REFUND" />
      <CapabilityBanner cap="REFUND" detail="退款全链受证据链与 step-up 约束；本页不伪造审批成功。" />
      <ApiTable
        path={API_PATHS.refund.platform_refunds_get}
        labels={["退款单", "订单", "金额(分)", "状态", "创建时间"]}
        fields={["id", "order_id", "amount_minor", "status", "created_at"]}
        onRowClick={(row) => setRefundId(String(row.id ?? row.refund_id ?? ""))}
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
          <div className="flex flex-wrap gap-3">
            <AsyncButton variant="secondary" disabled={!refundId} action={() => apiPost(endpoint(API_PATHS.refund.platform_refunds_refundId_review_post, { refundId }), { confirmPassword: password })}>复核</AsyncButton>
            <AsyncButton variant="secondary" disabled={!refundId} action={() => apiPost(endpoint(API_PATHS.refund.platform_refunds_refundId_decision_post, { refundId }), { decision, reasonCode, confirmPassword: password })}>决议</AsyncButton>
            <AsyncButton variant="danger" disabled={!refundId} action={() => apiPost(endpoint(API_PATHS.refund.platform_refunds_refundId_resolve_unknown_post, { refundId }), { resolution: "PROCESSING", evidenceSha256, reasonCode, confirmPassword: password })}>处理 UNKNOWN</AsyncButton>
          </div>
          <div className="text-[11px] text-slate-400">提交到 Provider 需 MOCK channel 与场景参数，前端不提供模拟资金流按钮。</div>
        </CardBody>
      </Card>
    </>
  );
}
