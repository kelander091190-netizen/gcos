import { describe, expect, it, vi } from 'vitest';
import type { Pool } from 'pg';
import { MediaDistributionWorker } from './distribution.worker';
import { ChannelAdapterRegistry } from './channel-adapter/channel-adapter.registry';
import { MockChannelAdapter } from './channel-adapter/mock-channel.adapter';
import type { MediaAnalyticsService } from './media-analytics.service';

/* -------------------------------------------------------------------------- */
/* Test identifiers (26-char ULIDs)                                           */
/* -------------------------------------------------------------------------- */

const TENANT = '01J0000000000000000000000A';
const MERCHANT = '01J0000000000000000000M01';
const DIST_ID = '01J0000000000000000000D01';
const DIST_2 = '01J0000000000000000000D02';
const ASSET = '01J0000000000000000000A01';
const ACCOUNT = '01J0000000000000000000C01';
const REQUEST_ID = '01J0000000000000000000R01';
const WORKER_ACTOR = 'system:media-worker';
const NOW = new Date('2026-12-16T08:00:00.000Z');

type Row = Record<string, unknown>;

/* -------------------------------------------------------------------------- */
/* Fake pg pool: an in-memory script for the exact SQL the worker issues.      */
/* -------------------------------------------------------------------------- */

interface QueryObservation {
  params: unknown[];
  gucScope: boolean;
  gucActor: string | null;
  txOpen: boolean;
}

class FakeDb {
  /** Rows returned by the next CLAIM_SQL execution (consumed once). */
  claimed: Row[] = [];
  /** CONTEXT_SQL rows keyed by distribution id. */
  context = new Map<string, Row>();
  claims: QueryObservation[] = [];
  contexts: QueryObservation[] = [];
  expiredAttemptIds: string[][] = [];
  attemptInserts: unknown[][] = [];
  trafficInserts: unknown[][] = [];
  distributionUpdates: Array<{ kind: 'SUCCEEDED' | 'RETRY_WAIT' | 'TERMINAL'; params: unknown[] }> = [];
  attemptUpdates: unknown[][] = [];
  begins = 0;
  commits = 0;
  rollbacks = 0;
  releases = 0;
  failOn: ((text: string, params: unknown[]) => boolean) | null = null;
  successUpdateRowCount = 1;
  unhandled: string[] = [];
}

class FakeClient {
  private gucScope = false;
  private gucActor: string | null = null;
  private txOpen = false;

  constructor(private readonly db: FakeDb) {}

  release(): void {
    this.db.releases += 1;
  }

  async query(sql: string, params: unknown[] = []): Promise<{ rows: Row[]; rowCount: number }> {
    const text = sql.replace(/\s+/g, ' ').trim();
    const db = this.db;
    if (db.failOn && db.failOn(text, params)) throw new Error('simulated database failure');
    const empty = { rows: [] as Row[], rowCount: 0 };

    if (text === 'BEGIN') {
      this.txOpen = true;
      this.gucScope = false;
      this.gucActor = null;
      db.begins += 1;
      return empty;
    }
    if (text === 'COMMIT') {
      this.txOpen = false;
      db.commits += 1;
      return empty;
    }
    if (text === 'ROLLBACK') {
      this.txOpen = false;
      db.rollbacks += 1;
      return empty;
    }
    if (text.includes("set_config('app.platform_ops_scope'")) {
      this.gucScope = true;
      return empty;
    }
    if (text.includes("set_config('app.platform_actor_id'")) {
      this.gucActor = String(params[0]);
      return empty;
    }
    // CLAIM_SQL
    if (text.startsWith('UPDATE media_distribution AS d')) {
      db.claims.push({ params, gucScope: this.gucScope, gucActor: this.gucActor, txOpen: this.txOpen });
      const rows = db.claimed.splice(0, db.claimed.length);
      return { rows, rowCount: rows.length };
    }
    // EXPIRE_STALE_ATTEMPTS_SQL
    if (text.includes('UPDATE media_distribution_attempt') && text.includes('LEASE_EXPIRED')) {
      db.expiredAttemptIds.push((params[0] as string[]).slice());
      return empty;
    }
    // CONTEXT_SQL
    if (text.includes('FROM media_distribution d') && text.includes('LEFT JOIN media_asset')) {
      db.contexts.push({ params, gucScope: this.gucScope, gucActor: this.gucActor, txOpen: this.txOpen });
      const row = db.context.get(String(params[0]));
      const rows = row && row.tenant_id === params[1] && row.lease_owner === params[2] ? [row] : [];
      return { rows, rowCount: rows.length };
    }
    if (text.startsWith('INSERT INTO media_distribution_attempt')) {
      db.attemptInserts.push(params);
      return empty;
    }
    if (text.startsWith('INSERT INTO media_traffic_event')) {
      db.trafficInserts.push(params);
      return { rows: [], rowCount: 1 };
    }
    if (text.startsWith('UPDATE media_distribution') && text.includes("SET status = 'SUCCEEDED'")) {
      db.distributionUpdates.push({ kind: 'SUCCEEDED', params });
      if (db.successUpdateRowCount === 0) return empty;
      return { rows: [{ id: params[0] }], rowCount: 1 };
    }
    if (text.startsWith('UPDATE media_distribution') && text.includes("SET status = 'RETRY_WAIT'")) {
      db.distributionUpdates.push({ kind: 'RETRY_WAIT', params });
      return { rows: [], rowCount: 1 };
    }
    if (text.startsWith('UPDATE media_distribution SET status = $3')) {
      db.distributionUpdates.push({ kind: 'TERMINAL', params });
      return { rows: [], rowCount: 1 };
    }
    if (text.startsWith('UPDATE media_distribution_attempt SET status = $3')) {
      db.attemptUpdates.push(params);
      return { rows: [], rowCount: 1 };
    }
    db.unhandled.push(text);
    throw new Error(`FakeClient: unhandled SQL: ${text.slice(0, 140)}`);
  }
}

