/**
 * Buyer-scoped checkout client for the frozen POST /buyer/checkout chain.
 *
 * Transport only: this module never computes amounts, never sends tenant or
 * money fields, and never puts a Quote credential in a URL or logs it.
 * session -> prepare -> checkout is orchestrated by the checkout page.
 */
const API_BASE = '/api/v1';

export interface BuyerSessionView {
  buyerRef: string;
  sessionId: string;
  expiresAt: string;
  csrfToken: string;
}

export interface BuyerCheckoutAmounts {
  productAmountMinor: string;
  buyerPlatformFeeMinor: string;
  buyerPayableTotalMinor: string;
  merchantCommissionMinor: string;
  merchantNetAmountMinor: string;
}

/** Server-owned hand-off shape; displayed for confirmation, never sent back. */
export interface BuyerCheckoutInputView {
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

export interface BuyerCartPrepareView {
  cartId: string;
  quoteId: string;
  cartVersion: number;
  /** One-time Quote credential. Kept in memory only until checkout. */
  accessToken: string;
  credentialDelivered: true;
  termsVersion: string;
  regionCode: string;
  checkoutInput: BuyerCheckoutInputView;
  amounts: BuyerCheckoutAmounts;
  pricingCurrency: string;
  expiresAt: string;
  requestId?: string;
}

export interface BuyerCheckoutResultView {
  orderNo: string | null;
  orderId: string;
  paymentIntentId: string;
  status: string;
  amountMinor: string | null;
  pricingCurrency: string | null;
  accessToken?: string;
  accessTokenReturned: boolean;
  idempotent: boolean;
  requestHashV2: string;
  resultDigest: string | null;
}

interface ErrorEnvelope {
  error?: { code?: string; message?: string; request_id?: string };
}

/** Retry-friendly transport error. `status === 0` means no HTTP response. */
export class BuyerCheckoutError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryable: boolean;
  readonly requestId: string;

  constructor(
    message: string,
    options: { status: number; code: string; retryable: boolean; requestId?: string },
  ) {
    super(message);
    this.name = 'BuyerCheckoutError';
    this.status = options.status;
    this.code = options.code;
    this.retryable = options.retryable;
    this.requestId = options.requestId ?? '';
  }
}

export function buyerCheckoutStatus(error: unknown): number | null {
  return error instanceof BuyerCheckoutError ? error.status : null;
}

export function isRetryableBuyerCheckoutError(error: unknown): boolean {
  return error instanceof BuyerCheckoutError && error.retryable;
}

function fromEnvelope(body: unknown, status: number): BuyerCheckoutError {
  const envelope = (body ?? {}) as ErrorEnvelope;
  const code = envelope.error?.code ?? 'INTERNAL_ERROR';
  const message = envelope.error?.message ?? '请求失败，请重试';
  return new BuyerCheckoutError(message, {
    status,
    code,
    retryable: status === 429 || status >= 500,
    requestId: envelope.error?.request_id ?? '',
  });
}

function fromTransportError(error: unknown): BuyerCheckoutError {
  const name = (error as { name?: string } | null)?.name;
  if (name === 'AbortError') {
    return new BuyerCheckoutError('请求已取消', {
      status: 0,
      code: 'ABORTED',
      retryable: false,
    });
  }
  return new BuyerCheckoutError('网络连接失败，请检查网络后重试', {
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
    throw new BuyerCheckoutError('服务响应格式异常，请重试', {
      status: response.status,
      code: 'INVALID_RESPONSE',
      retryable: true,
    });
  }
  if (!response.ok) throw fromEnvelope(body, response.status);
  // Buyer endpoints (/buyer/session, /buyer/carts/prepare, /buyer/checkout)
  // return the view directly; other API endpoints wrap it as { ok, data }.
  // Accept both shapes without changing any frozen backend semantics.
  const payload = body as { ok?: unknown; data?: T; error?: unknown } | null;
  if (payload && typeof payload === 'object' && 'error' in payload) {
    throw fromEnvelope(body, response.status);
  }
  return (payload?.ok === true ? payload.data : body) as T;
}

/** Establish the buyer session; the CSRF token is returned in the body. */
export function ensureBuyerSession(email: string, signal?: AbortSignal): Promise<BuyerSessionView> {
  return call<BuyerSessionView>('/buyer/session', {
    method: 'POST',
    body: JSON.stringify({ email }),
    signal,
  });
}

/** Prepare Quote + Cart through the buyer-scoped endpoint. */
export function prepareBuyerCheckout(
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

/**
 * Consume the prepared Quote through the frozen checkout endpoint.
 * The body contains EXACTLY the five frozen business fields; the credential
 * travels only in Authorization, CSRF only in x-csrf-token.
 */
export function checkoutWithBuyerSession(
  input: {
    csrfToken: string;
    idempotencyKey: string;
    accessToken: string;
    cartId: string;
    quoteId: string;
    cartVersion: number;
    termsVersion: string;
    regionCode: string;
  },
  signal?: AbortSignal,
): Promise<BuyerCheckoutResultView> {
  const body = {
    cartId: input.cartId,
    quoteId: input.quoteId,
    cartVersion: input.cartVersion,
    termsVersion: input.termsVersion,
    regionCode: input.regionCode,
  };
  return call<BuyerCheckoutResultView>('/buyer/checkout', {
    method: 'POST',
    headers: {
      'x-csrf-token': input.csrfToken,
      'idempotency-key': input.idempotencyKey,
      authorization: `Bearer ${input.accessToken}`,
    },
    body: JSON.stringify(body),
    signal,
  });
}
