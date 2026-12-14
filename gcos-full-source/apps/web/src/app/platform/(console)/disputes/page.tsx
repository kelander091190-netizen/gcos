"use client";

import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { CapabilityBanner } from "@/components/ui/Capability";
import { ApiTable } from "@/components/domain/ApiTable";
import { API_PATHS } from "@/lib/api-client";

/** 平台争议列表：GET /platform/ops/disputes；裁决动作在详情页按状态机执行。 */
export default function PlatformDisputesPage() {
  return (
    <>
      <PageHeader title="争议与 Trust & Safety" desc="投诉案件与证据链由服务端裁决；本页只展示真实争议记录。" breadcrumb={["平台后台", "交易与信任", "争议处理"]} cap="DISPUTE" />
      <CapabilityBanner cap="DISPUTE" detail="裁决动作受状态机约束，必须填写理由；前端不模拟裁决结果。" />
      <ApiTable
        path={API_PATHS.ops.platform_ops_disputes_get}
        labels={["编号", "订单", "原因", "状态", "创建时间"]}
        fields={["id", "order_id", "reason", "status", "created_at"]}
        onRowClick={(row) => { window.location.href = `/platform/disputes/${encodeURIComponent(String(row.id ?? row.dispute_id ?? ""))}`; }}
      />
      <div className="mt-4 text-[11px] text-slate-400"><Link href="/platform/tickets" className="text-brand-600 hover:underline">工单处理</Link> · 争议详情请点击表格行。</div>
    </>
  );
}
