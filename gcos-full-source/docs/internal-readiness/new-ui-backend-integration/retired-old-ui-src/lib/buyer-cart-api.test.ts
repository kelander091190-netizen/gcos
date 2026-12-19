import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addBuyerCartItem,
  cancelBuyerCart,
  ensureBuyerCartSession,
  getBuyerCart,
  isBuyerCartApiError,
  prepareBuyerCart,
  removeBuyerCartItem,
  updateBuyerCartItem,
} from './buyer-cart-api';

const CART = '01J00000000000000000000007';
const PRODUCT = '01J00000000000000000000005';

function ok(body: unknown) {
  return { ok: true, status: 200, json: async () => ({ ok: true, data: body }) };
}

describe('buyer cart client (transport only)', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue(ok({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('reads a cart with no CSRF header and includes credentials', async () => {
    await getBuyerCart(CART);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`/api/v1/buyer/carts/${CART}`);
    expect(init.method).toBe('GET');
    expect(init.credentials).toBe('include');
    expect(init.headers).not.toHaveProperty('x-csrf-token');
    expect(init.body).toBeUndefined();
  });

  it('adds an item with only productId/quantity/expectedVersion in the body', async () => {
    await addBuyerCartItem(CART, {
      csrfToken: 'csrf-token',
      productId: PRODUCT,
      quantity: 2,
      expectedVersion: 3,
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`/api/v1/buyer/carts/${CART}/items`);
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['x-csrf-token']).toBe('csrf-token');
    expect(JSON.parse(init.body as string)).toEqual({
      productId: PRODUCT,
      quantity: 2,
      expectedVersion: 3,
    });
    expect(init.body).not.toContain('tenantId');
    expect(init.body).not.toContain('amount');
  });

  it('patches quantity and never sends tenant/amount/store fields', async () => {
    await updateBuyerCartItem(CART, PRODUCT, {
      csrfToken: 'csrf-token',
      quantity: 5,
      expectedVersion: 4,
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`/api/v1/buyer/carts/${CART}/items/${PRODUCT}`);
    expect(init.method).toBe('PATCH');
    expect((init.headers as Record<string, string>)['x-csrf-token']).toBe('csrf-token');
    expect(JSON.parse(init.body as string)).toEqual({ quantity: 5, expectedVersion: 4 });
  });

  it('deletes with expectedVersion in the query string and CSRF in the header', async () => {
    await removeBuyerCartItem(CART, PRODUCT, { csrfToken: 'csrf-token', expectedVersion: 7 });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`/api/v1/buyer/carts/${CART}/items/${PRODUCT}?expectedVersion=7`);
    expect(init.method).toBe('DELETE');
    expect((init.headers as Record<string, string>)['x-csrf-token']).toBe('csrf-token');
    expect(init.body).toBeUndefined();
  });

  it('cancels with expectedVersion only', async () => {
    await cancelBuyerCart(CART, { csrfToken: 'csrf-token', expectedVersion: 9 });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`/api/v1/buyer/carts/${CART}/cancel`);
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['x-csrf-token']).toBe('csrf-token');
    expect(JSON.parse(init.body as string)).toEqual({ expectedVersion: 9 });
  });

  it('prepares with five safe fields and CSRF, and establishes a session', async () => {
    await prepareBuyerCart({
      csrfToken: 'csrf-token',
      buyerEmail: 'buyer@example.com',
      storeSlug: 'my-store',
      productId: PRODUCT,
      idempotencyKey: 'idem-12345678',
      regionCode: 'CN',
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/buyer/carts/prepare');
    expect((init.headers as Record<string, string>)['x-csrf-token']).toBe('csrf-token');
    expect(JSON.parse(init.body as string)).toEqual({
      buyerEmail: 'buyer@example.com',
      storeSlug: 'my-store',
      productId: PRODUCT,
      idempotencyKey: 'idem-12345678',
      regionCode: 'CN',
    });

    await ensureBuyerCartSession('buyer@example.com');
    const [sessionUrl, sessionInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(sessionUrl).toBe('/api/v1/buyer/session');
    expect(JSON.parse(sessionInit.body as string)).toEqual({ email: 'buyer@example.com' });
  });

  it('accepts raw (non-enveloped) buyer responses and unwraps ok-envelopes', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ cartId: CART, requestId: 'req-1' }),
    });
    await expect(getBuyerCart(CART)).resolves.toMatchObject({ cartId: CART });
    fetchMock.mockResolvedValueOnce(ok({ cart: { cartId: CART } }));
    await expect(getBuyerCart(CART)).resolves.toMatchObject({ cart: { cartId: CART } });
  });

  it('maps error envelopes with request id and abort as non-retryable', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 409,
      json: async () => ({
        error: { code: 'CART_VERSION_CONFLICT', message: 'conflict', request_id: 'req-409' },
      }),
    });
    const conflict = await getBuyerCart(CART).catch((e: unknown) => e);
    expect(isBuyerCartApiError(conflict)).toBe(true);
    expect(conflict).toMatchObject({
      status: 409,
      code: 'CART_VERSION_CONFLICT',
      requestId: 'req-409',
    });

    const controller = new AbortController();
    fetchMock.mockRejectedValueOnce(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    await expect(getBuyerCart(CART, controller.signal)).rejects.toMatchObject({
      code: 'ABORTED',
      retryable: false,
    });
    expect(fetchMock.mock.calls[1][1].signal).toBe(controller.signal);
  });
});
