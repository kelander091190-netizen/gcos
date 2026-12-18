import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api-client')>();
  return { ...actual, apiGet: vi.fn(), apiPost: vi.fn() };
});

import { apiGet, apiPost } from '@/lib/api-client';
import { duplicateTemplate, exportTemplate, importTemplate, saveTemplate } from '../api';
import { parseTemplateDetail, parseTemplateSummaries, preflightTemplate } from '../template-view';

const detailPayload = {
  ok: true,
  data: {
    id: 'tpl_1',
    name: '真实模板',
    slug: 'real-template',
    version: 1,
    schema_version: 1,
    template: {
      version: 1,
      name: 'GCOS 网站模板',
      theme: {},
      pages: [
        { slug: 'home', title: 'Home', isHome: true, blocks: [{ v: 3, type: 'heading', props: {} }] },
        { slug: 'about', title: 'About', isHome: false, blocks: [{ type: 'text', props: {} }] },
      ],
    },
  },
};

describe('Phase30 30.5 template center', () => {
  it('parses backend template detail without inventing missing fields', () => {
    const detail = parseTemplateDetail(detailPayload.data);
    expect(detail).not.toBeNull();
    expect(detail?.id).toBe('tpl_1');
    expect(detail?.schemaVersion).toBe(1);
    expect(detail?.pages.map((p) => p.slug)).toEqual(['home', 'about']);
    expect(detail?.pages[0].blocks[0].type).toBe('heading');
    const pre = preflightTemplate(detail!);
    expect(pre.ok).toBe(true);
    expect(pre.stats).toMatchObject({ pageCount: 2, blockCount: 2, maxDepth: 1, homePageCount: 1 });
    expect(pre.checks.find((c) => c.key === 'schemaVersion')?.status).toBe('pass');
  });

  it('parses both gallery and own template lists', () => {
    const raw = { items: [{ id: 'a', name: 'A', pageCount: 2 }, { id: 'b', name: 'B', pages: 1 }] };
    expect(parseTemplateSummaries(raw, 'gallery').map((t) => [t.id, t.scope])).toEqual([
      ['a', 'gallery'],
      ['b', 'gallery'],
    ]);
    expect(parseTemplateSummaries(raw, 'own')[0].scope).toBe('own');
  });

  it('flags unknown types, over-depth nesting, duplicate slugs and wrong schema version', () => {
    let deep = { type: 'unknown_child', props: {} } as Record<string, unknown>;
    for (let i = 0; i < 5; i += 1) deep = { type: 'unknown_child', props: {}, children: [deep] };
    const bad = parseTemplateDetail({
      id: 'bad',
      name: 'bad',
      schema_version: 9,
      template: {
        pages: [
          { slug: 'home', isHome: true, blocks: [{ type: 'unknown_block', props: {}, children: [deep] }] },
          { slug: 'home', isHome: true, blocks: [] },
        ],
      },
    });
    const pre = preflightTemplate(bad!);
    expect(pre.ok).toBe(false);
    expect(pre.stats.unknownTypes).toContain('unknown_block');
    expect(pre.stats.maxDepth).toBeGreaterThan(4);
    expect(pre.stats.duplicateSlugs).toEqual(['home']);
    expect(pre.checks.filter((c) => c.status === 'fail').map((c) => c.key)).toEqual(
      expect.arrayContaining(['schemaVersion', 'homePage', 'maxDepth', 'unknownTypes', 'slugs']),
    );
  });

  it('uses URL templateId as authority and submits only websiteId in import body', async () => {
    vi.mocked(apiPost).mockResolvedValue({ ok: true, data: {}, request_id: 'req_test' });
    await importTemplate('tpl_url', 'site_1');
    expect(apiPost).toHaveBeenCalledWith('/website/templates/tpl_url/import', { websiteId: 'site_1' });
    await saveTemplate({ websiteId: 'site_1', name: 'N', slug: 'n' });
    expect(apiPost).toHaveBeenCalledWith('/website/templates', {
      websiteId: 'site_1',
      name: 'N',
      slug: 'n',
    });
  });

  it('duplicates via URL templateId with only name/slug/version in the body', async () => {
    vi.mocked(apiPost).mockResolvedValue({ ok: true, data: { id: 'new_id' }, request_id: 'req_dup' });
    await duplicateTemplate('tpl_url', { name: '副本', slug: 'copy-slug', version: 2 });
    expect(apiPost).toHaveBeenCalledWith('/website/templates/tpl_url/duplicate', {
      name: '副本',
      slug: 'copy-slug',
      version: 2,
    });
    // No version supplied -> omitted (backend defaults to 1).
    await duplicateTemplate('tpl_url', { name: '副本', slug: 'copy-slug' });
    expect(apiPost).toHaveBeenCalledWith('/website/templates/tpl_url/duplicate', {
      name: '副本',
      slug: 'copy-slug',
    });
  });

  it('exports via the real GET /website/:id/template/export path and keeps server data verbatim', async () => {
    const exported = { version: 1, name: 'T', theme: { brand: '#000' }, settings: {}, pages: [] };
    vi.mocked(apiGet).mockResolvedValue({ ok: true, data: exported, request_id: 'req_exp' });
    const res = await exportTemplate('site_9');
    expect(apiGet).toHaveBeenCalledWith('/website/site_9/template/export');
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.data).toEqual(exported);
  });

  it('rejects a non-object export response instead of fabricating a template', async () => {
    vi.mocked(apiGet).mockResolvedValue({ ok: true, data: 'not-an-object', request_id: 'req_bad' });
    const res = await exportTemplate('site_9');
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('TEMPLATE_EXPORT_INVALID');
      expect(res.error.request_id).toBe('req_bad');
    }
  });
});
