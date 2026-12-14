import { SimpleTablePageView } from '@/components/domain/SimpleTablePageView';
import { ReconciliationDifferencesPanel } from '@/components/domain/ReconciliationDifferencesPanel';
import { Card, CardBody, Badge } from '@/components/ui/primitives';
import { CapabilityBadge } from '@/components/ui/Capability';
import type { SimpleTablePage } from '@/lib/admin-pages';

/**
 * 平台财务/对账观察（Phase32 账本 + Phase36 CR-19 三方差异接线）。
 *
 * - 账本部分：GET /platform/ledger（platform:ledger:read，只读审计账本），由
 *   SimpleTablePageView 的真实模式渲染服务端字段。
 * - 三方差异部分：GET /platform/reconciliation/differences 已在 Phase36 接线，
 *   但 tenantId 必须由平台页面显式提供；面板内部在未选择租户时不发请求。
 *   OBSERVATION_ONLY / NOT_LIVE，差异永不代表资金已划拨。
 */
const ledgerPage: SimpleTablePage = {
  title: '财务账本',
  desc: '只读审计性账本索引（交易与退款事件）。账本只作审计性子账，不创建可支配商户余额；三方差异在同一页下方按显式租户作用域查询。',
  breadcrumb: ['平台后台', '资金与生态', '财务对账'],
  cap: 'RECONCILIATION',
  stats: [],
  columns: [],
  rows: [],
  banner:
    'GMV 不得误称 GCOS 营收；账本为审计性子账，不代表资金已结算或商户可提现。三方差异为只读观察事实，不构成资金结论；状态一律文字标注，不只靠颜色。',
  apiDeps: ['GET /platform/ledger', 'GET /platform/reconciliation/differences'],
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
            三方（交易 / Provider / settlement）差异端点已完成契约登记并接线（GET /platform/reconciliation/differences）。
            按平台审计边界，查询必须显式指定 tenantId；未选择租户时页面不发起任何请求、不显示差异数据。
            不同币种不混加，金额只在服务端返回时以整数 minor + 显式币种展示；差异不代表资金已划拨。
          </p>
        </CardBody>
      </Card>
      <ReconciliationDifferencesPanel />
    </>
  );
}
