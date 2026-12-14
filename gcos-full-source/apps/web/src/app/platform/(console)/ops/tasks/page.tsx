"use client";

/**
 * 运维任务页：BLOCKED —— 后端不存在 /platform/ops/tasks 路由。
 * 不展示任何示例任务；只提供已核实的真实 outbox/audit 入口。
 */
import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardHeader, CardBody, Badge } from "@/components/ui/primitives";
import { ApiTable } from "@/components/domain/ApiTable";
import { API_PATHS } from "@/lib/api-client";

export default function OpsTasksPage() {
  return (
    <>
      <PageHeader title="运维任务" desc="BLOCKED：当前 API 契约中不存在任务列表/流转端点。" breadcrumb={["平台后台", "系统", "运维任务"]} cap="OPS" actions={<Badge tone="red">BLOCKED</Badge>} />
      <Card className="border-amber-200">
        <CardHeader title="没有可接线的真实端点" desc="apps/api/src 中未找到 platform/ops/tasks 或等价 operationId" />
        <CardBody className="space-y-2 text-[12px] leading-6 text-amber-800">
          <p>本页不渲染静态假任务，也不提供模拟「重试/完成」按钮。</p>
          <p>解除条件：后端新增任务端点并完成 operationId 契约登记后，再按四态接线。</p>
          <p>可替代的真实入口：<Link href="/platform/audit" className="text-brand-600 hover:underline">权限审计</Link> · <Link href="/platform/ledger" className="text-brand-600 hover:underline">财务账本</Link> · <Link href="/platform/reconciliation" className="text-brand-600 hover:underline">对账观察</Link></p>
        </CardBody>
      </Card>
      <div className="mt-5">
        <ApiTable title="Outbox 真实记录" desc="GET /platform/ops/outbox · 与任务不同，这是已核实的真实端点"
          path={API_PATHS.ops.platform_ops_outbox_get}
          labels={["编号", "状态", "目标", "创建时间"]} fields={["id", "status", "target", "created_at"]} />
      </div>
    </>
  );
}
