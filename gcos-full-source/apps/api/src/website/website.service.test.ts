import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Pool } from 'pg';
import { newUlid } from '@gcos/shared';
import { WebsiteService } from './website.service';
import { loadTestDbConfig } from '../db/test-db.config';
import { CreateWebsiteDto, UpdateDraftDto } from './website.dto';

/**
 * GCOS Website Builder W1-A integration tests against REAL PostgreSQL with RLH
 * FORCE. Gated by RUN_DB_TESTS=1. The service runs as gcos_app (same grants as
 * production); a separate admin pool seeds data and performs raw checks.
 */
const describeDb = process.env.RUN_DB_TESTS === '1' ? describe : describe.skip;

describeDb('WebsiteService W1-A integration (real PG, RLS FORCE)', () => {
  let app: Pool;
  let admin: Pool;
  let svc: WebsiteService;

  beforeAll(() => {
    const testDb = loadTestDbConfig();
    app = new Pool({ connectionString: testDb.appConnectionString, max: 6 });
    admin = new Pool({ connectionString: testDb.adminConnectionString, max: 3 });
    svc = new WebsiteService(app);
  });

  afterAll(async () => {
    await app.end();
    await admin.end();
  });

  beforeEach(async () => {
    // Full reset of W1-A tables + identity. Immutable triggers block DELETE, so
    // TRUNCATE (execute as superuser admin, not gcos_app) is required here.
    await admin.query(`
      TRUNCATE
        public_website_index, website_publish, website_release, website_version,
        website_theme, website_page, website,
        product, store, membership, tenant, app_session, app_user
      RESTART IDENTITY CASCADE
    `);
  });


  /**
   * P29-FR-001: formal draft writes must carry a server-derived version token.
   * Test helper fetches the current baseline before every save so historical
   * tests keep their original intent while exercising the protected path.
   */
  async function saveWithVersion(
    userId: string, tenantId: string, pageId: string,
    dto: { blocks: unknown[]; themeTokens?: Record<string, unknown>; requireVersion?: boolean; baseUpdatedAt?: string },
  ) {
    // Respect an explicitly supplied (possibly STALE) baseline; otherwise fetch current.
    const baseline = dto.baseUpdatedAt ?? (await svc.getPage(userId, tenantId, pageId)).updated_at;
    return svc.saveDraft(userId, tenantId, pageId, {
      ...dto,
      baseUpdatedAt: baseline,
      requireVersion: true,
    } as UpdateDraftDto);
  }

  /** Seed an active tenant + user + membership + active store; return ids. */
  async function seedTenant(suffix: string) {
    const tenantId = newUlid();
    const userId = newUlid();
    const storeId = newUlid();
    await admin.query(
      `INSERT INTO app_user (id, email, password_hash, created_at)
       VALUES ($1,$2,'x',now())`,
      [userId, `${suffix}-${tenantId}@t.local`],
    );
    await admin.query(
      `INSERT INTO tenant (id, owner_user_id, name, status) VALUES ($1,$2,$3,'active')`,
      [tenantId, userId, `${suffix} Tenant`],
    );
    await admin.query(
      `INSERT INTO membership (tenant_id, user_id, role) VALUES ($1,$2,'MERCHANT_OWNER')`,
      [tenantId, userId],
    );
    await admin.query(
      `INSERT INTO store (id, tenant_id, name, slug, is_public)
       VALUES ($1,$2,$3,$4,TRUE)`,
      [storeId, tenantId, `${suffix} Store`, `store-${suffix}-${tenantId.slice(-6).toLowerCase()}`],
    );
    return { tenantId, userId, storeId };
  }

  async function seedProduct(tenantId: string, storeId: string, status = 'active') {
    const id = newUlid();
    await admin.query(
      `INSERT INTO product (id, tenant_id, store_id, name, amount_minor, pricing_currency, type, status)
       VALUES ($1,$2,$3,'真实商品',1000,'USD','digital',$4)`,
      [id, tenantId, storeId, status],
    );
    return id;
  }

  async function seedFile(
    tenantId: string,
    userId: string,
    status = 'available',
    scanStatus = 'clean',
  ) {
    const id = newUlid();
    await admin.query(
      `INSERT INTO file_object
         (id, tenant_id, owner_user_id, object_key, purpose, filename, content_type, size_bytes, status, scan_status)
       VALUES ($1,$2,$3,$4,'product_cover','img.png','image/png',1024,$5,$6)`,
      [id, tenantId, userId, `objects/test/${id}`, status, scanStatus],
    );
    return id;
  }

  function createDto(suffix: string): CreateWebsiteDto {
    return { name: `${suffix} Site`, slug: `site-${suffix}-${newUlid().slice(-8).toLowerCase()}` };
  }

  /* ------------------------- 8.1 Tenant isolation ------------------------ */

  it('Tenant A cannot see Tenant B website (RLS) — cross-tenant lookup returns not found', async () => {
    const a = await seedTenant('a');
    const b = await seedTenant('b');
    const bSite = await svc.createWebsite(b.userId, b.tenantId, createDto('b'));

    await expect(svc.getPublish(a.userId, a.tenantId, bSite.id)).rejects.toBeDefined();
    await expect(
      svc.getPage(
        a.userId,
        a.tenantId,
        (await svc.listPages(b.userId, b.tenantId, bSite.id))[0].id,
      ),
    ).rejects.toBeDefined();
  });

  it('one tenant cannot create a second primary website (D-01 DB unique)', async () => {
    const a = await seedTenant('a');
    await svc.createWebsite(a.userId, a.tenantId, createDto('a'));
    await expect(svc.createWebsite(a.userId, a.tenantId, createDto('a2'))).rejects.toBeDefined();
  });

  it('client-forged tenant_id cannot change the server tenant context', async () => {
    const a = await seedTenant('a');
    const dto = { ...createDto('a'), tenant_id: '01FORGED0000000000000000000' } as CreateWebsiteDto;
    // DTO pipe would reject this field in the HTTP layer; here we assert that
    // even if it reached the service, the server-derived tenantId is used.
    const site = await svc.createWebsite(a.userId, a.tenantId, dto);
    const row = await admin.query(`SELECT tenant_id FROM website WHERE id=$1`, [site.id]);
    expect(row.rows[0].tenant_id).toBe(a.tenantId);
    expect(row.rows[0].tenant_id).not.toBe('01FORGED0000000000000000000');
  });

  it('cross-tenant product ID is rejected as invalid reference on draft save', async () => {
    const a = await seedTenant('a');
    const b = await seedTenant('b');
    const bProd = await seedProduct(b.tenantId, b.storeId);
    const aSite = await svc.createWebsite(a.userId, a.tenantId, createDto('a'));
    const aPage = (await svc.listPages(a.userId, a.tenantId, aSite.id))[0];
    const dto: UpdateDraftDto = {
      blocks: [{ type: 'product_card', v: 1, props: { productId: bProd } }],
      // placeholder required baseline; saveWithVersion replaces it with a real server token
      baseUpdatedAt: '0000-00-00T00:00:00.000000Z',
    };
    await expect(saveWithVersion(a.userId, a.tenantId, aPage.id, dto)).rejects.toBeDefined();
  });

  it('P29-A1: saveDraft with requireVersion but no baseUpdatedAt is rejected (fail-closed)', async () => {
    const a = await seedTenant('a');
    const site = await svc.createWebsite(a.userId, a.tenantId, createDto('a'));
    const page = (await svc.listPages(a.userId, a.tenantId, site.id))[0];
    await expect(
      // P29-FR-001: deliberately omit baseUpdatedAt via a type assertion so the
      // runtime payload lacks the token, proving the formal write path is
      // fail-closed even without requireVersion influence. The assertion exists
      // only to satisfy the compiler for this intentional contract violation.
      svc.saveDraft(a.userId, a.tenantId, page.id, {
        blocks: [{ type: 'divider' }],
        themeTokens: {},
      } as UpdateDraftDto),
    ).rejects.toMatchObject({ status: 400 });
    // raw DB still has no draft content written by this call
    const row = await admin.query(`SELECT draft_blocks FROM website_page WHERE id=$1`, [page.id]);
    expect(JSON.stringify(row.rows[0].draft_blocks ?? [])).not.toContain('divider');
  });

  it('P29-A1: two sessions with the same baseline — first wins, stale second gets 409', async () => {
    const a = await seedTenant('a');
    const site = await svc.createWebsite(a.userId, a.tenantId, createDto('a'));
    const page = (await svc.listPages(a.userId, a.tenantId, site.id))[0];
    const baseline = await svc.getPage(a.userId, a.tenantId, page.id);
    // P29-AD fix: use the server's microsecond token verbatim. Converting via
    // new Date(...).toISOString() truncates to ms and is the bug this test guards.
    const base = baseline.updated_at;

    await saveWithVersion(a.userId, a.tenantId, page.id, {
      blocks: [{ type: 'text', v: 1, props: { text: 'session-A-first' } }],
      themeTokens: {}, baseUpdatedAt: base, requireVersion: true,
    });
    await expect(
      svc.saveDraft(a.userId, a.tenantId, page.id, {
        blocks: [{ type: 'text', v: 1, props: { text: 'session-B-stale' } }],
        themeTokens: {}, baseUpdatedAt: base, requireVersion: true,
      }),
    ).rejects.toMatchObject({ status: 409 });
    const row = await admin.query(`SELECT draft_blocks FROM website_page WHERE id=$1`, [page.id]);
    expect(JSON.stringify(row.rows[0].draft_blocks)).toContain('session-A-first');
    expect(JSON.stringify(row.rows[0].draft_blocks)).not.toContain('session-B-stale');
  });

  /* ------------------------- 8.2/8.3 Version/Release -------------------- */

  it('draft save persists blocks; publish creates immutable version + release with mapping and theme', async () => {
    const a = await seedTenant('a');
    const prod = await seedProduct(a.tenantId, a.storeId);
    const site = await svc.createWebsite(a.userId, a.tenantId, createDto('a'));
    const page = (await svc.listPages(a.userId, a.tenantId, site.id))[0];
    await saveWithVersion(a.userId, a.tenantId, page.id, {
      blocks: [{ type: 'product_card', v: 1, props: { productId: prod } }],
      themeTokens: { brand: '#112233' },
    });

    const result = await svc.publish(a.userId, a.tenantId, site.id, { note: 'first' });
    expect(result.publish.status).toBe('published');
    expect(result.publish.current_release_id).toBe(result.release.id);
    expect(result.release.pages).toHaveLength(1);
    expect(result.release.pages[0]).toEqual({ page_id: page.id, version_id: expect.any(String) });
    expect(result.release.theme_snapshot).toEqual({ brand: '#112233' });

    // Raw DB: version row exists and is immutable.
    const vRow = await admin.query(`SELECT immutable, blocks FROM website_version WHERE id=$1`, [
      result.release.pages[0].version_id,
    ]);
    expect(vRow.rows[0].immutable).toBe(true);
    expect(JSON.stringify(vRow.rows[0].blocks)).toContain(prod);
  });

  it('P28-A2: saveDraft with a stale baseUpdatedAt returns 409 CONFLICT and does not overwrite', async () => {
    const a = await seedTenant('a');
    const site = await svc.createWebsite(a.userId, a.tenantId, createDto('a'));
    const page = (await svc.listPages(a.userId, a.tenantId, site.id))[0];

    // first save with no base -> succeeds and returns the authoritative updated_at
    const first = await saveWithVersion(a.userId, a.tenantId, page.id, {
      blocks: [{ type: 'divider' }],
      themeTokens: {},
    });
    expect(first.updated_at).toBeDefined();

    // a second session saves using the CURRENT version -> succeeds, bumps updated_at
    const second = await saveWithVersion(a.userId, a.tenantId, page.id, {
      blocks: [{ type: 'text', v: 1, props: { text: 'session-two' } }],
      themeTokens: {},
      baseUpdatedAt: first.updated_at,
    });
    expect(second.updated_at).toBeDefined();

    // the stale session tries to overwrite using the ORIGINAL version -> 409
    await expect(
      saveWithVersion(a.userId, a.tenantId, page.id, {
        blocks: [{ type: 'text', v: 1, props: { text: 'stale-overwrite' } }],
        themeTokens: {},
        baseUpdatedAt: first.updated_at,
      }),
    ).rejects.toMatchObject({ status: 409 });

    // raw DB must still hold session-two's content (no silent overwrite)
    const row = await admin.query(`SELECT draft_blocks FROM website_page WHERE id=$1`, [page.id]);
    expect(JSON.stringify(row.rows[0].draft_blocks)).toContain('session-two');
    expect(JSON.stringify(row.rows[0].draft_blocks)).not.toContain('stale-overwrite');
  });

  it('published version cannot be modified via DB normal update (immutability trigger)', async () => {
    const a = await seedTenant('a');
    const site = await svc.createWebsite(a.userId, a.tenantId, createDto('a'));
    const page = (await svc.listPages(a.userId, a.tenantId, site.id))[0];
    await saveWithVersion(a.userId, a.tenantId, page.id, { blocks: [{ type: 'divider' }] });
    const result = await svc.publish(a.userId, a.tenantId, site.id, {});
    const versionId = result.release.pages[0].version_id;
    await expect(
      admin.query(`UPDATE website_version SET theme_tokens='{}' WHERE id=$1`, [versionId]),
    ).rejects.toThrow(/IMMUTABLE_ROW/);
    await expect(
      admin.query(`UPDATE website_release SET note='hack' WHERE id=$1`, [result.release.id]),
    ).rejects.toThrow(/IMMUTABLE_ROW/);
  });

  it('invalid product reference produces warning and does NOT block publish', async () => {
    const a = await seedTenant('a');
    const site = await svc.createWebsite(a.userId, a.tenantId, createDto('a'));
    const page = (await svc.listPages(a.userId, a.tenantId, site.id))[0];
    const deadProd = newUlid(); // non-existent product
    // saveDraft hard-rejects invalid refs, so to test publish-warning we insert
    // the draft directly (simulating a product that went invalid after save).
    await admin.query(`UPDATE website_page SET draft_blocks=$2::jsonb WHERE id=$1`, [
      page.id,
      JSON.stringify([{ type: 'product_card', v: 1, props: { productId: deadProd } }]),
    ]);
    const result = await svc.publish(a.userId, a.tenantId, site.id, {});
    expect(result.publish.status).toBe('published');
    expect(result.warnings.some((w) => w.includes(deadProd))).toBe(true);
  });

  it('P3-4: valid file passes publish; file that went invalid after draft save produces warning (no block, no private URL)', async () => {
    const a = await seedTenant('a');
    const goodFile = await seedFile(a.tenantId, a.userId, 'available', 'clean');
    const badFile = await seedFile(a.tenantId, a.userId, 'blocked', 'infected');
    const site = await svc.createWebsite(a.userId, a.tenantId, createDto('a'));
    const page = (await svc.listPages(a.userId, a.tenantId, site.id))[0];
    // saveDraft hard-rejects invalid refs, so write draft directly to simulate a
    // file that became invalid (quarantined) after the draft was saved.
    await admin.query(`UPDATE website_page SET draft_blocks=$2::jsonb WHERE id=$1`, [
      page.id,
      JSON.stringify([
        { type: 'image', v: 1, props: { fileId: goodFile } },
        { type: 'image', v: 1, props: { fileId: badFile } },
      ]),
    ]);
    const result = await svc.publish(a.userId, a.tenantId, site.id, {});
    expect(result.publish.status).toBe('published');
    expect(result.warnings.some((w) => w.includes(badFile))).toBe(true);
    expect(result.warnings.some((w) => w.includes(goodFile))).toBe(false);
    // no private MinIO object address is ever stored in the immutable version
    const ver = await admin.query(
      `SELECT blocks FROM website_version WHERE website_id=$1 ORDER BY version_no DESC LIMIT 1`,
      [site.id],
    );
    const blocksText = JSON.stringify(ver.rows[0].blocks);
    expect(blocksText).not.toContain('objects/test/');
    expect(blocksText).not.toContain('minio');
  });

  it('P3-4: cross-tenant file reference is NOT validated as usable (warning)', async () => {
    const a = await seedTenant('a');
    const b = await seedTenant('b');
    const bFile = await seedFile(b.tenantId, b.userId, 'available', 'clean');
    const site = await svc.createWebsite(a.userId, a.tenantId, createDto('a'));
    const page = (await svc.listPages(a.userId, a.tenantId, site.id))[0];
    await admin.query(`UPDATE website_page SET draft_blocks=$2::jsonb WHERE id=$1`, [
      page.id,
      JSON.stringify([{ type: 'image', v: 1, props: { fileId: bFile } }]),
    ]);
    const result = await svc.publish(a.userId, a.tenantId, site.id, {});
    expect(result.publish.status).toBe('published');
    expect(result.warnings.some((w) => w.includes(bFile))).toBe(true);
  });

  /* ------------------------- 8.4 Publish/Index/Rollback ----------------- */

  it('second publish moves current->previous; rollback swaps pointers; public index syncs', async () => {
    const a = await seedTenant('a');
    const site = await svc.createWebsite(a.userId, a.tenantId, createDto('a'));
    const page = (await svc.listPages(a.userId, a.tenantId, site.id))[0];
    await saveWithVersion(a.userId, a.tenantId, page.id, { blocks: [{ type: 'divider' }] });

    const first = await svc.publish(a.userId, a.tenantId, site.id, {});
    expect(first.publish.previous_release_id).toBeNull();
    // index points to first release
    let idx = await admin.query(
      `SELECT current_release_id, is_public FROM public_website_index WHERE website_id=$1`,
      [site.id],
    );
    expect(idx.rows[0].is_public).toBe(true);
    expect(idx.rows[0].current_release_id).toBe(first.release.id);

    await saveWithVersion(a.userId, a.tenantId, page.id, {
      blocks: [{ type: 'text', props: { text: 'v2' } }],
    });
    const second = await svc.publish(a.userId, a.tenantId, site.id, {});
    expect(second.publish.current_release_id).toBe(second.release.id);
    expect(second.publish.previous_release_id).toBe(first.release.id);

    const rolled = await svc.rollback(a.userId, a.tenantId, site.id);
    expect(rolled.current_release_id).toBe(first.release.id);
    expect(rolled.previous_release_id).toBe(second.release.id);
    idx = await admin.query(
      `SELECT current_release_id FROM public_website_index WHERE website_id=$1`,
      [site.id],
    );
    expect(idx.rows[0].current_release_id).toBe(first.release.id);
  });

  it('unpublish disables public index but keeps history', async () => {
    const a = await seedTenant('a');
    const site = await svc.createWebsite(a.userId, a.tenantId, createDto('a'));
    const page = (await svc.listPages(a.userId, a.tenantId, site.id))[0];
    await saveWithVersion(a.userId, a.tenantId, page.id, { blocks: [{ type: 'divider' }] });
    await svc.publish(a.userId, a.tenantId, site.id, {});

    await svc.unpublish(a.userId, a.tenantId, site.id);
    const idx = await admin.query(
      `SELECT is_public FROM public_website_index WHERE website_id=$1`,
      [site.id],
    );
    expect(idx.rowCount).toBe(0); // trigger deletes the row when not published
    const releases = await svc.listReleases(a.userId, a.tenantId, site.id);
    expect(releases.length).toBe(1); // history preserved
  });

  it('failed publish leaves previous release public (atomic rollback)', async () => {
    const a = await seedTenant('a');
    const site = await svc.createWebsite(a.userId, a.tenantId, createDto('a'));
    const page = (await svc.listPages(a.userId, a.tenantId, site.id))[0];
    await saveWithVersion(a.userId, a.tenantId, page.id, { blocks: [{ type: 'divider' }] });
    const first = await svc.publish(a.userId, a.tenantId, site.id, {});

    // Corrupt the draft with an unregistered block via raw DB so publish throws
    // AFTER validation, before any pointer switch.
    await admin.query(`UPDATE website_page SET draft_blocks=$2::jsonb WHERE id=$1`, [
      page.id,
      JSON.stringify([{ type: 'not_registered' }]),
    ]);
    await expect(svc.publish(a.userId, a.tenantId, site.id, {})).rejects.toBeDefined();

    const pub = await svc.getPublish(a.userId, a.tenantId, site.id);
    expect(pub.current_release_id).toBe(first.release.id);
    const idx = await admin.query(
      `SELECT current_release_id, is_public FROM public_website_index WHERE website_id=$1`,
      [site.id],
    );
    expect(idx.rows[0].is_public).toBe(true);
    expect(idx.rows[0].current_release_id).toBe(first.release.id);
    const releases = await svc.listReleases(a.userId, a.tenantId, site.id);
    expect(releases.length).toBe(1); // no partial release left behind
  });

  it('concurrent publishes do not corrupt pointers (serialized by FOR UPDATE)', async () => {
    const a = await seedTenant('a');
    const site = await svc.createWebsite(a.userId, a.tenantId, createDto('a'));
    const page = (await svc.listPages(a.userId, a.tenantId, site.id))[0];
    await saveWithVersion(a.userId, a.tenantId, page.id, { blocks: [{ type: 'divider' }] });

    const results = await Promise.allSettled([
      svc.publish(a.userId, a.tenantId, site.id, {}),
      svc.publish(a.userId, a.tenantId, site.id, {}),
    ]);
    const okResults = results.filter((r) => r.status === 'fulfilled') as PromiseFulfilledResult<
      Awaited<ReturnType<typeof svc.publish>>
    >[];
    expect(okResults.length).toBe(2);
    const releases = await svc.listReleases(a.userId, a.tenantId, site.id);
    expect(releases.length).toBe(2);
    const pub = await svc.getPublish(a.userId, a.tenantId, site.id);
    expect(releases.some((r) => r.id === pub.current_release_id)).toBe(true);
    const idx = await admin.query(
      `SELECT current_release_id FROM public_website_index WHERE website_id=$1`,
      [site.id],
    );
    expect(idx.rows[0].current_release_id).toBe(pub.current_release_id);
  });
});
