import { SimpleTablePageView } from '@/components/domain/SimpleTablePageView';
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
  stats: [],
  columns: [],
  rows: [],
  banner:
    'GMV 不得误称 GCOS 营收；账本为审计性子账，不代表资金已结算或商户可提现。三方差异对账接口当前 BLOCKED，未提供真实端点前不展示对账批次。',
  apiDeps: ['GET /platform/ledger'],
};

export default function Page() {
  return <SimpleTablePageView cfg={ledgerPage} />;
}
