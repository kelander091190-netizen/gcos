import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildPublicMetadata } from './public-website-metadata';
import { fetchPublishedWebsite } from './public-website-server';
import type { PublicWebsite } from './public-website-api';

const SITE: PublicWebsite = {
  slug: 'my-brand',
  name: '我的品牌',
  theme: { brand: '#112233' },
  pages: [
    { slug: 'home', title: '首页', is_home: true, blocks: [] },
    { slug: 'about', title: '关于我们', is_home: false, blocks: [] },
  ],
  products: [],
  image_ids: [],
  settings: {
    seoTitle: 'SEO 标题',
    seoDescription: 'SEO 描述',
    ogImage: '01J00000000000000000000001',
    favicon: '01J00000000000000000000002',
    socialLinks: [],
    themePreset: null,
  },
};

describe('W2 public SSR metadata', () => {
  it('uses published SEO settings and absolute OG/favicon URLs', () => {
    const md = buildPublicMetadata(SITE, 'my-brand', 'https://shop.example.com');
    expect(md.title).toBe('SEO 标题');
    expect(md.description).toBe('SEO 描述');
    const og = md.openGraph as { images?: Array<{ url: string }> };
    expect(og.images?.[0].url).toBe(
      'https://shop.example.com/api/v1/public/websites/my-brand/images/01J00000000000000000000001',
    );
    expect((md.icons as { icon: string }).icon).toContain('01J00000000000000000000002');
    expect(md.alternates?.canonical).toBe('/w/my-brand');
  });

  it('uses the page title on a sub-route and fails closed when unpublished', () => {
    const md = buildPublicMetadata(SITE, 'my-brand', 'https://shop.example.com', SITE.pages[1]);
    expect(md.title).toBe('关于我们');
    expect(md.alternates?.canonical).toBe('/w/my-brand/about');
    const unavailable = buildPublicMetadata(null, 'my-brand', 'https://shop.example.com');
    expect(unavailable.robots).toEqual({ index: false, follow: false });
    expect(unavailable.title).toBe('网站暂不可用');
  });
});

describe('W2 server-side published read', () => {
  const previous = process.env.API_UPSTREAM;
  afterEach(() => {
    vi.unstubAllGlobals();
    if (previous === undefined) delete process.env.API_UPSTREAM;
    else process.env.API_UPSTREAM = previous;
  });

  it('reads the NestJS public endpoint with no-store and accepts only published data', async () => {
    process.env.API_UPSTREAM = 'http://api.test';
    const f = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, data: SITE }),
    });
    vi.stubGlobal('fetch', f);
    const result = await fetchPublishedWebsite('my-brand');
    expect(result?.name).toBe('我的品牌');
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('http://api.test/api/v1/public/websites/my-brand');
    expect(init.cache).toBe('no-store');
  });

  it('fails closed on 404, malformed envelope and invalid slug', async () => {
    process.env.API_UPSTREAM = 'http://api.test';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) }));
    expect(await fetchPublishedWebsite('my-brand')).toBeNull();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ ok: true, data: { slug: 'x' } }),
      }),
    );
    expect(await fetchPublishedWebsite('my-brand')).toBeNull();
    expect(await fetchPublishedWebsite('../bad')).toBeNull();
  });
});

describe('W2 public route static bindings', () => {
  const homePage = readFileSync(resolve(process.cwd(), 'src/app/w/[slug]/page.tsx'), 'utf8');
  const pageRoute = readFileSync(
    resolve(process.cwd(), 'src/app/w/[slug]/[pageSlug]/page.tsx'),
    'utf8',
  );
  const view = readFileSync(
    resolve(process.cwd(), 'src/app/w/[slug]/public-website-view.tsx'),
    'utf8',
  );

  it('both routes export generateMetadata and fetch server-side', () => {
    for (const source of [homePage, pageRoute]) {
      expect(source).toContain('export async function generateMetadata');
      expect(source).toContain('fetchPublishedWebsite');
      expect(source).toContain('buildPublicMetadata');
      expect(source).not.toContain("'use client'");
      expect(source).not.toMatch(/document\.(head|title)\s*[.=]/);
    }
  });

  it('navigation is derived from published pages data', () => {
    expect(view).toContain('site.pages.map');
    expect(view).toContain('/w/${encodeURIComponent(slug)}/${encodeURIComponent(p.slug)}');
    expect(view).toContain('activeSlug');
    expect(view).not.toContain('flattenPublicBlocks');
  });
});
