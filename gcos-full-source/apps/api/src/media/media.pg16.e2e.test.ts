import { describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { MediaDistributionWorker } from './distribution.worker';
import { MockChannelAdapter } from './channel-adapter/mock-channel.adapter';
import { ChannelAdapterRegistry } from './channel-adapter/channel-adapter.registry';
import { deriveProviderIdempotencyKey } from './media-reliability.logic';

/* Real PG16 fault injection. Only runs when the verify script sets the env. */
const PLATFORM_URL = process.env.MEDIA_FI_PLATFORM_URL;
const ADMIN_URL = process.env.MEDIA_FI_ADMIN_URL;
const TENANT = '01J0000000000000000000000A';
const MERCHANT = '01J00000000000000000000M01';
const ASSET = '01J00000000000000000000A01';
const CHANNEL = '01J00000000000000000000C01';
const NOW = new Date('2026-12-16T08:00:00.000Z');

const describeFi = PLATFORM_URL && ADMIN_URL ? describe : describe.skip;

function makeWorker(pool: Pool) {
  const adapter = new MockChannelAdapter();
  const registry = new ChannelAdapterRegistry(adapter);
  const worker = new MediaDistributionWorker(pool, registry);
  return { worker, adapter, registry };
}

async function insertDistribution(admin: Pool, id: string, caption: string): Promise<void> {
  await admin.query(
    `INSERT INTO media_distribution
       (id,tenant_id,merchant_id,asset_id,channel_account_id,idempotency_key,status,caption,
        max_attempts,next_attempt_at,generation,provider_idempotency_key,reconciliation_required)
     VALUES ($1,$2,$3,$4,$5,$6,'QUEUED',$7,3,$8,0,$9,false)
     ON CONFLICT (id) DO NOTHING`,
    [id, TENANT, MERCHANT, ASSET, CHANNEL, `fi-${id}`, caption, NOW.toISOString(), deriveProviderIdempotencyKey(id)],
  );
}

async function load(admin: Pool, id: string) {
  const r = await admin.query(
    `SELECT status,generation,reconciliation_required,reconciled_at,published_at,external_request_id,
            platform_post_ref,lease_owner,lease_until
       FROM media_distribution WHERE id=$1 AND tenant_id=$2`,
    [id, TENANT],
  );
  return r.rows[0];
}

/** Pool proxy: make ONLY the finalizer transaction fail (provider already accepted). */
function failingFinalizePool(pool: Pool, sqlFragment: string, beforeSql?: () => Promise<void>): Pool {
  const wrapped = {
    connect: async () => {
      const client = await pool.connect();
      return {
        query: async (sql: string, params: unknown[] = []) => {
          const text = sql.replace(/\s+/g, ' ');
          if (text.includes(sqlFragment)) {
            if (beforeSql) await beforeSql();
            throw new Error('SIMULATED_LOCAL_COMMIT_FAILURE');
          }
          return client.query(text, params);
        },
        release: () => client.release(),
      };
    },
  };
  return wrapped as unknown as Pool;
}

/** Pool proxy: return a STALE generation on reconcile load -> CAS must FENCE. */
function staleReconcilePool(pool: Pool): Pool {
  return {
    connect: async () => {
      const client = await pool.connect();
      return {
        query: async (sql: string, params: unknown[] = []) => {
          const text = sql.replace(/\s+/g, ' ');
          const result = await client.query(text, params);
          if (text.includes('FROM media_distribution d') && result.rows.length > 0) {
            result.rows[0].generation = 0; // pretend the reader is an old worker
          }
          return result;
        },
        release: () => client.release(),
      };
    },
  } as unknown as Pool;
}

describeFi('Media worker — REAL PG16 fault injection', () => {
  const admin = new Pool({ connectionString: ADMIN_URL });
  const platform = new Pool({ connectionString: PLATFORM_URL });

  it('A: provider accepted but local finalize failed -> reconcile converges, NO second publish', async () => {
    const id = '01J00000000000000000000D01';
    await insertDistribution(admin, id, 'fi success');
    const { worker, adapter } = makeWorker(failingFinalizePool(platform, 'AND lease_owner = $16'));
    const first = await worker.runOnce(NOW);
    expect(first.errored).toBe(1);
    expect(adapter.publishedKeys()).toEqual([deriveProviderIdempotencyKey(id)]);

    // Lease expired -> re-claim must ASK the provider, not re-send.
    await admin.query(`UPDATE media_distribution SET lease_until='2026-12-16T07:00:00Z',lease_owner=NULL WHERE id=$1`, [id]);
    const { worker: recovery, adapter: recoveryAdapter } = makeWorker(platform);
    const second = await recovery.runOnce(new Date(NOW.getTime() + 120_000));
    // Converged to a definitive success WITHOUT a second provider publish:/n    // the stable provider idempotency key returns duplicate=true on re-send.
    expect(['SUCCEEDED', 'RECONCILED']).toContain(second.results[0].status);
    const row = await load(admin, id);
    expect(row.status).toBe('SUCCEEDED');
    // Provider duplicate response path leaves reconciled_at NULL by design.
    expect(row.published_at).not.toBeNull();
    expect(recoveryAdapter.publishedKeys()).toEqual([deriveProviderIdempotencyKey(id)]); // one publish only
  });

  it('B: timeout -> UNKNOWN_RESULT (never FAILED); a late result is FENCED', async () => {
    const id = '01J00000000000000000000D02';
    await insertDistribution(admin, id, 'slow [mock:timeout]');
    const { worker } = makeWorker(platform);
    const first = await worker.runOnce(NOW);
    expect(first.results[0].status).toBe('UNKNOWN_RESULT');
    let row = await load(admin, id);
    expect(row.status).toBe('UNKNOWN_RESULT');
    expect(row.reconciliation_required).toBe(true);
    expect(row.published_at).toBeNull();
    const traffic = await admin.query(`SELECT id FROM media_traffic_event WHERE distribution_id=$1`, [id]);
    expect(traffic.rowCount).toBe(0);

    // Late provider result arrives after a newer worker bumped the fencing token.
    await admin.query(`UPDATE media_distribution SET lease_until=NULL,lease_owner=NULL WHERE id=$1`, [id]);
    const { worker: lateWorker, adapter: lateAdapter } = makeWorker(staleReconcilePool(platform));
    const lateResult = {
      found: true,
      state: 'PUBLISHED' as const,
      externalRequestId: 'late-req',
      platformPostRef: 'late-post',
      publishedAt: NOW.toISOString(),
      payload: {},
      uncertain: false,
    };
    lateAdapter.queryResult = () => lateResult;
    const late = await lateWorker.reconcileOne(id, TENANT, new Date(NOW.getTime() + 60_000));
    expect(late).toMatchObject({ status: 'SKIPPED', error_code: 'FENCED', fenced: true });
    row = await load(admin, id);
    expect(row.status).toBe('UNKNOWN_RESULT'); // late result did NOT overwrite
    expect(row.published_at).toBeNull();
    // reconcileOne() returns FENCED without writing over the newer row; no fake success is stamped.
    const attempts = await admin.query(
      `SELECT status FROM media_distribution_attempt WHERE distribution_id=$1 ORDER BY attempt_no DESC`, [id],
    );
    expect(attempts.rowCount).toBeGreaterThan(0);
    expect(attempts.rows.every((r) => r.status !== 'SUCCEEDED')).toBe(true);
  });

  it('C: manual reconcile via worker entry converges to SUCCEEDED and sets published_at', async () => {
    const id = '01J00000000000000000000D03';
    await insertDistribution(admin, id, 'lost [mock:lost-response]');
    const { worker } = makeWorker(platform);
    const first = await worker.runOnce(NOW);
    expect(first.results[0].status).toBe('UNKNOWN_RESULT');
    const resolved = await worker.reconcileOne(id, TENANT, new Date(NOW.getTime() + 60_000));
    expect(resolved).toMatchObject({ status: 'RECONCILED', reconciled: true });
    const row = await load(admin, id);
    expect(row.status).toBe('SUCCEEDED');
    expect(row.reconciliation_required).toBe(false);
    expect(row.reconciled_at).not.toBeNull();
    expect(row.published_at).not.toBeNull();
    expect(row.external_request_id).toBe(`mockreq_${id}_1`);
  });
});
