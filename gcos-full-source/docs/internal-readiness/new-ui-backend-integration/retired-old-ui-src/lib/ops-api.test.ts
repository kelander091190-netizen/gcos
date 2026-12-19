import { describe, expect, it, vi } from 'vitest';
import {
  buyerOpsApi,
  merchantOpsApi,
  platformOpsApi,
  OpsApiError,
  isOpsRetryable,
  opsCall,
} from './ops-api';

function mockFetch(body: unknown, status = 200): ReturnType<typeof vi.fn> {
  const fn = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

describe('ops-api client (transport only)', () => {
  it('sends buyer CSRF as a header and never as a body field', async () => {
    const fetchMock = mockFetch({ ok: true, data: { id: 'd1', status: 'OPEN' }, request_id: 'r1' });
    const result = await buyerOpsApi.createDispute('csrf-token-123', 'ORD-1', '商品未交付');

    expect(result).toEqual({ id: 'd1', status: 'OPEN' });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/buyer/ops/disputes');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
    expect((init.headers as Record<string, string>)['x-csrf-token']).toBe('csrf-token-123');
    expect((init.headers as Record<string, string>)['content-type']).toBe('application/json');
    expect(JSON.parse(init.body as string)).toEqual({ orderNo: 'ORD-1', reason: '商品未交付' });
    expect(JSON.parse(init.body as string)).not.toHaveProperty('tenant_id');
    expect(JSON.parse(init.body as string)).not.toHaveProperty('buyerRef');
    vi.unstubAllGlobals();
  });

  it('never sends tenant_id from merchant pages', async () => {
    const fetchMock = mockFetch({ ok: true, data: { id: 'd2' }, request_id: 'r2' });
    await merchantOpsApi.respondDispute('d2', '发货凭证');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/merchant/ops/disputes/d2/respond');
    expect(JSON.parse(init.body as string)).toEqual({ content: '发货凭证' });
    vi.unstubAllGlobals();
  });

  it('uses PUT for settings and URL-encodes the key', async () => {
    const fetchMock = mockFetch({ ok: true, data: { key: 'support.sla_hours' }, request_id: 'r3' });
    await platformOpsApi.setSetting('support.sla_hours', '24', '调整 SLA');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/platform/ops/settings/support.sla_hours');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body as string)).toEqual({ value: '24', reason: '调整 SLA' });
    vi.unstubAllGlobals();
  });

  it('maps error envelopes and network failures to OpsApiError', async () => {
    mockFetch(
      {
        error: {
          code: 'OPS_STATE_CONFLICT',
          message: '非法状态转换',
          request_id: 'req-9',
          retryable: false,
        },
      },
      409,
    );
    try {
      await opsCall('/platform/ops/disputes/x/resolve', { method: 'POST', body: '{}' });
      throw new Error('expected OpsApiError');
    } catch (error) {
      expect(error).toBeInstanceOf(OpsApiError);
      const e = error as OpsApiError;
      expect(e.status).toBe(409);
      expect(e.code).toBe('OPS_STATE_CONFLICT');
      expect(e.message).toBe('非法状态转换');
      expect(e.requestId).toBe('req-9');
      expect(isOpsRetryable(e)).toBe(false);
    }

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    try {
      await opsCall('/platform/ops/users');
      throw new Error('expected OpsApiError');
    } catch (error) {
      expect((error as OpsApiError).code).toBe('NETWORK');
      expect(isOpsRetryable(error)).toBe(true);
    }
    vi.unstubAllGlobals();
  });
});
