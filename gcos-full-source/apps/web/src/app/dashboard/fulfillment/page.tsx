"use client";

import { useState } from "react";
import Link from "next/link";
import { Clock, Circle, AlertCircle, ArrowRight } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardHeader, CardBody } from "@/components/ui/primitives";
import { CapabilityBanner, EmptyHint } from "@/components/ui/Capability";
import { ApiTable } from "@/components/domain/ApiTable";
import { AcceptanceEvaluator } from "@/components/domain/AcceptanceEvaluator";
import { serviceStates } from "@/lib/mock-data";

const stateLabels: Record<string, string> = {
  PENDING_CONFIRMATION: "待确认范围", READY_TO_START: "待开始", IN_PROGRESS: "制作中",
  WAITING_BUYER_REVIEW: "待买家验收", REVISION_REQUESTED: "请求修改",
  REVISION_EXHAUSTED: "修改额度用尽", DELIVERED_ACCEPTED: "已验收",
};

/** 履约列表走 GET /merchant/fulfillment/orders；状态机图为契约说明，不是数据。 */
export default function FulfillmentPage() {
  const [evalOrderNo, setEvalOrderNo] = useState('');
  return (
    <>
      <PageHeader
        title="履约中心"
        desc="数字商品安全下载与委托服务的 8 态履约流程。时间默认 UTC 存储，页面按用户时区显示。"
        breadcrumb={["商户后台", "商业", "履约中心"]}
        cap="DIGITAL_FULFILLMENT"
      />
      <CapabilityBanner
        cap="DIGITAL_FULFILLMENT"
        detail="数字服务履约写操作被 BLOCKED_MIGRATION_0043 阻塞：本页只读展示服务端履约记录，交付/验收写操作不可用。"
      />

      <Card>
        <CardHeader title="委托服务状态机" desc="来自 PRD D4 的状态定义（仅示意，不代表具体订单当前状态）" />
        <CardBody>
          <div className="flex overflow-x-auto pb-2">
            {serviceStates.map((s, i) => (
              <div key={s} className="flex min-w-[120px] flex-1 items-center">
                <div className="flex flex-col items-center gap-2 text-center">
                  <span className={`flex h-8 w-8 items-center justify-center rounded-full border-2 ${i === 2 ? "border-brand-500 bg-brand-500 text-white ring-4 ring-brand-100" : "border-slate-200 bg-white text-slate-300"}`}>
                    {i === 2 ? <Clock className="h-4 w-4" /> : <Circle className="h-3 w-3 fill-current" />}
                  </span>
                  <span className={`text-[10px] leading-tight ${i === 2 ? "font-semibold text-brand-700" : "text-slate-400"}`}>{stateLabels[s] ?? s}</span>
                </div>
                {i < serviceStates.length - 1 && <div className="mx-1 h-0.5 flex-1 bg-slate-200" />}
              </div>
            ))}
          </div>
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[12px] text-amber-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>买家验收阶段：建议 7 天提醒，14 天后仅对符合合同与当地法律的明确规则启用自动验收，不默认静默完成。</span>
          </div>
        </CardBody>
      </Card>

      <div className="mt-5">
        <ApiTable
          title="进行中的交付"
          desc="GET /merchant/fulfillment/orders · 仅呈现真实履约记录"
          path="/merchant/fulfillment/orders"
          labels={["订单号", "状态", "服务", "创建时间"]}
          fields={["order_no", "status", "service_name", "created_at"]}
        />
      </div>

      <Card className="mt-5">
        <CardHeader title="数字商品交付" desc="安全下载与文件扫描状态" />
        <CardBody><EmptyHint kind="scan" /><Link href="/dashboard/files" className="mt-2 inline-flex items-center gap-1 text-xs text-brand-600 hover:underline">查看文件 <ArrowRight className="h-3.5 w-3.5" /></Link></CardBody>
      </Card>

      <div className="mt-5">
        <Card className="mb-3 max-w-3xl">
          <CardHeader title="验收判定入口（ORD-007）" desc="输入订单号查询只读验收判定，不改变订单状态" />
          <CardBody>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-slate-500">订单号（orderNo）</span>
              <input
                value={evalOrderNo}
                onChange={(e) => setEvalOrderNo(e.target.value)}
                placeholder="例如 ORD-2026-XXXX"
                className="h-10 w-full max-w-md rounded-lg border border-surface-line px-3 text-sm font-mono"
              />
            </label>
          </CardBody>
        </Card>
        {evalOrderNo.trim() ? (
          <AcceptanceEvaluator orderNo={evalOrderNo.trim()} />
        ) : (
          <div className="max-w-3xl rounded-lg border border-dashed border-surface-line p-4 text-[12px] text-slate-400">
            请输入订单号后查询验收判定。判定为只读，不提供验收/自动完成写按钮。
          </div>
        )}
      </div>
    </>
  );
}
