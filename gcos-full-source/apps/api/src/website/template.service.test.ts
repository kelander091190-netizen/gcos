import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  computeTemplateHash,
  canonicalTemplateJson,
  TEMPLATE_SCHEMA_VERSION,
  TemplateService,
} from './template.service';
import type { SiteTemplate } from './site-settings';

/**
 * W3 template registry unit tests. withTenant is mocked so tenant derivation is
 * asserted directly; SQL/RLS/grants are guarded by static migration checks.
 */
const { queryMock } = vi.hoisted(() => ({ queryMock: vi.fn() }));
vi.mock('../db/database.module', () => ({
  DATABASE_POOL: Symbol('TEST_DB'),
  withTenant: (_pool: unknown, _ctx: unknown, fn: (client: unknown) => unknown) =>
    fn({ query: queryMock }),
}));

const template: SiteTemplate = {
  version: 1,
  name: 'W3 模板',
  theme: { brand: '#112233' },
  settings: {
    seoTitle: null,
    seoDescription: null,
    ogImage: null,
    favicon: null,
    socialLinks: [],
    themePreset: null,
    pageOrder: null,
  },
  pages: [
    {
      slug: 'home',
      title: '首页',
      isHome: true,
      blocks: [{ type: 'heading', props: { title: '你好' } }],
    },
  ],
};

function row(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: '01J00000000000000000000002',
    tenant_id: '01J00000000000000000000003',
    name: 'W3 模板',
    slug: 'w3-template',
    version: 1,
    schema_version: TEMPLATE_SCHEMA_VERSION,
    immutable_hash: computeTemplateHash(template),
    created_at: new Date('2026-12-07T00:00:00Z'),
    site_template: { template },
    ...overrides,
  };
}

describe('W3 TemplateService — tenant derivation & versions', () => {
  beforeEach(() => queryMock.mockReset());

  it('canonical JSON and hash are deterministic and order-independent', () => {
    expect(canonicalTemplateJson({ b: 1, a: { d: 2, c: 3 } })).toBe(
      canonicalTemplateJson({ a: { c: 3, d: 2 }, b: 1 }),
    );
    const h = computeTemplateHash(template);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).toBe(computeTemplateHash({ ...template }));
    expect(h).not.toBe(computeTemplateHash({ ...template, name: 'changed' }));
  });

  it('list() scopes every query to the session tenant', async () => {
    queryMock.mockResolvedValueOnce({ rows: [row()], rowCount: 1 });
    const svc = new TemplateService({} as never, {} as never);
    const list = await svc.list('user-1', 'tenant-A');
    expect(queryMock).toHaveBeenCalledWith(expect.stringContaining('tenant_id = $1'), ['tenant-A']);
    expect(list[0]).toMatchObject({
      name: 'W3 模板',
      version: 1,
      schema_version: TEMPLATE_SCHEMA_VERSION,
    });
  });

  it('saveCurrentAsTemplate reuses exportTemplate and stores server-derived tenant/hash', async () => {
    queryMock.mockResolvedValueOnce({ rows: [row()], rowCount: 1 });
    const websites = {
      exportTemplate: vi.fn().mockResolvedValue(template),
      importTemplate: vi.fn(),
    };
    const svc = new TemplateService({} as never, websites as never);
    await svc.saveCurrentAsTemplate('user-1', 'tenant-A', {
      websiteId: 'site-1',
      name: 'W3 模板',
      slug: 'w3-template',
    });
    expect(websites.exportTemplate).toHaveBeenCalledWith('user-1', 'tenant-A', 'site-1');
    const sql = queryMock.mock.calls[0][0] as string;
    const params = queryMock.mock.calls[0][1] as unknown[];
    expect(sql).toContain('INSERT INTO website_template');
    expect(params[1]).toBe('tenant-A');
    expect(params[4]).toBe(1);
    expect(params[5]).toBe(TEMPLATE_SCHEMA_VERSION);
    expect(params[7]).toBe(computeTemplateHash(template));
  });

  it('rejects invalid slug/version before any DB work', async () => {
    const svc = new TemplateService({} as never, {} as never);
    await expect(
      svc.saveCurrentAsTemplate('u', 't', {
        websiteId: 'w',
        name: 'x',
        slug: 'Bad_Slug',
      }),
    ).rejects.toBeDefined();
    expect(queryMock).not.toHaveBeenCalled();
    await expect(
      svc.saveCurrentAsTemplate('u', 't', {
        websiteId: 'w',
        name: 'x',
        slug: 'valid-slug',
        version: 0,
      }),
    ).rejects.toBeDefined();
  });

  it('importTemplate reads under tenant RLS and rejects a tampered hash', async () => {
    queryMock.mockResolvedValueOnce({
      rows: [row({ immutable_hash: '0'.repeat(64) })],
      rowCount: 1,
    });
    const websites = { importTemplate: vi.fn() };
    const svc = new TemplateService({} as never, websites as never);
    await expect(
      svc.importTemplate('user-1', 'tenant-A', {
        websiteId: 'site-1',
        templateId: 'tpl-1',
      }),
    ).rejects.toBeDefined();
    expect(queryMock).toHaveBeenCalledWith(expect.stringContaining('tenant_id = $2'), [
      'tpl-1',
      'tenant-A',
    ]);
    expect(websites.importTemplate).not.toHaveBeenCalled();
  });

  it('valid import delegates to the existing draft chain and never publishes', async () => {
    queryMock.mockResolvedValueOnce({ rows: [row()], rowCount: 1 });
    const websites = { importTemplate: vi.fn().mockResolvedValue(template) };
    const svc = new TemplateService({} as never, websites as never);
    const res = await svc.importTemplate('user-1', 'tenant-A', {
      websiteId: 'site-1',
      templateId: 'tpl-1',
    });
    expect(websites.importTemplate).toHaveBeenCalledWith('user-1', 'tenant-A', 'site-1', {
      template: expect.objectContaining({ version: 1 }),
    });
    expect(res.template.version).toBe(1);
  });
});

