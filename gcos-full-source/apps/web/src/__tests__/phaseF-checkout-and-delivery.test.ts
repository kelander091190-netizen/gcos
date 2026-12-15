import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  clearOrderAccessToken,
  readOrderAccessToken,
  writeOrderAccessToken,
} from '@/lib/buyer-order-credential';

const read = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');

describe('Phase F — Checkout 两步契约与订单凭据', () => {
  const form = read('components/buyer/CheckoutForm.tsx');
  const cred = read('lib/buyer-order-credential.ts');

  it('prepare 带买家 CSRF，checkout 只发五个 DTO 字段且凭据只走 header', () => {
    expect(form).toContain('buyerCsrfHeaders()');
    expect(form).toContain('API_PATHS.buyer.buyer_carts_prepare_post');
    expect(form).toContain('API_PATHS.buyer.buyer_checkout_post');
    for (const field of ['cartId', 'quoteId', 'cartVersion', 'termsVersion', 'regionCode']) {
      expect(form, `checkout body 缺少 ${field}`).toContain(`${field}: q.${field}`);
    }
    expect(form).toContain('authorization: `Bearer ${q.accessToken}`');
    expect(form).toContain("'idempotency-key': checkoutKey");
    // 旧错误契约字段不得再出现
    expect(form).not.toContain('buyerEmail: email,\n    });');
  });

  it('prepare 凭据不完整时停止下单；订单号缺失时不伪造跳转', () => {
    expect(form).toContain('CHECKOUT_QUOTE_INCOMPLETE');
    expect(form).toContain('CHECKOUT_ORDER_MISSING');
    expect(form).not.toContain("router.push('/orders')");
  });

  it('订单 accessToken 只写 sessionStorage（键含 orderNo），不打印/不入 URL', () => {
    expect(cred).toContain('window.sessionStorage.setItem');
    expect(cred).toContain('orderAccessTokenKey(orderNo)');
    expect(cred).not.toContain('console.');
    expect(cred).not.toContain('window.localStorage');
    expect(form).toContain('writeOrderAccessToken(orderNo, checkout.data?.accessToken)');
  });

  it('订单详情不再从 URL 或 localStorage 读取凭据', () => {
    const page = read('app/(buyer)/order/[orderNo]/page.tsx');
    expect(page).toContain('readOrderAccessToken(orderNo)');
    expect(page).not.toContain('URLSearchParams');
    expect(page).not.toContain('window.localStorage.getItem');
    expect(page).not.toContain('window.localStorage.setItem');
  });
});

describe('Phase F — 支付页权威金额与 MOCK_ONLY', () => {
  const panel = read('components/buyer/PayPanel.tsx');
  const page = read('app/(buyer)/pay/[orderNo]/page.tsx');

  it('支付页从 sessionStorage 取 token，POST query 用服务端金额与商品名', () => {
    expect(panel).toContain('readOrderAccessToken(orderNo)');
    expect(panel).toContain('API_PATHS.order.public_orders_orderNo_query_post');
    expect(panel).toContain('{ accessToken: token }');
    expect(panel).toContain('presentMoney(order.amount_minor, order.pricing_currency)');
    expect(panel).toContain('order?.product_name');
    expect(panel).toContain('orderNo: string');
  });

  it('金额状态不合法或查询失败时不显示数字，且保留 MOCK_ONLY 明示', () => {
    expect(panel).toContain('金额不可用');
    expect(panel).toContain('金额未展示');
    expect(panel).toContain('订单查询失败');
    expect(panel).toContain('MOCK_ONLY');
    expect(panel).not.toContain('299.00');
    expect(page).toContain('amount={null}');
    expect(page).toContain('productName={null}');
  });

  it('模拟支付成功后不清理凭据，保证同一上下文可继续打开订单详情', () => {
    const payFn = panel.slice(panel.indexOf('async function pay'), panel.indexOf('const order = query.status'));
    expect(payFn).not.toContain('clearOrderAccessToken');
    expect(panel).toContain('保留在本次浏览器会话中');
  });

  it('模拟支付请求把 sessionStorage 凭据放进 body {accessToken}，缺失时不发请求', () => {
    const payFn = panel.slice(panel.indexOf('async function pay'), panel.indexOf('const order = query.status'));
    expect(payFn).toContain('readOrderAccessToken(orderNo)');
    expect(payFn).toContain('{ accessToken: token }');
    // 旧缺陷：empty body 会被 ValidationPipe 以 400 VALIDATION_ERROR 拒绝且界面只显示错误。
    expect(payFn).not.toContain('{ orderNo }),\n      {}');
    expect(payFn).toContain('ORDER_INVALID_ACCESS');
    expect(payFn.indexOf('readOrderAccessToken(orderNo)')).toBeLessThan(payFn.indexOf('setState("paying")'));
  });

  it('下载成功后才清除该订单凭据', () => {
    const orderPage = read('app/(buyer)/order/[orderNo]/page.tsx');
    const downloadFn = orderPage.slice(orderPage.indexOf('async function download'));
    expect(downloadFn).toContain('clearOrderAccessToken(orderNo)');
  });
});

