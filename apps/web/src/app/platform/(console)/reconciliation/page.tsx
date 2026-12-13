import { SimpleTablePageView } from '@/components/domain/SimpleTablePageView';
import { Card, CardBody, Badge } from '@/components/ui/primitives';
import { CapabilityBadge } from '@/components/ui/Capability';
import type { SimpleTablePage } from '@/lib/admin-pages';

/**
 * 平台财务/对账观察（Phase32 / GAP-FE-06 闭合）。
 * 修复：原 financePage.title="财务与对账" 未命中 SimpleTablePageView 的 REAL_ENDPOINTS，
 * 导致回退静态 GMV/对账批次假数据。现改用真实存在的 GET /platform/ledger
 * （platform:ledger:read 权限，只读审计账本）对应的 title「财务账本」，
 * 由组件的真实模式渲染服务端返回字段。三方对账差异端点尚未提供，明确披露，不伪造。
 */
const ledgerPage: SimpleTablePage = {
  title: '财务账本',
  desc: '只读审计性账本索引（交易与退款事件）。账本只作审计性子账，不创建可支配商户余额；交易—Provider—settlement 三方差异对账端点尚未提供。',
  breadcrumb: ['平台后台', '资金与生态', '财务对账'],
  cap: 'RECONCILIATION',
  stats: [],
  columns: [],
  rows: [],
  banner:
    'GMV 不得误称 GCOS 营收；账本为审计性子账，不代表资金已结算或商户可提现。三方差异对账接口当前 BLOCKED，未提供真实端点前不展示对账批次；状态一律文字标注，不只靠颜色。',
  apiDeps: ['GET /platform/ledger'],
};

export default function Page() {
  return (
    <>
      <SimpleTablePageView cfg={ledgerPage} />
      <Card className="mt-5">
        <CardBody className="flex flex-wrap items-start gap-3">
          <Badge tone="slate">OBSERVATION_ONLY</Badge>
          <Badge tone="slate">NOT_LIVE</Badge>
          <CapabilityBadge cap="RECONCILIATION" showRef />
          <p className="min-w-0 flex-1 text-[12px] leading-5 text-slate-600">
            三方（交易 / Provider / settlement）差异端点尚未在 API
            契约登记，当前不发起请求、不展示差异批次或虚构金额。 C
            组端点落地后由总负责人通知补接。不同币种不混加，金额只在服务端返回时以整数 minor +
            显式币种展示。
          </p>
        </CardBody>
      </Card>
    </>
  );
}
