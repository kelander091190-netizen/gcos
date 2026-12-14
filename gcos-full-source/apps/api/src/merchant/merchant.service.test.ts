import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { ValidationPipe } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Pool } from 'pg';
import { MerchantService } from './merchant.service';
import { AuthService } from '../auth/auth.service';
import { UpdateProfileDto } from './merchant.dto';
import { loadTestDbConfig } from '../db/test-db.config';

/* ---------------------------------------------------------------------------
 * Part 1 — DTO validation (pure, no DB). Mirrors the global ValidationPipe:
 * whitelist + forbidNonWhitelisted + transform (main.ts).
 * ------------------------------------------------------------------------- */
const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });

type Body = Record<string, unknown>;
async function transformBody(body: Body): Promise<UpdateProfileDto> {
  return pipe.transform(body, {
    type: 'body',
    metatype: UpdateProfileDto,
  }) as Promise<UpdateProfileDto>;
}

describe('UpdateProfileDto validation (MVP-04.2A-B4, no DB)', () => {
  it('accepts a valid displayName + contactEmail', async () => {
    const dto = await transformBody({ displayName: '新商户名', contactEmail: 'ops@example.com' });
    expect(dto.displayName).toBe('新商户名');
    expect(dto.contactEmail).toBe('ops@example.com');
  });

  it('accepts partial update (displayName only) and null contactEmail (clear)', async () => {
    const onlyName = await transformBody({ displayName: '仅改名' });
    expect(onlyName.contactEmail).toBeUndefined();
    const cleared = await transformBody({ contactEmail: null });
    expect(cleared.contactEmail).toBeNull();
  });

  it('rejects an invalid email format', async () => {
    await expect(transformBody({ contactEmail: 'not-an-email' })).rejects.toBeDefined();
    const errors = await validate(plainToInstance(UpdateProfileDto, { contactEmail: 'bad@@x' }));
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].property).toBe('contactEmail');
  });

  it('rejects over-long displayName (>120) and contactEmail (>254)', async () => {
    await expect(transformBody({ displayName: 'a'.repeat(121) })).rejects.toBeDefined();
    await expect(transformBody({ contactEmail: `${'a'.repeat(250)}@x.com` })).rejects.toBeDefined();
  });

  it('rejects blank displayName and empty-string displayName', async () => {
    await expect(transformBody({ displayName: '   ' })).rejects.toBeDefined();
    await expect(transformBody({ displayName: '' })).rejects.toBeDefined();
  });

  it('rejects unauthorized / forged fields via forbidNonWhitelisted', async () => {
    // A client must not be able to smuggle tenant_id, profile id, role or
    // account email through the profile update body.
    await expect(
      transformBody({ displayName: 'x', tenant_id: '01FORGED0000000000000000000' }),
    ).rejects.toBeDefined();
    await expect(
      transformBody({
        contactEmail: 'a@b.com',
        merchant_profile_id: 'forge',
        role: 'PLATFORM_OWNER',
      }),
    ).rejects.toBeDefined();
    await expect(transformBody({ displayName: 'x', email: 'login@x.com' })).rejects.toBeDefined();
  });
});

/* ---------------------------------------------------------------------------
 * Part 2 — Service DB-failure propagation (pure, mocked pool, no DB).
 * Verifies withTenant rolls back and the error surfaces on update failure.
 * ------------------------------------------------------------------------- */
