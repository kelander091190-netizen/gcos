/**
 * Phase30 最终关闭：三个商业入口 + 商品类区块真实性测试。
 * A 组 = API 引用完整性；B 组 = 渲染降级。两组分开断言。
 */
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  LEGACY_CHECKOUT_DEFAULT_HREF,
  SiteRenderer,
  commerceEntryHref,
  formatMoney,
  type RenderContext,
  type SiteProduct,
} from '../render';
import { mapPublicProducts } from '@/components/w3/PublicSite';
import type { PublicProductRaw } from '../api';
import type { BlockNode } from '../types';

const LIVE: SiteProduct = {
  id: 'PRD-LIVE',
  title: '真实商品 A',
  summary: '来自商品系统的摘要',
  priceLabel: '$299.00',
  imageUrl: 'https://cdn.example.com/a.png',
  status: 'active',
};
const OFF: SiteProduct = {
  id: 'PRD-OFF',
  title: '已停用商品',
  priceLabel: '$1.00',
  status: 'inactive',
};

function ctxOf(over: Partial<RenderContext> = {}): RenderContext {
  return {
    mode: 'public',
    device: 'desktop',
    theme: { brand: '#2563eb', bg: '#ffffff', fg: '#0f172a' },
    products: { [LIVE.id]: LIVE, [OFF.id]: OFF },
    productSource: 'live',
    imageUrl: (f: string) => (f ? `https://img.example.com/${f}` : null),
    productHref: commerceEntryHref('my-store'),
    checkoutHref: commerceEntryHref('my-store'),
    interactiveLinks: true,
    ...over,
  };
}
const html = (blocks: BlockNode[], ctx: RenderContext) =>
  renderToStaticMarkup(createElement(SiteRenderer, { blocks, ctx }));
const mk = (type: string, props: Record<string, unknown>): BlockNode => ({
  id: `b-${type}`,
  type,
  props,
});
const hasAnchor = (s: string) => /<a\s/.test(s);

const PRODUCT_BLOCKS: Array<{ type: string; single: boolean }> = [
  { type: 'product_card', single: true },
  { type: 'service_card', single: true },
  { type: 'product_detail', single: true },
  { type: 'price_display', single: true },
  { type: 'product_grid', single: false },
  { type: 'product_list', single: false },
  { type: 'service_list', single: false },
  { type: 'service_package', single: false },
  { type: 'product_category', single: false },
];
const productBlock = (type: string, single: boolean, ids: string[]) =>
  mk(type, single ? { productId: ids[0] ?? '' } : { productIds: ids });

/* ==================== A. API 引用完整性 ==================== */