class FakePool {
  constructor(private readonly db: FakeDb) {}
  async connect(): Promise<FakeClient> {
    return new FakeClient(this.db);
  }
  asPool(): Pool {
    return this as unknown as Pool;
  }
}

const makeWorker = (db: FakeDb, analytics?: MediaAnalyticsService) => {
  const adapter = new MockChannelAdapter();
  const registry = new ChannelAdapterRegistry(adapter);
  const worker = new MediaDistributionWorker(new FakePool(db).asPool(), registry, analytics);
  return { worker, adapter, registry };
};

const claimedRow = (over: Row = {}): Row => ({
  id: DIST_ID,
  tenant_id: TENANT,
  attempt_count: 1,
  ...over,
});

const ctxRow = (workerId: string, over: Row = {}): Row => ({
  id: DIST_ID,
  tenant_id: TENANT,
  merchant_id: MERCHANT,
  asset_id: ASSET,
  channel_account_id: ACCOUNT,
  campaign_id: null,
  caption: 'Launch post',
  attempt_count: 1,
  max_attempts: 3,
  request_id: REQUEST_ID,
  lease_owner: workerId,
  status: 'PROCESSING',
  asset_status: 'ACTIVE',
  current_version: 1,
  asset_deleted_at: null,
  asset_title: 'Hero',
  version_no: 1,
  scan_status: 'CLEAN',
  content_type: 'image/png',
  file_name: 'hero.png',
  channel_status: 'CONNECTED',
  provider_code: 'mock_social_feed',
  external_account_ref: 'acc-1',
  channel_display_name: 'Mock feed',
  channel_deleted_at: null,
  granted_scopes: ['publish'],
  auth_mode: 'MOCK',
  ...over,
});

/* -------------------------------------------------------------------------- */

