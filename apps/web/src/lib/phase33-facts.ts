/**
 * Phase33 前端事实标注工具（纯函数，无副作用）。
 *
 * 纪律：
 * - 只把服务端返回的状态码映射为可读文字，不判断支付是否成功，不计算金额。
 * - 金额以整数 minor + 显式币种展示；不换算、不跨币种相加、不用浮点除法。
 * - 未知状态码一律落到「未知」，绝不推断为成功或完成。
 */

export type StatusKind = 'succeeded' | 'processing' | 'pending' | 'failed' | 'unknown';

export interface StatusDescription {
  kind: StatusKind;
  /** 面向用户的文字状态；始终非空，不依赖颜色。 */
  label: string;
  /** 服务端原始状态码，便于追溯。 */
  raw: string;
}

interface StatusRule {
  kind: StatusKind;
  label: string;
}

/**
 * 状态码 → 文字。覆盖支付/订单/退款/订阅/账本/结算观察中已出现的真实状态码。
 * 该映射仅负责「把服务端事实翻译成中文」，不构成任何业务裁决。
 */
const STATUS_RULES: Record<string, StatusRule> = {
  // 成功 / 终态
  SUCCEEDED: { kind: 'succeeded', label: '成功' },
  SUCCESS: { kind: 'succeeded', label: '成功' },
  PAID: { kind: 'succeeded', label: '已支付' },
  CAPTURED: { kind: 'succeeded', label: '已捕获' },
  COMPLETED: { kind: 'succeeded', label: '已完成' },
  SETTLED: { kind: 'succeeded', label: '已结算' },
  RESOLVED: { kind: 'succeeded', label: '已解决' },
  APPROVED: { kind: 'succeeded', label: '已批准' },
  ELIGIBLE: { kind: 'succeeded', label: '具备资格' },
  ENABLED: { kind: 'succeeded', label: '已启用' },
  VERIFIED: { kind: 'succeeded', label: '已验证' },
  ACTIVE: { kind: 'succeeded', label: '生效中' },
  RECORDED: { kind: 'succeeded', label: '已记账' },
  CLOSED: { kind: 'succeeded', label: '已关闭' },
  REFUNDED: { kind: 'succeeded', label: '已退款' },
  // 处理中
  PROCESSING: { kind: 'processing', label: '处理中' },
  IN_PROGRESS: { kind: 'processing', label: '处理中' },
  PENDING_PROVIDER: { kind: 'processing', label: '等待 Provider 回报' },
  UNDER_REVIEW: { kind: 'processing', label: '复核中' },
  RETRYING: { kind: 'processing', label: '重试中' },
  RELAY_PENDING: { kind: 'processing', label: '待转发' },
  // 待确认（尚未有终态事实）
  PENDING: { kind: 'pending', label: '待确认' },
  AWAITING_CONFIRMATION: { kind: 'pending', label: '待确认' },
  NOT_ATTEMPTED: { kind: 'pending', label: '待确认（未尝试）' },
  NOT_VERIFIED: { kind: 'pending', label: '待确认（未验证）' },
  CREATED: { kind: 'pending', label: '已创建，待确认' },
  DRAFT: { kind: 'pending', label: '草稿，待确认' },
  TRIAL: { kind: 'pending', label: '试用中' },
  GRACE_PERIOD: { kind: 'pending', label: '宽限期' },
  PAST_DUE: { kind: 'pending', label: '逾期未确认' },
  PAUSED: { kind: 'pending', label: '已暂停' },
  APPLIED: { kind: 'pending', label: '已申请，待审批' },
  ACTION_REQUIRED: { kind: 'pending', label: '待补充材料' },
  // 失败 / 终止
  FAILED: { kind: 'failed', label: '失败' },
  ERROR: { kind: 'failed', label: '失败' },
  DECLINED: { kind: 'failed', label: '被拒绝' },
  REJECTED: { kind: 'failed', label: '已驳回' },
  CANCELLED: { kind: 'failed', label: '已取消' },
  CANCELED: { kind: 'failed', label: '已取消' },
  EXPIRED: { kind: 'failed', label: '已过期' },
  BLOCKED: { kind: 'failed', label: '已阻断' },
  DISABLED: { kind: 'failed', label: '未启用' },
  RECORDING_FAILED: { kind: 'failed', label: '记账失败' },
  // 明确未知（服务端给出的未知，也不推断）
  UNKNOWN: { kind: 'unknown', label: '未知' },
  NOT_LIVE: { kind: 'unknown', label: '未知（未上线）' },
  OBSERVATION_ONLY: { kind: 'unknown', label: '未知（仅观察）' },
};