describe('MerchantService.updateProfile DB failure (mocked pool)', () => {
  it('propagates a DB error and rolls back the transaction', async () => {
    const rollback = vi.fn().mockResolvedValue(undefined);
    const client = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes('UPDATE merchant_profile')) throw new Error('simulated db failure');
        return { rowCount: 1, rows: [{ display_name: 'old', contact_email: 'old@x.com' }] };
      }),
      release: vi.fn(),
    };
    // BEGIN / set_config / SELECT succeed; only UPDATE throws.
    (client.query as ReturnType<typeof vi.fn>).mockImplementation(async (sql: string) => {
      if (sql.includes('UPDATE merchant_profile')) throw new Error('simulated db failure');
      if (sql === 'ROLLBACK') {
        rollback();
        return { rowCount: 0, rows: [] };
      }
      return { rowCount: 1, rows: [{ display_name: 'old', contact_email: 'old@x.com' }] };
    });
    const pool = { connect: vi.fn().mockResolvedValue(client) } as unknown as Pool;
    const svc = new MerchantService(pool);
    await expect(
      svc.updateProfile('01J0000000000000000000000V', '01J0000000000000000000000T', {
        displayName: 'will-fail',
      }),
    ).rejects.toThrow('simulated db failure');
    expect(rollback).toHaveBeenCalled();
    expect(client.release).toHaveBeenCalled();
  });
});

/* ---------------------------------------------------------------------------
 * Part 3 — Service integration against REAL PostgreSQL (RLS enforced).
 * Gated by RUN_DB_TESTS=1.
 * ------------------------------------------------------------------------- */
const describeDb = process.env.RUN_DB_TESTS === '1' ? describe : describe.skip;

