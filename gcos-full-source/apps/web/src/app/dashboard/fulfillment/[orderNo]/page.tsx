import Link from 'next/link';
import { Truck, AlertTriangle, User, Clock, ShieldX } from 'lucide-react';
import { Card, CardHeader, CardBody, Badge, Button } from '@/components/ui/primitives';
import { CapabilityBanner, CapabilityBadge, EmptyHint } from '@/components/ui/Capability';
import { DetailScaffold, DetailSection, FieldList } from '@/components/domain/DetailScaffold';
import { AcceptanceEvaluator } from '@/components/domain/AcceptanceEvaluator';

/**
 * 委托服务履约详情（Phase32 / GAP-FE-05 闭合）。
 * 事实：service_order 依赖 Migration 0043，隔离运行库未执行（实测缺表），
 * 后端 buyer-fulfillment.service.ts 返回 BLOCKED_MIGRATION_0043，且无可用读端点返回真实履约事件流。
 * 按真实性原则：移除原先写死的 currentIdx=2 / 假时间线 / 假订单事实，改为诚实的 BLOCKED 态；
 * 不伪造履约状态、事件、交付物或买家信息。待 0043 授权执行且后端提供读端点后再接线。
 */
export default async function FulfillmentDetailPage({
  params,
}: {
  params: Promise<{ orderNo: string }>;
}) {
  const { orderNo } = await params;

  return (
    <DetailScaffold
      backHref="/dashboard/fulfillment"
      backLabel="返回履约中心"
      title={`履约 · ${orderNo}`}
      desc="履约事实由服务端事件流驱动；未取得权威数据时不得展示任何推断状态。"
      breadcrumb={['商户后台', '履约中心', orderNo]}
      cap="DIGITAL_FULFILLMENT"
      status={<Badge tone="slate">不可用</Badge>}
      notice={
        <CapabilityBanner
          cap="DIGITAL_FULFILLMENT"
          detail="履约数据源当前 BLOCKED：委托服务履约依赖 Migration 0043（service_order / service_order_event），隔离环境实测未执行登记，后端返回 BLOCKED_MIGRATION_0043。在 0043 完成授权执行并由后端提供履约读端点前，本页不展示任何履约状态、事件或交付物——不留下没有责任归属的假数据。"
        />
      }
      main={
        <>
          <DetailSection title="履约状态" desc="权威状态不可用，拒绝以示意状态冒充">
            <div
              className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-surface-line p-10 text-center"
              data-testid="fulfillment-blocked"
            >
              <ShieldX className="h-7 w-7 text-slate-300" />
              <div className="text-[13px] font-medium text-ink">履约状态暂不可读</div>
              <div className="mt-1 max-w-md text-[11.5px] leading-5 text-slate-500">
                订单 <span className="font-mono">{orderNo}</span> 的履约记录依赖未执行的 Migration
                0043。 本页不会因为订单存在就推断履约状态；支付成功也不等于服务已开始处理或已交付。
              </div>
            </div>
          </DetailSection>

          <DetailSection
            title="验收判定（ORD-007 · 只读）"
            desc="服务端只读判定，不改变订单状态，不绕过 fact.to 唯一履约出口"
          >
            <AcceptanceEvaluator orderNo={orderNo} />
          </DetailSection>

          <DetailSection title="履约事件" desc="事件为追加写入，不可编辑或删除">
            <EmptyHint text="暂无可核实的履约事件。缺乏权威事件流时，不以示例时间线冒充真实履约进度。" />
          </DetailSection>

          <DetailSection
            title="交付物"
            desc="数字文件须通过扫描确认后方可下载"
            action={<CapabilityBadge cap="CLAMAV" />}
          >
            <EmptyHint text="暂无可核实的交付物。空交付列表不代表交付完成，也不代表文件安全。" />
          </DetailSection>
        </>
      }
      aside={
        <>
          <Card>
            <CardHeader title="订单事实" />
            <CardBody>
              <FieldList
                rows={[
                  { k: '订单号', v: <span className="font-mono text-[11px]">{orderNo}</span> },
                  { k: '履约数据源', v: <Badge tone="red">BLOCKED_MIGRATION_0043</Badge> },
                  { k: '买家/金额', v: '需服务端履约端点，当前不可用' },
                ]}
              />
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="可执行动作" desc="受后端能力约束" />
            <CardBody className="space-y-2">
              <Button className="w-full" disabled>
                推进到待验收
              </Button>
              <Button variant="secondary" className="w-full" disabled>
                提交最终交付物
              </Button>
              <p className="flex items-start gap-1.5 rounded-lg bg-red-50 p-2.5 text-[11px] leading-5 text-red-700">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                BLOCKED_MIGRATION_0043：写操作不可用，需 Migration 0043
                执行并登记、且后端提供履约读端点后解除。
              </p>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="相关" />
            <CardBody className="space-y-2 text-[12px]">
              <Link
                href={`/dashboard/orders/${orderNo}`}
                className="flex items-center gap-2 text-brand-600 hover:underline"
              >
                <Truck className="h-3.5 w-3.5" /> 查看订单详情
              </Link>
              <Link
                href="/dashboard/tickets"
                className="flex items-center gap-2 text-brand-600 hover:underline"
              >
                <User className="h-3.5 w-3.5" /> 买家工单
              </Link>
              <Link
                href="/dashboard/disputes"
                className="flex items-center gap-2 text-brand-600 hover:underline"
              >
                <Clock className="h-3.5 w-3.5" /> 争议记录
              </Link>
            </CardBody>
          </Card>
        </>
      }
    />
  );
}
