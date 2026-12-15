import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  presentMoney,
  currencyExponent,
  minorToDecimalString,
  decimalStringToMinor,
} from '@gcos/shared';

/** 与其它前端测试一致：以 apps/web/src 为根读取源文件。 */
const read = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');

/** 固定除以 100 的金额换算（任意空格形态），出现即视为违反统一货币合同。 */
const FIXED_DIV_100 = /\/\s*100\b/;

describe('Phase E — 统一货币合同：前端金额页不得再出现固定除以 100', () => {
  const moneyPages: [string, string][] = [
    ['买家订单列表', 'app/(buyer)/orders/page.tsx'],
    ['买家订单详情', 'app/(buyer)/order/[orderNo]/page.tsx'],
    ['买家购物车', 'app/(buyer)/cart/[cartId]/page.tsx'],
    ['买家退款列表', 'app/(buyer)/refunds/page.tsx'],
    ['买家公开店铺页', 'app/(buyer)/s/[slug]/page.tsx'],
    ['买家公开商品详情页', 'app/(buyer)/s/[slug]/products/[id]/page.tsx'],
    ['买家支付页', 'app/(buyer)/pay/[orderNo]/page.tsx'],
    ['商户订单列表', 'app/dashboard/orders/page.tsx'],
    ['商户工作台', 'app/dashboard/page.tsx'],
    ['商户商品列表', 'app/dashboard/products/page.tsx'],
    ['商户商品编辑页', 'app/dashboard/products/[id]/edit/page.tsx'],
    ['商户新建商品页', 'app/dashboard/products/new/page.tsx'],
    ['商户商品表单', 'components/domain/ProductForm.tsx'],
    ['买家支付面板', 'components/buyer/PayPanel.tsx'],
    ['金额展示工具', 'lib/utils.ts'],
    ['W3 渲染器金额函数', 'lib/w3/render.tsx'],
    ['公开商品 API 适配层', 'lib/w3/api.ts'],
  ];

  it.each(moneyPages)('%s 不含固定 "/ 100" 金额换算', (_label, path) => {
    expect(read(path)).not.toMatch(FIXED_DIV_100);
  });
});

describe('Phase E — 买家店铺页/详情页：清理未验证商业信任信息与假数据', () => {
  const store = read('app/(buyer)/s/[slug]/page.tsx');
  const detail = read('app/(buyer)/s/[slug]/products/[id]/page.tsx');

  it('公开店铺页不再出现虚构域名与未验证承诺', () => {
    for (const banned of ['gcos.shop', '持牌', '24 小时', '24小时', 'Studio Koto', '演示商品', '即时交付', '安全支付', '售后支持', '100%']) {
      expect(store, `s/[slug] 仍包含「${banned}」`).not.toContain(banned);
    }
  });

  it('公开店铺页只使用真实 API 与统一货币合同', () => {
    expect(store).toContain('getPublicStoreProducts');
    expect(store).toContain("from \"@gcos/shared\"");
    expect(store).toContain('presentMoney');
    expect(store).toContain('displayAmount');
    expect(store).not.toContain('CATALOG');
  });

  it('商品详情页是真实数据页：调用 getPublicProduct，删除 ITEMS mock 与虚构承诺', () => {
    expect(detail).toContain('getPublicProduct');
    expect(detail).toContain('force-dynamic');
    expect(detail).toContain('presentMoney');
    expect(detail).not.toContain('ITEMS');
    for (const banned of ['gcos.shop', '持牌', '24 小时', '24小时', 'Studio Koto', '演示商品', '立即购买', '退款政策', '商用授权', '交付后立即']) {
      expect(detail, `products/[id] 仍包含「${banned}」`).not.toContain(banned);
    }
  });

  it('商品详情页失败时展示 code 与 request_id，且保留结算入口', () => {
    expect(detail).toContain('res.error.code');
    expect(detail).toContain('res.error.request_id');
    expect(detail).toContain('/checkout/${slug}/${p.id}');
  });

  it('买家外壳与结算表单不再作未验证的持牌/24 小时承诺', () => {
    const layout = read('app/(buyer)/layout.tsx');
    const checkout = read('components/buyer/CheckoutForm.tsx');
    const contact = read('components/marketing/ContactForm.tsx');
    expect(layout).not.toContain('Studio Koto');
    expect(layout).not.toContain('演示店铺');
    expect(checkout).not.toContain('持牌');
    expect(checkout).not.toContain('不接触你的卡信息');
    expect(contact).not.toContain('工作日 24 小时内回复');
  });
});

