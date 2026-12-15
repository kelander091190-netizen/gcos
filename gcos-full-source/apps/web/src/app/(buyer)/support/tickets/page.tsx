import Link from "next/link";
import { LifeBuoy, Plus, Info } from "lucide-react";
import { Badge, Card, CardBody } from "@/components/ui/primitives";
import { EmptyHint } from "@/components/ui/Capability";

/**
 * 买家售后工单列表。
 * 当前状态：NOT_IMPLEMENTED —— 本页尚未接入任何真实工单列表数据源，
 * 因此不展示任何工单记录，也绝不使用静态示例工单（旧版硬编码的示例工单已全部删除）。
 * 「新建工单」入口是真实提交：POST /buyer/ops/tickets（见 app/(buyer)/support/new/page.tsx 与
 * apps/api/src/ops/buyer-ops.controller.ts），所以保留入口；但提交后本页仍无法列出工单，
 * 需后续接入 GET /buyer/ops/tickets 并处理买家会话鉴权。
 */
export default function BuyerTicketsPage() {
  return (
    <div className="mx-auto max-w-3xl px-5 py-10">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-ink">售后工单</h1>
          <p className="mt-1 text-[12px] text-slate-500">与商户沟通交付、下载与售后问题。</p>
        </div>
        <Link
          href="/support/new"
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-ink px-3.5 text-[12px] font-medium text-white hover:bg-ink-soft"
        >
          <Plus className="h-3.5 w-3.5" /> 新建工单
        </Link>
      </div>

      <Card className="mt-6">
        <CardBody>
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
              <LifeBuoy className="h-4 w-4" />
            </span>
            <span className="text-[13px] font-medium text-ink">工单列表</span>
            <Badge tone="amber">NOT_IMPLEMENTED</Badge>
          </div>
          <div className="mt-4">
            <EmptyHint text="工单列表未接入真实数据源（NOT_IMPLEMENTED）· 当前不显示任何工单记录/示例工单" />
          </div>
          <div className="mt-4 flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-[11px] leading-5 text-slate-500">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span>
              新建工单会真实提交到服务端（<code className="font-mono">POST /buyer/ops/tickets</code>）；
              但本列表页尚未接入服务端工单查询接口，因此提交后此处仍不会显示记录。
              这里不会用任何示例工单替代真实数据。
            </span>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
