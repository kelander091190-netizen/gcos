"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardHeader, CardBody, Badge } from "@/components/ui/primitives";
import { CapabilityBanner, EmptyHint } from "@/components/ui/Capability";
import { ApiTable } from "@/components/domain/ApiTable";
import { AcceptanceEvaluator } from "@/components/domain/AcceptanceEvaluator";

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

      <Card className="border-amber-200">
        <CardHeader title="委托服务状态机" desc="权威履约事件流未接入，当前不展示任何示意进度" />
        <CardBody>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="amber">NOT_IMPLEMENTED</Badge>
            <Badge tone="red">BLOCKED_MIGRATION_0043</Badge>
          </div>
          <p className="mt-3 text-[12px] leading-6 text-slate-500">
            服务端未提供履约事件读端点，且写操作受 Migration 0043 阻塞。本页不再展示本地状态机或高亮「当前阶段」，
            避免示意进度被误读为真实订单状态；履约详情以服务端返回为准。
          </p>
          <div className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-[11px] leading-5 text-amber-800">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            解除条件：迁移 0043 授权执行、后端提供履约读端点并完成契约登记后，再按四态接入。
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
