import { describe, it, expect } from 'vitest';
import {
  BLOCK_TYPES,
  BLOCK_SPECS,
  SPEC_BY_TYPE,
  createBlock,
  cloneBlock,
  hydrateBlocks,
} from './website-blocks';

// Mirror of the W1-A backend ALLOWED_PROP_KEYS (backend test asserts the real
// set; this test guards the frontend contract independently, no cross-package import).
const ALLOWED_PROP_KEYS = new Set<string>([
  'text',
  'title',
  'subtitle',
  'label',
  'caption',
  'alt',
  'href',
  'url',
  'align',
  'color',
  'background',
  'spacing',
  'padding',
  'width',
  'height',
  'style',
  'layout',
  'radius',
  'font',
  'size',
  'columns',
  'count',
  'imagePosition',
  'showDivider',
  'target',
  'rel',
  'platform',
  'brandFileId',
  'imageFileId',
  'fileId',
  'fileIds',
  'productId',
  'productIds',
  'category',
  'links',
  'items',
  'email',
  'phone',
]);

describe('Website blocks — contract alignment', () => {
  it('defines exactly 16 block specs matching BLOCK_TYPES', () => {
    expect(BLOCK_SPECS).toHaveLength(16);
    expect(new Set(BLOCK_TYPES).size).toBe(16);
    for (const t of BLOCK_TYPES) expect(SPEC_BY_TYPE[t]).toBeDefined();
  });

  it('every default and field key is in the backend whitelist', () => {
    for (const spec of BLOCK_SPECS) {
      for (const key of Object.keys(spec.defaults)) {
        expect(ALLOWED_PROP_KEYS.has(key), `${spec.type}.${key}`).toBe(true);
      }
      for (const field of spec.fields) {
        expect(ALLOWED_PROP_KEYS.has(field.key), `${spec.type}.${field.key}`).toBe(true);
      }
    }
  });

  it('product/image blocks declare real-reference usage', () => {
    expect(SPEC_BY_TYPE.product_list.usesProducts).toBe(true);
    expect(SPEC_BY_TYPE.product_card.usesProducts).toBe(true);
    expect(SPEC_BY_TYPE.image.usesImages).toBe(true);
    expect(SPEC_BY_TYPE.portfolio_gallery.usesImages).toBe(true);
  });

  it('createBlock produces a fresh id, whitelisted defaults, container children', () => {
    const a = createBlock('hero');
    const b = createBlock('hero');
    expect(a.id).not.toBe(b.id);
    expect(a.v).toBe(1);
    expect((a.props as Record<string, unknown>).title).toBeDefined();
    const c = createBlock('container');
    expect(Array.isArray(c.children)).toBe(true);
  });

  it('cloneBlock deep-copies with a new id', () => {
    const a = createBlock('container');
    a.children = [createBlock('text')];
    const b = cloneBlock(a);
    expect(b.id).not.toBe(a.id);
    expect(b.children?.[0].id).not.toBe(a.children?.[0].id);
  });

  it('hydrateBlocks assigns ids to server blocks that lack them (editable after refresh)', () => {
    const hydrated = hydrateBlocks([
      { type: 'product_card' } as never,
      { type: 'container', children: [{ type: 'text' }] } as never,
    ]);
    expect(hydrated[0].id).toBeTruthy();
    expect(hydrated[1].id).toBeTruthy();
    expect(hydrated[1].children?.[0].id).toBeTruthy();
    expect(hydrated[0].id).not.toBe(hydrated[1].id);
  });

  it('no block form exposes a price or html field (price never editable)', () => {
    for (const spec of BLOCK_SPECS) {
      for (const field of spec.fields) {
        expect(field.key.toLowerCase()).not.toContain('price');
        expect(['innerHTML', 'html', 'code'].includes(field.key)).toBe(false);
      }
    }
  });
});
