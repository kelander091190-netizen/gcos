import 'reflect-metadata';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * Phase38 R1.3.3.5 (P1-01): real PG16 idempotency / failure-release evidence
 * at the DATABASE layer for workers, complementing the R1.3.3.4 mock-pool unit
 * tests. This proves the definer functions themselves are lease-fenced,
 * idempotent and release resources on failure — properties a mock cannot show.
 */
const BASE =
  process.env.R1_3_5_PG16_BASE_URL ?? process.env.R1_3_4_PG16_BASE_URL ??
  'postgresql://migadmin@127.0.0.1:55436/gcos_r1_3_4_pg16_test';
const PW: Record<string, string> = {
  migadmin: 'lead_admin_pw_2026',
  gcos_platform_app: 'lead_plat_pw_2026',
};
function roleUrl(role: string): string {
  const u = new URL(BASE);
  u.username = role;
  u.password = PW[role] ?? '';
  return u.toString();
}

const OWNER_A = 'r135-worker-a';
const OWNER_B = 'r135-worker-b';
// ops_outbox_entry.id is character(26): use exact 26-char ULID-shaped ids.
const IDS = ['01JR1350000000000000000001', '01JR1350000000000000000002', '01JR1350000000000000000003'];

describe('Phase38 R1.3.3.5 worker idempotency & failure handling (real PG16 definer)', () => {
  let admin: Pool;
  let platformPool: Pool;

  async function seedOutbox(): Promise<void> {
    for (let i = 0; i < IDS.length; i++) {
      await admin.query(
        `INSERT INTO public.ops_outbox_entry
           (id, dedupe_key, scope, principal_id, type, title, body, status, attempts, generation, created_at, updated_at)
         VALUES ($1,$2,'PLATFORM','system:r135','R135_IDEM','t','b','PENDING',0,1,now(),now())
         ON CONFLICT (id) DO NOTHING`,
        [IDS[i], `r135-idem-${i}`],
      );
    }
  }
  async function cleanOutbox(): Promise<void> {
    await admin.query(`DELETE FROM public.ops_outbox_delivery_attempt WHERE entry_id = ANY($1)`, [IDS]);
    await admin.query(`DELETE FROM public.ops_outbox_entry WHERE id = ANY($1)`, [IDS]);
  }

  beforeAll(async () => {
    admin = new Pool({ connectionString: roleUrl('migadmin'), max: 4 });
    platformPool = new Pool({ connectionString: roleUrl('gcos_platform_app'), max: 4 });
    await cleanOutbox();
    await seedOutbox();
  });

  afterAll(async () => {
    await cleanOutbox().catch(() => undefined);
    await admin?.end().catch(() => undefined);
    await platformPool?.end().catch(() => undefined);
  });

  it('WI-01 outbox claim_v3 leases pending rows to one owner', async () => {
    const now = Date.now();
    const r = await platformPool.query(
      `SELECT * FROM public.gcos_ops_outbox_claim_v3($1,$2,$3,$4)`,
      [OWNER_A, 50, now, 300000],
    );
    const mine = (r.rows as Array<Record<string, unknown>>).filter((x) => IDS.includes(String(x.id)));
    expect(mine.length).toBeGreaterThan(0);
    for (const row of mine) {
      expect(String(row.lease_owner)).toBe(OWNER_A);
      expect(Number(row.generation)).toBeGreaterThanOrEqual(1);
    }
  });

  it('WI-02 a stale owner completion is FENCED (cannot overwrite current owner)', async () => {
    const target = IDS[0];
    const row = await admin.query(
      `SELECT lease_owner, generation FROM public.ops_outbox_entry WHERE id=$1`,
      [target],
    );
    const owner = String((row.rows[0] as Record<string, unknown>).lease_owner);
    const generation = Number((row.rows[0] as Record<string, unknown>).generation);
    expect(owner).toBe(OWNER_A);
    // Wrong owner + stale generation must be FENCED by the CAS function.
    await expect(
      platformPool.query(
        `SELECT public.gcos_ops_outbox_complete_v3($1,$2,$3,$4) AS ok`,
        [target, OWNER_B, generation - 1, Date.now()],
      ),
    ).rejects.toThrow();
    // The row must remain owned by the original worker and not become SENT.
    const after = await admin.query(
      `SELECT status, lease_owner FROM public.ops_outbox_entry WHERE id=$1`,
      [target],
    );
    expect(String((after.rows[0] as Record<string, unknown>).status)).not.toBe('SENT');
    expect(String((after.rows[0] as Record<string, unknown>).lease_owner)).toBe(OWNER_A);
  });

  it('WI-03 correct owner completion is idempotent (repeat does not corrupt state)', async () => {
    const target = IDS[0];
    const row = await admin.query(
      `SELECT lease_owner, generation FROM public.ops_outbox_entry WHERE id=$1`,
      [target],
    );
    const owner = String((row.rows[0] as Record<string, unknown>).lease_owner);
    const generation = Number((row.rows[0] as Record<string, unknown>).generation);
    await platformPool.query(
      `SELECT public.gcos_ops_outbox_complete_v3($1,$2,$3,$4)`,
      [target, owner, generation, Date.now()],
    );
    const first = await admin.query(
      `SELECT status FROM public.ops_outbox_entry WHERE id=$1`,
      [target],
    );
    expect(String((first.rows[0] as Record<string, unknown>).status)).toBe('SENT');
    // A replay after completion is FENCED (terminal state + stale generation),
    // which prevents duplicate side effects — the idempotency guarantee.
    await expect(
      platformPool.query(
        `SELECT public.gcos_ops_outbox_complete_v3($1,$2,$3,$4)`,
        [target, owner, generation, Date.now()],
      ),
    ).rejects.toThrow();
    const second = await admin.query(
      `SELECT status FROM public.ops_outbox_entry WHERE id=$1`,
      [target],
    );
    expect(String((second.rows[0] as Record<string, unknown>).status)).toBe('SENT');
  });

  it('WI-04 fail_v3 releases the lease so the task can be reclaimed (failure path)', async () => {
    const target = IDS[1];
    // Ensure it is claimed by OWNER_A.
    const now = Date.now();
    await platformPool.query(
      `SELECT * FROM public.gcos_ops_outbox_claim_v3($1,$2,$3,$4)`,
      [OWNER_A, 50, now, 300000],
    );
    const row = await admin.query(
      `SELECT lease_owner, generation, attempts FROM public.ops_outbox_entry WHERE id=$1`,
      [target],
    );
    const owner = String((row.rows[0] as Record<string, unknown>).lease_owner);
    const generation = Number((row.rows[0] as Record<string, unknown>).generation);
    expect(owner).toBe(OWNER_A);
    // Fail with 0 backoff and a high max so it returns to PENDING.
    await platformPool.query(
      `SELECT public.gcos_ops_outbox_fail_v3($1,$2,$3,$4,$5,$6,$7)`,
      [target, owner, generation, 'r135-transient', 0, 5, Date.now()],
    );
    const after = await admin.query(
      `SELECT status, lease_owner, lease_until_ms FROM public.ops_outbox_entry WHERE id=$1`,
      [target],
    );
    const a = after.rows[0] as Record<string, unknown>;
    expect(String(a.status)).toBe('PENDING');
    expect(a.lease_owner == null || String(a.lease_owner) === '').toBe(true);
  });

  it('WI-05 fail_v3 dead-letters after max attempts (no infinite retry)', async () => {
    const target = IDS[2];
    await platformPool.query(
      `SELECT * FROM public.gcos_ops_outbox_claim_v3($1,$2,$3,$4)`,
      [OWNER_A, 50, Date.now(), 300000],
    );
    const row = await admin.query(
      `SELECT lease_owner, generation FROM public.ops_outbox_entry WHERE id=$1`,
      [target],
    );
    const owner = String((row.rows[0] as Record<string, unknown>).lease_owner);
    const generation = Number((row.rows[0] as Record<string, unknown>).generation);
    // maxAttempts=1 with attempts already >=1 => DEAD_LETTER.
    const r = await platformPool.query(
      `SELECT public.gcos_ops_outbox_fail_v3($1,$2,$3,$4,$5,$6,$7) AS status`,
      [target, owner, generation, 'r135-permanent', 0, 1, Date.now()],
    );
    const after = await admin.query(
      `SELECT status FROM public.ops_outbox_entry WHERE id=$1`,
      [target],
    );
    expect(String((after.rows[0] as Record<string, unknown>).status)).toBe('DEAD_LETTER');
    expect(String((r.rows[0] as Record<string, unknown>).status)).toBe('DEAD_LETTER');
  });
});
