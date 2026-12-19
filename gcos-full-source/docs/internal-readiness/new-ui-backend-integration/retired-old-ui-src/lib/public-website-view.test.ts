import { describe, it, expect, vi } from 'vitest';
import { publicImageUrl } from './public-website-api';
import { buildPublicRenderContext, flattenPublicBlocks } from './public-render-context';
import type { PublicWebsite } from './public-website-api';

/**
 * W1-C frontend contract tests. These validate the PUBLIC data boundary and
 * image URL construction at the client layer. Full 16-block DOM rendering and
 * seven-viewport checks are performed in a REAL browser (see delivery report);
 * here we assert the invariants that must hold before reaching the renderer:
 *  - no credentials / no session is used (anonymous),
 *  - image URLs are same-origin proxy paths with no MinIO/object path,
 *  - slug/fileId are encoded,
 *  - malformed API responses degrade safely.
 */
describe('W1-C public website client contract', () => {
  it('getPublicWebsite calls the anonymous public endpoint with no credentials', async () => {
    const fetched: Array<{ url: string; init?: RequestInit }> = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      fetched.push({ url, init });
      return { json: async () => ({ ok: true, data: { slug: 'x', pages: [] } }) } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);

    const { getPublicWebsite } = await import('./public-website-api');
    await getPublicWebsite('my-shop');

    expect(fetched).toHaveLength(1);
    expect(fetched[0].url).toBe('/api/v1/public/websites/my-shop');
    expect(fetched[0].init?.credentials).toBe('omit');
    expect(fetched[0].init?.cache).toBe('no-store');
    vi.unstubAllGlobals();
  });

  it('publicImageUrl is a same-origin proxy path, never a raw object/MinIO URL', () => {
    const url = publicImageUrl('my-shop', '01JXXXXXXXXXXXXXXXXXXXXXX');
    expect(url).toBe('/api/v1/public/websites/my-shop/images/01JXXXXXXXXXXXXXXXXXXXXXX');
    expect(url).not.toMatch(/minio|https?:\/\/|objects\/|final\//i);
  });

  it('publicImageUrl encodes slug and fileId', () => {
    const url = publicImageUrl('a b', 'x/y');
    expect(url).toContain('a%20b');
    expect(url).toContain('x%2Fy');
  });

  it('unknown/invalid API shape is treated as unavailable (fail-closed)', async () => {
    const fetchMock = vi.fn(
      async () =>
        ({
          json: async () => ({ ok: false, error: { message: 'WEBSITE_NOT_FOUND' } }),
        }) as unknown as Response,
    );
    vi.stubGlobal('fetch', fetchMock);
    const { getPublicWebsite } = await import('./public-website-api');
    const res = await getPublicWebsite('missing');
    expect('error' in res).toBe(true);
    vi.unstubAllGlobals();
  });

  const ALL_16 = [
    'header',
    'footer',
    'hero',
    'text',
    'image',
    'button',
    'divider',
    'container',
    'social_links',
    'product_list',
    'product_card',
    'service_list',
    'portfolio_gallery',
    'faq',
    'contact',
    'announcement',
  ];

  it('all 16 block types flowing from the public API are forwarded to the renderer', () => {
    const site: PublicWebsite = {
      slug: 'shop',
      name: 'Shop',
      theme: {},
      products: [],
      image_ids: [],
      pages: [
        {
          slug: 'home',
          title: '首页',
          is_home: true,
          blocks: ALL_16.map((type, i) => ({ type, v: 1, id: `b${i}`, props: {} }) as never),
        },
      ],
    };
    const blocks = flattenPublicBlocks(site);
    expect(blocks).toHaveLength(16);
    expect(blocks.map((b) => b.type)).toEqual(ALL_16);
  });

  it('unknown / malformed blocks are skipped without throwing', () => {
    const site = {
      slug: 'shop',
      name: 'Shop',
      theme: {},
      products: [],
      image_ids: [],
      pages: [
        {
          slug: 'home',
          title: null,
          is_home: true,
          blocks: [
            { type: 'text', props: {} },
            null,
            { noType: true },
            'garbage',
            { type: 'hero', props: {} },
          ],
        },
      ],
    } as unknown as PublicWebsite;
    const blocks = flattenPublicBlocks(site);
    expect(blocks.map((b) => b.type)).toEqual(['text', 'hero']);
  });

  it('render context exposes only qualified image IDs and real products', () => {
    const fileId = '01JXXXXXXXXXXXXXXXXXXXXXX';
    const badFile = '01JYYYYYYYYYYYYYYYYYYYYYY';
    const prodId = '01JZZZZZZZZZZZZZZZZZZZZZZ';
    const site: PublicWebsite = {
      slug: 'shop',
      name: 'Shop',
      theme: {},
      image_ids: [fileId],
      products: [
        {
          id: prodId,
          name: '真实商品',
          amount_minor: 9900,
          pricing_currency: 'USD',
          status: 'active',
          cover_file_id: fileId,
        },
      ],
      pages: [],
    };
    const ctx = buildPublicRenderContext(site, 'shop');
    expect(ctx.fileValid(fileId)).toBe(true);
    expect(ctx.fileValid(badFile)).toBe(false);
    expect(ctx.imageUrl(fileId)).toBe(`/api/v1/public/websites/shop/images/${fileId}`);
    expect(ctx.imageUrl(badFile)).toBeUndefined();
    expect(ctx.products.get(prodId)?.amount_minor).toBe(9900);
  });

  it('inactive products are excluded from the render context', () => {
    const site = {
      slug: 'shop',
      name: 'Shop',
      theme: {},
      image_ids: [],
      products: [
        {
          id: 'p1',
          name: 'x',
          amount_minor: 0,
          pricing_currency: 'USD',
          status: 'archived',
          cover_file_id: null,
        },
      ],
      pages: [],
    } as unknown as PublicWebsite;
    const ctx = buildPublicRenderContext(site, 'shop');
    expect(ctx.products.size).toBe(0);
  });
});