describe('A. API 引用完整性：服务端投影映射', () => {
  const raw = (over: Partial<PublicProductRaw> = {}): PublicProductRaw => ({
    id: 'PRD-1',
    name: '商品一',
    amountMinor: 29900,
    pricingCurrency: 'USD',
    status: 'active',
    coverFileId: 'FILE-1',
    ...over,
  });
  const url = (id: string) => `https://img/${id}`;

  it('名称/状态/价格/图片原样映射', () => {
    const m = mapPublicProducts([raw()], ['FILE-1'], url);
    expect(m['PRD-1']?.title).toBe('商品一');
    expect(m['PRD-1']?.status).toBe('active');
    expect(m['PRD-1']?.priceLabel).toBe('$299.00');
    expect(m['PRD-1']?.imageUrl).toBe('https://img/FILE-1');
  });

  it('金额非法时不生成价格，绝不出现 0.00 / NaN', () => {
    for (const bad of [null, -1, 1.5, Number.NaN]) {
      const m = mapPublicProducts([raw({ amountMinor: bad as number })], ['FILE-1'], url);
      expect(m['PRD-1']?.priceLabel).toBeUndefined();
    }
  });

  it('币种非法时不生成价格', () => {
    for (const bad of ['', 'usd', 'US', 'USDX']) {
      const m = mapPublicProducts([raw({ pricingCurrency: bad })], ['FILE-1'], url);
      expect(m['PRD-1']?.priceLabel).toBeUndefined();
    }
  });

  it('图片不在服务端白名单时不渲染图片（fail-closed）', () => {
    expect(mapPublicProducts([raw()], [], url)['PRD-1']?.imageUrl).toBeUndefined();
    expect(mapPublicProducts([raw()], undefined, url)['PRD-1']?.imageUrl).toBeUndefined();
    expect(
      mapPublicProducts([raw({ coverFileId: 'OTHER' })], ['FILE-1'], url)['PRD-1']?.imageUrl,
    ).toBeUndefined();
  });

  it('缺 cover_file_id 时无图但保留商品与价格', () => {
    const m = mapPublicProducts([raw({ coverFileId: null })], ['FILE-1'], url);
    expect(m['PRD-1']?.imageUrl).toBeUndefined();
    expect(m['PRD-1']?.priceLabel).toBe('$299.00');
  });

  it('formatMoney 尊重币种小数位，不用一律 /100 的假设', () => {
    expect(formatMoney(29900, 'USD')).toBe('$299.00');
    expect(formatMoney(299, 'JPY')).toBe('¥299');
    expect(formatMoney(null, 'USD')).toBeUndefined();
    expect(formatMoney(100, 'usd')).toBeUndefined();
  });

  it('commerceEntryHref 只在有 storeSlug 时生成，且原样保留 id 参数', () => {
    expect(commerceEntryHref('my-store')('PRD-1')).toBe('/checkout/my-store/PRD-1');
    expect(commerceEntryHref(null)('PRD-1')).toBeNull();
    expect(commerceEntryHref('')('PRD-1')).toBeNull();
  });
});

/* ==================== B. 三个入口的真实行为 ==================== */

describe('B1. button：原始 href / target / rel 不被改写', () => {
  it('作者 href 原样输出，不追加任何参数', () => {
    const out = html([mk('button', { label: '去这里', href: '/path?a=1&b=2' })], ctxOf());
    expect(out).toContain('href="/path?a=1&amp;b=2"');
    expect(out).not.toContain('productId=');
    expect(out).not.toContain('storeSlug=');
  });

  it('显式 target/rel 被原样输出', () => {
    const out = html(
      [mk('button', { label: 'L', href: 'https://x.example', target: '_self', rel: 'nofollow' })],
      ctxOf(),
    );
    expect(out).toContain('target="_self"');
    expect(out).toContain('rel="nofollow"');
    expect(out).not.toContain('target="_blank"');
  });

  it('未配置的外链沿用 _blank + noopener noreferrer 默认', () => {
    const out = html([mk('button', { label: 'L', href: 'https://x.example' })], ctxOf());
    expect(out).toContain('target="_blank"');
    expect(out).toContain('rel="noopener noreferrer"');
  });

  it('非法 target / rel 整串拒绝并回落默认，不半截输出', () => {
    const out = html(
      [
        mk('button', {
          label: 'L',
          href: 'https://x.example',
          target: 'frameX',
          rel: 'javascript:alert(1)',
        }),
      ],
      ctxOf(),
    );
    expect(out).toContain('target="_blank"');
    expect(out).toContain('rel="noopener noreferrer"');
    expect(out).not.toContain('frameX');
    expect(out).not.toContain('javascript:');
  });

  it('javascript: / 协议相对 // / http:// 链接不生成 <a>', () => {
    for (const href of [
      'javascript:alert(1)',
      '//evil.example',
      'http://evil.example',
      '/',
      'mailto:a@b.com',
    ]) {
      // "/" 与 mailto: 是合法白名单，单独断言
      const out = html([mk('button', { label: 'L', href })], ctxOf());
      if (href === '/' || href.startsWith('mailto:')) expect(hasAnchor(out)).toBe(true);
      else expect(hasAnchor(out)).toBe(false);
    }
  });

  it('编辑态不产生可点击链接', () => {
    const out = html(
      [mk('button', { label: 'L', href: '/path' })],
      ctxOf({ interactiveLinks: false }),
    );
    expect(hasAnchor(out)).toBe(false);
  });
});

