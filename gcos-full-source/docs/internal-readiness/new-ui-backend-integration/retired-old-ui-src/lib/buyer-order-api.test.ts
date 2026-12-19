import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BuyerOrderApiError,
  cancelPublicOrder,
  getBuyerOrders,
  isBuyerOrderApiError,
} from './buyer-order-api';

const ORDER_NO = 'GC-20261206-ABC12345';

function ok(body: unknown) {
  return { ok: true, status: 200, json: async () => ({ ok: true, data: body }) };
}

describe('buyer order client', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue(ok({ items: [] }));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('reads the session-derived order list without a body', async () => {
    await getBuyerOrders();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/buyer/orders');
    expect(init.method).toBe('GET');
    expect(init.credentials).toBe('include');
    expect(init.body).toBeUndefined();
  });

  it('cancels with only the access credential in the body', async () => {
    await cancelPublicOrder(ORDER_NO, 'order-token');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`/api/v1/public/orders/${ORDER_NO}/cancel`);
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
    expect(JSON.parse(init.body as string)).toEqual({ accessToken: 'order-token' });
    expect(init.body).not.toContain('status');
    expect(init.body).not.toContain('amount');
  });

  it('maps error envelopes with request id', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({
        error: { code: 'ORDER_STATE_CONFLICT', message: 'state', request_id: 'req-400' },
      }),
    });
    const error = await getBuyerOrders().catch((e: unknown) => e);
    expect(isBuyerOrderApiError(error)).toBe(true);
    expect(error).toBeInstanceOf(BuyerOrderApiError);
    expect(error).toMatchObject({
      status: 400,
      code: 'ORDER_STATE_CONFLICT',
      requestId: 'req-400',
    });
  });
});