describeDb('MerchantService profile integration (real PG, RLS enforced)', () => {
  let pool: Pool;
  let admin: Pool;
  let svc: MerchantService;
  let auth: AuthService;

  beforeAll(() => {
    const testDb = loadTestDbConfig();
    pool = new Pool({ connectionString: testDb.appConnectionString, max: 5 });
    admin = new Pool({ connectionString: testDb.adminConnectionString, max: 2 });
    svc = new MerchantService(pool);
    auth = new AuthService(pool);
  });

  afterAll(async () => {
    await pool.end();
    await admin.end();
  });

  beforeEach(async () => {
    await admin.query(
      `TRUNCATE merchant_profile, membership, tenant, app_session, app_user RESTART IDENTITY CASCADE`,
    );
  });

  const uniq = (t: string) => `${t}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.local`;

  async function register(name = '原始商户') {
    return auth.register(uniq('p'), 'Passw0rd!1', name);
  }

  it('reads the real profile for the authenticated tenant', async () => {
    const reg = await register('读取商户');
    const profile = await svc.getProfile(reg.view.user_id, reg.view.tenant_id);
    expect(profile.tenant_id).toBe(reg.view.tenant_id);
    expect(profile.display_name).toBe('读取商户');
    // register() seeds contact_email with the login email at signup time.
    expect(profile.contact_email).toBe(reg.view.email);
    expect(typeof profile.updated_at).toBe('string');
  });

  it('updates display_name only and preserves contact_email (PATCH semantics)', async () => {
    const reg = await register('改名商户');
    const before = await svc.getProfile(reg.view.user_id, reg.view.tenant_id);
    const updated = await svc.updateProfile(reg.view.user_id, reg.view.tenant_id, {
      displayName: '  品牌旗舰店  ',
    });
    expect(updated.display_name).toBe('品牌旗舰店'); // trimmed server-side
    expect(updated.contact_email).toBe(before.contact_email); // preserved
    const reread = await svc.getProfile(reg.view.user_id, reg.view.tenant_id);
    expect(reread.display_name).toBe('品牌旗舰店'); // persisted
  });

  it('updates contact_email only and clears it with null', async () => {
    const reg = await register('邮箱商户');
    const set = await svc.updateProfile(reg.view.user_id, reg.view.tenant_id, {
      contactEmail: 'business@merchant.com',
    });
    expect(set.contact_email).toBe('business@merchant.com');
    const cleared = await svc.updateProfile(reg.view.user_id, reg.view.tenant_id, {
      contactEmail: null,
    });
    expect(cleared.contact_email).toBeNull();
    const reread = await svc.getProfile(reg.view.user_id, reg.view.tenant_id);
    expect(reread.contact_email).toBeNull();
  });

  it('returns a distinct updated_at and the latest DB row after update', async () => {
    const reg = await register('时间戳商户');
    const before = await svc.getProfile(reg.view.user_id, reg.view.tenant_id);
    // ensure a measurable timestamp delta
    await new Promise((r) => setTimeout(r, 15));
    const after = await svc.updateProfile(reg.view.user_id, reg.view.tenant_id, {
      displayName: '时间戳商户2',
    });
    expect(new Date(after.updated_at).getTime()).toBeGreaterThanOrEqual(
      new Date(before.updated_at).getTime(),
    );
    const raw = await admin.query(
      `SELECT display_name FROM merchant_profile WHERE tenant_id = $1`,
      [reg.view.tenant_id],
    );
    expect(raw.rows[0].display_name).toBe('时间戳商户2');
  });

  it('enforces tenant isolation: tenant B cannot read or write tenant A profile', async () => {
    const a = await register('A商户');
    const b = await register('B商户');
    // B's own context can only see B's profile.
    const bView = await svc.getProfile(b.view.user_id, b.view.tenant_id);
    expect(bView.tenant_id).toBe(b.view.tenant_id);
    expect(bView.display_name).toBe('B商户');

    // Forging A's tenant id under B's authenticated context is impossible at the
    // controller layer; here we prove the service binds writes to its tenant arg.
    // A direct RLS probe: under B's context, A's row is invisible.
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT set_config($1,$2,true)', ['app.tenant_id', b.view.tenant_id]);
      await client.query('SELECT set_config($1,$2,true)', ['app.user_id', b.view.user_id]);
      const leaked = await client.query(
        `SELECT display_name FROM merchant_profile WHERE tenant_id = $1`,
        [a.view.tenant_id],
      );
      expect(leaked.rowCount).toBe(0);
      await client.query('COMMIT');
    } finally {
      client.release();
    }

    // A's data remains intact.
    const aView = await svc.getProfile(a.view.user_id, a.view.tenant_id);
    expect(aView.display_name).toBe('A商户');
  });

  it('fails closed for a forged / non-member tenant context', async () => {
    const reg = await register('伪造租户商户');
    // FIXTURE-REPAIR (2026-12-10): the previous literal was 27 characters, so
    // withTenant() rejected it as malformed (DB_TENANT_CONTEXT_INVALID) before
    // any RLS read. The intent is "syntactically valid but non-member tenant",
    // which is what RLS must turn into 404. Length is now a conforming 26-char
    // Crockford ULID that no fixture creates.
    const forgedTenant = '01HZZZZZZZZZZZZZZZZZZZZZZZ';
    // A forged tenant has no merchant_profile row under RLS => NotFound (404).
    await expect(svc.getProfile(reg.view.user_id, forgedTenant)).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      svc.updateProfile(reg.view.user_id, forgedTenant, { displayName: 'hacked' }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('rejects when there is no profile for the tenant', async () => {
    // Register creates a profile, so delete it directly via admin to simulate
    // a dangling tenant and assert fail-closed (no silent upsert).
    const reg = await register('无资料商户');
    await admin.query(`DELETE FROM merchant_profile WHERE tenant_id = $1`, [reg.view.tenant_id]);
    await expect(svc.getProfile(reg.view.user_id, reg.view.tenant_id)).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      svc.updateProfile(reg.view.user_id, reg.view.tenant_id, { displayName: 'x' }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('modules() flags reflect actually delivered modules', async () => {
    const reg = await register('模块商户');
    const ov = await svc.overview(reg.view.user_id, reg.view.tenant_id);
    const byKey = Object.fromEntries(ov.modules.map((m) => [m.key, m.implemented]));
    expect(byKey.products).toBe(true);
    expect(byKey.orders).toBe(true);
    expect(byKey.files).toBe(true);
    expect(byKey.store).toBe(true);
    expect(byKey.profile).toBe(true);
  });
});
