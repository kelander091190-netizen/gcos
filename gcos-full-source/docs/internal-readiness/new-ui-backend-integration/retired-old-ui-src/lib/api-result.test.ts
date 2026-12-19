import { describe, it, expect, vi, afterEach } from 'vitest';
import { requestApi, isApiOk } from './api-result';

afterEach(() => vi.unstubAllGlobals());

describe('requestApi unified error classification', () => {
  it('preserves a successful envelope', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, data: { n: 1 }, request_id: 'r1' }),
      }),
    );
    const r = await requestApi<{ n: number }>('/x');
    expect(isApiOk(r)).toBe(true);
    if (isApiOk(r)) expect(r.data).toEqual({ n: 1 });
  });

  it('classifies a network failure as retryable NETWORK_ERROR', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    const r = await requestApi('/x');
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('NETWORK_ERROR');
      expect(r.error.retryable).toBe(true);
    }
  });

  it('classifies a non-JSON response as MALFORMED_RESPONSE', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError('bad json');
        },
      }),
    );
    const r = await requestApi('/x');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('MALFORMED_RESPONSE');
  });

  it('preserves a server error envelope code and message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
        json: async () => ({
          ok: false,
          error: {
            code: 'PERMISSION_DENIED',
            message: '无权限',
            request_id: 'r2',
            retryable: false,
          },
        }),
      }),
    );
    const r = await requestApi('/x');
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('PERMISSION_DENIED');
      expect(r.error.message).toBe('无权限');
      expect(r.error.retryable).toBe(false);
    }
  });

  it('maps a 503 without envelope to a retryable HTTP error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        json: async () => ({ message: 'down' }),
      }),
    );
    const r = await requestApi('/x');
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('HTTP_503');
      expect(r.error.retryable).toBe(true);
    }
  });
});
