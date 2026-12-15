"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Lock, FileText, ArrowRight } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, Badge, Button } from "@/components/ui/primitives";
import { CapabilityBanner } from "@/components/ui/Capability";
import { Modal } from "@/components/ui/Modal";
import { ApiTable } from "@/components/domain/ApiTable";
import { API_PATHS } from "@/lib/api-client";

/** GET /merchant/refunds —— 退款列表来自服务端；写操作仍受 REFUND 冻结语义约束。 */
export default function RefundsPage() {
  const router = useRouter();
  const [showModal, setShowModal] = useState(false);
  return (
    <>
      <PageHeader
        title="售后退款"
        desc="退款申请 / 决策 / Provider 状态 / 费用冲回矩阵。"
        breadcrumb={["商户后台", "商业", "售后退款"]}
        cap="REFUND"
        actions={<Button variant="secondary" onClick={() => setShowModal(true)}><FileText className="h-4 w-4" /> 退款政策说明</Button>}
      />
      <CapabilityBanner
        cap="REFUND"
        detail="退款全链当前冻结：权威证据链闭合前，提交将返回 422 REFUND_AUTHORITATIVE_EVIDENCE_MISSING。可浏览真实退款记录与状态，但不可放行冻结语义。"
      />

      <ApiTable
        title="退款申请"
        desc="GET /merchant/refunds · 仅显示服务端返回字段，点击进入详情"
        path={API_PATHS.merchant.merchant_refunds_get}
        labels={["退款单", "原订单", "金额(minor)", "币种", "状态", "创建时间"]}
        fields={["refundId", "orderNo", "amountMinor", "currency", "status", "createdAt"]}
        onRowClick={(row) => {
          const id = String(row.refundId ?? "");
          if (id) router.push(`/dashboard/refunds/${encodeURIComponent(id)}`);
        }}
      />

      <Modal open={showModal} onClose={() => setShowModal(false)} title="退款操作当前不可用"
        footer={<><Button variant="secondary" onClick={() => setShowModal(false)}>关闭</Button><Link href="/dashboard/orders"><Button>查看原订单 <ArrowRight className="h-4 w-4" /></Button></Link></>}>
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-[13px] leading-6 text-slate-700">
          <p className="font-medium text-up">422 REFUND_AUTHORITATIVE_EVIDENCE_MISSING</p>
          <p className="mt-1">权威证据链闭合前，退款决策与执行保持冻结。这是安全语义，不可放宽。</p>
        </div>
        <p className="mt-4 flex items-center gap-2 text-[12px] text-slate-500"><Lock className="h-3.5 w-3.5" /> 列表数据来自真实 API；本弹窗不执行任何写操作。</p>
      </Modal>
      <Card className="mt-4 p-3 text-[11px] text-slate-400">状态标签以服务端 status 字段为准：<Badge tone="slate">pending_evidence</Badge> <Badge tone="slate">under_review</Badge> <Badge tone="slate">resolved</Badge></Card>
    </>
  );
}