describe('MediaDistributionWorker — success path', () => {
  it('claims, publishes through the mock adapter, commits SUCCEEDED + attempt + 3 mock traffic events', async () => {
    const db = new FakeDb();
    const { worker, adapter } = makeWorker(db);
    const publishSpy = vi.spyOn(adapter, 'publish');
    db.claimed = [claimedRow()];
    db.context.set(DIST_ID, ctxRow(worker.id));

    const summary = await worker.runOnce(NOW);

    expect(summary).toMatchObject({
      worker_id: worker.id,
      started_at: NOW.toISOString(),
      finished_at: NOW.toISOString(),
      claimed: 1,
      succeeded: 1,
      failed: 0,
      retry_wait: 0,
      dead_letter: 0,
      skipped: 0,
      errored: 0,
    });
    expect(summary.duration_ms).toBeGreaterThanOrEqual(0);
    expect(summary.results).toEqual([
      { distribution_id: DIST_ID, tenant_id: TENANT, attempt_no: 1, status: 'SUCCEEDED', error_code: null, final: true },
    ]);

    // Adapter received the real distribution context.
    expect(publishSpy).toHaveBeenCalledTimes(1);
    expect(publishSpy.mock.calls[0][0]).toMatchObject({
      distributionId: DIST_ID,
      tenantId: TENANT,
      attemptNo: 1,
      caption: 'Launch post',
      asset: { id: ASSET, versionNo: 1, fileName: 'hero.png', contentType: 'image/png' },
      channelAccountRef: { id: ACCOUNT, providerCode: 'mock_social_feed', externalAccountRef: 'acc-1', status: 'CONNECTED' },
    });

    // Claim: lease = now + 60s, default batch limit 10, worker id bound.
    expect(db.claims).toHaveLength(1);
    expect(db.claims[0].params).toEqual([worker.id, '2026-12-16T08:01:00.000Z', NOW.toISOString(), 10]);

    // Attempt row inserted as PROCESSING before publishing.
    expect(db.attemptInserts).toHaveLength(1);
    const attempt = db.attemptInserts[0];
    expect(String(attempt[0])).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    // params: [id, distribution_id, tenant_id, merchant_id, attempt_no, status, worker_id, request_id, started_at]
    expect(attempt.slice(1, 4)).toEqual([DIST_ID, TENANT, MERCHANT]); // merchant_id comes from the row, never copied from tenant
    expect(attempt[4]).toBe(1); // attempt_no
    expect(attempt[5]).toBe('PROCESSING');
    expect(attempt[6]).toBe(worker.id);
    expect(attempt[7]).toBe(REQUEST_ID);
    expect(attempt[8]).toBe(NOW.toISOString());

    // Distribution row: SUCCEEDED with deterministic post ref and mock-marked result.
    expect(db.distributionUpdates).toHaveLength(1);
    const update = db.distributionUpdates[0];
    expect(update.kind).toBe('SUCCEEDED');
    expect(update.params[0]).toBe(DIST_ID);
    expect(update.params[1]).toBe(TENANT);
    expect(JSON.parse(String(update.params[2]))).toMatchObject({
      mock: true,
      simulated: true,
      adapter: 'mock',
      provider_code: 'mock_social_feed',
      distribution_id: DIST_ID,
      attempt_no: 1,
      platform_post_ref: `mockpost_${DIST_ID}_1`,
    });
    expect(update.params[3]).toBe(`mockpost_${DIST_ID}_1`);
    expect(update.params[4]).toBe(NOW.toISOString());
    expect(update.params[5]).toBe(worker.id); // optimistic lease_owner guard

    // Three mock traffic events, explicitly labelled MOCK_ADAPTER and marked mock/simulated.
    expect(db.trafficInserts).toHaveLength(3);
    const events = db.trafficInserts.map((p) => ({
      id: String(p[0]),
      tenant: p[1],
      merchant: p[2],
      type: p[3],
      channel: p[4],
      asset: p[5],
      distribution: p[6],
      campaign: p[7],
      visitor: p[8],
      occurredAt: p[9],
      metadata: JSON.parse(String(p[10])) as Row,
    }));
    expect(events.map((e) => e.type)).toEqual(['IMPRESSION', 'CLICK', 'VISIT']);
    expect(events.map((e) => e.occurredAt)).toEqual([
      '2026-12-16T08:00:00.000Z',
      '2026-12-16T08:00:01.000Z',
      '2026-12-16T08:00:02.000Z',
    ]);
    for (const [index, event] of events.entries()) {
      expect(event.id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
      expect(event.tenant).toBe(TENANT);
      expect(event.merchant).toBe(MERCHANT);
      expect(event.channel).toBe(ACCOUNT);
      expect(event.asset).toBe(ASSET);
      expect(event.distribution).toBe(DIST_ID);
      expect(event.campaign).toBeNull();
      expect(event.visitor).toBe(`mock_visitor_${DIST_ID}`);
      expect(event.metadata).toMatchObject({
        mock: true,
        simulated: true,
        adapter: 'mock',
        provider_code: 'mock_social_feed',
        distribution_id: DIST_ID,
        attempt_no: 1,
        platform_post_ref: `mockpost_${DIST_ID}_1`,
        event_order: index,
      });
    }

    // Attempt closed as SUCCEEDED.
    expect(db.attemptUpdates).toHaveLength(1);
    expect(db.attemptUpdates[0][0]).toBe(attempt[0]);
    expect(db.attemptUpdates[0].slice(1, 6)).toEqual([TENANT, 'SUCCEEDED', NOW.toISOString(), null, null]);

    // Two transactions (claim + per-distribution), both committed, both using the platform dual GUC.
    expect(db.begins).toBe(2);
    expect(db.commits).toBe(2);
    expect(db.rollbacks).toBe(0);
    expect(db.releases).toBe(2);
    for (const obs of [...db.claims, ...db.contexts]) {
      expect(obs.txOpen).toBe(true);
      expect(obs.gucScope).toBe(true);
      expect(obs.gucActor).toBe(WORKER_ACTOR);
    }
    expect(db.unhandled).toEqual([]);
  });

  it('refreshes the daily analytics rollup for tenants that published (best-effort)', async () => {
    const db = new FakeDb();
    const refresh = vi.fn(async () => undefined);
    const { worker } = makeWorker(db, { refreshDailyForTenant: refresh } as unknown as MediaAnalyticsService);
    db.claimed = [claimedRow()];
    db.context.set(DIST_ID, ctxRow(worker.id));

    const summary = await worker.runOnce(NOW);

    expect(summary.succeeded).toBe(1);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledWith(TENANT, '2026-12-16', NOW);
  });

  it('a failing rollup refresh never changes the publish outcome', async () => {
    const db = new FakeDb();
    const refresh = vi.fn(async () => {
      throw new Error('rollup exploded');
    });
    const { worker } = makeWorker(db, { refreshDailyForTenant: refresh } as unknown as MediaAnalyticsService);
    db.claimed = [claimedRow()];
    db.context.set(DIST_ID, ctxRow(worker.id));

    const summary = await worker.runOnce(NOW);

    expect(summary.succeeded).toBe(1);
    expect(summary.results[0].status).toBe('SUCCEEDED');
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('does not refresh analytics when nothing succeeded', async () => {
    const db = new FakeDb();
    const refresh = vi.fn(async () => undefined);
    const { worker } = makeWorker(db, { refreshDailyForTenant: refresh } as unknown as MediaAnalyticsService);
    db.claimed = [claimedRow()];
    db.context.set(DIST_ID, ctxRow(worker.id, { caption: 'will fail [mock:fail]' }));

    const summary = await worker.runOnce(NOW);

    expect(summary.retry_wait).toBe(1);
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('MediaDistributionWorker — retry / backoff / dead letter', () => {
  it('retryable PUBLISH_FAILED before max attempts -> RETRY_WAIT scheduled now + 10s (attempt 1)', async () => {
    const db = new FakeDb();
    const { worker } = makeWorker(db);
    db.claimed = [claimedRow({ attempt_count: 1 })];
    db.context.set(DIST_ID, ctxRow(worker.id, { caption: 'Oops [mock:fail]' }));

    const summary = await worker.runOnce(NOW);

    expect(summary).toMatchObject({ claimed: 1, retry_wait: 1, succeeded: 0, failed: 0, dead_letter: 0 });
    expect(summary.results[0]).toMatchObject({ status: 'RETRY_WAIT', error_code: 'PUBLISH_FAILED', final: false });

    const update = db.distributionUpdates[0];
    expect(update.kind).toBe('RETRY_WAIT');
    expect(update.params.slice(0, 5)).toEqual([
      DIST_ID,
      TENANT,
      'PUBLISH_FAILED',
      'Mock publish failed',
      '2026-12-16T08:00:10.000Z',
    ]);
    expect(update.params[5]).toBe(NOW.toISOString());

    expect(db.attemptUpdates).toHaveLength(1);
    expect(db.attemptUpdates[0][2]).toBe('FAILED');
    expect(db.attemptUpdates[0][4]).toBe('PUBLISH_FAILED');
    expect(db.trafficInserts).toHaveLength(0);
    expect(db.commits).toBe(2);
    expect(db.rollbacks).toBe(0);
  });

  it('TIMEOUT on attempt 2 of 3 -> RETRY_WAIT with 20s backoff and attempt recorded as TIMEOUT', async () => {
    const db = new FakeDb();
    const { worker } = makeWorker(db);
    db.claimed = [claimedRow({ attempt_count: 2 })];
    db.context.set(DIST_ID, ctxRow(worker.id, { caption: 'slow [mock:timeout]', attempt_count: 2, max_attempts: 3 }));

    const summary = await worker.runOnce(NOW);

    expect(summary.results[0]).toMatchObject({ status: 'RETRY_WAIT', error_code: 'TIMEOUT', final: false });
    expect(summary.results[0].attempt_no).toBe(2);
    expect(db.distributionUpdates[0].params[2]).toBe('TIMEOUT');
    expect(db.distributionUpdates[0].params[4]).toBe('2026-12-16T08:00:20.000Z');
    expect(db.attemptUpdates[0][2]).toBe('TIMEOUT');
    expect(db.attemptInserts[0][4]).toBe(2);
  });

  it('retryable TIMEOUT on the final attempt -> DEAD_LETTER (terminal, no further next_attempt_at)', async () => {
    const db = new FakeDb();
    const { worker } = makeWorker(db);
    db.claimed = [claimedRow({ attempt_count: 3 })];
    db.context.set(DIST_ID, ctxRow(worker.id, { caption: 'slow [mock:timeout]', attempt_count: 3, max_attempts: 3 }));

    const summary = await worker.runOnce(NOW);

    expect(summary).toMatchObject({ claimed: 1, dead_letter: 1, retry_wait: 0, failed: 0, succeeded: 0 });
    expect(summary.results[0]).toMatchObject({ status: 'DEAD_LETTER', error_code: 'TIMEOUT', final: true });
    const update = db.distributionUpdates[0];
    expect(update.kind).toBe('TERMINAL');
    expect(update.params.slice(0, 5)).toEqual([DIST_ID, TENANT, 'DEAD_LETTER', 'TIMEOUT', 'Mock publish timed out']);
    expect(db.attemptUpdates[0][2]).toBe('TIMEOUT');
    expect(db.trafficInserts).toHaveLength(0);
    expect(db.commits).toBe(2);
  });

  it('rate-limited marker on the final attempt -> DEAD_LETTER with RATE_LIMITED', async () => {
    const db = new FakeDb();
    const { worker } = makeWorker(db);
    db.claimed = [claimedRow({ attempt_count: 3 })];
    db.context.set(DIST_ID, ctxRow(worker.id, { caption: 'promo [mock:ratelimit]', attempt_count: 3, max_attempts: 3 }));

    const summary = await worker.runOnce(NOW);

    expect(summary.dead_letter).toBe(1);
    expect(summary.results[0]).toMatchObject({ status: 'DEAD_LETTER', error_code: 'RATE_LIMITED', final: true });
  });
});

describe('MediaDistributionWorker — non-retryable failures and preconditions', () => {
  it('a non-CONNECTED channel account fails terminally as FAILED (no retry, no traffic)', async () => {
    const db = new FakeDb();
    const { worker } = makeWorker(db);
    db.claimed = [claimedRow({ attempt_count: 1 })];
    db.context.set(DIST_ID, ctxRow(worker.id, { channel_status: 'AUTH_EXPIRED' }));

    const summary = await worker.runOnce(NOW);

    expect(summary).toMatchObject({ claimed: 1, failed: 1, retry_wait: 0, dead_letter: 0 });
    expect(summary.results[0]).toMatchObject({ status: 'FAILED', error_code: 'AUTH_EXPIRED', final: true });
    const update = db.distributionUpdates[0];
    expect(update.kind).toBe('TERMINAL');
    expect(update.params[2]).toBe('FAILED');
    expect(update.params[3]).toBe('AUTH_EXPIRED');
    expect(db.attemptUpdates[0][2]).toBe('FAILED');
    expect(db.trafficInserts).toHaveLength(0);
  });

  const precheckCases: Array<[string, Row, string]> = [
    ['asset soft-deleted', { asset_deleted_at: '2026-12-15T00:00:00.000Z' }, 'ASSET_UNAVAILABLE'],
    ['asset ARCHIVED', { asset_status: 'ARCHIVED' }, 'ASSET_UNAVAILABLE'],
    ['current version scan INFECTED', { scan_status: 'INFECTED' }, 'ASSET_NOT_CLEAN'],
    ['current version scan still pending', { scan_status: 'PENDING_SCAN' }, 'ASSET_NOT_CLEAN'],
    ['channel account soft-deleted', { channel_deleted_at: '2026-12-15T00:00:00.000Z' }, 'CHANNEL_ACCOUNT_UNAVAILABLE'],
    ['provider has no registered adapter', { provider_code: 'real_social_network' }, 'PROVIDER_UNSUPPORTED'],
  ];

  it.each(precheckCases)(
    'precheck failure (%s) -> FAILED with %s and the adapter is never called',
    async (_label, override, expectedCode) => {
      const db = new FakeDb();
      const { worker, adapter } = makeWorker(db);
      const publishSpy = vi.spyOn(adapter, 'publish');
      db.claimed = [claimedRow()];
      db.context.set(DIST_ID, ctxRow(worker.id, override));

      const summary = await worker.runOnce(NOW);

      expect(publishSpy).not.toHaveBeenCalled();
      expect(summary.failed).toBe(1);
      expect(summary.results[0]).toMatchObject({ status: 'FAILED', error_code: expectedCode, final: true });
      expect(db.distributionUpdates[0].params[3]).toBe(expectedCode);
      expect(db.trafficInserts).toHaveLength(0);
      expect(db.commits).toBe(2);
    },
  );
});

describe('MediaDistributionWorker — lease, crash recovery and batch semantics', () => {
  it('returns an empty summary without touching attempts when nothing is due', async () => {
    const db = new FakeDb();
    const { worker } = makeWorker(db);
    const summary = await worker.runOnce(NOW);
    expect(summary).toMatchObject({ claimed: 0, succeeded: 0, failed: 0, retry_wait: 0, dead_letter: 0, skipped: 0, errored: 0 });
    expect(summary.results).toEqual([]);
    expect(db.attemptInserts).toHaveLength(0);
    expect(db.expiredAttemptIds).toEqual([]);
    expect(db.begins).toBe(1);
    expect(db.commits).toBe(1);
  });

  it('clamps the batch limit option into 1..50 (default 10)', async () => {
    for (const [requested, expected] of [
      [undefined, 10],
      [3, 3],
      [0, 1],
      [999, 50],
    ] as Array<[number | undefined, number]>) {
      const db = new FakeDb();
      const { worker } = makeWorker(db);
      await worker.runOnce(NOW, requested === undefined ? undefined : { limit: requested });
      expect(db.claims[0].params[3]).toBe(expected);
    }
  });

  it('expires stale PROCESSING attempts of re-claimed rows (crash recovery)', async () => {
    const db = new FakeDb();
    const { worker } = makeWorker(db);
    db.claimed = [claimedRow(), claimedRow({ id: DIST_2 })];

    const summary = await worker.runOnce(NOW);

    expect(db.expiredAttemptIds).toEqual([[DIST_ID, DIST_2]]);
    // No CONTEXT_SQL row -> both rows are treated as lease-lost and skipped.
    expect(summary).toMatchObject({ claimed: 2, skipped: 2, succeeded: 0, failed: 0, errored: 0 });
    expect(summary.results.map((r) => r.status)).toEqual(['SKIPPED', 'SKIPPED']);
  });

  it('skips a row when the CONTEXT_SQL lookup finds no row owned by this worker (lease lost)', async () => {
    const db = new FakeDb();
    const { worker } = makeWorker(db);
    db.claimed = [claimedRow()];
    db.context.set(DIST_ID, ctxRow(worker.id, { lease_owner: 'another-worker' }));

    const summary = await worker.runOnce(NOW);

    expect(summary).toMatchObject({ claimed: 1, skipped: 1 });
    expect(summary.results[0]).toMatchObject({ status: 'SKIPPED', error_code: null, final: false });
    expect(db.attemptInserts).toHaveLength(0);
    expect(db.distributionUpdates).toHaveLength(0);
  });

  it('skips (and writes no traffic) when the SUCCEEDED update loses the lease guard (rowCount 0)', async () => {
    const db = new FakeDb();
    db.successUpdateRowCount = 0;
    const { worker } = makeWorker(db);
    db.claimed = [claimedRow()];
    db.context.set(DIST_ID, ctxRow(worker.id));

    const summary = await worker.runOnce(NOW);

    expect(summary).toMatchObject({ claimed: 1, skipped: 1, succeeded: 0 });
    expect(summary.results[0]).toMatchObject({ status: 'SKIPPED', final: false });
    expect(db.trafficInserts).toHaveLength(0);
    expect(db.attemptUpdates).toHaveLength(0);
  });

  it('rolls back the per-row transaction on a DB error, reports ERROR, and leaves the row to lease expiry', async () => {
    const db = new FakeDb();
    db.failOn = (text) => text.startsWith('INSERT INTO media_distribution_attempt');
    const { worker } = makeWorker(db);
    db.claimed = [claimedRow({ attempt_count: 2 })];
    db.context.set(DIST_ID, ctxRow(worker.id, { attempt_count: 2 }));

    const summary = await worker.runOnce(NOW);

    expect(summary).toMatchObject({ claimed: 1, succeeded: 0, failed: 0, retry_wait: 0, dead_letter: 0, errored: 1, skipped: 0 });
    expect(summary.results[0]).toMatchObject({
      distribution_id: DIST_ID,
      tenant_id: TENANT,
      attempt_no: 2,
      status: 'ERROR',
      error_code: 'WORKER_TRANSACTION_FAILED',
      final: false,
    });
    // Claim tx committed; processing tx rolled back; no state was written.
    expect(db.begins).toBe(2);
    expect(db.commits).toBe(1);
    expect(db.rollbacks).toBe(1);
    expect(db.releases).toBe(2);
    expect(db.trafficInserts).toHaveLength(0);
    expect(db.distributionUpdates).toHaveLength(0);
  });

  it('processes a mixed batch, one transaction per distribution, with aggregated counters', async () => {
    const db = new FakeDb();
    const { worker } = makeWorker(db);
    db.claimed = [claimedRow(), claimedRow({ id: DIST_2, attempt_count: 1 })];
    db.context.set(DIST_ID, ctxRow(worker.id));
    db.context.set(
      DIST_2,
      ctxRow(worker.id, { id: DIST_2, caption: 'nope [mock:fail]', channel_status: 'PAUSED' }),
    );

    const summary = await worker.runOnce(NOW);

    expect(summary).toMatchObject({ claimed: 2, succeeded: 1, failed: 1, retry_wait: 0, dead_letter: 0, skipped: 0, errored: 0 });
    expect(summary.results.map((r) => [r.distribution_id, r.status, r.error_code])).toEqual([
      [DIST_ID, 'SUCCEEDED', null],
      [DIST_2, 'FAILED', 'CHANNEL_PAUSED'],
    ]);
    // 1 claim tx + 2 per-distribution txs.
    expect(db.begins).toBe(3);
    expect(db.commits).toBe(3);
    expect(db.rollbacks).toBe(0);
    expect(db.releases).toBe(3);
    // Only the successful row produced traffic.
    expect(db.trafficInserts).toHaveLength(3);
    expect(db.trafficInserts.every((p) => p[6] === DIST_ID)).toBe(true);
  });
});

describe('MediaDistributionWorker — polling lifecycle', () => {
  it('does not start polling unless MEDIA_WORKER_ENABLED === "1", and clears the timer on destroy', () => {
    const previousEnabled = process.env.MEDIA_WORKER_ENABLED;
    const previousInterval = process.env.MEDIA_WORKER_INTERVAL_MS;
    const timerOf = (w: MediaDistributionWorker) => (w as unknown as { timer: unknown }).timer;
    try {
      delete process.env.MEDIA_WORKER_ENABLED;
      const db = new FakeDb();
      const { worker: off } = makeWorker(db);
      off.onModuleInit();
      expect(timerOf(off)).toBeNull();
      off.onModuleDestroy();
      expect(timerOf(off)).toBeNull();

      process.env.MEDIA_WORKER_ENABLED = '1';
      process.env.MEDIA_WORKER_INTERVAL_MS = '60000';
      const { worker: on } = makeWorker(db);
      on.onModuleInit();
      expect(timerOf(on)).not.toBeNull();
      on.onModuleDestroy();
      expect(timerOf(on)).toBeNull();
    } finally {
      if (previousEnabled === undefined) delete process.env.MEDIA_WORKER_ENABLED;
      else process.env.MEDIA_WORKER_ENABLED = previousEnabled;
      if (previousInterval === undefined) delete process.env.MEDIA_WORKER_INTERVAL_MS;
      else process.env.MEDIA_WORKER_INTERVAL_MS = previousInterval;
    }
  });
});