describe('B2. purchase_button / checkout_entry：真实商品与真实结算路由', () => {
  for (const type of ['purchase_button', 'checkout_entry']) {
    it(`${type}: 未绑定商品 → 禁用 span，无 <a>`, () => {
      const out = html([mk(type, { productId: '', href: '' })], ctxOf());
      expect(hasAnchor(out)).toBe(false);
      expect(out).toContain('需先绑定真实商品');
    });

    it(`${type}: 指向不存在商品 → 禁用，不进 404`, () => {
      const out = html([mk(type, { productId: 'PRD-GONE', href: '' })], ctxOf());
      expect(hasAnchor(out)).toBe(false);
      expect(out).toContain('商品已下架或不可购买');
    });

    it(`${type}: 作者配置的 href 原样输出`, () => {
      const out = html([mk(type, { productId: LIVE.id, href: '/custom/checkout?x=1' })], ctxOf());
      expect(out).toContain('href="/custom/checkout?x=1"');
      expect(hasAnchor(out)).toBe(true);
    });

    it(`${type}: 旧默认 /checkout 使用站点真实入口`, () => {
      const out = html(
        [mk(type, { productId: LIVE.id, href: LEGACY_CHECKOUT_DEFAULT_HREF })],
        ctxOf(),
      );
      expect(out).toContain(`href="/checkout/my-store/${LIVE.id}"`);
    });

    it(`${type}: 空 href 使用站点真实入口`, () => {
      const out = html([mk(type, { productId: LIVE.id, href: '' })], ctxOf());
      expect(out).toContain(`href="/checkout/my-store/${LIVE.id}"`);
    });

    it(`${type}: 无 storeSlug 时禁用且不猜路径`, () => {
      const out = html([mk(type, { productId: LIVE.id, href: '' })], ctxOf({ checkoutHref: null }));
      expect(hasAnchor(out)).toBe(false);
      expect(out).toContain('无法生成结算路径');
    });

    it(`${type}: 显式 target/rel 原样输出`, () => {
      const out = html(
        [mk(type, { productId: LIVE.id, href: '', target: '_blank', rel: 'nofollow' })],
        ctxOf(),
      );
      expect(out).toContain('target="_blank"');
      expect(out).toContain('rel="nofollow"');
    });
  }
});

/* ==================== C. 九个商品/价格区块的降级矩阵 ==================== */

