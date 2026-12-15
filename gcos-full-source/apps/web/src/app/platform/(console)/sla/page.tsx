import Link from "next/link";
import { AlertTriangle, Activity } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge, Card, CardBody } from "@/components/ui/primitives";
import { CapabilityBanner } from "@/components/ui/Capability";

/**
 * SLA 超时列表：NOT_IMPLEMENTED。
 * 当前 API 契约中没有权威 SLA 查询端点；不由前端按 updatedAt 推算超时，
 * 也不展示示例超时工单。待 backend-lead 提供 SLA 投影后再接线。
 */
export default function PlatformSlaPage() {
  return (
    <>
      <PageHeader
        title="SLA 超时"
        desc="平台级 SLA 超时观察。当前未接入权威数据源，不显示任何工单或超时结论。"
        breadcrumb={["平台后台", "交易与信任", "SLA 超时"]}
        cap="RISK_SLA"
        actions={<Badge tone="amber">NOT_IMPLEMENTED</Badge>}
      />
      <CapabilityBanner cap="RISK_SLA" detail="服务端尚未登记 SLA 超时查询端点；前端不按时间戳自行计算 SLA，不以示例记录冒充超时案件。" />
      <Card className="mt-5 border-amber-200">
        <CardBody className="flex flex-wrap items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-medium text-amber-800">没有可接线的真实 SLA 端点</div>
            <p className="mt-1 text-[12px] leading-6 text-amber-700">
              解除条件：后端提供 SLA 状态/超时投影并完成 operationId 契约登记后，按加载/空/错/权限四态接入。
              在此之前本页不渲染任何数据行。
            </p>
          </div>
        </CardBody>
      </Card>
      <div className="mt-5 flex flex-wrap gap-4 text-[12px] text-brand-600">
        <Link href="/platform/tickets" className="inline-flex items-center gap-1.5 hover:underline"><Activity className="h-3.5 w-3.5" /> 查看运营任务中心（真实数据）</Link>
      </div>
    </>
  );
}
