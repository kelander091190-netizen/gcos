import { describe, expect, it, vi } from 'vitest';
import { notificationApi, notificationResult } from './notification-api';
import { OpsApiError } from './ops-api';

function mockFetch(body: unknown, status = 200): ReturnType<typeof vi.fn> {
  const fn = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

describe('notification-api client', () => {
  it('lists buyer notifications with CSRF header and no body', async () => {
    const fetchMock = mockFetch({ ok: true, data: [], request_id: 'r1' });
    expect(await notificationApi.buyer.list('csrf-1')).toEqual([]);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/buyer/ops/notifications');
    expect((init.headers as Record<string, string>)['x-csrf-token']).toBe('csrf-1');
    expect(init.method).toBeUndefined();
    vi.unstubAllGlobals();
  });

  it('marks merchant notification read without CSRF or tenant body', async () => {
    const fetchMock = mockFetch({ ok: true, data: { id: 'n1', readAt: 'now' }, request_id: 'r2' });
    await notificationApi.merchant.markRead('n1');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/merchant/ops/notifications/n1/read');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({});
    expect((init.headers as Record<string, string>)['x-csrf-token']).toBeUndefined();
    vi.unstubAllGlobals();
  });

  it('lists platform outbox with a validated status query', async () => {
    const fetchMock = mockFetch({ ok: true, data: [], request_id: 'r-outbox' });
    expect(await notificationApi.platform.outbox('DEAD_LETTER')).toEqual([]);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/platform/ops/outbox?status=DEAD_LETTER');
    expect(init.method).toBeUndefined();
    expect(init.body).toBeUndefined();
    vi.unstubAllGlobals();
  });

  it('retries a dead-letter entry with a reason body (no client-side actor)', async () => {
    const fetchMock = mockFetch({
      ok: true,
      data: { id: 'outbox-1', status: 'SENT', attempts: 4 },
      request_id: 'r-retry',
    });
    await notificationApi.platform.retryOutbox('outbox-1', '平台后台人工重试');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/platform/ops/outbox/outbox-1/retry');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ reason: '平台后台人工重试' });
    expect(JSON.stringify(init.body)).not.toMatch(/role|principalId|tenantId|scope/);
    vi.unstubAllGlobals();
  });

  it('relays a bounded batch to the platform outbox endpoint', async () => {
    const fetchMock = mockFetch({
      ok: true,
      data: {
        requestedLimit: 5,
        batchSize: 5,
        attempted: 5,
        sent: 5,
        pending: 0,
        deadLettered: 0,
        entries: [],
      },
      request_id: 'r-relay',
    });
    const result = await notificationApi.platform.relayOutbox(5, '平台后台批量重投');
    expect(result.batchSize).toBe(5);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/platform/ops/outbox/relay');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ limit: 5, reason: '平台后台批量重投' });
    vi.unstubAllGlobals();
  });

  it('returns a result object on error for page-level retry', async () => {
    mockFetch(
      {
        error: {
          code: 'PLATFORM_FORBIDDEN',
          message: '无权限',
          request_id: 'r3',
          retryable: false,
        },
      },
      403,
    );
    const result = await notificationResult.platform();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBeInstanceOf(OpsApiError);
      expect(result.error.code).toBe('PLATFORM_FORBIDDEN');
      expect(result.error.status).toBe(403);
    }
    vi.unstubAllGlobals();
  });
});
