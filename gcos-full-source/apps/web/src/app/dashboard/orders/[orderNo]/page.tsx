"use client";

import Link from "next/link";
import { use } from "react";
import { ArrowLeft, Package, CreditCard, FileText } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardHeader, CardBody, Badge } from "@/components/ui/primitives";
import { CapabilityBadge } from "@/components/ui/Capability";
import { CopyButton } from "@/components/ui/CopyButton";
import { ResourceState } from "@/components/ui/ResourceState";
import { useApiDetail } from "@/lib/use-api-list";
import { API_PATHS, endpoint } from "@/lib/api-client";

/** 真实订单详情：GET /orders/:orderNo。未知单号进入空态，不用首条演示数据顶替。 */
const LABELS: Array<[string, string]> = [
  ["order_no", "订单号"], ["id", "订单 ID"], ["status", "状态"],
  ["buyer_email", "客户邮箱"], ["product_name", "商品"], ["product_version_id", "商品版本"],
  ["amount_minor", "金额（分）"], ["pricing_currency", "币种"], ["created_at", "创建时间"],
  ["quote_id", "报价 ID"],
];

export default function OrderDetailPage({ params }: { params: Promise<{ orderNo: string }> }) {
  const { orderNo } = use(params);
  const detail = useApiDetail<Record<string, unknown>>(
    endpoint(API_PATHS.order.orders_orderNo_get, { orderNo }),
  );

  return (
    <>
      <PageHeader title={`订单 ${orderNo}`} desc="订单引用 product_version_id 与报价快照，历史不可变。" breadcrumb={["商户后台", "订单管理", orderNo]} cap="SOURCE_EXTRACTED" />
      <Link href="/dashboard/orders" className="mb-4 inline-flex items-center gap-1.5 text-[12px] text-slate-500 hover:text-ink"><ArrowLeft className="h-3.5 w-3.5" /> 返回订单列表</Link>
      <ResourceState status={detail.status} error={detail.error} requestId={detail.requestId ?? undefined} onRetry={detail.reload} emptyLabel={`未找到订单 ${orderNo}（服务端返回空结果）`}>
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="space-y-5 lg:col-span-2">
            <Card>
              <CardHeader title="服务端订单事实" desc="GET /orders/:orderNo · 金额与状态均来自服务端，前端不参与计算" />
              <CardBody>
                <div className="flex items-center gap-4 rounded-xl border border-surface-line p-4">
                  <Package className="h-5 w-5 text-brand-600" />
                  <div className="flex-1 text-[14px] font-medium text-ink">
                    {String(detail.data?.product_name ?? detail.data?.product_version_id ?? "—")}
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-semibold tabular-nums text-ink">{String(detail.data?.amount_minor ?? "—")}</div>
                    <div className="text-[10px] text-slate-400">{String(detail.data?.pricing_currency ?? "分")}</div>
                  </div>
                </div>
                <div className="mt-4 space-y-2 text-[13px]">
                  {LABELS.map(([key, label]) => (
                    <div key={key} className="flex justify-between border-b border-surface-line/60 pb-2 last:border-0">
                      <span className="text-slate-500">{label}</span>
                      <span className="text-right text-ink">{detail.data?.[key] === undefined ? "—" : String(detail.data[key])}</span>
                    </div>
                  ))}
                </div>
              </CardBody>
            </Card>
            <Card>
              <CardHeader title="履约与交付" desc="数字服务履约写操作 BLOCKED_MIGRATION_0043" />
              <CardBody>
                <CapabilityBadge cap="DIGITAL_FULFILLMENT" />
                <Link href="/dashboard/fulfillment" className="mt-3 inline-flex items-center gap-2 text-xs text-brand-600 hover:underline">查看履约记录 <FileText className="h-3.5 w-3.5" /></Link>
              </CardBody>
            </Card>
          </div>
          <div className="space-y-5">
            <Card>
              <CardHeader title="订单标识" />
              <CardBody className="space-y-2.5 text-[13px]">
                <div className="flex justify-between gap-3"><span className="text-slate-500">订单号</span><span className="font-mono text-[11px] text-right text-ink">{orderNo}</span></div>
                <div className="flex justify-between gap-3"><span className="text-slate-500">状态</span><Badge tone="slate">{String(detail.data?.status ?? "—")}</Badge></div>
                <CopyButton value={orderNo} label="复制订单号" className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-surface-line py-2 text-[11px] text-slate-600 transition hover:bg-slate-50" />
              </CardBody>
            </Card>
            <Card>
              <CardHeader title="支付与事件" />
              <CardBody className="space-y-2">
                <div className="flex items-center gap-2 rounded-lg bg-amber-50 p-3 text-[11px] text-amber-800"><CreditCard className="h-4 w-4 shrink-0" />支付状态以服务端返回为准，前端不展示模拟资金流。</div>
                <div className="flex items-center gap-2 text-[11px] text-slate-500"><FileText className="h-3.5 w-3.5" /> request_id: {detail.requestId ?? "client"}</div>
              </CardBody>
            </Card>
          </div>
        </div>
      </ResourceState>
    </>
  );
}
