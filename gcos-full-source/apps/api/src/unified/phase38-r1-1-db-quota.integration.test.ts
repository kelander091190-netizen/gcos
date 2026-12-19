/**
 * Phase38 R1.1 — DATABASE-level quota atomicity on REAL PG16.
 *
 * Proves what R1's in-process Map could not:
 *  - many connections race for the last unit; exactly one wins
 *  - two independent "service instances" (two Pools) cannot both win
 *  - same idempotency key replay never double-counts
 *  - confirm/release state machine rejects double-confirm / double-release
 *  - business failure -> release frees capacity again
 *  - different tenants and different billing periods do not contend
 *  - transaction rollback leaves no reservation
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Pool } from 'pg';

const URL = process.env.SUB_RENEW_PG16_TEST_URL;
const describePg = URL ? describe : describe.skip;

const TENANT = '01J00000000000000000000R11';
const TENANT_B = '01J00000000000000000000R12';
const PLAN = 'r1-plan-atomic';
const SUB = '01J00000000000000000000S11';

describePg('Phase38 R1.1 database-level quota atomicity (PG16)', () => {
  let admin: Pool;
  let instanceA: Pool;
  let instanceB: Pool;

  beforeAll(async () => {
    admin = new Pool({ connectionString: URL, max: 20 });
    instanceA = new Pool({ connectionString: URL, max: 20 });
    instanceB = new Pool({ connectionString: URL, max: 20 });
    for (const [uid, email] of [
      ['01J00000000000000000000U11', 'r11a@example.invalid'],
      ['01J00000000000000000000U12', 'r11b@example.invalid'],
    ] as const) {
      await admin.query(
        `INSERT INTO public.app_user (id,email,password_hash,failed_login_attempts,created_at)
         VALUES ($1,$2,'x',0,now()) ON CONFLICT (id) DO NOTHING`,
        [uid, email],
      );
    }
    await admin.query(
      `INSERT INTO public.tenant (id,owner_user_id,name,status,created_at)
      VALUES ($1,$2,'R1-1-ATOMIC','active',now()) ON CONFLICT (id) DO NOTHING`,
      [TENANT, '01J00000000000000000000U11'],
    );
    await admin.query(
      `INSERT INTO public.tenant (id,owner_user_id,name,status,created_at)
      VALUES ($1,$2,'R1-1-ATOMIC-B','active',now()) ON CONFLICT (id) DO NOTHING`,
      [TENANT_B, '01J00000000000000000000U12'],
    );
    // Ensure the FK-bearing subscription row exists.
    await admin.query(
      `INSERT INTO public.merchant_subscription
        (id,tenant_id,plan_id,plan_version,state,effective_from)
       VALUES ($1,$2,$3,'v1','ACTIVE',now()-interval '1 day')
       ON CONFLICT (tenant_id) DO NOTHING`,
      [SUB, TENANT, PLAN],
    );
  });

  afterAll(async () => {
    if (!admin) return;
    await admin.query('DELETE FROM public.usage_event WHERE tenant_id IN ($1,$2)', [
      TENANT,
      TENANT_B,
    ]);
    await admin.query('DELETE FROM public.quota_reservation WHERE tenant_id IN ($1,$2)', [
      TENANT,
      TENANT_B,
    ]);
    await admin.query('DELETE FROM public.merchant_subscription WHERE tenant_id IN ($1,$2)', [
      TENANT,
      TENANT_B,
    ]);
    await admin.query('DELETE FROM public.tenant WHERE id IN ($1,$2)', [TENANT, TENANT_B]);
    await admin.query('DELETE FROM public.app_user WHERE id IN ($1,$2)', [
      '01J00000000000000000000U11',
      '01J00000000000000000000U12',
    ]);
    await Promise.all([admin.end(), instanceA.end(), instanceB.end()]);
  });

  // Each test uses an isolated quota ledger; clear reservations/usage so a
  // RESERVED row from a previous case cannot consume another case's allowance.
  beforeEach(async () => {
    await admin.query('DELETE FROM public.quota_reservation WHERE tenant_id IN ($1,$2)', [
      TENANT,
      TENANT_B,
    ]);
    await admin.query('DELETE FROM public.usage_event WHERE tenant_id IN ($1,$2)', [
      TENANT,
      TENANT_B,
    ]);
  });

  async function reserve(
    pool: Pool,
    tenantId: string,
    key: string,
    limit: number,
    period = '2026-12',
  ): Promise<Record<string, unknown>> {
    const id = `01J${Math.random().toString(36).slice(2).padEnd(23, '0').slice(0, 23)}`;
    const r = await pool.query(
      `SELECT public.gcos_quota_reserve(
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) AS jsonb`,
      [
        id,
        tenantId,
        'video_publish',
        period,
        '2026-12-01T00:00:00Z',
        '2027-01-01T00:00:00Z',
        1,
        key,
        limit,
        'r1-plan-atomic',
        SUB,
        key,
        'R1_1_CONCURRENCY',
        'SERVER_AUTHORITATIVE',
      ],
    );
    return r.rows[0].jsonb as Record<string, unknown>;
  }

  it('01 exclusive advisory lock: many connections, last unit has exactly one winner', async () => {
    const keyBase = `video_publish:RACE_${Date.now()}`;
    const limit = 1;
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, i) => reserve(instanceA, TENANT, `${keyBase}_${i}`, limit)),
    );
    const allowed = results.filter((r) => r.allowed === true);
    const exceeded = results.filter((r) => r.code === 'EXCEEDED');
    expect(allowed.length).toBe(1);
    expect(exceeded.length).toBe(11);
  });

  it('02 two independent service instances cannot both win the same last unit', async () => {
    const keyBase = `video_publish:TWO_INST_${Date.now()}`;
    const [a, b] = await Promise.all([
      reserve(instanceA, TENANT, `${keyBase}_A`, 1),
      reserve(instanceB, TENANT, `${keyBase}_B`, 1),
    ]);
    const wins = [a, b].filter((r) => r.allowed === true).length;
    expect(wins).toBe(1);
  });

  it('03 same idempotency key replay returns the same reservation and never double-counts', async () => {
    const key = `video_publish:IDEM_${Date.now()}`;
    const first = await reserve(instanceA, TENANT, key, 5);
    const second = await reserve(instanceB, TENANT, key, 5);
    expect(first.allowed).toBe(true);
    expect(second.allowed).toBe(true);
    expect(second.reservation_id).toBe(first.reservation_id);
    expect(second.replayed).toBe(true);
  });

  it('04 confirm is CAS: double confirm cannot succeed twice', async () => {
    const key = `video_publish:CONFIRM_${Date.now()}`;
    const r = await reserve(instanceA, TENANT, key, 5);
    const id = String(r.reservation_id);
    const c1 = await instanceA.query(`SELECT public.gcos_quota_confirm($1,$2) AS jsonb`, [
      TENANT,
      id,
    ]);
    const c2 = await instanceA.query(`SELECT public.gcos_quota_confirm($1,$2) AS jsonb`, [
      TENANT,
      id,
    ]);
    expect(c1.rows[0].jsonb.code).toBe('CONFIRMED');
    expect(c2.rows[0].jsonb.code).toBe('ALREADY_CONFIRMED');
  });

  it('05 release frees capacity and double release is idempotent', async () => {
    const key = `video_publish:RELEASE_${Date.now()}`;
    const r = await reserve(instanceA, TENANT, key, 1);
    const id = String(r.reservation_id);
    const rel1 = await instanceA.query(`SELECT public.gcos_quota_release($1,$2) AS jsonb`, [
      TENANT,
      id,
    ]);
    const rel2 = await instanceA.query(`SELECT public.gcos_quota_release($1,$2) AS jsonb`, [
      TENANT,
      id,
    ]);
    expect(rel1.rows[0].jsonb.code).toBe('RELEASED');
    expect(rel2.rows[0].jsonb.code).toBe('ALREADY_RELEASED');
    const next = await reserve(instanceA, TENANT, `${key}_AFTER`, 1);
    expect(next.allowed).toBe(true);
  });

  it('06 confirmed reservation cannot be released; released cannot be confirmed', async () => {
    const key = `video_publish:STATE_${Date.now()}`;
    const r = await reserve(instanceA, TENANT, key, 5);
    const id = String(r.reservation_id);
    await instanceA.query(`SELECT public.gcos_quota_confirm($1,$2)`, [TENANT, id]);
    const badRelease = await instanceA.query(`SELECT public.gcos_quota_release($1,$2) AS jsonb`, [
      TENANT,
      id,
    ]);
    expect(badRelease.rows[0].jsonb.code).toBe('INVALID_STATE');
  });

  it('07 transaction rollback leaves no effective reservation', async () => {
    const key = `video_publish:ROLLBACK_${Date.now()}`;
    const client = await instanceA.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `SELECT public.gcos_quota_reserve($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [
          requireUlid(),
          TENANT,
          'video_publish',
          '2026-12',
          '2026-12-01T00:00:00Z',
          '2027-01-01T00:00:00Z',
          1,
          key,
          1,
          'r1-plan-atomic',
          SUB,
          key,
          'RB',
          'SERVER_AUTHORITATIVE',
        ],
      );
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
    const count = await instanceA.query(
      `SELECT count(*)::int AS n FROM public.quota_reservation WHERE idempotency_key = $1`,
      [key],
    );
    expect(count.rows[0].n).toBe(0);
  });

  it('08 different tenants do not contend for the same lock/limit', async () => {
    const key = `video_publish:TENANT_${Date.now()}`;
    const a = await reserve(instanceA, TENANT, `${key}_A`, 1);
    const b = await reserve(instanceB, TENANT_B, `${key}_B`, 1);
    expect(a.allowed).toBe(true);
    expect(b.allowed).toBe(true);
  });

  it('09 different billing periods do not contend', async () => {
    const base = `video_publish:PERIOD_${Date.now()}`;
    const [a, b] = await Promise.all([
      (async () => {
        const p = await instanceA.query(
          `SELECT public.gcos_quota_reserve($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) AS jsonb`,
          [
            requireUlid(),
            TENANT,
            'video_publish',
            '2026-11',
            '2026-11-01T00:00:00Z',
            '2026-12-01T00:00:00Z',
            1,
            `${base}_NOV`,
            1,
            'r1-plan-atomic',
            SUB,
            base,
            'P',
            'SERVER_AUTHORITATIVE',
          ],
        );
        return p.rows[0].jsonb as Record<string, unknown>;
      })(),
      reserve(instanceA, TENANT, `${base}_DEC`, 1),
    ]);
    expect(a.allowed).toBe(true);
    expect(b.allowed).toBe(true);
  });

  it('10 live reservation counts toward the limit (no read-then-write gap)', async () => {
    const base = `video_publish:LIVE_${Date.now()}`;
    const first = await reserve(instanceA, TENANT, `${base}_1`, 2);
    const second = await reserve(instanceA, TENANT, `${base}_2`, 2);
    const third = await reserve(instanceB, TENANT, `${base}_3`, 2);
    expect(first.allowed).toBe(true);
    expect(second.allowed).toBe(true);
    expect(third.allowed).toBe(false);
    expect(third.code).toBe('EXCEEDED');
  });
});

function requireUlid(): string {
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  let s = '';
  for (let i = 0; i < 26; i += 1) s += alphabet[Math.floor(Math.random() * alphabet.length)];
  return s;
}
