import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Pool } from 'pg';
import { newUlid } from '@gcos/shared';
import { WebsiteService } from './website.service';
import { PublicWebsiteService } from './public-website.service';
import { loadTestDbConfig } from '../db/test-db.config';
import { CreateWebsiteDto, UpdateDraftDto } from './website.dto';

/**
 * GCOS Website Builder W1-C — PublicWebsiteService integration tests against
 * REAL PostgreSQL (RLS FORCE), gated by RUN_DB_TESTS=1. The S3 client is stubbed
 * (no MinIO required) so authorization / data-boundary logic is verifiable even
 * while the MinIO image is unavailable; IMAGE PIXELS are NOT validated here and
 * are reported separately (BLOCKED) in the delivery report.
 */
const describeDb = process.env.RUN_DB_TESTS === '1' ? describe : describe.skip;

const fakeS3 = {
  send: async () => ({ Body: null }),
} as never;

describeDb('PublicWebsiteService W1-C integration (real PG, RLS FORCE)', () => {
  let app: Pool;
  let admin: Pool;
  let merchant: WebsiteService;
  let publicSvc: PublicWebsiteService;

  beforeAll(() => {
    const testDb = loadTestDbConfig();
    app = new Pool({ connectionString: testDb.appConnectionString, max: 6 });
    admin = new Pool({ connectionString: testDb.adminConnectionString, max: 3 });
    merchant = new WebsiteService(app);
    publicSvc = new PublicWebsiteService(app, fakeS3, 'gcos-private');
  });

  afterAll(async () => {
    await app.end();
    await admin.end();
  });

  beforeEach(async () => {
    await admin.query(`
      TRUNCATE
        public_website_index, website_publish, website_release, website_version,
        website_theme, website_page, website,
        product, file_object, store, membership, tenant, app_session, app_user
      RESTART IDENTITY CASCADE
    `);
  });

  async function seedTenant(suffix: string, status = 'active') {
    const tenantId = newUlid();
    const userId = newUlid();
    const storeId = newUlid();
    await admin.query(
      `INSERT INTO app_user (id, email, password_hash, created_at) VALUES ($1,$2,'x',now())`,
      [userId, `${suffix}-${tenantId}@t.local`],
    );
    await admin.query(`INSERT INTO tenant (id, owner_user_id, name, status) VALUES ($1,$2,$3,$4)`, [
      tenantId,
      userId,
      `${suffix} Tenant`,
      status,
    ]);
    await admin.query(
      `INSERT INTO membership (tenant_id, user_id, role) VALUES ($1,$2,'MERCHANT_OWNER')`,
      [tenantId, userId],
    );
    await admin.query(
      `INSERT INTO store (id, tenant_id, name, slug, is_public) VALUES ($1,$2,$3,$4,TRUE)`,
      [storeId, tenantId, `${suffix} Store`, `store-${suffix}-${tenantId.slice(-6).toLowerCase()}`],
    );
    return { tenantId, userId, storeId };
  }

  async function seedProduct(tenantId: string, storeId: string, status = 'active') {
    const id = newUlid();
    await admin.query(
      `INSERT INTO product (id, tenant_id, store_id, name, amount_minor, pricing_currency, type, status)
       VALUES ($1,$2,$3,$4,9900,'USD','digital',$5)`,
      [id, tenantId, storeId, `真实商品-${id.slice(-4)}`, status],
    );
    return id;
  }

  async function seedQualifiedFile(
    tenantId: string,
    userId: string,
    status = 'available',
    scan = 'clean',
  ) {
    const id = newUlid();
    const finalKey = `final/${id}`;
    await admin.query(
      `INSERT INTO file_object
         (id, tenant_id, owner_user_id, object_key, purpose, filename, content_type, size_bytes,
          status, scan_status, final_object_key, final_version_id)
       VALUES ($1,$2,$3,$4,'product_cover','img.png','image/png',1024,$5,$6,$7,$8)`,
      [id, tenantId, userId, `objects/in/${id}`, status, scan, finalKey, `v-${id}`],
    );
    return { id, finalKey };
  }

  function createDto(suffix: string): CreateWebsiteDto {
    return { name: `${suffix} Site`, slug: `site-${suffix}-${newUlid().slice(-8).toLowerCase()}` };
  }

  async function setupPublishedSite(
    opts: {
      tenantSuffix?: string;
      tenantStatus?: string;
      blocks?: unknown[];
      theme?: Record<string, string>;
    } = {},
  ) {
    const t = await seedTenant(opts.tenantSuffix ?? 'a', opts.tenantStatus ?? 'active');
    const site = await merchant.createWebsite(
      t.userId,
      t.tenantId,
      createDto(opts.tenantSuffix ?? 'a'),
    );
    const page = (await merchant.listPages(t.userId, t.tenantId, site.id))[0];
    await saveWithVersion(merchant, t.userId, t.tenantId, page.id, {
      blocks: opts.blocks ?? [{ type: 'text', v: 1, props: { text: 'hello' } }],
      themeTokens: opts.theme ?? { brand: '#112233' },
    });
    const result = await merchant.publish(t.userId, t.tenantId, site.id, {});
    return { ...t, site, page, result, slug: site.slug };
  }

  /* ------------------------- Published site readable -------------------- */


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

  it('A published website is readable anonymously; only public fields are returned', async () => {
    const s = await setupPublishedSite({
      blocks: [{ type: 'text', v: 1, props: { text: '公开内容' } }],
    });
    const view = await publicSvc.getPublicWebsite(s.slug);
    expect(view.slug).toBe(s.slug);
    expect(view.name).toBe(s.site.name);
    expect(view.theme.brand).toBe('#112233');
    expect(view.pages).toHaveLength(1);
    expect(view.pages[0].blocks[0].props?.text).toBe('公开内容');
    // No internal / sensitive fields leak.
    const json = JSON.stringify(view);
    for (const banned of [
      'tenant_id',
      'website_id',
      'release_id',
      'version_id',
      'page_id',
      'draft_blocks',
      'note',
      'objects/',
      'minio',
      'current_release_id',
    ]) {
      expect(json).not.toContain(banned);
    }
  });

  /* ------------------------- Unpublished / missing ---------------------- */

  it('An unpublished (never published) website is not readable (fail-closed 404)', async () => {
    const t = await seedTenant('a');
    const site = await merchant.createWebsite(t.userId, t.tenantId, createDto('a'));
    await expect(publicSvc.getPublicWebsite(site.slug)).rejects.toBeDefined();
  });

  it('Unpublish removes public access immediately', async () => {
    const s = await setupPublishedSite();
    expect((await publicSvc.getPublicWebsite(s.slug)).pages).toHaveLength(1);
    await merchant.unpublish(s.userId, s.tenantId, s.site.id);
    await expect(publicSvc.getPublicWebsite(s.slug)).rejects.toBeDefined();
  });

  it('A suspended tenant website is not publicly readable', async () => {
    const s = await setupPublishedSite({ tenantStatus: 'suspended' });
    await expect(publicSvc.getPublicWebsite(s.slug)).rejects.toBeDefined();
  });

  /* ------------------------- Draft isolation ---------------------------- */

  it('Editing the draft after publish does NOT change public content', async () => {
    const s = await setupPublishedSite({
      blocks: [{ type: 'text', v: 1, props: { text: '旧版本' } }],
    });
    // Mutate draft directly (simulating editor autosave) but do NOT publish.
    await admin.query(`UPDATE website_page SET draft_blocks=$2::jsonb WHERE id=$1`, [
      s.page.id,
      JSON.stringify([{ type: 'text', v: 1, props: { text: '未发布的新版本' } }]),
    ]);
    const view = await publicSvc.getPublicWebsite(s.slug);
    expect(JSON.stringify(view.pages)).toContain('旧版本');
    expect(JSON.stringify(view.pages)).not.toContain('未发布的新版本');
  });

  it('Re-publish reflects the new release; rollback reflects the rolled-back release', async () => {
    const s = await setupPublishedSite({ blocks: [{ type: 'text', v: 1, props: { text: 'v1' } }] });
    // Publish v2.
    await saveWithVersion(merchant, s.userId, s.tenantId, s.page.id, {
      blocks: [{ type: 'text', v: 1, props: { text: 'v2' } }],
    });
    await merchant.publish(s.userId, s.tenantId, s.site.id, {});
    let view = await publicSvc.getPublicWebsite(s.slug);
    expect(JSON.stringify(view.pages)).toContain('v2');
    expect(JSON.stringify(view.pages)).not.toContain('v1');

    // Rollback -> previous release (v1) becomes public again.
    await merchant.rollback(s.userId, s.tenantId, s.site.id);
    view = await publicSvc.getPublicWebsite(s.slug);
    expect(JSON.stringify(view.pages)).toContain('v1');
    expect(JSON.stringify(view.pages)).not.toContain('v2');
  });

  /* ------------------------- Wrong / forged release --------------------- */

  it('A release belonging to another website is rejected even if the id is known', async () => {
    const a = await setupPublishedSite({ tenantSuffix: 'a' });
    const b = await setupPublishedSite({ tenantSuffix: 'b' });
    // Point A's public index at B's release id directly (simulating tamper).
    await admin.query(`UPDATE public_website_index SET current_release_id=$2 WHERE slug=$1`, [
      a.slug,
      b.result.release.id,
    ]);
    await expect(publicSvc.getPublicWebsite(a.slug)).rejects.toBeDefined();
  });

  /* ------------------------- Cross-tenant -------------------------------- */

  it('Tenant B cannot read Tenant A website by slug guess', async () => {
    const a = await setupPublishedSite({ tenantSuffix: 'a' });
    // There is no tenant parameter on the public API; the only key is slug.
    // A different slug (or unknown slug) is simply not public.
    await expect(publicSvc.getPublicWebsite(`${a.slug}-other`)).rejects.toBeDefined();
    // The resolved tenant is always the index owner, never a caller input.
    const view = await publicSvc.getPublicWebsite(a.slug);
    expect(view.slug).toBe(a.slug);
  });

  /* ------------------------- Real product data --------------------------- */

  it('Product blocks resolve to REAL active products with authoritative price', async () => {
    const t = await seedTenant('a');
    const prod = await seedProduct(t.tenantId, t.storeId);
    const site = await merchant.createWebsite(t.userId, t.tenantId, createDto('a'));
    const page = (await merchant.listPages(t.userId, t.tenantId, site.id))[0];
    await saveWithVersion(merchant, t.userId, t.tenantId, page.id, {
      blocks: [{ type: 'product_card', v: 1, props: { productId: prod, price: '0.01' } }],
    });
    await merchant.publish(t.userId, t.tenantId, site.id, {});

    const view = await publicSvc.getPublicWebsite(site.slug);
    // The forged client price never survives; real price comes from product.
    expect(JSON.stringify(view.pages)).not.toContain('0.01');
    expect(view.products).toHaveLength(1);
    expect(view.products[0].id).toBe(prod);
    expect(view.products[0].amount_minor).toBe(9900);
    expect(view.products[0].pricing_currency).toBe('USD');
    expect(view.products[0].status).toBe('active');
    // P1 unified money contract: exponent + display string + status.
    expect(view.products[0].currency_exponent).toBe(2);
    expect(view.products[0].display_amount).toBe('$99.00');
    expect(view.products[0].amount_status).toBe('OK');
  });

  it('A product that went inactive after publish is not shown', async () => {
    const t = await seedTenant('a');
    const prod = await seedProduct(t.tenantId, t.storeId, 'active');
    const site = await merchant.createWebsite(t.userId, t.tenantId, createDto('a'));
    const page = (await merchant.listPages(t.userId, t.tenantId, site.id))[0];
    await saveWithVersion(merchant, t.userId, t.tenantId, page.id, {
      blocks: [{ type: 'product_card', v: 1, props: { productId: prod } }],
    });
    await merchant.publish(t.userId, t.tenantId, site.id, {});
    expect((await publicSvc.getPublicWebsite(site.slug)).products).toHaveLength(1);

    await admin.query(`UPDATE product SET status='archived' WHERE id=$1`, [prod]);
    expect((await publicSvc.getPublicWebsite(site.slug)).products).toHaveLength(0);
  });

  it('Cross-tenant product never appears in the public catalog', async () => {
    const a = await seedTenant('a');
    const b = await seedTenant('b');
    const bProd = await seedProduct(b.tenantId, b.storeId);
    const site = await merchant.createWebsite(a.userId, a.tenantId, createDto('a'));
    const page = (await merchant.listPages(a.userId, a.tenantId, site.id))[0];
    // Insert reference by raw DB (draft save would reject it) then publish.
    await admin.query(`UPDATE website_page SET draft_blocks=$2::jsonb WHERE id=$1`, [
      page.id,
      JSON.stringify([{ type: 'product_card', v: 1, props: { productId: bProd } }]),
    ]);
    await merchant.publish(a.userId, a.tenantId, site.id, {});
    const view = await publicSvc.getPublicWebsite(site.slug);
    expect(view.products).toHaveLength(0);
    expect(JSON.stringify(view.products)).not.toContain(bProd);
  });

  /* ------------------------- File / image boundary ---------------------- */

  it('Only qualified (available+clean+final) referenced files appear in image_ids', async () => {
    const t = await seedTenant('a');
    const good = await seedQualifiedFile(t.tenantId, t.userId);
    const blocked = await seedQualifiedFile(t.tenantId, t.userId, 'blocked', 'infected');
    const site = await merchant.createWebsite(t.userId, t.tenantId, createDto('a'));
    const page = (await merchant.listPages(t.userId, t.tenantId, site.id))[0];
    await admin.query(`UPDATE website_page SET draft_blocks=$2::jsonb WHERE id=$1`, [
      page.id,
      JSON.stringify([
        { type: 'image', v: 1, props: { fileId: good.id } },
        { type: 'image', v: 1, props: { fileId: blocked.id } },
      ]),
    ]);
    await merchant.publish(t.userId, t.tenantId, site.id, {});

    const view = await publicSvc.getPublicWebsite(site.slug);
    expect(view.image_ids).toContain(good.id);
    expect(view.image_ids).not.toContain(blocked.id);
    const json = JSON.stringify(view);
    expect(json).not.toContain(good.finalKey); // no internal object path
    expect(json).not.toContain('minio');
  });

  it('A file that becomes unqualified after publish is dropped from image_ids immediately', async () => {
    const t = await seedTenant('a');
    const file = await seedQualifiedFile(t.tenantId, t.userId);
    const site = await merchant.createWebsite(t.userId, t.tenantId, createDto('a'));
    const page = (await merchant.listPages(t.userId, t.tenantId, site.id))[0];
    await admin.query(`UPDATE website_page SET draft_blocks=$2::jsonb WHERE id=$1`, [
      page.id,
      JSON.stringify([{ type: 'image', v: 1, props: { fileId: file.id } }]),
    ]);
    await merchant.publish(t.userId, t.tenantId, site.id, {});
    expect((await publicSvc.getPublicWebsite(site.slug)).image_ids).toContain(file.id);

    await admin.query(
      `UPDATE file_object SET status='blocked', scan_status='infected' WHERE id=$1`,
      [file.id],
    );
    expect((await publicSvc.getPublicWebsite(site.slug)).image_ids).not.toContain(file.id);
  });

  it('Unauthorized / cross-tenant / non-referenced files are NOT resolvable by the image proxy', async () => {
    const a = await seedTenant('a');
    const b = await seedTenant('b');
    const bFile = await seedQualifiedFile(b.tenantId, b.userId);
    const unrefAFile = await seedQualifiedFile(a.tenantId, a.userId); // tenant A but not referenced
    const site = await merchant.createWebsite(a.userId, a.tenantId, createDto('a'));
    const page = (await merchant.listPages(a.userId, a.tenantId, site.id))[0];
    await saveWithVersion(merchant, a.userId, a.tenantId, page.id, {
      blocks: [{ type: 'divider' }],
    });
    await merchant.publish(a.userId, a.tenantId, site.id, {});

    await expect(publicSvc.resolvePublicImage(site.slug, bFile.id)).rejects.toBeDefined();
    await expect(publicSvc.resolvePublicImage(site.slug, unrefAFile.id)).rejects.toBeDefined();
    await expect(publicSvc.resolvePublicImage(site.slug, newUlid())).rejects.toBeDefined();
  });

  it('Unknown / unsafe blocks in a tampered snapshot are skipped, not executed', async () => {
    const s = await setupPublishedSite();
    // Simulate a tampered immutable snapshot via admin (superuser). The public
    // service must re-validate and skip unknown/unsafe nodes while still serving
    // the valid ones — the site must not crash and no script text is emitted.
    const versionId = newUlid();
    const releaseId = newUlid();
    await admin.query(
      `INSERT INTO website_version
         (id, tenant_id, website_id, page_id, version_no, blocks, theme_tokens, immutable)
       VALUES ($1,$2,$3,$4,99,$5::jsonb,'{}'::jsonb,TRUE)`,
      [
        versionId,
        s.tenantId,
        s.site.id,
        s.page.id,
        JSON.stringify([
          { type: 'not_registered', props: {} },
          { type: 'text', v: 1, props: { text: '安全的文本' } },
          { type: 'button', v: 1, props: { label: 'x', href: 'javascript:alert(1)' } },
        ]),
      ],
    );
    await admin.query(
      `INSERT INTO website_release
         (id, tenant_id, website_id, release_no, pages, theme_snapshot, immutable)
       VALUES ($1,$2,$3,99,$4::jsonb,'{}'::jsonb,TRUE)`,
      [
        releaseId,
        s.tenantId,
        s.site.id,
        JSON.stringify([{ page_id: s.page.id, version_id: versionId }]),
      ],
    );
    await admin.query(`UPDATE public_website_index SET current_release_id=$2 WHERE slug=$1`, [
      s.slug,
      releaseId,
    ]);

    const view = await publicSvc.getPublicWebsite(s.slug);
    expect(view.pages).toHaveLength(1);
    expect(view.pages[0].blocks).toHaveLength(1); // only the safe text block
    const json = JSON.stringify(view);
    expect(json).toContain('安全的文本');
    expect(json).not.toContain('javascript:');
    expect(json).not.toContain('not_registered');
  });
});
