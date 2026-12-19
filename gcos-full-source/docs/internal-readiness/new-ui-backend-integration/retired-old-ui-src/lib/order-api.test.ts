import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  listPublicProducts,
  listMerchantOrders,
  listMerchantOrdersPage,
  getMerchantOrder,
} from './order-api';

/** MERCHANT-ORDER-CENTER-001: frontend API helper contract.
 *  Verifies filter/pagination query composition and — critically — that the
 *  client NEVER sends tenant_id (authorization stays server-side in SessionGuard). */
function stubFetch() {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ ok: true, data: {}, request_id: 'test' }),
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe('商户订单中心 API helper', () => {
  it('公开商品列表把 q/category 写入查询串且不携带租户参数', async () => {
    const f = stubFetch();
    await listPublicProducts('demo-store', { q: ' 设计 课程 ', category: ' digital ' });
    const url = String(f.mock.calls[0][0]);
    expect(url.startsWith('/api/v1/public/stores/demo-store/products?')).toBe(true);
    const q = new URLSearchParams(url.split('?')[1]);
    expect(q.get('q')).toBe('设计 课程');
    expect(q.get('category')).toBe('digital');
    expect(q.has('tenant_id')).toBe(false);
    expect(q.has('tenantId')).toBe(false);
  });

  it('公开商品列表无筛选时不带问号', async () => {
    const f = stubFetch();
    await listPublicProducts('demo-store');
    expect(String(f.mock.calls[0][0])).toBe('/api/v1/public/stores/demo-store/products');
  });

  it('分页列表把全部筛选与 page/pageSize 写入查询串', async () => {
    const f = stubFetch();
    await listMerchantOrdersPage({
      orderNo: 'GC-20261123-C67F1F84',
      status: 'paid',
      paymentStatus: 'paid',
      from: '2026-11-01T00:00:00.000Z',
      to: '2026-11-30T23:59:59.999999Z',
      page: 3,
      pageSize: 20,
    });
    const url = String(f.mock.calls[0][0]);
    expect(url.startsWith('/api/v1/orders/page?')).toBe(true);
    const q = new URLSearchParams(url.split('?')[1]);
    expect(q.get('orderNo')).toBe('GC-20261123-C67F1F84');
    expect(q.get('status')).toBe('paid');
    expect(q.get('paymentStatus')).toBe('paid');
    expect(q.get('from')).toBe('2026-11-01T00:00:00.000Z');
    expect(q.get('to')).toBe('2026-11-30T23:59:59.999999Z');
    expect(q.get('page')).toBe('3');
    expect(q.get('pageSize')).toBe('20');
    expect(q.has('tenant_id')).toBe(false);
    expect(q.has('tenantId')).toBe(false);
  });

  it('空筛选项不写入查询串；无参数时不带问号', async () => {
    const f = stubFetch();
    await listMerchantOrdersPage({ page: 1, pageSize: 20 });
    const url = String(f.mock.calls[0][0]);
    expect(url).toBe('/api/v1/orders/page?page=1&pageSize=20');

    const f2 = stubFetch();
    await listMerchantOrders();
    expect(String(f2.mock.calls[0][0])).toBe('/api/v1/orders');
  });

  it('CSV 导出用的非分页列表也支持支付状态筛选且不含 tenant_id', async () => {
    const f = stubFetch();
    await listMerchantOrders({ paymentStatus: 'payment_failed' });
    const url = String(f.mock.calls[0][0]);
    const q = new URLSearchParams(url.split('?')[1]);
    expect(q.get('paymentStatus')).toBe('payment_failed');
    expect(q.has('tenant_id')).toBe(false);
  });

  it('详情请求对订单号做 URL 编码，且不携带任何租户参数', async () => {
    const f = stubFetch();
    await getMerchantOrder('GC-20261123-C67F1F84');
    expect(String(f.mock.calls[0][0])).toBe('/api/v1/orders/GC-20261123-C67F1F84');
  });
});
