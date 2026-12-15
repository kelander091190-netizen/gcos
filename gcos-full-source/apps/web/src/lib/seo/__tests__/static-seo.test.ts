import { describe, expect, it } from 'vitest';

import {
  CONFIRMABLE_STATIC_PATHS,
  DYNAMIC_SITEMAP_NOTE,
  PLACEHOLDER_SITE_URL,
  buildRobotsTxt,
  buildSitemapXml,
  resolveSiteOrigin,
  robotsMetadata,
  sitemapMetadata,
} from '../static-seo';

const configured = { NEXT_PUBLIC_SITE_URL: 'https://example.test:8443/' };

describe('static SEO (robots.txt / sitemap.xml)', () => {
  it('uses configured base origin, strips trailing slash and path', () => {
    const r = resolveSiteOrigin(configured);
    expect(r.origin).toBe('https://example.test:8443');
    expect(r.configured).toBe(true);
    expect(r.source).toBe('NEXT_PUBLIC_SITE_URL');
  });

  it('falls back to explicit NOT_CONFIGURED placeholder (never a real domain)', () => {
    const r = resolveSiteOrigin({});
    expect(r.origin).toBe(PLACEHOLDER_SITE_URL);
    expect(r.configured).toBe(false);
    expect(r.source).toBe('PLACEHOLDER');
    expect(buildRobotsTxt(r)).toContain('NOT_CONFIGURED');
    expect(buildSitemapXml(r)).toContain('NOT_CONFIGURED');
  });

  it('rejects non-http schemes instead of treating them as a real origin', () => {
    expect(resolveSiteOrigin({ SITE_URL: 'ftp://files.invalid' }).configured).toBe(false);
  });

  it('robots allows all and points to sitemap.xml', () => {
    const txt = buildRobotsTxt(resolveSiteOrigin(configured));
    expect(txt).toContain('User-agent: *');
    expect(txt).toContain('Allow: /');
    expect(txt).toContain('Sitemap: https://example.test:8443/sitemap.xml');
    expect(robotsMetadata(resolveSiteOrigin(configured))).toEqual({
      rules: [{ userAgent: '*', allow: '/' }],
      sitemap: 'https://example.test:8443/sitemap.xml',
    });
  });

  it('sitemap contains only confirmable static routes (no fabricated store/website URLs)', () => {
    const xml = buildSitemapXml(resolveSiteOrigin(configured));
    for (const p of CONFIRMABLE_STATIC_PATHS) {
      expect(xml).toContain(`<loc>https://example.test:8443${p}</loc>`);
    }
    expect(xml).toContain('<urlset');
    expect(xml).toContain('</urlset>');
    // 动态店铺/站点只有 by-slug 端点，禁止虚构 URL
    expect(xml).not.toMatch(/<loc>[^<]*\/s\/[^<]+<\/loc>/);
    expect(xml).not.toMatch(/<loc>[^<]*\/w\/[^<]+<\/loc>/);
    expect(xml).toContain('REQUIRED_BACKEND_WORK');
    expect(DYNAMIC_SITEMAP_NOTE).toContain('no public list endpoint');
  });

  it('metadata sitemap entries align with XML loc count', () => {
    const entries = sitemapMetadata(resolveSiteOrigin(configured));
    expect(entries).toHaveLength(CONFIRMABLE_STATIC_PATHS.length);
    expect(entries.map((e) => e.url)).toEqual(CONFIRMABLE_STATIC_PATHS.map((p) => `https://example.test:8443${p}`));
  });

  it('GET handlers return 200 with correct content types', async () => {
    const { GET: robotsGet } = await import('@/app/robots.txt/route');
    const { GET: sitemapGet } = await import('@/app/sitemap.xml/route');
    const rb = robotsGet();
    const sm = sitemapGet();
    expect(rb.status).toBe(200);
    expect(rb.headers.get('content-type')).toContain('text/plain');
    expect(sm.status).toBe(200);
    expect(sm.headers.get('content-type')).toContain('application/xml');
    expect(await sm.text()).toContain('<urlset');
  });
});
