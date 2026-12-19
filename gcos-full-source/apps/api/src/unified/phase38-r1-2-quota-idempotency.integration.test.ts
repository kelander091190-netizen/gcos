/**
 * Phase38 R1.2 — database quota idempotency, concurrency and expiry on REAL PG16.
 *
 * Requires SUB_RENEW_PG16_TEST_URL (a fully migrated isolated PG16 database).
 * Skipped entirely when the variable is absent, so the default unit run stays
 * deterministic. Every case uses two INDEPENDENT Pools to model two service
 * instances racing against the same database-level guarantees.
 *
 * Proves:
 *  - 24 concurrent same-key reserves: no 23505 escapes, exactly one row exists,
 *    every allowed response carries the SAME reservation_id (replayed=true).
 *  - the same key with different business fields is IDEMPOTENCY_CONFLICT.
 *  - gcos_meter_and_confirm matches the FULL key exactly and its CONFIRMED
 *    replay carries a successful confirm object with usage_inserted=0.
 *  - gcos_quota_release_by_key is tenant/metric/businessRef safe and exact.
 *  - expire only ages old RESERVED rows; it preserves CONFIRMED and reservations
 *    backing an ACTIVE media_distribution, and repeated sweeps are idempotent.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Pool } from 'pg';

const URL = process.env.SUB_RENEW_PG16_TEST_URL;
const describePg = URL ? describe : describe.skip;

const TENANT = '01J0000000000000000000R12A';
const TENANT_B = '01J0000000000000000000R12B';
const USER_A = '01J0000000000000000000R12U';
const USER_B = '01J0000000000000000000R12V';
const PLAN = 'r1-plan-atomic';
const SUB = '01J0000000000000000000R12S';
const METRIC = 'video_publish';
const PERIOD = '2026-12';
const START = '2026-12-01T00:00:00Z';
const END = '2027-01-01T00:00:00Z';

function ulid(): string {
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  let s = '';
  for (let i = 0; i < 26; i += 1) s += alphabet[Math.floor(Math.random() * alphabet.length)];
  return s;
}

interface ReserveOverrides {
  metric?: string;
  businessRef?: string;
  quantity?: number;
  limit?: number;
  billingPeriod?: string;
}

describePg('Phase38 R1.2 quota idempotency + expiry (PG16)', () => {
  let admin: Pool;
  let instanceA: Pool;
  let instanceB: Pool;

  beforeAll(async () => {
    // Two independent pools model two application instances.
    admin = new Pool({ connectionString: URL, max: 20 });
    instanceA = new Pool({ connectionString: URL, max: 30 });
    instanceB = new Pool({ connectionString: URL, max: 30 });
    for (const [uid, email] of [
      [USER_A, 'r12a@example.invalid'],
      [USER_B, 'r12b@example.invalid'],
    ] as const) {
      await admin.query(
        `INSERT INTO public.app_user (id,email,password_hash,failed_login_attempts,created_at)
         VALUES ($1,$2,'x',0,now()) ON CONFLICT (id) DO NOTHING`,
        [uid, email],
      );
    }
    for (const [tid, owner] of [
      [TENANT, USER_A],
      [TENANT_B, USER_B],
    ] as const) {
      await admin.query(
        `INSERT INTO public.tenant (id,owner_user_id,name,status,created_at)
         VALUES ($1,$2,'R1-2-IDEM','active',now()) ON CONFLICT (id) DO NOTHING`,
        [tid, owner],
      );
      await admin.query(
        `INSERT INTO public.merchant_subscription
          (id,tenant_id,plan_id,plan_version,state,effective_from)
         VALUES ($1,$2,$3,'v1','ACTIVE',now()-interval '1 day')
         ON CONFLICT (tenant_id) DO NOTHING`,
        [ulid(), tid, PLAN],
      );
    }
  });

  afterAll(async () => {
    if (!admin) return;
    const tenants = [TENANT, TENANT_B];
    await admin.query('DELETE FROM public.usage_event WHERE tenant_id = ANY($1)', [tenants]);
    await admin.query('DELETE FROM public.media_distribution WHERE tenant_id = ANY($1)', [tenants]);
    await admin.query('DELETE FROM public.quota_reservation WHERE tenant_id = ANY($1)', [tenants]);
    await admin.query('DELETE FROM public.merchant_subscription WHERE tenant_id = ANY($1)', [
      tenants,
    ]);
    await admin.query('DELETE FROM public.tenant WHERE id = ANY($1)', [tenants]);
    await admin.query('DELETE FROM public.app_user WHERE id = ANY($1)', [[USER_A, USER_B]]);
    await Promise.all([admin.end(), instanceA.end(), instanceB.end()]);
  });

  beforeEach(async () => {
    const tenants = [TENANT, TENANT_B];
    await admin.query('DELETE FROM public.quota_reservation WHERE tenant_id = ANY($1)', [tenants]);
    await admin.query('DELETE FROM public.usage_event WHERE tenant_id = ANY($1)', [tenants]);
    await admin.query('DELETE FROM public.media_distribution WHERE tenant_id = ANY($1)', [tenants]);
  });

  async function reserve(
    pool: Pool,
    key: string,
    tenant = TENANT,
    overrides: ReserveOverrides = {},
  ): Promise<Record<string, unknown>> {
    const metric = overrides.metric ?? METRIC;
    const businessRef = overrides.businessRef ?? key;
    const r = await pool.query(
      `SELECT public.gcos_quota_reserve(
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) AS jsonb`,
      [
        ulid(),
        tenant,
        metric,
        overrides.billingPeriod ?? PERIOD,
        START,
        END,
        overrides.quantity ?? 1,
        key,
        overrides.limit ?? 1000,
        PLAN,
        SUB,
        businessRef,
        'R1_2_IDEM',
        'SERVER_AUTHORITATIVE',
      ],
    );
    return r.rows[0].jsonb as Record<string, unknown>;
  }

  it('01 twenty-four concurrent same-key reserves return one row and one reservation_id', async () => {
    const key = `${METRIC}:RACE_${Date.now()}`;
    const ref = `SAME_REF_${Date.now()}`;
    // 24 concurrent calls across two independent Pools. No 23505 / SQL error
    // may escape — the function must resolve the race internally.
    const settled = await Promise.allSettled(
      Array.from({ length: 24 }, (_, i) =>
        reserve(i % 2 === 0 ? instanceA : instanceB, key, TENANT, { businessRef: ref }),
      ),
    );
    expect(settled.every((r) => r.status === 'fulfilled')).toBe(true);
    const decisions = settled.map(
      (r) => (r as PromiseFulfilledResult<Record<string, unknown>>).value,
    );
    const allowed = decisions.filter((d) => d.allowed === true);
    expect(allowed.length).toBe(24);
    const ids = new Set(allowed.map((d) => String(d.reservation_id)));
    expect(ids.size).toBe(1);
    expect(decisions.some((d) => d.replayed === true)).toBe(true);
    const rows = await admin.query(
      `SELECT id, state FROM public.quota_reservation WHERE tenant_id = $1 AND idempotency_key = $2`,
      [TENANT, key],
    );
    expect(rows.rows.length).toBe(1);
    expect(rows.rows[0].id).toBe([...ids][0]);
  });

  it('02 same key with different business fields is IDEMPOTENCY_CONFLICT', async () => {
    const key = `${METRIC}:CONFLICT_${Date.now()}`;
    const first = await reserve(instanceA, key, TENANT, { businessRef: 'REF_ORIGINAL', limit: 50 });
    expect(first.allowed).toBe(true);
    const differentRef = await reserve(instanceA, key, TENANT, {
      businessRef: 'REF_OTHER',
      limit: 50,
    });
    expect(differentRef.allowed).toBe(false);
    expect(differentRef.code).toBe('IDEMPOTENCY_CONFLICT');
    const differentQty = await reserve(instanceB, key, TENANT, {
      businessRef: 'REF_ORIGINAL',
      quantity: 2,
      limit: 50,
    });
    expect(differentQty.code).toBe('IDEMPOTENCY_CONFLICT');
    const differentLimit = await reserve(instanceA, key, TENANT, {
      businessRef: 'REF_ORIGINAL',
      limit: 51,
    });
    expect(differentLimit.code).toBe('IDEMPOTENCY_CONFLICT');
    const count = await admin.query(
      `SELECT count(*)::int AS n FROM public.quota_reservation WHERE idempotency_key = $1`,
      [key],
    );
    expect(count.rows[0].n).toBe(1);
  });

  it('03 meter_and_confirm matches the full key and its confirmed replay is ok with a confirm object', async () => {
    const ref = `METER_${Date.now()}`;
    const key = `${METRIC}:${ref}`;
    const r = await reserve(instanceA, key, TENANT, { businessRef: ref, limit: 50 });
    expect(r.allowed).toBe(true);
    const eventId = `evt_${Date.now()}`;
    const first = await instanceA.query(
      `SELECT public.gcos_meter_and_confirm($1,$2,$3,$4) AS jsonb`,
      [TENANT, key, eventId, new Date().toISOString()],
    );
    const d1 = first.rows[0].jsonb as Record<string, unknown>;
    expect(d1.ok).toBe(true);
    expect(d1.event_id).toBe(eventId);
    expect(d1.metric).toBe(METRIC);
    expect((d1.confirm as Record<string, unknown>).ok).toBe(true);
    expect(['CONFIRMED', 'ALREADY_CONFIRMED']).toContain(
      (d1.confirm as Record<string, unknown>).code,
    );
    const replay = await instanceB.query(
      `SELECT public.gcos_meter_and_confirm($1,$2,$3,$4) AS jsonb`,
      [TENANT, key, eventId, new Date().toISOString()],
    );
    const d2 = replay.rows[0].jsonb as Record<string, unknown>;
    expect(d2.ok).toBe(true);
    expect(d2.usage_inserted).toBe(0);
    expect((d2.confirm as Record<string, unknown>).ok).toBe(true);
    expect(['CONFIRMED', 'ALREADY_CONFIRMED']).toContain(
      (d2.confirm as Record<string, unknown>).code,
    );
    // A truncated key must NOT match via suffix LIKE.
    const bad = await instanceA.query(
      `SELECT public.gcos_meter_and_confirm($1,$2,$3,$4) AS jsonb`,
      [TENANT, `wrongmetric:${ref}`, `evt_bad_${Date.now()}`, new Date().toISOString()],
    );
    expect(bad.rows[0].jsonb.code).toBe('RESERVATION_NOT_FOUND');
  });

  it('04 release_by_key releases a RESERVED row, is idempotent, and refuses a CONFIRMED row', async () => {
    const ref = `RELEASE_${Date.now()}`;
    const key = `${METRIC}:${ref}`;
    await reserve(instanceA, key, TENANT, { businessRef: ref, limit: 50 });
    const rel1 = await instanceA.query(`SELECT public.gcos_quota_release_by_key($1,$2) AS jsonb`, [
      TENANT,
      key,
    ]);
    expect(rel1.rows[0].jsonb.ok).toBe(true);
    expect(rel1.rows[0].jsonb.code).toBe('RELEASED');
    const rel2 = await instanceB.query(`SELECT public.gcos_quota_release_by_key($1,$2) AS jsonb`, [
      TENANT,
      key,
    ]);
    expect(rel2.rows[0].jsonb.ok).toBe(true);
    const missing = await instanceA.query(
      `SELECT public.gcos_quota_release_by_key($1,$2) AS jsonb`,
      [TENANT, `${METRIC}:NO_SUCH_${Date.now()}`],
    );
    expect(missing.rows[0].jsonb.ok).toBe(true);
    expect(missing.rows[0].jsonb.code).toBe('NO_RESERVATION');

    const ref2 = `RELEASE_CONFIRMED_${Date.now()}`;
    const key2 = `${METRIC}:${ref2}`;
    const r2 = await reserve(instanceA, key2, TENANT, { businessRef: ref2, limit: 50 });
    await instanceA.query(`SELECT public.gcos_quota_confirm($1,$2)`, [TENANT, r2.reservation_id]);
    const rel3 = await instanceA.query(`SELECT public.gcos_quota_release_by_key($1,$2) AS jsonb`, [
      TENANT,
      key2,
    ]);
    expect(rel3.rows[0].jsonb.ok).toBe(false);
    expect(rel3.rows[0].jsonb.code).toBe('INVALID_STATE');
  });

  it('05 expire ages only old RESERVED rows, preserves CONFIRMED and active media, and is idempotent', async () => {
    const now = Date.now();
    // (a) plain stale RESERVED -> must EXPIRE
    const staleRef = `STALE_${now}`;
    const staleKey = `${METRIC}:${staleRef}`;
    const stale = await reserve(instanceA, staleKey, TENANT, { businessRef: staleRef, limit: 100 });
    await admin.query(
      `UPDATE public.quota_reservation SET created_at = now() - interval '2 hours' WHERE id = $1`,
      [stale.reservation_id],
    );

    // (b) CONFIRMED (also old) -> must remain CONFIRMED
    const confirmedRef = `CONFIRMED_${now}`;
    const confirmedKey = `${METRIC}:${confirmedRef}`;
    const confirmed = await reserve(instanceA, confirmedKey, TENANT, {
      businessRef: confirmedRef,
      limit: 100,
    });
    await instanceA.query(`SELECT public.gcos_quota_confirm($1,$2)`, [
      TENANT,
      confirmed.reservation_id,
    ]);
    await admin.query(
      `UPDATE public.quota_reservation SET created_at = now() - interval '2 hours' WHERE id = $1`,
      [confirmed.reservation_id],
    );

    // (c) RESERVED backing an active RETRY_WAIT media_distribution -> must survive
    const retryRef = `RETRY_${now}`;
    const retryKey = `${METRIC}:${retryRef}`;
    const retry = await reserve(instanceA, retryKey, TENANT, { businessRef: retryRef, limit: 100 });
    await admin.query(
      `INSERT INTO public.media_distribution (id,tenant_id,merchant_id,idempotency_key,status)
       VALUES ($1,$2,$3,$4,'RETRY_WAIT')`,
      [retryRef, TENANT, USER_A, `md_retry_${now}`],
    );
    await admin.query(
      `UPDATE public.quota_reservation SET created_at = now() - interval '2 hours' WHERE id = $1`,
      [retry.reservation_id],
    );

    // (d) RESERVED backing a QUEUED media with a FUTURE next_attempt_at -> survive
    const queuedRef = `QUEUED_${now}`;
    const queuedKey = `${METRIC}:${queuedRef}`;
    const queued = await reserve(instanceA, queuedKey, TENANT, {
      businessRef: queuedRef,
      limit: 100,
    });
    await admin.query(
      `INSERT INTO public.media_distribution
         (id,tenant_id,merchant_id,idempotency_key,status,next_attempt_at)
       VALUES ($1,$2,$3,$4,'QUEUED',now() + interval '30 minutes')`,
      [queuedRef, TENANT, USER_A, `md_queued_${now}`],
    );
    await admin.query(
      `UPDATE public.quota_reservation SET created_at = now() - interval '2 hours' WHERE id = $1`,
      [queued.reservation_id],
    );

    const olderThan = new Date(now - 30 * 60 * 1000).toISOString();
    const first = await admin.query(`SELECT public.gcos_quota_expire_stale($1) AS expired`, [
      olderThan,
    ]);
    expect(first.rows[0].expired).toBe(1);

    const state = async (id: string): Promise<string> => {
      const r = await admin.query(`SELECT state FROM public.quota_reservation WHERE id = $1`, [id]);
      return String(r.rows[0].state);
    };
    expect(await state(String(stale.reservation_id))).toBe('EXPIRED');
    expect(await state(String(confirmed.reservation_id))).toBe('CONFIRMED');
    expect(await state(String(retry.reservation_id))).toBe('RESERVED');
    expect(await state(String(queued.reservation_id))).toBe('RESERVED');

    // Repeated sweep is idempotent: nothing left to expire.
    const second = await admin.query(`SELECT public.gcos_quota_expire_stale($1) AS expired`, [
      olderThan,
    ]);
    expect(second.rows[0].expired).toBe(0);
  });

  it('06 tenant isolation holds for release_by_key and expire', async () => {
    const ref = `ISOLATION_${Date.now()}`;
    const key = `${METRIC}:${ref}`;
    await reserve(instanceA, key, TENANT, { businessRef: ref, limit: 50 });
    // Another tenant's key cannot release tenant A's reservation.
    const cross = await instanceB.query(`SELECT public.gcos_quota_release_by_key($1,$2) AS jsonb`, [
      TENANT_B,
      key,
    ]);
    expect(cross.rows[0].jsonb.code).toBe('NO_RESERVATION');
    const left = await admin.query(
      `SELECT state FROM public.quota_reservation WHERE idempotency_key = $1`,
      [key],
    );
    expect(left.rows[0].state).toBe('RESERVED');
  });
});
