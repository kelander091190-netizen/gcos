import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  createPage,
  deletePage,
  exportTemplate,
  getSettings,
  importTemplate,
  listThemePresets,
  renamePage,
  reorderPages,
  setHomePage,
  updateSettings,
  type SiteTemplate,
} from './website-api';

/** W2 API client tests: correct paths/verbs, no client-supplied tenant_id. */
describe('website W2 API client', () => {
  afterEach(() => vi.unstubAllGlobals());

  function stub(payload: unknown = { ok: true, data: {} }) {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => payload });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('multi-page calls hit real backend routes with the right verbs', async () => {
    const f = stub();
    await createPage('SITE', { slug: 'about', title: '关于' });
    await renamePage('PAGE', { title: '新标题' });
    await deletePage('PAGE');
    await reorderPages('SITE', ['P1', 'P2']);
    await setHomePage('PAGE');
    const calls = f.mock.calls.map(([url, init]) => [
      url,
      init.method,
      JSON.parse(init.body ?? '{}'),
    ]);
    expect(calls).toEqual([
      ['/api/v1/website/SITE/pages', 'POST', { slug: 'about', title: '关于' }],
      ['/api/v1/website/pages/PAGE', 'PATCH', { title: '新标题' }],
      ['/api/v1/website/pages/PAGE', 'DELETE', {}],
      ['/api/v1/website/SITE/pages/reorder', 'POST', { pageIds: ['P1', 'P2'] }],
      ['/api/v1/website/pages/PAGE/home', 'POST', {}],
    ]);
    for (const [url] of calls) expect(url).not.toMatch(/tenant/i);
    for (const [, , body] of calls) expect(body).not.toHaveProperty('tenant_id');
  });

  it('settings and template calls carry only allowed fields', async () => {
    const f = stub();
    await getSettings('SITE');
    await updateSettings('SITE', { seoTitle: '标题', themePreset: 'ocean' });
    await exportTemplate('SITE');
    const template: SiteTemplate = {
      version: 1,
      name: 'x',
      theme: {},
      settings: {
        seoTitle: null,
        seoDescription: null,
        ogImage: null,
        favicon: null,
        socialLinks: [],
        themePreset: null,
        pageOrder: null,
      },
      pages: [{ slug: 'home', title: '首页', isHome: true, blocks: [] }],
    };
    await importTemplate('SITE', template);
    await listThemePresets();
    const calls = f.mock.calls.map(([url, init]) => [
      url,
      init.method,
      init.body ? JSON.parse(init.body) : null,
    ]);
    expect(calls[0][0]).toBe('/api/v1/website/SITE/settings');
    expect(calls[1]).toEqual([
      '/api/v1/website/SITE/settings',
      'PATCH',
      { seoTitle: '标题', themePreset: 'ocean' },
    ]);
    expect(calls[2][0]).toBe('/api/v1/website/SITE/template/export');
    expect(calls[3][0]).toBe('/api/v1/website/SITE/template/import');
    expect(calls[3][2].template).toEqual(template);
    expect(calls[4][0]).toBe('/api/v1/website/theme-presets');
    for (const [, , body] of calls) {
      if (body) expect(JSON.stringify(body)).not.toContain('tenant_id');
    }
  });

  it('encodes ids to avoid path injection', async () => {
    const f = stub();
    await deletePage('a/b');
    expect(f.mock.calls[0][0]).toBe('/api/v1/website/pages/a%2Fb');
  });
});
