import { describe, it, expect } from 'vitest';
import {
  BLOCK_TYPES,
  BLOCK_SCHEMAS,
  BLOCK_SCHEMA_VERSION,
  LEGACY_BLOCK_TYPES,
  MAX_DEPTH,
  validateBlocks,
  validateThemeTokens,
} from './block-registry';

/** A valid 26-char Crockford ULID for reference-id tests. */
const ULID_A = '01J00000000000000000000000';
const ULID_B = '01J00000000000000000000001';

function block(
  type: string,
  props: Record<string, unknown> = {},
  extra: Record<string, unknown> = {},
) {
  return { type, v: 1, props, ...extra };
}

describe('Block Registry — registered types (W0 base + W3 catalogue)', () => {
  it('keeps all 16 W0 types and registers the W3 product catalogue', () => {
    for (const t of LEGACY_BLOCK_TYPES) expect(BLOCK_TYPES).toContain(t);
    const required = [
      'section',
      'grid',
      'columns',
      'spacer',
      'heading',
      'rich_text',
      'image_gallery',
      'video',
      'icon',
      'badge',
      'quote',
      'accordion',
      'navbar',
      'breadcrumb',
      'tabs',
      'menu',
      'product_card',
      'product_grid',
      'product_detail',
      'product_category',
      'service_card',
      'service_package',
      'price_display',
      'purchase_button',
      'checkout_entry',
      'order_information',
      'portfolio_grid',
      'project_showcase',
      'artwork_gallery',
      'creator_profile',
      'commission_information',
      'service_introduction',
      'testimonials',
      'hero',
      'feature_grid',
      'call_to_action',
      'pricing_table',
      'faq',
      'statistics',
      'logo_wall',
      'announcement_banner',
      'header',
      'footer',
      'text',
      'image',
      'button',
      'divider',
      'container',
      'social_links',
      'contact',
    ];
    for (const t of required) expect(BLOCK_TYPES, t).toContain(t);
    expect(new Set(BLOCK_TYPES).size).toBe(BLOCK_TYPES.length);
    expect(BLOCK_SCHEMA_VERSION).toBeGreaterThanOrEqual(3);
  });

  it('exposes type/category/version/defaults/fields/dataBindings/responsive metadata', () => {
    for (const s of BLOCK_SCHEMAS) {
      expect(s.type).toBeTruthy();
      expect(['布局', '内容', '导航', '商业', '创作者', '营销']).toContain(s.category);
      expect(s.version).toBeGreaterThanOrEqual(1);
      expect(Array.isArray(s.fields)).toBe(true);
      expect(Array.isArray(s.dataBindings)).toBe(true);
      expect(typeof s.responsive).toBe('boolean');
      for (const key of Object.keys(s.defaults)) {
        expect(['price', 'amount', 'amount_minor', 'pricing_currency']).not.toContain(key);
      }
    }
  });

  it('accepts a valid block tree of many registered types', () => {
    const result = validateBlocks([
      block('header', { text: '品牌' }),
      block('hero', { title: '你好', imageFileId: ULID_A }),
      block('text', { text: '纯文本内容' }),
      block('divider'),
      block('faq', { items: [{ q: '问题', a: '回答' }] }),
      block('section', { title: '区块' }, { children: [block('heading', { title: '标题' })] }),
    ]);
    expect(result.blocks).toHaveLength(6);
    expect(result.fileRefs.some((f) => f.fileId === ULID_A)).toBe(true);
  });
});

