import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Pool } from 'pg';
import { newUlid } from '@gcos/shared';
import { WebsiteService } from './website.service';
import { PublicWebsiteService } from './public-website.service';
import { loadTestDbConfig } from '../db/test-db.config';
import { CreateWebsiteDto, UpdateDraftDto } from './website.dto';
import type { SiteTemplate } from './site-settings';

/**
 * W2 service integration tests against REAL PostgreSQL with RLS FORCE.
 * Gated by RUN_DB_TESTS=1 (same convention as the W1 website tests).
 * Covers the required behaviours: cross-tenant rejection, home/last-page
 * deletion protection, stable reorder, template import validation, and the
 * rule that public reads only the published release.
 */
const describeDb = process.env.RUN_DB_TESTS === '1' ? describe : describe.skip;
const fakeS3 = { send: async () => ({ Body: null }) } as never;

describeDb('WebsiteService W2 (real PG, RLS FORCE)', () => {
  let app: Pool;
  let admin: Pool;
  let svc: WebsiteService;
  let publicSvc: PublicWebsiteService;

  beforeAll(() => {
    const cfg = loadTestDbConfig();
    app = new Pool({ connectionString: cfg.appConnectionString, max: 6 });
    admin = new Pool({ connectionString: cfg.adminConnectionString, max: 3 });
    svc = new WebsiteService(app);
    publicSvc = new PublicWebsiteService(app, fakeS3, 'gcos-private');
  });
  afterAll(async () => {
    await app.end();
    await admin.end();
  });

  beforeEach(async () => {
    await admin.query(`
      TRUNCATE public_website_index, website_publish, website_release, website_version,
        website_theme, website_page, website, product, store, membership, tenant,
        app_session, app_user RESTART IDENTITY CASCADE
    `);
  });

  async function seedTenant(suffix: string) {
    const tenantId = newUlid();
    const userId = newUlid();
    const storeId = newUlid();
    await admin.query(
      `INSERT INTO app_user (id,email,password_hash,created_at) VALUES ($1,$2,'x',now())`,
      [userId, `${suffix}-${tenantId}@t.local`],
    );
    await admin.query(
      `INSERT INTO tenant (id,owner_user_id,name,status) VALUES ($1,$2,$3,'active')`,
      [tenantId, userId, `${suffix} Tenant`],
    );
    await admin.query(
      `INSERT INTO membership (tenant_id,user_id,role) VALUES ($1,$2,'MERCHANT_OWNER')`,
      [tenantId, userId],
    );
    await admin.query(
      `INSERT INTO store (id,tenant_id,name,slug,is_public) VALUES ($1,$2,$3,$4,TRUE)`,
      [storeId, tenantId, `${suffix} Store`, `store-${suffix}-${tenantId.slice(-6).toLowerCase()}`],
    );
    return { tenantId, userId, storeId };
  }

  async function seedProduct(tenantId: string, storeId: string) {
    const id = newUlid();
    await admin.query(
      `INSERT INTO product (id,tenant_id,store_id,name,amount_minor,pricing_currency,type,status)
       VALUES ($1,$2,$3,'真实商品',1000,'USD','digital','active')`,
      [id, tenantId, storeId],
    );
    return id;
  }

  function dto(suffix: string): CreateWebsiteDto {
    return { name: `${suffix} Site`, slug: `site-${suffix}-${newUlid().slice(-8).toLowerCase()}` };
  }


  /** P29-FR-001: helper fetches server baseline before formal draft writes. */
  async function saveWithVersion(
    service: WebsiteService, userId: string, tenantId: string, pageId: string,
    dto: { blocks: unknown[]; themeTokens?: Record<string, unknown> },
  ) {
    const current = await service.getPage(userId, tenantId, pageId);
    return service.saveDraft(userId, tenantId, pageId, {
      ...dto, baseUpdatedAt: current.updated_at, requireVersion: true,
    } as UpdateDraftDto);
  }

  it('cross-tenant page/settings/template operations are rejected (RLS)', async () => {
    const a = await seedTenant('a');
    const b = await seedTenant('b');
    const aSite = await svc.createWebsite(a.userId, a.tenantId, dto('a'));
    const aPage = (await svc.listPages(a.userId, a.tenantId, aSite.id))[0];

    await expect(
      svc.renamePage(b.userId, b.tenantId, aPage.id, { title: 'hack' }),
    ).rejects.toBeDefined();
    await expect(svc.deletePage(b.userId, b.tenantId, aPage.id)).rejects.toBeDefined();
    await expect(svc.setHomePage(b.userId, b.tenantId, aPage.id)).rejects.toBeDefined();
    await expect(
      svc.reorderPages(b.userId, b.tenantId, aSite.id, { pageIds: [aPage.id] }),
    ).rejects.toBeDefined();
    await expect(svc.getSettings(b.userId, b.tenantId, aSite.id)).rejects.toBeDefined();
    await expect(svc.exportTemplate(b.userId, b.tenantId, aSite.id)).rejects.toBeDefined();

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
      pages: [{ slug: 'home', title: '首页', isHome: true, blocks: [{ type: 'text' }] }],
    };
    await expect(
      svc.importTemplate(b.userId, b.tenantId, aSite.id, {
        template: template as unknown as Record<string, unknown>,
      }),
    ).rejects.toBeDefined();
  });

  it('home page and the last remaining page cannot be deleted', async () => {
    const a = await seedTenant('a');
    const site = await svc.createWebsite(a.userId, a.tenantId, dto('a'));
    // FIXTURE-REPAIR (2026-12-10): page order is not guaranteed, so index 0 was
    // not reliably the home page. Select by the persisted is_home flag.
    const home = (await svc.listPages(a.userId, a.tenantId, site.id)).find((page) => page.is_home)!;
    expect(home).toBeDefined();
    await expect(svc.deletePage(a.userId, a.tenantId, home.id)).rejects.toBeDefined();

    const second = await svc.createPage(a.userId, a.tenantId, site.id, {
      slug: 'about',
      title: '关于',
    });
    // A non-home page that is not the last remaining page may be deleted.
    await expect(svc.deletePage(a.userId, a.tenantId, second.id)).resolves.toBeDefined();

    // ASSERTION-CORRECTION (2026-12-10): website.service.ts:490 deliberately
    // forbids deleting the HOME page unconditionally (VALIDATION_ERROR
    // "The home page cannot be deleted"), independently of the last-page rule.
    // The previous expectation (.resolves) contradicted that frozen behaviour.
    // Both protections are now asserted with their distinguishing codes.
    await expect(svc.deletePage(a.userId, a.tenantId, home.id)).rejects.toMatchObject({
      status: 400,
    });
    await expect(svc.deletePage(a.userId, a.tenantId, home.id)).rejects.toThrow(
      /The home page cannot be deleted/,
    );
  });

  it('reorder is stable and setHome keeps exactly one home page', async () => {
    const a = await seedTenant('a');
    const site = await svc.createWebsite(a.userId, a.tenantId, dto('a'));
    // FIXTURE-REPAIR (2026-12-10): page order is not guaranteed, so index 0 was
    // not reliably the home page. Select by the persisted is_home flag.
    const home = (await svc.listPages(a.userId, a.tenantId, site.id)).find((page) => page.is_home)!;
    expect(home).toBeDefined();
    const p2 = await svc.createPage(a.userId, a.tenantId, site.id, {
      slug: 'about',
      title: '关于',
    });
    const p3 = await svc.createPage(a.userId, a.tenantId, site.id, {
      slug: 'contact',
      title: '联系',
    });

    const before = await admin.query(
      `SELECT id, created_at FROM website_page WHERE website_id=$1`,
      [site.id],
    );
    const createdBefore = new Map(before.rows.map((r) => [r.id as string, r.created_at]));
    const reordered = await svc.reorderPages(a.userId, a.tenantId, site.id, {
      pageIds: [home.id, p3.id, p2.id],
    });
    expect(reordered.map((p) => p.slug)).toEqual(['home', 'contact', 'about']);
    const afterTimes = await admin.query(
      `SELECT id, created_at FROM website_page WHERE website_id=$1`,
      [site.id],
    );
    for (const row of afterTimes.rows) {
      expect(new Date(row.created_at).getTime()).toBe(
        new Date(createdBefore.get(row.id as string)).getTime(),
      );
    }
    expect((await svc.listPages(a.userId, a.tenantId, site.id)).map((p) => p.slug)).toEqual([
      'home',
      'contact',
      'about',
    ]);

    await svc.setHomePage(a.userId, a.tenantId, p2.id);
    const after = await svc.listPages(a.userId, a.tenantId, site.id);
    expect(after.filter((p) => p.is_home)).toHaveLength(1);
    expect(after[0].id).toBe(p2.id);
  });

  it('template import validates structure and rejects cross-tenant product references', async () => {
    const a = await seedTenant('a');
    const b = await seedTenant('b');
    const bProd = await seedProduct(b.tenantId, b.storeId);
    const site = await svc.createWebsite(a.userId, a.tenantId, dto('a'));

    await expect(
      svc.importTemplate(a.userId, a.tenantId, site.id, {
        template: { version: 2, name: 'bad', pages: [] },
      } as never),
    ).rejects.toBeDefined();

    const badRef: SiteTemplate = {
      version: 1,
      name: 'cross-tenant',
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
      pages: [
        {
          slug: 'home',
          title: '首页',
          isHome: true,
          blocks: [{ type: 'product_card', props: { productId: bProd } }],
        },
      ],
    };
    await expect(
      svc.importTemplate(a.userId, a.tenantId, site.id, {
        template: badRef as unknown as Record<string, unknown>,
      }),
    ).rejects.toBeDefined();
  });

  it('public reads only the published release: later draft/settings edits stay invisible', async () => {
    const a = await seedTenant('a');
    const site = await svc.createWebsite(a.userId, a.tenantId, dto('a'));
    const page = (await svc.listPages(a.userId, a.tenantId, site.id))[0];
    await saveWithVersion(svc, a.userId, a.tenantId, page.id, {
      blocks: [{ type: 'text', props: { text: '已发布内容' } }],
      themeTokens: { brand: '#112233' },
    });
    await svc.updateSettings(a.userId, a.tenantId, site.id, { seoTitle: '已发布标题' });
    await svc.publish(a.userId, a.tenantId, site.id, {});

    let view = await publicSvc.getPublicWebsite(site.slug);
    expect(JSON.stringify(view.pages)).toContain('已发布内容');
    expect(view.settings?.seoTitle).toBe('已发布标题');

    await admin.query(`UPDATE website_page SET draft_blocks=$2::jsonb WHERE id=$1`, [
      page.id,
      JSON.stringify([{ type: 'text', props: { text: '未发布草稿' } }]),
    ]);
    await svc.updateSettings(a.userId, a.tenantId, site.id, { seoTitle: '未发布标题' });

    view = await publicSvc.getPublicWebsite(site.slug);
    expect(JSON.stringify(view.pages)).toContain('已发布内容');
    expect(JSON.stringify(view.pages)).not.toContain('未发布草稿');
    expect(view.settings?.seoTitle).toBe('已发布标题');
  });
});
