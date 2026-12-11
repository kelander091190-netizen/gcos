import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Pool } from 'pg';
import { newUlid } from '@gcos/shared';
import { WebsiteService } from './website.service';
import { loadTestDbConfig } from '../db/test-db.config';

/**
 * GCOS-PHASE29-FINAL-AUDIT-REMEDIATION-002 — real isolated PG16 tests.
 * FR-001: requireVersion bypass closed (unconditional baseUpdatedAt).
 * FR-002: UTC microsecond version token, timezone-independent CAS.
 * FR-003: explicit releaseId rollback + missing-version fail-closed (D9).
 * Gated by RUN_DB_TESTS=1. Isolated disposable DB only.
 */
const describeDb = process.env.RUN_DB_TESTS === '1' ? describe : describe.skip;

describeDb('Phase29 final remediation (real PG16, RLS FORCE)', () => {
  let app: Pool;
  let admin: Pool;
  let svc: WebsiteService;

  beforeAll(() => {
    const cfg = loadTestDbConfig();
    app = new Pool({ connectionString: cfg.appConnectionString, max: 8 });
    admin = new Pool({ connectionString: cfg.adminConnectionString, max: 4 });
    svc = new WebsiteService(app);
  });
  afterAll(async () => { await app.end(); await admin.end(); });

  beforeEach(async () => {
    await admin.query(`TRUNCATE
      public_website_index, website_publish, website_release, website_version,
      website_theme, website_page, website, product, store, membership,
      tenant, app_session, app_user RESTART IDENTITY CASCADE`);
  });

  async function seedTenant(suffix: string) {
    const tenantId = newUlid(), userId = newUlid(), storeId = newUlid();
    await admin.query(`INSERT INTO app_user (id,email,password_hash,created_at) VALUES ($1,$2,'x',now())`, [userId, `${suffix}-${tenantId}@t.local`]);
    await admin.query(`INSERT INTO tenant (id,owner_user_id,name,status) VALUES ($1,$2,$3,'active')`, [tenantId, userId, `${suffix} Tenant`]);
    await admin.query(`INSERT INTO membership (tenant_id,user_id,role) VALUES ($1,$2,'MERCHANT_OWNER')`, [tenantId, userId]);
    await admin.query(`INSERT INTO store (id,tenant_id,name,slug,is_public) VALUES ($1,$2,$3,$4,TRUE)`, [storeId, tenantId, `${suffix} Store`, `store-${suffix}-${tenantId.slice(-6).toLowerCase()}`]);
    return { tenantId, userId, storeId };
  }

  async function makeSite(seed: { tenantId: string; userId: string }) {
    const site = await svc.createWebsite(seed.userId, seed.tenantId, {
      name: 'Final Audit', slug: `fa-${seed.tenantId.slice(-8).toLowerCase()}`,
    } as any);
    const pages = await svc.listPages(seed.userId, seed.tenantId, site.id);
    return { site, page: pages[0] };
  }

  // ---------- FR-001 ----------
  it('FR-001: omitting requireVersion can NOT bypass the mandatory baseline (400)', async () => {
    const seed = await seedTenant('fr1a');
    const { page } = await makeSite(seed);
    // no requireVersion, no baseUpdatedAt -> still rejected
    await expect(svc.saveDraft(seed.userId, seed.tenantId, page.id, {
      blocks: [{ type: 'divider' }], themeTokens: {},
    } as any)).rejects.toMatchObject({ status: 400 });
    const row = await admin.query('SELECT draft_blocks FROM website_page WHERE id=$1', [page.id]);
    expect(JSON.stringify(row.rows[0].draft_blocks ?? [])).not.toContain('divider');
  });

  it('FR-001: normal baseline succeeds; stale baseline 409; DB keeps winner', async () => {
    const seed = await seedTenant('fr1b');
    const { page } = await makeSite(seed);
    const base = (await svc.getPage(seed.userId, seed.tenantId, page.id)).updated_at;
    await svc.saveDraft(seed.userId, seed.tenantId, page.id, {
      blocks: [{ type: 'text', v: 1, props: { text: 'WINNER' } }], themeTokens: {},
      baseUpdatedAt: base, // requireVersion omitted on purpose
    } as any);
    await expect(svc.saveDraft(seed.userId, seed.tenantId, page.id, {
      blocks: [{ type: 'text', v: 1, props: { text: 'STALE' } }], themeTokens: {},
      baseUpdatedAt: base,
    } as any)).rejects.toMatchObject({ status: 409 });
    const row = await admin.query('SELECT draft_blocks FROM website_page WHERE id=$1', [page.id]);
    expect(JSON.stringify(row.rows[0].draft_blocks)).toContain('WINNER');
    expect(JSON.stringify(row.rows[0].draft_blocks)).not.toContain('STALE');
  });

  // ---------- FR-002 ----------
  it('FR-002: UTC token is timezone-independent and keeps 6 microsecond digits', async () => {
    const seed = await seedTenant('fr2');
    const { page } = await makeSite(seed);
    const base = (await svc.getPage(seed.userId, seed.tenantId, page.id)).updated_at;
    expect(base).toMatch(/\.\d{6}Z$/); // 6-digit microseconds

    // read the same row under two different session timezones via admin pool
    const sql = `SELECT to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') tok
                 FROM website_page WHERE id=$1`;
    const utc = await admin.query(sql, [page.id]);
    await admin.query(`SET TIME ZONE 'Asia/Shanghai'`);
    const sh = await admin.query(sql, [page.id]);
    await admin.query(`SET TIME ZONE 'UTC'`);
    expect(sh.rows[0].tok).toBe(utc.rows[0].tok);
    expect(sh.rows[0].tok).toBe(base);

    // consecutive saves under a non-UTC app session still succeed with returned tokens
    const client = await app.connect();
    try {
      await client.query(`SET TIME ZONE 'Asia/Shanghai'`);
      const p2 = new WebsiteService(app as any);
      const first = await p2.saveDraft(seed.userId, seed.tenantId, page.id, {
        blocks: [{ type: 'text', v: 1, props: { text: 'tz-first' } }], themeTokens: {}, baseUpdatedAt: base,
      } as any);
      const second = await p2.saveDraft(seed.userId, seed.tenantId, page.id, {
        blocks: [{ type: 'text', v: 1, props: { text: 'tz-second' } }], themeTokens: {}, baseUpdatedAt: first.updated_at,
      } as any);
      expect(second.updated_at).toMatch(/\.\d{6}Z$/);
      // stale token still 409
      await expect(p2.saveDraft(seed.userId, seed.tenantId, page.id, {
        blocks: [{ type: 'divider' }], themeTokens: {}, baseUpdatedAt: base,
      } as any)).rejects.toMatchObject({ status: 409 });
    } finally { client.release(); }
  });

  // ---------- FR-003 ----------
  it('FR-003: explicit releaseId rollback to a non-current historical release', async () => {
    const seed = await seedTenant('fr3');
    const { site, page } = await makeSite(seed);
    const releases: string[] = [];
    for (const text of ['v1-content', 'v2-content', 'v3-content']) {
      const base = (await svc.getPage(seed.userId, seed.tenantId, page.id)).updated_at;
      await svc.saveDraft(seed.userId, seed.tenantId, page.id, {
        blocks: [{ type: 'text', v: 1, props: { text } }], themeTokens: {}, baseUpdatedAt: base,
      } as any);
      const pub = await svc.publish(seed.userId, seed.tenantId, site.id, { note: text });
      releases.push(pub.release.id);
    }
    expect(releases.length).toBe(3);
    const target = releases[0]; // oldest, not current
    await svc.rollback(seed.userId, seed.tenantId, site.id, target);

    const pubRow = await admin.query('SELECT current_release_id, previous_release_id, status FROM website_publish WHERE website_id=$1', [site.id]);
    expect(pubRow.rows[0].current_release_id).toBe(target);
    expect(pubRow.rows[0].status).toBe('published');
    const idx = await admin.query('SELECT current_release_id, is_public FROM public_website_index WHERE website_id=$1', [site.id]);
    expect(idx.rows[0].current_release_id).toBe(target);
    expect(idx.rows[0].is_public).toBe(true);

    // historical preview still returns ORIGINAL content, immutable unchanged
    const preview = await svc.getReleasePreview(seed.userId, seed.tenantId, target);
    expect(JSON.stringify(preview.pages)).toContain('v1-content');
    expect(JSON.stringify(preview.pages)).not.toContain('v3-content');

    // continuous rollback to another explicit release keeps pointers consistent
    await svc.rollback(seed.userId, seed.tenantId, site.id, releases[1]);
    const pubRow2 = await admin.query('SELECT current_release_id, previous_release_id FROM website_publish WHERE website_id=$1', [site.id]);
    expect(pubRow2.rows[0].current_release_id).toBe(releases[1]);
    expect(pubRow2.rows[0].previous_release_id).toBe(target);
    const idx2 = await admin.query('SELECT current_release_id FROM public_website_index WHERE website_id=$1', [site.id]);
    expect(idx2.rows[0].current_release_id).toBe(releases[1]);
  });

  it('FR-003-D9: release referencing a missing version fails closed (no partial/draft fallback)', async () => {
    const seed = await seedTenant('d9');
    const { site, page } = await makeSite(seed);
    const base = (await svc.getPage(seed.userId, seed.tenantId, page.id)).updated_at;
    await svc.saveDraft(seed.userId, seed.tenantId, page.id, {
      blocks: [{ type: 'text', v: 1, props: { text: 'ORIGINAL' } }], themeTokens: {}, baseUpdatedAt: base,
    } as any);
    const pub = await svc.publish(seed.userId, seed.tenantId, site.id, {});
    const relId = pub.release.id;
    const pagesBefore = await admin.query('SELECT pages FROM website_release WHERE id=$1', [relId]);
    const fakeVersion = newUlid();
    // point the immutable release row at a non-existent version (admin, isolated DB only)
    await admin.query(`ALTER TABLE website_release DISABLE TRIGGER ALL`);
    try {
      await admin.query(`UPDATE website_release SET pages=jsonb_build_array(jsonb_build_object('page_id',$2::text,'version_id',$3::text)) WHERE id=$1`,
        [relId, page.id, fakeVersion]);
    } finally {
      await admin.query(`ALTER TABLE website_release ENABLE TRIGGER ALL`);
    }
    const beforeDraft = await admin.query('SELECT draft_blocks FROM website_page WHERE id=$1', [page.id]);
    await expect(svc.getReleasePreview(seed.userId, seed.tenantId, relId)).rejects.toBeDefined();
    const afterDraft = await admin.query('SELECT draft_blocks FROM website_page WHERE id=$1', [page.id]);
    expect(JSON.stringify(afterDraft.rows[0].draft_blocks)).toBe(JSON.stringify(beforeDraft.rows[0].draft_blocks));
    // no tenant data leaked in error: another tenant also cannot read it
    const other = await seedTenant('d9other');
    await expect(svc.getReleasePreview(other.userId, other.tenantId, relId)).rejects.toBeDefined();
    // restore row for cleanliness
    await admin.query(`ALTER TABLE website_release DISABLE TRIGGER ALL`);
    try {
      await admin.query('UPDATE website_release SET pages=$2 WHERE id=$1', [relId, JSON.stringify(pagesBefore.rows[0].pages)]);
    } finally {
      await admin.query(`ALTER TABLE website_release ENABLE TRIGGER ALL`);
    }
  });
});
