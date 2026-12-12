import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Pool } from 'pg';
import { validate } from 'class-validator';
import { newUlid } from '@gcos/shared';
import { WebsiteService } from './website.service';
import { UpdateDraftDto } from './website.dto';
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
  let cfg: ReturnType<typeof loadTestDbConfig>;

  beforeAll(() => {
    cfg = loadTestDbConfig();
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
    });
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
    } as UpdateDraftDto)).rejects.toMatchObject({ status: 400 });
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
    } as UpdateDraftDto);
    await expect(svc.saveDraft(seed.userId, seed.tenantId, page.id, {
      blocks: [{ type: 'text', v: 1, props: { text: 'STALE' } }], themeTokens: {},
      baseUpdatedAt: base,
    } as UpdateDraftDto)).rejects.toMatchObject({ status: 409 });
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

    // FR-002 correction: a SINGLE checked-out client performs SET + both reads,
    // so the two timezone comparisons are guaranteed to run on the same physical
    // connection. Pool.query() could have used different connections before.
    const sql = `SELECT to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') tok
                 FROM website_page WHERE id=$1`;
    const client = await admin.connect();
    try {
      await client.query(`SET TIME ZONE 'UTC'`);
      const utc = await client.query(sql, [page.id]);
      await client.query(`SET TIME ZONE 'Asia/Shanghai'`);
      const sh = await client.query(sql, [page.id]);
      await client.query(`SET TIME ZONE 'UTC'`);
      expect(sh.rows[0].tok).toBe(utc.rows[0].tok);
      expect(sh.rows[0].tok).toBe(base);
    } finally { client.release(); }
  });

  /**
   * FR-002 correction (INDEPENDENT-AUDIT-FINAL-CORRECTION-003):
   * The previous "non-UTC" attempt called SET TIME ZONE on a throwaway client
   * that WebsiteService never used, so the service still ran on UTC pool
   * connections — the test could pass even if the fix were absent. Here a
   * DEDICATED pool is created with a startup `options=-c timezone=Asia/Shanghai`,
   * so EVERY connection the service obtains is genuinely non-UTC.
   */
  it('FR-002-POOL: real non-UTC service pool — SHOW TIME ZONE / 6-digit token / CAS / cross-pool token parity', async () => {
    const seed = await seedTenant('fr2pool');
    const { page } = await makeSite(seed);

    // Dedicated non-UTC app pool: timezone applied to every connection at startup.
    const shanghaiUrl = new URL(cfg.appConnectionString);
    shanghaiUrl.searchParams.set('options', '-c timezone=Asia/Shanghai');
    const appShanghai = new Pool({ connectionString: shanghaiUrl.toString(), max: 4 });
    const svcShanghai = new WebsiteService(appShanghai);

    try {
      // 1. Prove the SERVICE's OWN connections are non-UTC (not a throwaway client).
      const probe = await appShanghai.connect();
      try {
        const tz = await probe.query('SHOW TIME ZONE');
        expect(tz.rows[0].TimeZone).toBe('Asia/Shanghai');
      } finally { probe.release(); }

      // 2. getPage via the non-UTC service returns a 6-digit microsecond UTC token.
      const base = (await svcShanghai.getPage(seed.userId, seed.tenantId, page.id)).updated_at;
      expect(base).toMatch(/\.\d{6}Z$/);

      // 3-4. saveDraft with that token succeeds; second save with the returned token succeeds.
      const first = await svcShanghai.saveDraft(seed.userId, seed.tenantId, page.id, {
        blocks: [{ type: 'text', v: 1, props: { text: 'sh-first' } }], themeTokens: {}, baseUpdatedAt: base,
      } as UpdateDraftDto);
      expect(first.updated_at).toMatch(/\.\d{6}Z$/);
      const second = await svcShanghai.saveDraft(seed.userId, seed.tenantId, page.id, {
        blocks: [{ type: 'text', v: 1, props: { text: 'sh-second' } }], themeTokens: {}, baseUpdatedAt: first.updated_at,
      } as UpdateDraftDto);
      expect(second.updated_at).toMatch(/\.\d{6}Z$/);

      // 5. Old token still returns 409 (stale CAS under non-UTC service).
      await expect(svcShanghai.saveDraft(seed.userId, seed.tenantId, page.id, {
        blocks: [{ type: 'divider' }], themeTokens: {}, baseUpdatedAt: base,
      } as UpdateDraftDto)).rejects.toMatchObject({ status: 409 });

      // 6. UTC pool and Asia/Shanghai pool read the SAME row -> identical token.
      const utcToken = (await svc.getPage(seed.userId, seed.tenantId, page.id)).updated_at;
      const shToken = (await svcShanghai.getPage(seed.userId, seed.tenantId, page.id)).updated_at;
      expect(shToken).toBe(utcToken);
      expect(shToken).toMatch(/\.\d{6}Z$/);
    } finally { await appShanghai.end(); }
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
      } as UpdateDraftDto);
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
    } as UpdateDraftDto);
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

/**
 * FR-001 client/server contract (INDEPENDENT-AUDIT-FINAL-CORRECTION-003):
 * DTO-level validation of the required baseline. NOT DB-gated — this proves the
 * OpenAPI `required: true` / removed `@IsOptional()` contract directly.
 */
describe('Phase29 FR-001 DTO contract (no DB required)', () => {
  function makeDto(): UpdateDraftDto {
    const dto = new UpdateDraftDto();
    dto.blocks = [{ type: 'divider' }];
    return dto;
  }

  it('baseUpdatedAt is REQUIRED at the boundary: missing -> validation error on baseUpdatedAt', async () => {
    const errors = await validate(makeDto() as UpdateDraftDto);
    const field = errors.find((e) => e.property === 'baseUpdatedAt');
    expect(field).toBeDefined();
    expect(field!.constraints).toBeDefined();
    expect(Object.keys(field!.constraints ?? {}).length).toBeGreaterThan(0);
  });

  it('blank baseUpdatedAt also fails; a valid server token passes validation', async () => {
    const blank = makeDto() as UpdateDraftDto;
    blank.baseUpdatedAt = '';
    const blankErrors = await validate(blank);
    expect(blankErrors.find((e) => e.property === 'baseUpdatedAt')).toBeDefined();

    const ok = makeDto() as UpdateDraftDto;
    ok.baseUpdatedAt = '2026-01-02T03:04:05.123456Z';
    const okErrors = await validate(ok);
    expect(okErrors.find((e) => e.property === 'baseUpdatedAt')).toBeUndefined();
  });

  it('requireVersion is optional/compatibility-only; its absence never affects baseline validation', async () => {
    const withoutFlag = makeDto() as UpdateDraftDto;
    withoutFlag.baseUpdatedAt = '2026-01-02T03:04:05.123456Z';
    const errorsNoFlag = await validate(withoutFlag);
    expect(errorsNoFlag.find((e) => e.property === 'baseUpdatedAt')).toBeUndefined();
    expect(errorsNoFlag.find((e) => e.property === 'requireVersion')).toBeUndefined();

    const withFlag = makeDto() as UpdateDraftDto;
    withFlag.baseUpdatedAt = '2026-01-02T03:04:05.123456Z';
    withFlag.requireVersion = false; // even an explicit false cannot disable the baseline
    const errorsFlag = await validate(withFlag);
    expect(errorsFlag.find((e) => e.property === 'baseUpdatedAt')).toBeUndefined();
    expect(errorsFlag.find((e) => e.property === 'requireVersion')).toBeUndefined();
  });
});
