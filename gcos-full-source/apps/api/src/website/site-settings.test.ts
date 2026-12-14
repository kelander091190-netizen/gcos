import { describe, it, expect } from 'vitest';
import {
  SITE_SETTINGS_SNAPSHOT_KEY,
  buildReleaseSnapshot,
  orderPages,
  parseReleaseSnapshot,
  validateSiteSettings,
  validateTemplate,
} from './site-settings';

/** Pure W2 tests (no DB): settings/template validation and release snapshot boundary. */
describe('W2 site settings validation', () => {
  it('accepts safe SEO/social settings and rejects unknown keys', () => {
    const ok = validateSiteSettings({
      seoTitle: '我的店',
      seoDescription: '描述',
      socialLinks: [{ platform: 'wechat', url: 'https://example.com/w', label: '微信' }],
    });
    expect(ok.seoTitle).toBe('我的店');
    expect(ok.socialLinks).toHaveLength(1);
    expect(() => validateSiteSettings({ tenant_id: 'forged' })).toThrow();
    expect(() =>
      validateSiteSettings({ socialLinks: [{ platform: 'x', url: 'javascript:alert(1)' }] }),
    ).toThrow();
    expect(() => validateSiteSettings({ ogImage: 'not-a-ulid' })).toThrow();
  });

  it('rejects unsafe text in SEO fields', () => {
    expect(() => validateSiteSettings({ seoTitle: '<script>alert(1)</script>' })).toThrow();
  });

  it('validates explicit pageOrder (ULIDs, no duplicates)', () => {
    const a = '01J00000000000000000000001';
    const b = '01J00000000000000000000002';
    expect(validateSiteSettings({ pageOrder: [b, a] }).pageOrder).toEqual([b, a]);
    expect(() => validateSiteSettings({ pageOrder: [a, a] })).toThrow();
    expect(() => validateSiteSettings({ pageOrder: ['not-an-ulid'] })).toThrow();
  });
});

describe('W2 explicit page ordering (no created_at pollution)', () => {
  const a = '01J00000000000000000000001';
  const b = '01J00000000000000000000002';
  const c = '01J00000000000000000000003';
  const pages = [
    { id: c, is_home: false, created_at: new Date('2026-01-03') },
    { id: a, is_home: true, created_at: new Date('2026-01-01') },
    { id: b, is_home: false, created_at: new Date('2026-01-02') },
  ];

  it('null pageOrder keeps the legacy natural order (home first, created_at)', () => {
    expect(orderPages(pages, null).map((p) => p.id)).toEqual([a, b, c]);
  });

  it('explicit pageOrder is stable and never touches created_at', () => {
    const before = pages.map((p) => p.created_at?.getTime());
    expect(orderPages(pages, [a, c, b]).map((p) => p.id)).toEqual([a, c, b]);
    expect(pages.map((p) => p.created_at?.getTime())).toEqual(before);
  });
});

describe('W2 template validation', () => {
  const base = {
    version: 1,
    name: 'test',
    theme: { brand: '#112233' },
    settings: {},
    pages: [{ slug: 'home', title: '首页', isHome: true, blocks: [{ type: 'text' }] }],
  };

  it('accepts a minimal valid template', () => {
    expect(validateTemplate(base).pages).toHaveLength(1);
  });

  it('rejects wrong version, duplicate slugs and missing home', () => {
    expect(() => validateTemplate({ ...base, version: 2 })).toThrow();
    expect(() =>
      validateTemplate({
        ...base,
        pages: [base.pages[0], { ...base.pages[0], isHome: false }],
      }),
    ).toThrow();
    expect(() =>
      validateTemplate({
        ...base,
        pages: [{ ...base.pages[0], isHome: false }],
      }),
    ).toThrow();
  });

  it('rejects invalid theme tokens and unsafe page slugs', () => {
    expect(() => validateTemplate({ ...base, theme: { evil: 'x' } })).toThrow();
    expect(() =>
      validateTemplate({ ...base, pages: [{ ...base.pages[0], slug: '../x' }] }),
    ).toThrow();
  });
});

describe('W2 release snapshot boundary', () => {
  it('keeps legacy flat snapshots byte-identical (W1 contract)', () => {
    const snapshot = buildReleaseSnapshot({ brand: '#112233' }, null);
    expect(snapshot).toEqual({ brand: '#112233' });
    expect(snapshot[SITE_SETTINGS_SNAPSHOT_KEY]).toBeUndefined();
    expect(parseReleaseSnapshot(snapshot).settings.seoTitle).toBeNull();
  });

  it('round-trips settings through the release snapshot', () => {
    const settings = validateSiteSettings({
      seoTitle: '公开标题',
      socialLinks: [{ platform: 'x', url: 'https://example.com' }],
    });
    const snapshot = buildReleaseSnapshot({ brand: '#abcdef' }, settings);
    const parsed = parseReleaseSnapshot(snapshot);
    expect(parsed.theme).toEqual({ brand: '#abcdef' });
    expect(parsed.settings.seoTitle).toBe('公开标题');
    expect(parsed.settings.socialLinks[0].platform).toBe('x');
  });

  it('fails safe on tampered snapshot data', () => {
    const parsed = parseReleaseSnapshot({
      [SITE_SETTINGS_SNAPSHOT_KEY]: { seoTitle: '<script>x</script>' },
      brand: 'url(javascript:alert(1))',
    });
    expect(parsed.theme).toEqual({});
    expect(parsed.settings.seoTitle).toBeNull();
  });
});
