import type { BuyerLocale } from './buyer-localization';

/**
 * BUY-010 — locale display mapping for the buyer transaction chain.
 *
 * This is a LABEL layer only: it maps server-provided status codes to localized
 * text. It never changes the underlying status, never invents a state, and
 * performs no FX/currency conversion. Unknown codes are returned verbatim.
 */
export type BuyerStatusKind = 'order' | 'refund' | 'fulfillment' | 'entitlement';

type Labels = Readonly<Record<BuyerLocale, Readonly<Record<string, string>>>>;

const LABELS: Readonly<Record<BuyerStatusKind, Labels>> = {
  order: {
    'zh-CN': {
      paid: '已支付',
      pending_payment: '待支付',
      payment_failed: '支付失败',
      cancelled: '已取消',
      open: '待处理',
      refunded: '已退款',
    },
    'en-US': {
      paid: 'Paid',
      pending_payment: 'Awaiting payment',
      payment_failed: 'Payment failed',
      cancelled: 'Cancelled',
      open: 'Open',
      refunded: 'Refunded',
    },
    'ja-JP': {
      paid: '支払済み',
      pending_payment: '支払い待ち',
      payment_failed: '支払い失敗',
      cancelled: 'キャンセル',
      open: '未処理',
      refunded: '返金済み',
    },
  },
  refund: {
    'zh-CN': {
      PENDING: '待处理',
      APPROVED: '已批准',
      PROCESSING: '处理中',
      UNDER_REVIEW: '审核中',
      SUCCEEDED: '已完成',
      REJECTED: '已拒绝',
      FAILED: '失败',
      CANCELLED: '已取消',
    },
    'en-US': {
      PENDING: 'Pending',
      APPROVED: 'Approved',
      PROCESSING: 'Processing',
      UNDER_REVIEW: 'Under review',
      SUCCEEDED: 'Succeeded',
      REJECTED: 'Rejected',
      FAILED: 'Failed',
      CANCELLED: 'Cancelled',
    },
    'ja-JP': {
      PENDING: '保留中',
      APPROVED: '承認済み',
      PROCESSING: '処理中',
      UNDER_REVIEW: '審査中',
      SUCCEEDED: '完了',
      REJECTED: '拒否',
      FAILED: '失敗',
      CANCELLED: 'キャンセル',
    },
  },
  fulfillment: {
    'zh-CN': {
      AVAILABLE: '可交付',
      BLOCKED_MIGRATION_0043: '服务订单交付未开放',
      active: '生效中',
      pending: '待生效',
      null: '未发生',
    },
    'en-US': {
      AVAILABLE: 'Available',
      BLOCKED_MIGRATION_0043: 'Service fulfilment not available',
      active: 'Active',
      pending: 'Pending',
      null: 'Not recorded',
    },
    'ja-JP': {
      AVAILABLE: '利用可能',
      BLOCKED_MIGRATION_0043: 'サービス履行は未公開',
      active: '有効',
      pending: '保留中',
      null: '記録なし',
    },
  },
  entitlement: {
    'zh-CN': { active: '可下载', granted: '已授权', pending: '待授权', revoked: '已撤销', blocked: '已拦截' },
    'en-US': { active: 'Downloadable', granted: 'Granted', pending: 'Pending', revoked: 'Revoked', blocked: 'Blocked' },
    'ja-JP': { active: 'ダウンロード可', granted: '付与済み', pending: '付与待ち', revoked: '取り消し', blocked: 'ブロック' },
  },
};

export function formatBuyerStatus(
  status: string | null | undefined,
  locale: BuyerLocale,
  kind: BuyerStatusKind = 'order',
): string {
  if (status === null || status === undefined || status === '') return '—';
  const raw = String(status);
  return LABELS[kind][locale]?.[raw] ?? raw;
}

/** Entitlement/fulfillment views use a shared fallback for missing facts. */
export function formatBuyerAvailability(
  value: string | null | undefined,
  locale: BuyerLocale,
  kind: 'fulfillment' | 'entitlement' = 'fulfillment',
): string {
  return formatBuyerStatus(value, locale, kind);
}
