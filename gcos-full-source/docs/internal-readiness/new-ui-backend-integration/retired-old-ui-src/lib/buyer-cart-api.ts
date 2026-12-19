/**
 * Buyer-scoped cart client. Transport only: no business rules, no amount
 * calculation, no tenant/store/order/payment fields. All trusted values are
 * returned by the server and only rendered by the cart page.
 */
const API_BASE = '/api/v1';

export interface BuyerCartItem {
  productId: string;
  tenantId: string;
  storeId: string;
  name: string;
  description: string | null;
  quantity: number;
  unitAmountMinor: number;
  pricingCurrency: string;
  addedAt: string;
  updatedAt: string;
  version: number;
}

export interface BuyerCartView {
  cartId: string;
  tenantId: string;
  storeId: string;
  buyerRef: string;
  quoteId: string;
  status: 'active' | 'checked_out' | 'cancelled';
  items: BuyerCartItem[];
  subtotalMinor: number;
  pricingCurrency: string | null;
  checkoutReady: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface BuyerCartCheckoutInput {
  cartId: string;
  tenantId: string;
  storeId: string;
  buyerRef: string;
  quoteId: string;
  requestHash: string;
  items: Array<{
    productId: string;
    quantity: number;
    unitAmountMinor: number;
    pricingCurrency: string;
  }>;
  subtotalMinor: number;
  pricingCurrency: string;
  cartVersion: number;
}

export interface BuyerCartAmounts {
  productAmountMinor: string;
  buyerPlatformFeeMinor: string;
  buyerPayableTotalMinor: string;
  merchantCommissionMinor: string;
  merchantNetAmountMinor: string;
}

export interface BuyerCartViewResponse {
  cart: BuyerCartView;
  checkoutInput: BuyerCartCheckoutInput | null;
  amounts: BuyerCartAmounts | null;
  pricingCurrency: string | null;
  storeSlug: string | null;
  anchorProductId: string | null;
  requestId: string;
}

interface ErrorEnvelope {
  error?: { code?: string; message?: string; request_id?: string };
}

export interface BuyerCartSession {
  buyerRef: string;
  sessionId: string;
  expiresAt: string;
  csrfToken: string;
}

/** Minimal view required for the cart hand-off; the Quote credential stays in memory only. */
export interface BuyerCartPrepareView {
  cartId: string;
  quoteId: string;
  cartVersion: number;
  credentialDelivered: true;
  pricingCurrency: string;
  requestId?: string;
}

/** `status === 0` means the request never reached the server. */
export class BuyerCartApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryable: boolean;
  readonly requestId: string;

  constructor(
    message: string,
    options: { status: number; code: string; retryable: boolean; requestId?: string },
  ) {
    super(message);
    this.name = 'BuyerCartApiError';
    this.status = options.status;
    this.code = options.code;
    this.retryable = options.retryable;
    this.requestId = options.requestId ?? '';
  }
}

export function isBuyerCartApiError(error: unknown): error is BuyerCartApiError {
  return error instanceof BuyerCartApiError;
}

function fromEnvelope(body: unknown, status: number): BuyerCartApiError {
  const envelope = (body ?? {}) as ErrorEnvelope;
  return new BuyerCartApiError(envelope.error?.message ?? '购物车请求失败，请重试', {
    status,
    code: envelope.error?.code ?? 'INTERNAL_ERROR',
    retryable: status === 429 || status >= 500,
    requestId: envelope.error?.request_id ?? '',
  });
}

