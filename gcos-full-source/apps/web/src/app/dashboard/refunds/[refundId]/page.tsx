"use client";

/**
 * 商户退款详情：只读服务端事实（GET /merchant/refunds/:refundId）。
 * 当前无商户侧退款审核/决策端点（平台端点不属于商户权限），审核动作明确 NOT_IMPLEMENTED，
 * 不伪造按钮、不自行计算金额或业务成功。
 */
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, AlertTriangle, ShieldCheck } from "lucide-react";
import { presentMoney } from "@gcos/shared";
import { API_PATHS } from "@/lib/api-client";
import { fillPath } from "@/lib/api-endpoints";
import { useApiDetail } from "@/lib/use-api-list";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge, Card, CardBody } from "@/components/ui/primitives";
import { ResourceState } from "@/components/ui/ResourceState";
import { CapabilityBanner } from "@/components/ui/Capability";

interface RefundView {
  refundId: string;
  status: string;
  providerStatus: string;
  ledgerStatus: string;
  amountMinor: string;
  refundIncrementMinor: string;
  cumulativeRefundMinor: string;
  currency: string;
  isFullRefund: boolean;
  isMockRefund: boolean;
  authoritativeEvidenceAvailable: boolean;
  evidenceMode?: string;
  evidenceDigest: string | null;
  providerRefundReference: string | null;
  generation: number;
  statusHistory: Array<{ status?: string; createdAt?: string; reason?: string; actorType?: string }>;
  createdAt: string;
  updatedAt: string;
}

export default function MerchantRefundDetailPage() {
  const params = useParams<{ refundId: string }>();
  const refundId = params?.refundId ?? "";
  const detail = useApiDetail<RefundView>(
    refundId ? fillPath(API_PATHS.merchant.merchant_refunds_refundId_get, { refundId }) : null,
  );
  const r = detail.data;
  const amount = r ? presentMoney(r.amountMinor, r.currency) : null;

  return (
    <>
      <PageHeader title="退款详情" desc="退款事实与审计历史均来自服务端；MOCK_ONLY 不代表资金已划拨。" breadcrumb={["商户后台", "商业", "售后退款", refundId]} />
      <div className="mb-4">
        <Link href="/dashboard/refunds" className="inline-flex items-center gap-1.5 text-[12px] text-slate-500 hover:text-ink"><ArrowLeft className="h-3.5 w-3.5" /> 返回退款队列</Link>
      </div>
      <CapabilityBanner cap="REFUND" detail="商户侧审核/决策端点尚未登记（NOT_IMPLEMENTED）；平台审批端点不属于商户权限。本页只呈现服务端退款事实与审计历史。" />
      <ResourceState status={detail.status} error={detail.error} requestId={detail.requestId ?? undefined} onRetry={detail.reload} emptyLabel="服务端未返回该退款案件（可能不存在或不属于当前租户）">
        {r && (
          <>
            <Card className="mt-5"><CardBody>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-mono text-[13px] text-ink">{r.refundId}</div>
                <div className="flex flex-wrap gap-2">
                  <Badge tone="amber">{r.status}</Badge>
                  {r.isMockRefund && <Badge tone="slate">MOCK_ONLY</Badge>}
                </div>
              </div>
              <div className="mt-4 grid gap-3 text-[12px] sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg bg-slate-50 p-3"><div className="text-[10.5px] text-slate-400">申请金额</div><div className="mt-0.5 font-semibold tabular-nums text-ink">{amount?.valid ? amount.displayAmount : "金额不可用"}</div></div>
                <div className="rounded-lg bg-slate-50 p-3"><div className="text-[10.5px] text-slate-400">Provider 状态</div><div className="mt-0.5 text-ink">{r.providerStatus}</div></div>
                <div className="rounded-lg bg-slate-50 p-3"><div className="text-[10.5px] text-slate-400">账本状态</div><div className="mt-0.5 text-ink">{r.ledgerStatus}</div></div>
                <div className="rounded-lg bg-slate-50 p-3"><div className="text-[10.5px] text-slate-400">权威证据</div><div className="mt-0.5 text-ink">{r.authoritativeEvidenceAvailable ? "服务端标记可用" : "不可用"}</div></div>
              </div>
              <div className="mt-3 text-[11px] leading-5 text-slate-500">generation {r.generation} · evidenceMode {r.evidenceMode ?? "服务端未提供"} · providerRef {r.providerRefundReference ?? "—"}</div>
            </CardBody></Card>

            <Card className="mt-4"><CardBody>
              <h2 className="text-[13px] font-semibold text-ink">状态历史（服务端审计）</h2>
              {r.statusHistory?.length ? (
                <ul className="mt-3 space-y-2">
                  {r.statusHistory.map((h, i) => (
                    <li key={i} className="flex flex-wrap gap-2 rounded-lg bg-slate-50 p-3 text-[11.5px] text-slate-600">
                      <span className="font-medium text-ink">{h.status ?? "—"}</span>
                      <span className="text-slate-400">{h.createdAt ?? "—"}</span>
                      {h.reason && <span>{h.reason}</span>}
                    </li>
                  ))}
                </ul>
              ) : <p className="mt-3 text-[11px] text-slate-400">服务端未返回状态历史。</p>}
            </CardBody></Card>

            <Card className="mt-4 border-amber-200"><CardBody>
              <div className="flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-amber-600" /><h2 className="text-[13px] font-semibold text-amber-800">审核动作 NOT_IMPLEMENTED</h2></div>
              <p className="mt-2 text-[11.5px] leading-5 text-slate-600">商户侧退款审核/执行端点未登记；当前没有可调用的权威写接口，因此不提供通过/拒绝/提交按钮。平台审批请在平台后台按 step-up 流程执行。</p>
            </CardBody></Card>
            <div className="mt-3 flex items-center gap-2 text-[10.5px] text-slate-400"><ShieldCheck className="h-3.5 w-3.5" /> 数据源：GET /merchant/refunds/:refundId · 前端不计算金额或业务成功</div>
          </>
        )}
      </ResourceState>
    </>
  );
}
