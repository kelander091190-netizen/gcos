import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ensureBuyerSession,
  prepareBuyerCheckout,
  checkoutWithBuyerSession,
  BuyerCheckoutError,
  isRetryableBuyerCheckoutError,
} from './buyer-checkout-api';

function ok(body: unknown) {
  return { ok: true, status: 200, json: async () => ({ ok: true, data: body }) };
}

describe('buyer checkout client (transport only)', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue(ok({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('creates the buyer session with credentials included', async () => {
    await ensureBuyerSession('buyer@example.com');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/buyer/session');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
    expect(JSON.parse(init.body as string)).toEqual({ email: 'buyer@example.com' });
  });

  it('prepares with the CSRF header and only the five business fields', async () => {
    await prepareBuyerCheckout({
      csrfToken: 'csrf-token',
      buyerEmail: 'buyer@example.com',
      storeSlug: 'my-store',
      productId: '01J00000000000000000000000',
      idempotencyKey: 'idem-12345678',
      regionCode: 'CN',
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(url).toBe('/api/v1/buyer/carts/prepare');
    expect(headers['x-csrf-token']).toBe('csrf-token');
    expect(init.credentials).toBe('include');
    expect(JSON.parse(init.body as string)).toEqual({
      buyerEmail: 'buyer@example.com',
      storeSlug: 'my-store',
      productId: '01J00000000000000000000000',
      idempotencyKey: 'idem-12345678',
      regionCode: 'CN',
    });
  });

  it('checks out with exactly five body fields and all three security headers', async () => {
    await checkoutWithBuyerSession({
      csrfToken: 'csrf-token',
      idempotencyKey: 'idem-12345678',
      accessToken: 'quote-token-1234567890',
      cartId: '01J00000000000000000000001',
      quoteId: '01J00000000000000000000002',
      cartVersion: 3,
      termsVersion: 'terms-v1',
      regionCode: 'CN',
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(url).toBe('/api/v1/buyer/checkout');
    expect(headers).toMatchObject({
      'x-csrf-token': 'csrf-token',
      'idempotency-key': 'idem-12345678',
      authorization: 'Bearer quote-token-1234567890',
    });
    expect(init.credentials).toBe('include');
    expect(Object.keys(JSON.parse(init.body as string)).sort()).toEqual([
      'cartId',
      'cartVersion',
      'quoteId',
      'regionCode',
      'termsVersion',
    ]);
    expect(init.body).not.toContain('tenantId');
    expect(init.body).not.toContain('amount');
  });

  it('passes AbortSignal through and maps abort errors as non-retryable', async () => {
    const controller = new AbortController();
    fetchMock.mockRejectedValueOnce(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    await expect(ensureBuyerSession('a@b.com', controller.signal)).rejects.toMatchObject({
      name: 'BuyerCheckoutError',
      code: 'ABORTED',
      retryable: false,
    });
    expect(fetchMock.mock.calls[0][1].signal).toBe(controller.signal);
  });

  it('accepts raw buyer responses as well as standard ApiResult envelopes', async () => {
    const rawPrepared = {
      cartId: '01J00000000000000000000007',
      quoteId: '01J00000000000000000000006',
      cartVersion: 1,
      accessToken: 'quote-token-1234567890',
      credentialDelivered: true,
      pricingCurrency: 'USD',
    };
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => rawPrepared,
    });
    await expect(
      prepareBuyerCheckout({
        csrfToken: 'csrf-token',
        buyerEmail: 'buyer@example.com',
        storeSlug: 'my-store',
        productId: '01J00000000000000000000000',
        idempotencyKey: 'idem-12345678',
        regionCode: 'CN',
      }),
    ).resolves.toMatchObject({ cartId: rawPrepared.cartId, accessToken: rawPrepared.accessToken });

    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ buyerRef: 'guest_x', sessionId: 's', expiresAt: 'x', csrfToken: 't' }),
    });
    await expect(ensureBuyerSession('a@b.com')).resolves.toMatchObject({ csrfToken: 't' });
  });

  it('treats a 200 body carrying an error envelope as a failure', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        error: { code: 'CHECKOUT_ATTEMPT_INVALID', message: 'invalid', request_id: 'req-200' },
      }),
    });
    const error = await ensureBuyerSession('a@b.com').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BuyerCheckoutError);
    expect(error).toMatchObject({ code: 'CHECKOUT_ATTEMPT_INVALID', requestId: 'req-200' });
  });

  it('maps HTTP and network errors with retry hints', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 409,
      json: async () => ({ error: { code: 'CHECKOUT_IDEMPOTENCY_CONFLICT', message: 'conflict' } }),
    });
    const conflict = await ensureBuyerSession('a@b.com').catch((e: unknown) => e);
    expect(conflict).toBeInstanceOf(BuyerCheckoutError);
    expect((conflict as BuyerCheckoutError).status).toBe(409);
    expect(isRetryableBuyerCheckoutError(conflict)).toBe(false);

    fetchMock.mockRejectedValueOnce(new TypeError('network down'));
    const network = await ensureBuyerSession('a@b.com').catch((e: unknown) => e);
    expect(isRetryableBuyerCheckoutError(network)).toBe(true);
  });
});