describe('Phase F — B11 数字商品库 / B12 服务订单', () => {
  const page = read('app/(buyer)/library/page.tsx');
  const nav = read('app/(buyer)/layout.tsx');

  it('数字商品库只用真实 /buyer/orders，不造下载链接或示例商品', () => {
    expect(page).toContain('API_PATHS.buyer.buyer_orders_get');
    expect(page).toContain('/order/${encodeURIComponent(o.order_no)}');
    expect(page).toContain('下载授权由订单详情服务端判定');
    expect(page).not.toContain('PRD-001');
    expect(page).not.toContain('download_url:');
  });

  it('服务订单明确 NOT_IMPLEMENTED，不建假页', () => {
    expect(page).toContain('NOT_IMPLEMENTED');
    expect(page).toContain('BLOCKED_MIGRATION_0043');
  });

  it('买家导航提供数字商品库入口且无 /s/koto 死链', () => {
    expect(nav).toContain('href="/library"');
    expect(nav).not.toContain('/s/koto');
  });
});

describe('Phase F — E-7 死配置与契约路径治理', () => {
  const consoleCfg = read('lib/console-pages.ts');
  const adminCfg = read('lib/admin-pages.ts');
  const settlement = read('app/dashboard/settlement/page.tsx');
  const reports = read('app/dashboard/reports/page.tsx');

  it('未消费的交易/财务配置不再保留硬编码金额', () => {
    // 只检查两个 UNUSED 配置自身；其它示例行由 realMode 的表格替换，不在此断言。
    const blockOf = (src: string, name: string) => {
      const start = src.indexOf(`export const ${name}`);
      const end = src.indexOf('\nexport const ', start + 1);
      return start < 0 ? '' : src.slice(start, end < 0 ? src.length : end);
    };
    const dead = blockOf(consoleCfg, 'merchantTransactionsPage') + blockOf(adminCfg, 'financePage');
    for (const value of ['28,410', '1,940', '6,220', '1,284,930', '64,246']) {
      expect(dead, `仍残留示例金额 ${value}`).not.toContain(value);
    }
    expect(dead).toContain('UNUSED_STATIC_EXAMPLE');
  });

  it('结算与报表端点改走 API_PATHS 契约键', () => {
    expect(settlement).toContain('API_PATHS.settlement.merchant_settlement_center_get');
    expect(settlement).toContain('API_PATHS.settlement.merchant_settlement_applications_get');
    expect(settlement).not.toContain("'/merchant/settlement/center'");
    expect(reports).toContain('API_PATHS.reporting.merchant_reports_overview_get');
    expect(reports).not.toContain('`/merchant/reports/overview?');
  });
});

describe('Phase F — amount_status 非 OK 不显示数字', () => {
  const store = read('app/(buyer)/s/[slug]/page.tsx');
  const detail = read('app/(buyer)/s/[slug]/products/[id]/page.tsx');
  const checkout = read('app/(buyer)/checkout/[slug]/[productId]/page.tsx');

  for (const [name, src] of [
    ['店铺页', store],
    ['商品详情页', detail],
    ['结算页', checkout],
  ] as const) {
    it(`${name} 按 amount_status 隐藏金额`, () => {
      expect(src).toContain('amountStatus');
      expect(src).toContain('金额不可用');
      expect(src).not.toMatch(/\/\s*100\b/);
    });
  }
});


describe('Phase F — 同一浏览器上下文：支付后保留、下载后清除', () => {
  it('sessionStorage 凭据可写入→读取→清理，且键包含 orderNo', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      sessionStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
      },
    });
    try {
      expect(writeOrderAccessToken('GC-TEST-1', 'token-abc')).toBe(true);
      expect([...store.keys()][0]).toContain('GC-TEST-1');
      expect(readOrderAccessToken('GC-TEST-1')).toBe('token-abc');
      // 模拟支付成功后不清理：再次读取仍可用（打开订单详情并下载）。
      expect(readOrderAccessToken('GC-TEST-1')).toBe('token-abc');
      // 下载成功后清理：再次读取为 null。
      clearOrderAccessToken('GC-TEST-1');
      expect(readOrderAccessToken('GC-TEST-1')).toBeNull();
      expect(writeOrderAccessToken('GC-TEST-1', '')).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