describe('Phase E — 支付页不再硬编码示例金额与示例商品名', () => {
  const page = read('app/(buyer)/pay/[orderNo]/page.tsx');
  const panel = read('components/buyer/PayPanel.tsx');

  it('支付页不传伪造的 amount / productName', () => {
    expect(page).not.toContain('299.00');
    expect(page).not.toContain('品牌视觉设计套件');
    expect(page).toContain('amount={null}');
    expect(page).toContain('productName={null}');
  });

  it('PayPanel 允许金额/商品名为空，并说明需凭订单访问凭据查询权威金额', () => {
    expect(panel).toContain('amount?: string | null');
    expect(panel).toContain('productName?: string | null');
    expect(panel).toContain('金额未展示');
    expect(panel).toContain('accessToken');
    expect(panel).not.toContain('${amount}');
  });
});

describe('Phase E — 商品编辑页与商品表单对齐后端 DTO', () => {
  const edit = read('app/dashboard/products/[id]/edit/page.tsx');
  const form = read('components/domain/ProductForm.tsx');
  const newPage = read('app/dashboard/products/new/page.tsx');

  it('编辑页用 minorToDecimalString 生成初始价格，不再手写 amount_minor 换算', () => {
    expect(edit).toContain('minorToDecimalString');
    expect(edit).toContain('@gcos/shared');
    expect(edit).not.toMatch(/amount_minor\s*\/\s*100/);
    expect(edit).not.toContain('toFixed(2)');
    expect(edit).toContain('currency_exponent');
    expect(edit).toContain('display_amount');
    expect(edit).toContain('amount_status');
  });

  it('编辑页区分 404 / 权限 / 服务错误，并支持保存后重新拉取权威数据', () => {
    expect(edit).toContain('PermissionDeniedState');
    expect(edit).toContain('notfound');
    expect(edit).toContain('permission');
    expect(edit).toContain('onSaved={detail.reload}');
  });

  it('ProductForm 以整数最小单位 amountMinor + pricingCurrency 提交，不再提交 priceAmount', () => {
    expect(form).toContain('decimalStringToMinor');
    expect(form).toContain('amountMinor');
    expect(form).toContain('pricingCurrency');
    expect(form).not.toContain('priceAmount');
    expect(form).not.toContain('priceAmount:');
  });

  it('ProductForm 编辑只发 UpdateProductDto 字段，新建只发 CreateProductDto 字段', () => {
    // 编辑分支：name / description / amountMinor / pricingCurrency
    expect(form).toContain('name: v.name.trim(),');
    expect(form).toContain('description: v.summary.trim(),');
    // 新建分支额外包含 storeId / type / status
    expect(form).toContain('storeId: storeId as string');
    expect(form).toContain('type: "digital" as const');
    expect(form).toContain('status: "draft" as const');
    // 提交体不得再出现旧的契约外字段
    expect(form).not.toContain('summary: v.summary.trim(),');
    expect(form).not.toMatch(/currency:\s*v\.currency/);
  });

  it('ProductForm 对委托服务类型禁用提交并给出明确原因，错误展示 code + request_id', () => {
    expect(form).toContain('服务端当前未开放委托服务类型');
    expect(form).toContain('disabled={!valid || state === "saving"}');
    expect(form).toContain('setErr({ code: res.error.code');
    expect(form).toContain('requestId: res.error.request_id');
  });

  it('新建商品页从 GET /store/ 读取真实 storeId，缺店铺时阻断而非伪造', () => {
    expect(newPage).toContain('useApiDetail');
    expect(newPage).toContain('API_PATHS.store.store_get');
    expect(newPage).toContain('storeId={storeId}');
    expect(newPage).not.toContain('T-1042');
  });
});

describe('Phase E — 公开商品适配层解析权威金额字段', () => {
  const api = read('lib/w3/api.ts');

  it('PublicProductDetail 声明 displayAmount / currencyExponent / amountStatus', () => {
    expect(api).toContain('displayAmount: string | null');
    expect(api).toContain('currencyExponent: number | null');
    expect(api).toContain('amountStatus: string | null');
  });

  it('解析服务端 snake_case 字段 display_amount / currency_exponent / amount_status', () => {
    expect(api).toContain('record.display_amount');
    expect(api).toContain('record.currency_exponent');
    expect(api).toContain('record.amount_status');
  });
});

describe('Phase E — 前端金额展示统一委托 @gcos/shared', () => {
  it('lib/utils.ts formatMoney 使用 presentMoney，不再手写 Intl 金额换算', () => {
    const utils = read('lib/utils.ts');
    expect(utils).toContain("from \"@gcos/shared\"");
    expect(utils).toContain('presentMoney');
    expect(utils).toContain('金额未提供');
    expect(utils).not.toContain('Intl.NumberFormat');
    expect(utils).not.toMatch(FIXED_DIV_100);
  });

  it('lib/w3/render.tsx formatMoney 保留导出并委托 presentMoney', () => {
    const render = read('lib/w3/render.tsx');
    expect(render).toContain('export function formatMoney');
    expect(render).toContain('presentMoney');
    expect(render).not.toContain('amountMinor / 10 ** digits');
  });
});

