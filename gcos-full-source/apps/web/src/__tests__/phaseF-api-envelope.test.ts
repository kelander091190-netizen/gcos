import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiPost, apiRequest } from '@/lib/api-client';

function fakeResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

describe('apiRequest — 成功/失败信封归一化（Task #72 契约修复）', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('统一 OkResponse {ok:true,data,request_id} 原样透传', async () => {
    const payload = { ok: true, data: { orderNo: 'GC-1' }, request_id: 'r-1' };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(fakeResponse(200, payload)));
    const res = await apiPost('/buyer/checkout', {});
    expect(res).toEqual({ ok: true, data: { orderNo: 'GC-1' }, request_id: 'r-1' });
  });

  it('历史裸对象成功响应被包装为 {ok:true,data,request_id}，不再让调用方读到 undefined', async () => {
    const bare = { cartId: 'c-1', quoteId: 'q-1', requestId: 'r-bare' };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(fakeResponse(200, bare)));
    const res = await apiPost<typeof bare>('/buyer/carts/prepare', {});
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.cartId).toBe('c-1');
      expect(res.request_id).toBe('r-bare');
    }
  });

  it('服务端失败信封 {error:{code}}（无 ok:false）保留语义码而不是 HTTP_<status>', async () => {
    const envelope = {
      error: {
        code: 'CART_VERSION_CONFLICT',
        message: '购物车版本冲突',
        request_id: 'r-409',
        retryable: false,
      },
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(fakeResponse(409, envelope)));
    const res = await apiRequest('/buyer/checkout', { method: 'POST', body: '{}' });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('CART_VERSION_CONFLICT');
      expect(res.error.request_id).toBe('r-409');
      expect(res.error.retryable).toBe(false);
    }
  });

  it('带 ok:false 的失败信封同样保留语义码；4xx 永不重试', async () => {
    const envelope = {
      ok: false,
      error: {
        code: 'POLICY_NOT_ALLOWED',
        message: '该币种未获批准',
        request_id: 'r-422',
        retryable: true,
      },
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(fakeResponse(422, envelope)));
    const res = await apiRequest('/buyer/carts/prepare', { method: 'POST', body: '{}' });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('POLICY_NOT_ALLOWED');
      expect(res.error.retryable).toBe(false);
    }
  });
});
