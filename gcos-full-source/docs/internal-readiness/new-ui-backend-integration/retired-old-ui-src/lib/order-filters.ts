/**
 * Merchant order list filter helpers (MVP-04.2A-B2-B1).
 *
 * Pure, presentation-layer functions only: no data access, no business rules,
 * no tenant decisions. Everything here operates on values already present in
 * the browser or already returned by `listMerchantOrders()`.
 *
 * TIMEZONE CONTRACT
 * -----------------
 * `<input type="date">` produces a civil date "YYYY-MM-DD" with no zone. We
 * interpret that civil date in the BROWSER'S LOCAL timezone:
 *   - start date -> local 00:00:00.000000 (first instant of that day)
 *   - end   date -> local 23:59:59.999999 (last microsecond of that day)
 *
 * The end bound deliberately uses microsecond precision: PostgreSQL
 * `timestamptz` resolves to 1 microsecond while JavaScript `Date` only
 * resolves to 1 millisecond. Ending at `.999` would silently drop orders
 * created at `.999500` / `.999999` under the backend's inclusive `<=`.
 * `.999999` is the last instant representable by `timestamptz` before the
 * next day's `00:00:00`, so inclusive `<=` neither misses end-of-day orders
 * nor wrongly pulls in next-day midnight.
 * Each boundary is then converted to an absolute UTC instant with
 * `Date#toISOString()` (ISO-8601 with a trailing "Z"). The API casts `from`/`to`
 * to `timestamptz`, so a "Z" timestamp denotes the correct absolute instant
 * regardless of the API server's own timezone. This is why we never send a
 * bare "YYYY-MM-DD" string (which would be interpreted differently by client
 * and server) and never rely on the server's local timezone.
 *
 * The backend boundary semantics (read-only verified in
 * `apps/api/src/order/order.service.ts`) are inclusive on both ends:
 *   from -> created_at >= $n::timestamptz
 *   to   -> created_at <= $n::timestamptz
 * We do not alter, widen or narrow those semantics here.
 */

import type { MerchantOrderView } from './order-api';

export interface OrderQueryOpts {
  orderNo?: string;
  status?: string;
  /** Presentation payment status (paid|pending_payment|payment_failed|cancelled).
   *  Maps onto the single authoritative order status — no invented data. */
  paymentStatus?: string;
  from?: string;
  to?: string;
}

export interface OrderPageOpts extends OrderQueryOpts {
  page?: number;
  pageSize?: number;
}

export interface DateRangeOpts {
  from?: string;
  to?: string;
}

export interface DateRangeResult {
  opts: DateRangeOpts;
  error: string | null;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Last representable microsecond of a civil day, as a fractional-second token. */
const END_OF_DAY_FRACTION = '.999999';

/** Convert a local civil date to an absolute UTC ISO-8601 instant. */
function localBoundary(date: string, endOfDay: boolean): string | null {
  if (!DATE_RE.test(date)) return null;
  // A date-time string WITHOUT a zone suffix is parsed as browser-local time
  // by the ECMAScript spec. Adding no "Z" here is deliberate.
  const d = new Date(`${date}${endOfDay ? 'T23:59:59.000' : 'T00:00:00.000'}`);
  if (Number.isNaN(d.getTime())) return null;
  const iso = d.toISOString();
  if (!endOfDay) return iso;
  // JS Date is millisecond-only, so its ISO always ends in ".000Z" here.
  // Replace the fraction with PostgreSQL's last microsecond of that same
  // local second. The absolute offset is already encoded in `iso`, so this
  // stays correct for UTC / UTC+8 / UTC-8 alike.
  return iso.replace(/\.\d{3}Z$/, `${END_OF_DAY_FRACTION}Z`);
}

/**
 * Build the from/to portion of the order query from two date-input values.
 * - Either side may be empty (single-sided filtering is supported).
 * - `startDate > endDate` is rejected before any request is issued.
 * - Results are absolute UTC ISO strings safe to pass to `timestamptz`.
 */
export function parseDateRange(startDate: string, endDate: string): DateRangeResult {
  const start = startDate.trim();
  const end = endDate.trim();

  if (start && !DATE_RE.test(start)) {
    return { opts: {}, error: '开始日期格式无效，请选择 YYYY-MM-DD 格式的日期。' };
  }
  if (end && !DATE_RE.test(end)) {
    return { opts: {}, error: '结束日期格式无效，请选择 YYYY-MM-DD 格式的日期。' };
  }
  // ISO civil dates compare lexicographically === chronologically.
  if (start && end && start > end) {
    return { opts: {}, error: '开始日期不能晚于结束日期，请重新选择。' };
  }

  const opts: DateRangeOpts = {};
  if (start) {
    const from = localBoundary(start, false);
    if (!from) return { opts: {}, error: '开始日期无效，请重新选择。' };
    opts.from = from;
  }
  if (end) {
    const to = localBoundary(end, true);
    if (!to) return { opts: {}, error: '结束日期无效，请重新选择。' };
    opts.to = to;
  }
  return { opts, error: null };
}

/**
 * Combine all four active filters into one query object. Date filters are
 * additive to (never replacing) the existing orderNo/status filters.
 */
export function buildOrderQuery(
  orderNo: string,
  status: string,
  startDate: string,
  endDate: string,
  paymentStatus = '',
): { opts: OrderQueryOpts | null; error: string | null } {
  const { opts: dateOpts, error } = parseDateRange(startDate, endDate);
  if (error) return { opts: null, error };
  const opts: OrderQueryOpts = { ...dateOpts };
  if (orderNo.trim()) opts.orderNo = orderNo.trim();
  if (status.trim()) opts.status = status.trim();
  if (paymentStatus.trim()) opts.paymentStatus = paymentStatus.trim();
  return { opts, error: null };
}

/** Payment-status presentation options. These are NOT extra business states:
 *  the API derives them from customer_order.status. Filtering sends the same
 *  value back; the server validates it against the known status set. */
export const PAYMENT_STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: '全部支付状态' },
  { value: 'paid', label: '已支付' },
  { value: 'pending_payment', label: '待支付' },
  { value: 'payment_failed', label: '支付失败' },
  { value: 'cancelled', label: '已取消' },
];