function fromTransportError(error: unknown): BuyerCartApiError {
  if ((error as { name?: string } | null)?.name === 'AbortError') {
    return new BuyerCartApiError('请求已取消', {
      status: 0,
      code: 'ABORTED',
      retryable: false,
    });
  }
  return new BuyerCartApiError('网络连接失败，请检查网络后重试', {
    status: 0,
    code: 'NETWORK',
    retryable: true,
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
    throw fromTransportError(error);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new BuyerCartApiError('服务响应格式异常，请重试', {
      status: response.status,
      code: 'INVALID_RESPONSE',
      retryable: true,
    });
  }

  if (!response.ok) throw fromEnvelope(body, response.status);
  // Buyer endpoints return the view directly; the shared Cart response shape
  // wraps it in { ok: true, data }. Accept both without trusting either for money.
  const payload = body as { ok?: unknown; data?: T; error?: unknown };
  if (payload && typeof payload === 'object' && 'error' in payload) {
    throw fromEnvelope(body, response.status);
  }
  return (payload?.ok === true ? payload.data : body) as T;
}

/**
 * Establish/refresh the buyer session. The raw POST /buyer/session returns the
 * CSRF token in its body; call() accepts both the raw and the ok-envelope shape.
 */
export function ensureBuyerCartSession(
  email: string,
  signal?: AbortSignal,
): Promise<BuyerCartSession> {
  return call<BuyerCartSession>('/buyer/session', {
    method: 'POST',
    body: JSON.stringify({ email }),
    signal,
  });
}

/**
 * Create/prepare a buyer cart from a public product page. Body contains only
 * the five safe business fields; tenant/store/amounts stay server-owned.
 * The one-time Quote credential is deliberately not surfaced to the cart page.
 */
export function prepareBuyerCart(
  input: {
    csrfToken: string;
    buyerEmail: string;
    storeSlug: string;
    productId: string;
    idempotencyKey: string;
    regionCode: string;
  },
  signal?: AbortSignal,
): Promise<BuyerCartPrepareView> {
  const { csrfToken, ...body } = input;
  return call<BuyerCartPrepareView>('/buyer/carts/prepare', {
    method: 'POST',
    headers: { 'x-csrf-token': csrfToken },
    body: JSON.stringify(body),
    signal,
  });
}

/** Read-only. CSRF is intentionally not required for a safe GET. */
export function getBuyerCart(cartId: string, signal?: AbortSignal): Promise<BuyerCartViewResponse> {
  return call<BuyerCartViewResponse>(`/buyer/carts/${encodeURIComponent(cartId)}`, {
    method: 'GET',
    signal,
  });
}

export function addBuyerCartItem(
  cartId: string,
  input: {
    csrfToken: string;
    productId: string;
    quantity: number;
    expectedVersion: number;
  },
  signal?: AbortSignal,
): Promise<BuyerCartViewResponse> {
  const { csrfToken, ...body } = input;
  return call<BuyerCartViewResponse>(`/buyer/carts/${encodeURIComponent(cartId)}/items`, {
    method: 'POST',
    headers: { 'x-csrf-token': csrfToken },
    body: JSON.stringify(body),
    signal,
  });
}

export function updateBuyerCartItem(
  cartId: string,
  productId: string,
  input: { csrfToken: string; quantity: number; expectedVersion: number },
  signal?: AbortSignal,
): Promise<BuyerCartViewResponse> {
  const { csrfToken, ...body } = input;
  return call<BuyerCartViewResponse>(
    `/buyer/carts/${encodeURIComponent(cartId)}/items/${encodeURIComponent(productId)}`,
    {
      method: 'PATCH',
      headers: { 'x-csrf-token': csrfToken },
      body: JSON.stringify(body),
      signal,
    },
  );
}

export function removeBuyerCartItem(
  cartId: string,
  productId: string,
  input: { csrfToken: string; expectedVersion: number },
  signal?: AbortSignal,
): Promise<BuyerCartViewResponse> {
  const { csrfToken, expectedVersion } = input;
  const query = new URLSearchParams({ expectedVersion: String(expectedVersion) });
  return call<BuyerCartViewResponse>(
    `/buyer/carts/${encodeURIComponent(cartId)}/items/${encodeURIComponent(productId)}?${query}`,
    {
      method: 'DELETE',
      headers: { 'x-csrf-token': csrfToken },
      signal,
    },
  );
}

export function cancelBuyerCart(
  cartId: string,
  input: { csrfToken: string; expectedVersion: number },
  signal?: AbortSignal,
): Promise<BuyerCartViewResponse> {
  const { csrfToken, expectedVersion } = input;
  return call<BuyerCartViewResponse>(`/buyer/carts/${encodeURIComponent(cartId)}/cancel`, {
    method: 'POST',
    headers: { 'x-csrf-token': csrfToken },
    body: JSON.stringify({ expectedVersion }),
    signal,
  });
}

/** Phase 20 B-05: server-resolved recovery candidates; no client buyerId. */
export interface BuyerCartRecoveryCandidate {
  cartId: string;
  tenantId: string;
  storeSlug: string;
  status: string;
  updatedAt: string;
}

export interface BuyerCartRecoveryView {
  mode: 'SAME_BUYER' | 'LINKED_IDENTITY' | 'ANONYMOUS_SAME_SESSION';
  candidates: BuyerCartRecoveryCandidate[];
  conflictStrategy: 'EXPLICIT_SELECTION_ONLY';
}

export function recoverBuyerCarts(signal?: AbortSignal): Promise<BuyerCartRecoveryView> {
  return call<BuyerCartRecoveryView>('/buyer/carts/recover', { method: 'GET', signal });
}

export function claimBuyerCart(
  cartId: string,
  csrfToken: string,
  signal?: AbortSignal,
): Promise<BuyerCartViewResponse> {
  return call<BuyerCartViewResponse>(`/buyer/carts/recover/${encodeURIComponent(cartId)}/claim`, {
    method: 'POST',
    headers: { 'x-csrf-token': csrfToken },
    body: JSON.stringify({}),
    signal,
  });
}
