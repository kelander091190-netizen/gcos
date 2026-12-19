/**
 * Buyer order centre + public cancel transport. No business rules and no
 * amount calculation: statuses and amounts are server-owned. Access tokens
 * are supplied from the browser's own sessionStorage, never from this module.
 */
import type { BuyerOrderView } from './order-api';

const API_BASE = '/api/v1';

export { ensureBuyerCartSession as ensureBuyerOrderSession } from './buyer-cart-api';

export interface BuyerOrderCenterItem {
  order_no: string;
  status: string;
  buyer_email: string;
  amount_minor: number;
  pricing_currency: string;
  product_name: string;
  is_mock_payment: boolean;
  paid_at: string | null;
  created_at: string;
}

export interface BuyerOrderCenterView {
  items: BuyerOrderCenterItem[];
  requestId?: string;
}

interface ErrorEnvelope {
  error?: { code?: string; message?: string; request_id?: string };
}

export class BuyerOrderApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId: string;

  constructor(message: string, options: { status: number; code: string; requestId?: string }) {
    super(message);
    this.name = 'BuyerOrderApiError';
    this.status = options.status;
    this.code = options.code;
    this.requestId = options.requestId ?? '';
  }
}

export function isBuyerOrderApiError(error: unknown): error is BuyerOrderApiError {
  return error instanceof BuyerOrderApiError;
}

function fromEnvelope(body: unknown, status: number): BuyerOrderApiError {
  const envelope = (body ?? {}) as ErrorEnvelope;
  return new BuyerOrderApiError(envelope.error?.message ?? '订单请求失败，请重试', {
    status,
    code: envelope.error?.code ?? 'INTERNAL_ERROR',
    requestId: envelope.error?.request_id ?? '',
  });
}

async function call<T>(path: string, init: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      credentials: 'include',
      headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
      cache: 'no-store',
    });
  } catch (error) {
    const name = (error as { name?: string } | null)?.name;
    throw new BuyerOrderApiError(
      name === 'AbortError' ? '请求已取消' : '网络连接失败，请检查网络后重试',
      { status: 0, code: name === 'AbortError' ? 'ABORTED' : 'NETWORK' },
    );
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new BuyerOrderApiError('服务响应格式异常，请重试', {
      status: response.status,
      code: 'INVALID_RESPONSE',
    });
  }
  if (!response.ok || (body as { error?: unknown })?.error) {
    throw fromEnvelope(body, response.status);
  }
  const payload = body as { ok?: unknown; data?: T };
  return (payload?.ok === true ? payload.data : body) as T;
}

/** GET /buyer/orders — session-derived, trust-anchor backed order list. */
export function getBuyerOrders(signal?: AbortSignal): Promise<BuyerOrderCenterView> {
  return call<BuyerOrderCenterView>('/buyer/orders', { method: 'GET', signal });
}

/**
 * POST /public/orders/:orderNo/cancel — credential in body only, no status or
 * money fields. The server enforces pending_payment and idempotency.
 */
export function cancelPublicOrder(
  orderNo: string,
  accessToken: string,
  signal?: AbortSignal,
): Promise<BuyerOrderView> {
  return call<BuyerOrderView>(`/public/orders/${encodeURIComponent(orderNo)}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ accessToken }),
    signal,
  });
}