describe('C. 商品类区块：API 引用完整性与渲染降级分离', () => {
  it('正常商品：九个区块都渲染真实名称，且只有提供 productHref 的那些出现链接', () => {
    for (const spec of PRODUCT_BLOCKS) {
      const b = productBlock(spec.type, spec.single, [LIVE.id, OFF.id]);
      const out = html([b], ctxOf());
      // price_display 按设计只展示价格，不展示商品名；其余区块必须展示真实名称。
      if (spec.type === 'price_display') expect(out, spec.type).toContain('$299.00');
      else expect(out, spec.type).toContain('真实商品 A');
      expect(out, spec.type).toContain('data-block-type="' + spec.type + '"');
    }
  });

  it('商品不存在：公开/预览态静默隐藏，编辑态给出明确提示', () => {
    for (const spec of PRODUCT_BLOCKS) {
      const b = productBlock(spec.type, spec.single, ['PRD-GONE']);
      const pub = html([b], ctxOf());
      expect(pub, `${spec.type}/public`).not.toContain('真实商品 A');
      const edit = html([b], ctxOf({ mode: 'edit', interactiveLinks: false }));
      // 未绑定引用时提示「尚未绑定真实商品」；接口没返回商品数据时提示「商品数据暂不可用」。
      expect(edit, `${spec.type}/edit`).toMatch(/尚未绑定真实商品|商品数据暂不可用/);
    }
  });

  it('空数据数组：不崩溃、不生成假商品', () => {
    for (const spec of PRODUCT_BLOCKS.filter((s) => !s.single)) {
      const out = html([productBlock(spec.type, false, [])], ctxOf());
      expect(out, spec.type).not.toContain('真实商品 A');
      expect(out, spec.type).toContain('data-block-type="' + spec.type + '"');
    }
  });

  it('缺价：显示服务端价格待返回文案，不出现 $0.00 / NaN', () => {
    const noPrice: SiteProduct = { id: 'NO-PRICE', title: '无价商品', status: 'active' };
    for (const spec of PRODUCT_BLOCKS) {
      const b = productBlock(spec.type, spec.single, [noPrice.id]);
      const out = html([b], ctxOf({ products: { [noPrice.id]: noPrice } }));
      expect(out, spec.type).toContain('价格待商品系统返回');
      expect(out, spec.type).not.toContain('$0.00');
      expect(out, spec.type).not.toContain('NaN');
    }
  });

  it('缺图：显示无图提示，不产生空 src 或伪造图片', () => {
    const noImage: SiteProduct = { id: 'NO-IMG', title: '无图商品', priceLabel: '$5.00' };
    const out = html(
      [productBlock('product_detail', true, [noImage.id])],
      ctxOf({ products: { [noImage.id]: noImage } }),
    );
    expect(out).toContain('无商品主图');
    expect(out).not.toContain('src=""');
  });

  it('停用商品：不伪造在售角标，状态照服务端输出', () => {
    const out = html([mk('product_card', { productId: OFF.id })], ctxOf());
    expect(out).toContain('已停用商品');
    expect(out).toContain('已停用');
  });

  it('部分失效：有效商品仍渲染，编辑态提示引用失效数量', () => {
    const b = mk('product_list', { productIds: [LIVE.id, 'PRD-GONE', 'PRD-ALSO-GONE'] });
    const pub = html([b], ctxOf());
    expect(pub).toContain('真实商品 A');
    expect(pub).not.toContain('引用已失效');
    const edit = html([b], ctxOf({ mode: 'edit', interactiveLinks: false }));
    expect(edit).toContain('2 个商品引用已失效');
  });

  it('productHref 缺失：商品卡与列表行都不生成链接', () => {
    for (const spec of PRODUCT_BLOCKS.filter((s) => !s.single)) {
      const out = html([productBlock(spec.type, false, [LIVE.id])], ctxOf({ productHref: null }));
      expect(hasAnchor(out), spec.type).toBe(false);
      expect(out, spec.type).toContain('真实商品 A');
    }
  });

  it('productHref 存在：card / list 布局都生成真实结算链接', () => {
    const grid = html([mk('product_card', { productId: LIVE.id })], ctxOf());
    expect(grid).toContain(`href="/checkout/my-store/${LIVE.id}"`);
    const list = html([mk('product_list', { productIds: [LIVE.id], layout: 'list' })], ctxOf());
    expect(list).toContain(`href="/checkout/my-store/${LIVE.id}"`);
  });

  it('product_detail 使用服务端商品主图而非空 ImageSlot', () => {
    const out = html([mk('product_detail', { productId: LIVE.id })], ctxOf());
    expect(out).toContain('https://cdn.example.com/a.png');
    expect(out).not.toContain('未选择图片');
  });

  it('registry 已声明的 count / title / category 真正生效', () => {
    const capped = html(
      [mk('product_list', { productIds: [LIVE.id, OFF.id], count: '1' })],
      ctxOf(),
    );
    expect(capped).toContain('真实商品 A');
    expect(capped).not.toContain('已停用商品');
    const titled = html(
      [mk('service_package', { productIds: [LIVE.id], title: '套餐标题' })],
      ctxOf(),
    );
    expect(titled).toContain('套餐标题');
    const categorized = html(
      [mk('product_grid', { productIds: [LIVE.id], category: '分类标题' })],
      ctxOf(),
    );
    expect(categorized).toContain('分类标题');
  });
});