/** 状态文字对应的展示色调；仅用于配色，始终与文字同时出现。 */
export const STATUS_TONE: Record<StatusKind, 'green' | 'amber' | 'red' | 'slate'> = {
  succeeded: 'green',
  processing: 'amber',
  pending: 'amber',
  failed: 'red',
  unknown: 'slate',
};

export function asText(value: unknown): string {
  if (value === undefined || value === null || value === '') return '—';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return JSON.stringify(value).slice(0, 120);
}

/** 把任意服务端状态码转成非空文字；未登记的代码一律「未知」。 */
export function describeStatus(raw: unknown): StatusDescription {
  const text = asText(raw);
  if (text === '—') return { kind: 'unknown', label: '未知（服务端未提供状态）', raw: '' };
  // 服务端状态按大写规范化；保留原始大小写用于追溯。
  const rule = STATUS_RULES[text.toUpperCase()];
  if (!rule) return { kind: 'unknown', label: `未知（${text}）`, raw: text };
  return { kind: rule.kind, label: `${rule.label}（${text}）`, raw: text };
}

/** 交易类型文字；不认识的值原样展示，不猜测。 */
export function describeTransactionType(raw: unknown): string {
  const text = asText(raw);
  if (text === 'ORDER') return '订单（ORDER）';
  if (text === 'REFUND') return '退款（REFUND）';
  if (text === '—') return '类型未提供';
  return text;
}

/**
 * 金额展示：整数 minor + 显式币种。禁止任何运算或币种混加。
 * 服务端未给金额/币种时明确写「未提供」，不回退为 0。
 */
export function displayMinorAmount(amountMinor: unknown, currency: unknown): string {
  const amount =
    typeof amountMinor === 'number' && Number.isFinite(amountMinor)
      ? `${amountMinor} minor`
      : '金额未提供';
  const ccy = typeof currency === 'string' && currency.trim() ? currency.trim() : '币种未提供';
  return `${amount} · ${ccy}`;
}

export interface FactRow {
  label: string;
  value: string;
}

/**
 * 从服务端交易行提取可展示的事实字段。
 * 这不是「事件时间线」：不补造中间事件，只按服务端已有字段逐项呈现。
 */
export function buildTransactionFacts(row: Record<string, unknown>): FactRow[] {
  const facts: FactRow[] = [
    { label: '参考号', value: asText(row.reference) },
    { label: '交易类型', value: describeTransactionType(row.type) },
    { label: '关联订单', value: asText(row.order_no) },
    {
      label: '金额与币种',
      value: displayMinorAmount(row.amount_minor, row.currency ?? row.pricing_currency),
    },
    { label: '订单/退款状态', value: describeStatus(row.status).label },
    { label: '账本记录状态', value: describeStatus(row.ledger_status).label },
    { label: '记录时间', value: asText(row.created_at) },
    { label: '交易对方', value: asText(row.counterparty) },
  ];
  const journal = asText(row.ledger_journal_id);
  if (journal !== '—') facts.push({ label: '账本条目', value: journal });
  const digest = asText(row.evidence_digest);
  if (digest !== '—') facts.push({ label: '证据摘要', value: digest });
  return facts;
}

/** 列表列：字段必须来自 GET /merchant/transactions 的真实响应。 */
export const TRANSACTION_COLUMNS = [
  { key: 'reference', label: '参考号' },
  { key: 'type', label: '类型' },
  { key: 'amount', label: '金额（minor · 币种）' },
  { key: 'status', label: '状态' },
  { key: 'ledger_status', label: '账本记录' },
] as const;

/** 按参考号从服务端列表里找详情；找不到返回 null，不构造任何占位交易。 */
export function findTransaction(
  rows: readonly Record<string, unknown>[],
  reference: string | null,
): Record<string, unknown> | null {
  if (!reference) return null;
  return rows.find((row) => asText(row.reference) === reference) ?? null;
}