describe('Block Registry — rejection of unregistered / malicious input', () => {
  it('rejects an unregistered block type', () => {
    expect(() => validateBlocks([block('evil_script_block')])).toThrow();
  });

  it('rejects arbitrary HTML / javascript in text fields', () => {
    expect(() => validateBlocks([block('text', { text: '<script>alert(1)</script>' })])).toThrow();
    expect(() => validateBlocks([block('text', { text: 'x" onerror="alert(1)' })])).toThrow();
    expect(() => validateBlocks([block('text', { text: 'javascript:void(0)' })])).toThrow();
  });

  it('rejects dangerous URL protocols', () => {
    expect(() => validateBlocks([block('button', { href: 'javascript:alert(1)' })])).toThrow();
    expect(() => validateBlocks([block('button', { href: 'data:text/html;base64,x' })])).toThrow();
    expect(() => validateBlocks([block('button', { href: 'http://evil.com' })])).toThrow();
  });

  it('accepts https and site-relative URLs', () => {
    expect(() =>
      validateBlocks([
        block('button', { href: 'https://example.com/p' }),
        block('button', { href: '/checkout/x/y' }),
      ]),
    ).not.toThrow();
  });

  it('rejects over-long text and excessive block count', () => {
    expect(() => validateBlocks([block('text', { text: 'a'.repeat(4001) })])).toThrow();
    expect(() => validateBlocks(Array.from({ length: 101 }, () => block('divider')))).toThrow();
  });

  it('rejects nesting deeper than MAX_DEPTH and accepts the boundary', () => {
    const deep = (level: number): Record<string, unknown> =>
      level === 0
        ? block('text', { text: 'x' })
        : block('container', {}, { children: [deep(level - 1)] });
    expect(MAX_DEPTH).toBe(4);
    // depth 1 (root container) + 5 nested > MAX_DEPTH 4
    expect(() => validateBlocks([deep(5)])).toThrow();
    expect(() => validateBlocks([deep(3)])).not.toThrow();
    expect(() => validateBlocks([{ ...block('text'), children: [block('text')] }])).toThrow();
  });

  it('rejects malformed product and file IDs', () => {
    expect(() => validateBlocks([block('product_card', { productId: 'short' })])).toThrow();
    expect(() => validateBlocks([block('image', { fileId: 'not-a-ulid' })])).toThrow();
    expect(() => validateBlocks([block('product_grid', { productIds: ['bad'] })])).toThrow();
  });

  it('rejects style/responsive injection but accepts safe presets', () => {
    expect(() => validateBlocks([block('section', { style: 'color:red; } body{}' })])).toThrow();
    expect(() =>
      validateBlocks([block('section', { style: 'url(javascript:alert(1))' })]),
    ).toThrow();
    expect(() =>
      validateBlocks([block('section', { style: { background: 'red; x{ }' } })]),
    ).toThrow();
    expect(() =>
      validateBlocks([block('section', { responsive: { evil: { columns: 2 } } })]),
    ).toThrow();
    expect(() =>
      validateBlocks([
        block('section', { responsive: { mobile: { columns: 1, visible: false } } }),
      ]),
    ).not.toThrow();
    expect(() =>
      validateBlocks([block('section', { style: { align: 'center', radius: '8px' } })]),
    ).not.toThrow();
  });
});

describe('Block Registry — REAL reference extraction (no fake data)', () => {
  it('extracts product/file IDs from every bound block type', () => {
    const result = validateBlocks([
      block('product_card', { productId: ULID_A }),
      block('product_list', { productIds: [ULID_A, ULID_B] }),
      block('service_list', { productIds: [ULID_B] }),
      block('price_display', { productId: ULID_A }),
      block('purchase_button', { productId: ULID_B }),
      block('checkout_entry', { productId: ULID_A }),
      block('image_gallery', { fileIds: [ULID_A] }),
      block('creator_profile', { fileId: ULID_B }),
    ]);
    const ids = result.productRefs.map((r) => r.productId);
    expect(ids).toContain(ULID_A);
    expect(ids).toContain(ULID_B);
    expect(result.productRefs.length).toBe(7);
    expect(result.fileRefs.length).toBe(2);
  });

  it('requires a REAL productId for price_display / purchase_button / checkout_entry', () => {
    for (const type of ['price_display', 'purchase_button', 'checkout_entry', 'product_detail']) {
      expect(() => validateBlocks([block(type, {})])).toThrow();
      expect(() => validateBlocks([block(type, { productId: '' })])).toThrow();
      expect(() => validateBlocks([block(type, { productId: ULID_A })])).not.toThrow();
    }
  });

  it('rejects client-injected price/amount on commercial bound blocks', () => {
    for (const type of ['price_display', 'purchase_button', 'checkout_entry']) {
      expect(() => validateBlocks([block(type, { productId: ULID_A, price: 1 })])).toThrow();
      expect(() => validateBlocks([block(type, { productId: ULID_A, amount_minor: 1 })])).toThrow();
      expect(() =>
        validateBlocks([block(type, { productId: ULID_A, items: [{ title: 'x', price: 1 }] })]),
      ).toThrow();
    }
  });

  it('never stores/accepts a price field as trusted data (whitelist ignores it)', () => {
    const result = validateBlocks([
      block('product_card', { productId: ULID_A, price: 1, amount_minor: 999999 }),
    ]);
    expect(result.productRefs).toEqual([{ blockType: 'props.productId', productId: ULID_A }]);
  });
});

