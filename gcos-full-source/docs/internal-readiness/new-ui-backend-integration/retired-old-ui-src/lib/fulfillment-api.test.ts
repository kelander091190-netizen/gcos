import { describe, expect, it, vi } from 'vitest';
import { fulfillmentApi, fulfillmentResult, INTERNAL_FULFILLMENT_NOTICE } from './fulfillment-api';

function mockFetch(body: unknown, status = 200) {
  const fn = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

describe('fulfillment-api client', () => {
  it('lists service orders and profiles on internal-only routes', async () => {
    const fetchMock = mockFetch({ ok: true, data: [], request_id: 'r1' });
    expect(await fulfillmentApi.listOrders()).toEqual([]);
    expect(await fulfillmentApi.listProfiles()).toEqual([]);
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
      '/api/v1/merchant/fulfillment/orders',
      '/api/v1/merchant/fulfillment/service-profiles',
    ]);
    vi.unstubAllGlobals();
  });

  it('records fulfillment events without any payment payload', async () => {
    const fetchMock = mockFetch({ ok: true, data: { state: 'IN_PROGRESS' }, request_id: 'r2' });
    await fulfillmentApi.recordEvent('SVC-1', { type: 'START', note: '开始' });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/merchant/fulfillment/orders/SVC-1/events');
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(body).toEqual({ type: 'START', note: '开始' });
    expect(body.payment).toBeUndefined();
    expect(body.amountMinor).toBeUndefined();
    vi.unstubAllGlobals();
  });

  it('exposes only internal fulfillment methods', () => {
    const keys = Object.keys(fulfillmentApi).sort();
    expect(keys).toEqual([
      'createOrder',
      'createProfile',
      'getOrder',
      'listEvents',
      'listOrders',
      'listProfiles',
      'recordEvent',
    ]);
    expect(INTERNAL_FULFILLMENT_NOTICE).toContain('无公开上架、支付、退款或结算入口');
  });

  it('returns a result object on API error for page retry', async () => {
    mockFetch(
      {
        error: {
          code: 'ORDER_ENTITLEMENT_MISSING',
          message: '无权威绑定',
          request_id: 'r3',
          retryable: false,
        },
      },
      422,
    );
    const result = await fulfillmentResult.getOrder('SVC-1');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('ORDER_ENTITLEMENT_MISSING');
    vi.unstubAllGlobals();
  });
});
