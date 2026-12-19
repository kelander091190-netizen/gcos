import { requestApi } from './api-result';
/**
 * Public storefront + buyer order API helpers (MVP-03).
 * All calls go through the same-origin /api/v1 proxy to the NestJS API.
 * No business rules and no DB access here. Buyer credential (access token) is
 * carried only in request bodies, never in URLs/logs, and displayed once.
 */

interface Ok<T> {
  ok: true;
  data: T;
  request_id: string;
}
interface Fail {
  error: { code: string; message: string; request_id: string; retryable: boolean };
}
export type ApiResult<T> = Ok<T> | Fail;

async function call<T>(path: string, init?: RequestInit): Promise<ApiResult<T>> {
  return requestApi<T>(path, init);
}

export interface PublicProductView {
  id: string;
  name: string;
  description: string | null;
  category: string | null;
  amount_minor: number;
  pricing_currency: string;
  has_digital_file: boolean;
}

export interface PublicStoreView {
  slug: string;
  name: string;
  description: string | null;
  logo_ref: string | null;
}

export interface CreatedOrderView {
  order_no: string;
  status: string;
  buyer_email: string;
  amount_minor: number;
  pricing_currency: string;
  product_name: string;
  is_mock_payment: boolean;
  access_token: string;
  created_at: string;
}

export interface BuyerOrderView {
  order_no: string;
  status: string;
  buyer_email: string;
  amount_minor: number;
  pricing_currency: string;
  product_name: string;
  product_description: string | null;
  is_mock_payment: boolean;
  can_download: boolean;
  entitlement_status: string | null;
  refund_state: string | null;
  refund_eligibility?: 'AUTHORITATIVE_BINDING' | 'LEGACY_NOT_REFUNDABLE' | 'NOT_PAID';
  paid_at: string | null;
  created_at: string;
}

export interface BuyerDownloadView {
  download_url: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  sha256: string | null;
  expires_in: number;
}

export interface MerchantOrderView {
  id: string;
  order_no: string;
  status: string;
  buyer_email: string;
  amount_minor: number;
  pricing_currency: string;
  product_name: string;
  product_description: string | null;
  is_mock_payment: boolean;
  has_entitlement: boolean;
  entitlement_status: string | null;
  digital_file_id: string | null;
  paid_at: string | null;
  created_at: string;
  /** Presentation-only: derived from status by the API. */
  payment_status?: string;
  /** Phase-1 constant: one item per order. */
  quantity?: number;
  status_updated_at?: string | null;
  delivery_created_at?: string | null;
  delivery_filename?: string | null;
}

export interface MerchantOrderPage {
  items: MerchantOrderView[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export function getPublicStore(slug: string): Promise<ApiResult<PublicStoreView>> {
  return call(`/public/stores/${encodeURIComponent(slug)}`);
}

export function listPublicProducts(
  slug: string,
  filter: { q?: string; category?: string } = {},
): Promise<ApiResult<PublicProductView[]>> {
  const q = new URLSearchParams();
  if (filter.q?.trim()) q.set('q', filter.q.trim());
  if (filter.category?.trim()) q.set('category', filter.category.trim());
  const suffix = q.toString();
  return call(`/public/stores/${encodeURIComponent(slug)}/products${suffix ? `?${suffix}` : ''}`);
}

export function getPublicProduct(slug: string, id: string): Promise<ApiResult<PublicProductView>> {
  return call(`/public/stores/${encodeURIComponent(slug)}/products/${encodeURIComponent(id)}`);
}

export function createOrder(input: {
  storeSlug: string;
  productId: string;
  buyerEmail: string;
}): Promise<ApiResult<CreatedOrderView>> {
  return call('/public/orders', { method: 'POST', body: JSON.stringify(input) });
}

export function mockPay(orderNo: string, accessToken: string): Promise<ApiResult<BuyerOrderView>> {
  return call(`/public/orders/${encodeURIComponent(orderNo)}/pay`, {
    method: 'POST',
    body: JSON.stringify({ accessToken }),
  });
}

export function queryBuyerOrder(
  orderNo: string,
  accessToken: string,
): Promise<ApiResult<BuyerOrderView>> {
  return call(`/public/orders/${encodeURIComponent(orderNo)}/query`, {
    method: 'POST',
    body: JSON.stringify({ accessToken }),
  });
}

export function getBuyerDownloadUrl(
  orderNo: string,
  accessToken: string,
): Promise<ApiResult<BuyerDownloadView>> {
  return call(`/public/orders/${encodeURIComponent(orderNo)}/download-url`, {
    method: 'POST',
    body: JSON.stringify({ accessToken }),
  });
}

export interface MerchantOrderQuery {
  orderNo?: string;
  status?: string;
  paymentStatus?: string;
  from?: string;
  to?: string;
}

function buildOrderSearch(opts?: MerchantOrderQuery): string {
  const q = new URLSearchParams();
  if (opts?.orderNo) q.set('orderNo', opts.orderNo);
  if (opts?.status) q.set('status', opts.status);
  if (opts?.paymentStatus) q.set('paymentStatus', opts.paymentStatus);
  if (opts?.from) q.set('from', opts.from);
  if (opts?.to) q.set('to', opts.to);
  return q.toString();
}

/** Legacy non-paginated list (kept for CSV export — session-scoped, all rows). */
export function listMerchantOrders(
  opts?: MerchantOrderQuery,
): Promise<ApiResult<MerchantOrderView[]>> {
  const s = buildOrderSearch(opts);
  return call(`/orders${s ? '?' + s : ''}`);
}

/** Paginated list for the order center table. */
export function listMerchantOrdersPage(
  opts: MerchantOrderQuery & { page?: number; pageSize?: number },
): Promise<ApiResult<MerchantOrderPage>> {
  const q = new URLSearchParams(buildOrderSearch(opts));
  if (opts.page !== undefined) q.set('page', String(opts.page));
  if (opts.pageSize !== undefined) q.set('pageSize', String(opts.pageSize));
  const s = q.toString();
  return call(`/orders/page${s ? '?' + s : ''}`);
}

export function getMerchantOrder(orderNo: string): Promise<ApiResult<MerchantOrderView>> {
  return call(`/orders/${encodeURIComponent(orderNo)}`);
}

export function isOk<T>(r: ApiResult<T>): r is Ok<T> {
  return (r as Ok<T>).ok === true;
}

export function formatMoney(amountMinor: number, currency: string): string {
  return `${currency} ${(amountMinor / 100).toFixed(2)}`;
}