describe('Block Registry — P3-3 output normalization (backend authority)', () => {
  it('strips client-injected price / html / arbitrary render attrs from stored blocks', () => {
    const result = validateBlocks([
      block('product_card', {
        productId: ULID_A,
        price: 1,
        amount_minor: 999999,
        innerHTML: '<img src=x onerror=alert(1)>',
        dangerouslySetInnerHTML: { __html: 'x' },
        evilAttr: 'smuggle',
      }),
    ]);
    const props = result.blocks[0].props as Record<string, unknown>;
    expect(props.productId).toBe(ULID_A);
    for (const key of [
      'price',
      'amount_minor',
      'innerHTML',
      'dangerouslySetInnerHTML',
      'evilAttr',
    ]) {
      expect(props).not.toHaveProperty(key);
    }
    expect(result.productRefs).toEqual([{ blockType: 'props.productId', productId: ULID_A }]);
  });

  it('preserves structural fields and legit visual props, including nested children', () => {
    const result = validateBlocks([
      {
        type: 'container',
        v: 1,
        id: 'c1',
        props: { background: '#fff', padding: '8px', price: 5 },
        children: [block('text', { text: 'ok', align: 'center', badKey: 1 })],
      },
    ]);
    const root = result.blocks[0];
    expect(root.v).toBe(1);
    expect(root.id).toBe('c1');
    expect(root.props).toMatchObject({ background: '#fff', padding: '8px' });
    expect(root.props).not.toHaveProperty('price');
    const child = (root.children as Record<string, unknown>[])[0];
    expect(child.props).toMatchObject({ text: 'ok', align: 'center' });
    expect(child.props).not.toHaveProperty('badKey');
  });

  it('strips price from nested structured items', () => {
    const result = validateBlocks([
      block('pricing_table', {
        items: [{ title: '方案', text: '说明', price: 1, amount_minor: 2 }],
      }),
    ]);
    const items = (result.blocks[0].props as Record<string, unknown>).items as Array<
      Record<string, unknown>
    >;
    expect(items[0]).toMatchObject({ title: '方案', text: '说明' });
    expect(items[0]).not.toHaveProperty('price');
    expect(items[0]).not.toHaveProperty('amount_minor');
  });

  it('still REJECTS dangerous values before normalization (normalization is not the only gate)', () => {
    expect(() =>
      validateBlocks([block('text', { text: '<script>alert(1)</script>', junk: 1 })]),
    ).toThrow();
  });

  it('W1-B: a product card with no product chosen is a valid placeholder block', () => {
    const empty = validateBlocks([block('product_card', { productId: '' })]);
    expect(empty.blocks).toHaveLength(1);
    expect(empty.productRefs).toEqual([]);
    const absent = validateBlocks([block('product_card', {})]);
    expect(absent.productRefs).toEqual([]);
  });

  it('P18-B accepts bounded free-position coordinates and rejects injection', () => {
    const ok = validateBlocks([
      block('text', {
        text: '定位测试',
        position: {
          desktop: { enabled: true, x: 12, y: -4 },
          mobile: { enabled: true, x: 0, y: 8 },
        },
      }),
    ]);
    expect(ok.blocks[0].props?.position).toMatchObject({
      desktop: { x: 12, y: -4 },
    });
    expect(() =>
      validateBlocks([block('text', { position: { desktop: { x: 'left:0;color:red' } } })]),
    ).toThrow();
    expect(() => validateBlocks([block('text', { position: { desktop: { x: 999 } } })])).toThrow();
    expect(() => validateBlocks([block('text', { position: { desktop: { left: 1 } } })])).toThrow();
  });
});

describe('Block Registry — theme token validation', () => {
  it('accepts safe CSS tokens', () => {
    expect(() =>
      validateThemeTokens({ brand: '#ff0000', bg: '#ffffff', radius: '8px' }),
    ).not.toThrow();
  });

  it('rejects unsafe token values and unknown keys', () => {
    expect(() => validateThemeTokens({ brand: 'red; } body{display:none}' })).toThrow();
    expect(() => validateThemeTokens({ evil: 'x' })).toThrow();
    expect(() => validateThemeTokens({ brand: 'url(javascript:alert(1))' })).toThrow();
  });
});
