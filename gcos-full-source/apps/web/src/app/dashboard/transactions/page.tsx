import { TransactionLedgerView } from '@/components/domain/TransactionLedgerView';

/**
 * Phase33 E 组：交易与财务页改为真实端点配置驱动的列表 + 列表内详情。
 * GET /merchant/transactions 是唯一数据源；无独立详情端点时按 reference 定位，
 * 桌面表格 / 移动卡片双布局，状态一律文字标注。
 */
export default function Page() {
  return <TransactionLedgerView />;
}