describe('Phase E — @gcos/shared presentMoney 直接断言（USD/EUR/JPY/KWD/非法/缺失/负数/超安全整数）', () => {
  it('按币种小数位生成精确展示金额', () => {
    expect(presentMoney(29900, 'USD').displayAmount).toBe('$299.00');
    expect(presentMoney(29900, 'EUR').displayAmount).toBe('\u20ac299.00');
    expect(presentMoney(299, 'JPY').displayAmount).toBe('\u00a5299');
    expect(presentMoney(1234, 'KWD').displayAmount).toBe('KWD\u00a01.234');
    expect(currencyExponent('USD')).toBe(2);
    expect(currencyExponent('JPY')).toBe(0);
    expect(currencyExponent('KWD')).toBe(3);
  });

  it('非法/缺失币种 fail-closed，不回落默认币种', () => {
    const lower = presentMoney(29900, 'usd');
    expect(lower.valid).toBe(false);
    expect(lower.displayAmount).toBeNull();
    expect(lower.issue).toBe('CURRENCY_INVALID');

    const missingCurrency = presentMoney(29900, null);
    expect(missingCurrency.valid).toBe(false);
    expect(missingCurrency.displayAmount).toBeNull();
    expect(missingCurrency.issue).toBe('CURRENCY_MISSING');

    const unsupported = presentMoney(29900, 'ABC');
    expect(unsupported.valid).toBe(false);
    expect(unsupported.displayAmount).toBeNull();
    expect(unsupported.issue).toBe('CURRENCY_UNSUPPORTED');
  });

  it('缺失/负数/非整数/超安全整数金额 fail-closed，绝不伪造成 0', () => {
    const missing = presentMoney(undefined, 'USD');
    expect(missing.valid).toBe(false);
    expect(missing.displayAmount).toBeNull();
    expect(missing.issue).toBe('AMOUNT_MISSING');

    const negative = presentMoney(-1, 'USD');
    expect(negative.valid).toBe(false);
    expect(negative.displayAmount).toBeNull();
    expect(negative.issue).toBe('AMOUNT_NEGATIVE');

    const fraction = presentMoney(12.5, 'USD');
    expect(fraction.valid).toBe(false);
    expect(fraction.displayAmount).toBeNull();
    expect(fraction.issue).toBe('AMOUNT_NOT_INTEGER');

    const unsafe = presentMoney(Number.MAX_SAFE_INTEGER + 2, 'USD');
    expect(unsafe.valid).toBe(false);
    expect(unsafe.displayAmount).toBeNull();
    expect(unsafe.issue).toBe('AMOUNT_UNSAFE');
  });

  it('编辑页初值换算：minorToDecimalString 按币种小数位输出，非法时返回 null（→ price 留空）', () => {
    expect(minorToDecimalString(29900, 'USD')).toBe('299.00');
    expect(minorToDecimalString(299, 'JPY')).toBe('299');
    expect(minorToDecimalString(1234, 'KWD')).toBe('1.234');
    expect(minorToDecimalString(null, 'USD')).toBeNull();
    expect(minorToDecimalString(29900, 'usd')).toBeNull();
  });

  it('表单提交换算：decimalStringToMinor 按币种小数位解析，非法时给出可读原因', () => {
    expect(decimalStringToMinor('299.00', 'USD')).toMatchObject({ ok: true, amountMinor: 29900 });
    expect(decimalStringToMinor('299', 'JPY')).toMatchObject({ ok: true, amountMinor: 299 });
    expect(decimalStringToMinor('1.234', 'KWD')).toMatchObject({ ok: true, amountMinor: 1234 });
    expect(decimalStringToMinor('', 'USD')).toMatchObject({ ok: false, reason: 'EMPTY' });
    expect(decimalStringToMinor('abc', 'USD')).toMatchObject({ ok: false, reason: 'INVALID_FORMAT' });
    expect(decimalStringToMinor('1.5', 'JPY')).toMatchObject({ ok: false, reason: 'TOO_MANY_DECIMALS' });
    expect(decimalStringToMinor('299.00', 'USD')).not.toMatchObject({ ok: true, currency: 'usd' });
    expect(decimalStringToMinor('299.00', 'ABC')).toMatchObject({ ok: false, reason: 'INVALID_CURRENCY' });
  });
});