describe('W3 TemplateService — one-click duplicate', () => {
  beforeEach(() => queryMock.mockReset());

  it('duplicates a hash-verified source into a NEW immutable row without client tenant/id/hash', async () => {
    // 1st query: SELECT source (tenant + id), 2nd: INSERT new row, 3rd: audit INSERT.
    queryMock
      .mockResolvedValueOnce({ rows: [row()], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [row({ id: '01J00000000000000000000009', slug: 'w3-template-copy' })], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });
    const svc = new TemplateService({} as never, {} as never);
    const result = await svc.duplicateTemplate('user-1', 'tenant-A', '01J00000000000000000000002', {
      name: '副本',
      slug: 'w3-template-copy',
    });
    const select = queryMock.mock.calls[0][0] as string;
    const insert = queryMock.mock.calls[1][0] as string;
    const params = queryMock.mock.calls[1][1] as unknown[];
    const audit = queryMock.mock.calls[2][0] as string;
    expect(select).toContain('tenant_id = $1 AND id = $2');
    expect(insert).toContain('INSERT INTO website_template');
    expect(params[1]).toBe('tenant-A'); // tenant server-derived from session
    expect(params[5]).toBe(TEMPLATE_SCHEMA_VERSION);
    expect(params[7]).toBe(computeTemplateHash(template)); // body copied verbatim
    expect(audit).toContain('INSERT INTO public.ops_audit_entry');
    expect(audit).toContain('TEMPLATE_DUPLICATE');
    expect(result.slug).toBe('w3-template-copy');
  });

  it('rejects an invalid source slug/id before any DB work', async () => {
    const svc = new TemplateService({} as never, {} as never);
    await expect(
      svc.duplicateTemplate('u', 't', 'bad-id', { name: 'x', slug: 'valid-slug' }),
    ).rejects.toBeDefined();
    await expect(
      svc.duplicateTemplate('u', 't', '01J00000000000000000000002', { name: 'x', slug: 'Bad_Slug' }),
    ).rejects.toBeDefined();
    expect(queryMock).not.toHaveBeenCalled();
  });

  it('fails closed on a tampered source hash and never inserts a copy', async () => {
    queryMock.mockResolvedValueOnce({
      rows: [row({ immutable_hash: '0'.repeat(64) })],
      rowCount: 1,
    });
    const svc = new TemplateService({} as never, {} as never);
    await expect(
      svc.duplicateTemplate('u', 'tenant-A', '01J00000000000000000000002', {
        name: 'x',
        slug: 'valid-slug',
      }),
    ).rejects.toBeDefined();
    expect(queryMock).toHaveBeenCalledTimes(1);
  });

  it('maps a unique-constraint collision to a 409-style conflict error', async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [row()], rowCount: 1 })
      .mockRejectedValueOnce({ code: '23505' });
    const svc = new TemplateService({} as never, {} as never);
    await expect(
      svc.duplicateTemplate('u', 'tenant-A', '01J00000000000000000000002', {
        name: 'x',
        slug: 'w3-template',
      }),
    ).rejects.toMatchObject({ status: 409 });
  });
});

describe('W3 template registry — SQL/API guards', () => {
  const read = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');
  const sql = read('../../infrastructure/db/0039_phase13_w3_template_registry.sql');
  const dto = read('src/website/website.dto.ts');
  const controller = read('src/website/website.controller.ts');

  it('uses RLS ENABLE+FORCE with tenant policy and append-only grants', () => {
    expect(sql).toContain('ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('FORCE  ROW LEVEL SECURITY');
    expect(sql).toContain('tenant_id = gcos_tenant_id()');
    expect(sql).toContain('GRANT SELECT, INSERT ON website_template TO gcos_app');
    expect(sql).not.toContain('GRANT SELECT, INSERT, UPDATE');
    expect(sql).toContain('BEFORE UPDATE OR DELETE');
    expect(sql).toContain('immutable_hash CHAR(64)');
  });

  it('does not let the client submit tenant_id or publish through template routes', () => {
    const saveDtoSrc = dto.slice(
      dto.indexOf('class SaveTemplateDto'),
      dto.indexOf('class ImportRegisteredTemplateDto'),
    );
    expect(saveDtoSrc).not.toContain('tenant_id');
    expect(controller).toContain("@Post('templates')");
    expect(controller).toContain("@Get('templates')");
    expect(controller).toContain("@Post('templates/:templateId/import')");
    expect(controller).toContain('req.auth!.tenantId');
    expect(controller).not.toMatch(/templates[^\n]*publish/);
  });
});