/** Human payment-status label, derived from the same status field. */
export function paymentStatusLabel(status: string): string {
  return STATUS_LABEL[status] ?? status;
}

/** Clamp a 1-based page index (invalid/0/negative -> 1). */
export function normalizePage(value: number): number {
  return Number.isInteger(value) && value >= 1 ? value : 1;
}

/** Clamp a page size to 1..100 (invalid -> 20). */
export function normalizePageSize(value: number): number {
  return Number.isInteger(value) && value >= 1 ? Math.min(value, 100) : 20;
}

/** Total pages for a result set (0 rows -> 0 pages). */
export function totalPages(total: number, pageSize: number): number {
  const size = normalizePageSize(pageSize);
  return total <= 0 ? 0 : Math.ceil(total / size);
}

/** Build a 1-based page number list with ellipsis markers for large sets.
 *  `lastPage` is the TOTAL PAGE COUNT (not row count). `null` = ellipsis.
 *  Pure presentation helper — no data access, no business rules. */
export function pageWindow(current: number, lastPage: number, span = 2): (number | null)[] {
  if (lastPage <= 0) return [];
  const cur = normalizePage(current);
  const result: (number | null)[] = [];
  let prev = 0;
  for (let p = 1; p <= lastPage; p++) {
    if (p === 1 || p === lastPage || Math.abs(p - cur) <= span) {
      if (prev && p - prev > 1) result.push(null);
      result.push(p);
      prev = p;
    }
  }
  return result;
}

/** Minor currency unit -> major unit string. 18800 minor -> "188.00". */
export function formatAmountMinor(amountMinor: number): string {
  return (amountMinor / 100).toFixed(2);
}

/** Presentational status label (matches merchant-ui.tsx STATUS_LABEL). */
const STATUS_LABEL: Record<string, string> = {
  active: '已上架',
  draft: '草稿',
  archived: '已归档',
  paid: '已支付',
  pending_payment: '待支付',
  payment_failed: '支付失败',
  cancelled: '已取消',
  available: '可用',
  clean: '安全',
  scanning: '扫描中',
  quarantined: '隔离中',
};
function statusLabel(s: string): string {
  return STATUS_LABEL[s] ?? s;
}

/** Delivery entitlement has its own state machine ('active'|'revoked'); it
 * must not be rendered with the product status label ('已上架'). */
const ENTITLEMENT_LABEL: Record<string, string> = {
  active: '有效',
  revoked: '已撤销',
};
function entitlementLabel(s: string | null): string {
  if (!s) return '无';
  return ENTITLEMENT_LABEL[s] ?? s;
}

/** Stable CSV column descriptors; keys contain no data, labels are Chinese. */
export const ORDER_CSV_COLUMNS: { key: string; label: string }[] = [
  { key: 'order_no', label: '订单编号' },
  { key: 'status', label: '订单状态' },
  { key: 'buyer_email', label: '买家邮箱' },
  { key: 'product_name', label: '商品名称' },
  { key: 'amount', label: '订单金额' },
  { key: 'pricing_currency', label: '计价币种' },
  { key: 'payment_type', label: '支付方式类型' },
  { key: 'paid_at', label: '支付时间' },
  { key: 'created_at', label: '创建时间' },
  { key: 'entitlement_status', label: '交付权益状态' },
];

/**
 * Map one API-returned order to one CSV record. Only fields actually present
 * on MerchantOrderView are used — no fees, net amount, platform service fee
 * or withdrawable balance is invented.
 */
export function orderToCsvRow(o: MerchantOrderView): Record<string, string> {
  return {
    order_no: o.order_no,
    status: statusLabel(o.status),
    buyer_email: o.buyer_email,
    product_name: o.product_name,
    amount: formatAmountMinor(o.amount_minor),
    pricing_currency: o.pricing_currency,
    payment_type: o.is_mock_payment ? '模拟支付' : '—',
    paid_at: o.paid_at ?? '',
    created_at: o.created_at,
    entitlement_status: o.has_entitlement ? entitlementLabel(o.entitlement_status) : '无',
  };
}
