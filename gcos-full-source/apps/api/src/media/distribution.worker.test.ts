import { describe, expect, it, vi } from 'vitest';
import type { Pool } from 'pg';
import { MediaDistributionWorker } from './distribution.worker';
import { ChannelAdapterRegistry } from './channel-adapter/channel-adapter.registry';
import { MockChannelAdapter } from './channel-adapter/mock-channel.adapter';
import type { MediaAnalyticsService } from './media-analytics.service';
import { classifyPublishOutcome, deriveProviderIdempotencyKey } from './media-reliability.logic';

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
const PROVIDER_KEY = `media-pub:${DIST_ID}:publish`;
const PROVIDER_KEY_2 = `media-pub:${DIST_2}:publish`;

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
  /** RECONCILE_LOAD_SQL rows keyed by distribution id. */
  reconcile = new Map<string, Row>();
  claims: QueryObservation[] = [];
  contexts: QueryObservation[] = [];
  reconcileLoads: QueryObservation[] = [];
  expiredAttemptIds: string[][] = [];
  attemptInserts: unknown[][] = [];
  attachUpdates: unknown[][] = [];
  beginPublish: QueryObservation[] = [];
  beginPublishRowCount = 1;
  heartbeats: unknown[][] = [];
  trafficInserts: unknown[][] = [];
  finalize: unknown[][] = [];
  finalizeRowCount = 1;
  reconcileFinalize: unknown[][] = [];
  reconcileFinalizeRowCount = 1;
  manualResolve: unknown[][] = [];
  manualResolveRowCount = 1;
  attemptUpdates: unknown[][] = [];
  attemptPublishUpdates: unknown[][] = [];
  attemptReconcileUpdates: unknown[][] = [];
  fenceUpdates: unknown[][] = [];
  begins = 0;
  commits = 0;
  rollbacks = 0;
  releases = 0;
  /** Number of currently OPEN transactions across every fake client. */
  openTx = 0;
  failOn: ((text: string, params: unknown[]) => boolean) | null = null;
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
    const obs = (): QueryObservation => ({
      params,
      gucScope: this.gucScope,
      gucActor: this.gucActor,
      txOpen: this.txOpen,
    });

    if (text === 'BEGIN') {
      this.txOpen = true;
      this.gucScope = false;
      this.gucActor = null;
      db.begins += 1;
      db.openTx += 1;
      return empty;
    }
    if (text === 'COMMIT') {
      this.txOpen = false;
      db.commits += 1;
      db.openTx -= 1;
      return empty;
    }
    if (text === 'ROLLBACK') {
      this.txOpen = false;
      db.rollbacks += 1;
      db.openTx -= 1;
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

    /* ------------------------- media_distribution ------------------------- */

    // CLAIM_SQL
    if (text.startsWith('WITH due AS (')) {
      db.claims.push(obs());
      const rows = db.claimed.splice(0, db.claimed.length);
      return { rows, rowCount: rows.length };
    }
    // ATTACH_ATTEMPT_SQL
    if (text.startsWith('UPDATE media_distribution') && text.includes('SET provider_idempotency_key = COALESCE')) {
      db.attachUpdates.push(params);
      return { rows: [], rowCount: 1 };
    }
    // BEGIN_PUBLISH_SQL
    if (text.startsWith('UPDATE media_distribution') && text.includes("SET status = 'PUBLISHING'")) {
      db.beginPublish.push(obs());
      return db.beginPublishRowCount === 0 ? empty : { rows: [{ id: params[0] }], rowCount: 1 };
    }
    // HEARTBEAT_SQL
    if (text.startsWith('UPDATE media_distribution') && text.includes('SET lease_until = $4')) {
      db.heartbeats.push(params);
      return { rows: [{ id: params[0] }], rowCount: 1 };
    }
    // FINALIZE_SQL
    if (text.startsWith('UPDATE media_distribution') && text.includes('AND lease_owner = $16')) {
      db.finalize.push(params);
      return db.finalizeRowCount === 0 ? empty : { rows: [{ id: params[0] }], rowCount: 1 };
    }
    // MANUAL_RESOLVE_SQL
    if (text.startsWith('UPDATE media_distribution') && text.includes('reconciled_at = $9')) {
      db.manualResolve.push(params);
      return db.manualResolveRowCount === 0 ? empty : { rows: [{ id: params[0] }], rowCount: 1 };
    }
    // finalizeReconcile()
    if (text.startsWith('UPDATE media_distribution') && text.includes('reconciled_at = $11')) {
      db.reconcileFinalize.push(params);
      return db.reconcileFinalizeRowCount === 0 ? empty : { rows: [{ id: params[0] }], rowCount: 1 };
    }

    /* --------------------- media_distribution_attempt --------------------- */

    // EXPIRE_STALE_ATTEMPTS_SQL
    if (text.includes('UPDATE media_distribution_attempt') && text.includes('LEASE_EXPIRED')) {
      db.expiredAttemptIds.push((params[0] as string[]).slice());
      return empty;
    }
    // FENCE_ATTEMPT_SQL
    if (text.includes('UPDATE media_distribution_attempt') && text.includes("SET status = 'FENCED'")) {
      db.fenceUpdates.push(params);
      return { rows: [], rowCount: 1 };
    }
    // finalizeReconcile() attempt close
    if (text.includes('UPDATE media_distribution_attempt') && text.includes("SET status = 'SUCCEEDED'")) {
      db.attemptReconcileUpdates.push(params);
      return { rows: [], rowCount: 1 };
    }
    // beginPublish() attempt -> PUBLISHING
    if (
      text.includes('UPDATE media_distribution_attempt') &&
      text.includes('SET status = $3') &&
      text.includes('generation = $4')
    ) {
      db.attemptPublishUpdates.push(params);
      return { rows: [], rowCount: 1 };
    }
    // CLOSE_ATTEMPT_SQL
    if (text.includes('UPDATE media_distribution_attempt') && text.includes('SET status = $3')) {
      db.attemptUpdates.push(params);
      return { rows: [], rowCount: 1 };
    }

    /* ------------------------------- reads -------------------------------- */

    // CONTEXT_SQL / RECONCILE_LOAD_SQL
    if (text.includes('FROM media_distribution d') && text.includes('LEFT JOIN media_asset')) {
      if (text.includes('d.lease_owner = $3')) {
        db.contexts.push(obs());
        const row = db.context.get(String(params[0]));
        const rows = row && row.tenant_id === params[1] && row.lease_owner === params[2] ? [row] : [];
        return { rows, rowCount: rows.length };
      }
      db.reconcileLoads.push(obs());
      const row = db.reconcile.get(String(params[0]));
      const rows = row && row.tenant_id === params[1] ? [row] : [];
      return { rows, rowCount: rows.length };
    }

    /* ------------------------------ inserts ------------------------------- */

    if (text.startsWith('INSERT INTO media_distribution_attempt')) {
      db.attemptInserts.push(params);
      return empty;
    }
    if (text.startsWith('INSERT INTO media_traffic_event')) {
      db.trafficInserts.push(params);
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

/** Spies that record how many transactions were OPEN at the moment of the external call. */
const spyExternal = (adapter: MockChannelAdapter, db: FakeDb) => {
  const openTxAtPublish: number[] = [];
  const openTxAtQuery: number[] = [];
  const publishReliable = adapter.publishReliable.bind(adapter);
  const queryResult = adapter.queryResult.bind(adapter);
  const publishSpy = vi.spyOn(adapter, 'publishReliable').mockImplementation((request) => {
    openTxAtPublish.push(db.openTx);
    return publishReliable(request);
  });
  const querySpy = vi.spyOn(adapter, 'queryResult').mockImplementation((input) => {
    openTxAtQuery.push(db.openTx);
    return queryResult(input);
  });
  return { publishSpy, querySpy, openTxAtPublish, openTxAtQuery };
};

const claimedRow = (over: Row = {}): Row => ({
  id: DIST_ID,
  tenant_id: TENANT,
  merchant_id: MERCHANT,
  attempt_count: 1,
  generation: 1,
  request_id: REQUEST_ID,
  provider_idempotency_key: PROVIDER_KEY,
  prior_status: 'QUEUED',
  prior_intent_at: null,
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
  generation: 1,
  provider_idempotency_key: PROVIDER_KEY,
  publish_intent_at: NOW.toISOString(),
  external_request_id: null,
  external_status: null,
  reconciliation_required: false,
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

const reconcileRow = (over: Row = {}): Row =>
  ctxRow('another-worker', {
    status: 'UNKNOWN_RESULT',
    lease_owner: null,
    last_attempt_id: '01J0000000000000000000T01',
    reconciliation_required: true,
    ...over,
  });

/* -------------------------------------------------------------------------- */

describe('MediaDistributionWorker — success path (external call OUTSIDE any transaction)', () => {
  it('claims, publishes through the mock adapter outside a transaction, then commits SUCCEEDED + attempt + 3 mock traffic events', async () => {
    const db = new FakeDb();
    const { worker, adapter } = makeWorker(db);
    const { publishSpy, querySpy, openTxAtPublish } = spyExternal(adapter, db);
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
      unknown_result: 0,
      reconciled: 0,
      fenced: 0,
      skipped: 0,
      errored: 0,
    });
    expect(summary.duration_ms).toBeGreaterThanOrEqual(0);
    expect(summary.results).toEqual([
      {
        distribution_id: DIST_ID,
        tenant_id: TENANT,
        attempt_no: 1,
        status: 'SUCCEEDED',
        error_code: null,
        final: true,
        reconciled: false,
      },
    ]);

    // THE core reliability invariant: no database transaction was open during the
    // external side effect.
    expect(openTxAtPublish).toEqual([0]);
    expect(publishSpy).toHaveBeenCalledTimes(1);
    expect(querySpy).not.toHaveBeenCalled();
    expect(publishSpy.mock.calls[0][0]).toMatchObject({
      distributionId: DIST_ID,
      tenantId: TENANT,
      attemptNo: 1,
      caption: 'Launch post',
      asset: { id: ASSET, versionNo: 1, fileName: 'hero.png', contentType: 'image/png' },
      channelAccountRef: {
        id: ACCOUNT,
        providerCode: 'mock_social_feed',
        externalAccountRef: 'acc-1',
        status: 'CONNECTED',
      },
      // Stable provider idempotency key + fencing token travel with the request.
      providerIdempotencyKey: PROVIDER_KEY,
      generation: 1,
    });

    // Claim: lease = now + 60s, default batch limit 10, worker id bound.
    expect(db.claims).toHaveLength(1);
    expect(db.claims[0].params).toEqual([worker.id, '2026-12-16T08:01:00.000Z', NOW.toISOString(), 10]);

    // Attempt row inserted as PROCESSING before publishing.
    expect(db.attemptInserts).toHaveLength(1);
    const attempt = db.attemptInserts[0];
    expect(String(attempt[0])).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    // params: [id, distribution_id, tenant_id, merchant_id, attempt_no, status, worker_id,
    //          request_id, started_at, generation, idempotency_key, adapter_name]
    expect(attempt.slice(1, 4)).toEqual([DIST_ID, TENANT, MERCHANT]); // merchant_id comes from the row, never copied from tenant
    expect(attempt[4]).toBe(1); // attempt_no
    expect(attempt[5]).toBe('PROCESSING');
    expect(attempt[6]).toBe(worker.id);
    expect(attempt[7]).toBe(REQUEST_ID);
    expect(attempt[8]).toBe(NOW.toISOString());
    expect(attempt[9]).toBe(1); // generation (fencing token)
    expect(attempt[10]).toBe(PROVIDER_KEY); // stable provider idempotency key
    expect(attempt[11]).toBe('mock'); // adapter_name

    // The provider idempotency key + last attempt are persisted on the distribution row.
    expect(db.attachUpdates).toEqual([[DIST_ID, TENANT, PROVIDER_KEY, attempt[0], NOW.toISOString()]]);

    // PROCESSING -> PUBLISHING intent is written BEFORE the external call.
    expect(db.beginPublish).toHaveLength(1);
    expect(db.beginPublish[0].params).toEqual([DIST_ID, TENANT, 1, NOW.toISOString(), worker.id]);
    expect(db.attemptPublishUpdates).toHaveLength(1);
    expect(db.attemptPublishUpdates[0].slice(1)).toEqual([TENANT, 'PROCESSING', 1]); // attempt stays PROCESSING (no PUBLISHING value at attempt level)

    // Finalize: fenced CAS on id + tenant + generation + lease_owner.
    expect(db.finalize).toHaveLength(1);
    const update = db.finalize[0];
    expect(update.slice(0, 4)).toEqual([DIST_ID, TENANT, 1, 'SUCCEEDED']);
    expect(JSON.parse(String(update[4]))).toMatchObject({
      mock: true,
      simulated: true,
      adapter: 'mock',
      provider_code: 'mock_social_feed',
      distribution_id: DIST_ID,
      attempt_no: 1,
      platform_post_ref: `mockpost_${DIST_ID}_1`,
    });
    expect(update[5]).toBeNull(); // error_code
    expect(update[6]).toBeNull(); // error_message
    expect(update[7]).toBeNull(); // next_attempt_at
    expect(update[8]).toBe(`mockpost_${DIST_ID}_1`); // platform_post_ref
    expect(update[9]).toBe(`mockreq_${DIST_ID}_1`); // external_request_id
    expect(update[10]).toBe('PUBLISHED'); // external_status
    expect(update[11]).toBe(false); // reconciliation_required
    expect(update[12]).toBeNull(); // reconciled_at
    expect(update[13]).toBe(NOW.toISOString()); // published_at
    expect(update[14]).toBe(NOW.toISOString()); // updated_at
    expect(update[15]).toBe(worker.id); // optimistic lease_owner guard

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
        reconciled: false,
      });
    }

    // Attempt closed as SUCCEEDED with the provider identifiers.
    expect(db.attemptUpdates).toHaveLength(1);
    expect(db.attemptUpdates[0][0]).toBe(attempt[0]);
    expect(db.attemptUpdates[0].slice(1, 8)).toEqual([
      TENANT,
      'SUCCEEDED',
      NOW.toISOString(),
      null,
      null,
      `mockreq_${DIST_ID}_1`,
      'PUBLISHED',
    ]);
    expect(db.attemptUpdates[0][10]).toBe(1); // generation guard

    // 1 claim tx + 1 publish-intent tx + 1 finalize tx; all committed; all with the platform dual GUC.
    expect(db.begins).toBe(3);
    expect(db.commits).toBe(3);
    expect(db.rollbacks).toBe(0);
    expect(db.releases).toBe(3);
    for (const obs of [...db.claims, ...db.contexts, ...db.beginPublish]) {
      expect(obs.txOpen).toBe(true);
      expect(obs.gucScope).toBe(true);
      expect(obs.gucActor).toBe(WORKER_ACTOR);
    }
    expect(db.openTx).toBe(0);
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

describe('MediaDistributionWorker — definite retry / backoff / dead letter', () => {
  it('retryable PUBLISH_FAILED before max attempts -> RETRY_WAIT scheduled now + 10s (attempt 1)', async () => {
    const db = new FakeDb();
    const { worker } = makeWorker(db);
    db.claimed = [claimedRow({ attempt_count: 1 })];
    db.context.set(DIST_ID, ctxRow(worker.id, { caption: 'Oops [mock:fail]' }));

    const summary = await worker.runOnce(NOW);

    expect(summary).toMatchObject({ claimed: 1, retry_wait: 1, succeeded: 0, failed: 0, dead_letter: 0, unknown_result: 0 });
    expect(summary.results[0]).toMatchObject({ status: 'RETRY_WAIT', error_code: 'PUBLISH_FAILED', final: false });

    const update = db.finalize[0];
    expect(update[3]).toBe('RETRY_WAIT');
    expect(update[5]).toBe('PUBLISH_FAILED');
    expect(update[6]).toBe('Mock publish failed');
    expect(update[7]).toBe('2026-12-16T08:00:10.000Z');
    expect(update[10]).toBe('FAILED'); // external_status
    expect(update[11]).toBe(false); // a definite failure never requires reconciliation

    expect(db.attemptUpdates).toHaveLength(1);
    expect(db.attemptUpdates[0][2]).toBe('FAILED');
    expect(db.attemptUpdates[0][4]).toBe('PUBLISH_FAILED');
    expect(db.trafficInserts).toHaveLength(0);
    expect(db.commits).toBe(3);
    expect(db.rollbacks).toBe(0);
  });

  it('retryable PUBLISH_FAILED on attempt 2 of 3 -> RETRY_WAIT with 20s backoff', async () => {
    const db = new FakeDb();
    const { worker } = makeWorker(db);
    db.claimed = [claimedRow({ attempt_count: 2 })];
    db.context.set(DIST_ID, ctxRow(worker.id, { caption: 'Oops [mock:fail]', attempt_count: 2, max_attempts: 3 }));

    const summary = await worker.runOnce(NOW);

    expect(summary.results[0]).toMatchObject({ status: 'RETRY_WAIT', error_code: 'PUBLISH_FAILED', final: false });
    expect(summary.results[0].attempt_no).toBe(2);
    expect(db.finalize[0][7]).toBe('2026-12-16T08:00:20.000Z');
    expect(db.attemptInserts[0][4]).toBe(2);
  });

  it('retryable failure on the final attempt -> DEAD_LETTER (terminal, no further next_attempt_at)', async () => {
    const db = new FakeDb();
    const { worker } = makeWorker(db);
    db.claimed = [claimedRow({ attempt_count: 3 })];
    db.context.set(DIST_ID, ctxRow(worker.id, { caption: 'nope [mock:fail]', attempt_count: 3, max_attempts: 3 }));

    const summary = await worker.runOnce(NOW);

    expect(summary).toMatchObject({ claimed: 1, dead_letter: 1, retry_wait: 0, failed: 0, succeeded: 0 });
    expect(summary.results[0]).toMatchObject({ status: 'DEAD_LETTER', error_code: 'PUBLISH_FAILED', final: true });
    expect(db.finalize[0][3]).toBe('DEAD_LETTER');
    expect(db.finalize[0][5]).toBe('PUBLISH_FAILED');
    expect(db.finalize[0][7]).toBeNull();
    expect(db.attemptUpdates[0][2]).toBe('FAILED');
    expect(db.trafficInserts).toHaveLength(0);
    expect(db.commits).toBe(3);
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

describe('MediaDistributionWorker — timeout / lost response is UNKNOWN, never a failure', () => {
  it('[mock:timeout] -> UNKNOWN_RESULT with reconciliation_required and a re-check backoff (no traffic, no fake success)', async () => {
    const db = new FakeDb();
    const { worker } = makeWorker(db);
    db.claimed = [claimedRow({ attempt_count: 2 })];
    db.context.set(DIST_ID, ctxRow(worker.id, { caption: 'slow [mock:timeout]', attempt_count: 2, max_attempts: 3 }));

    const summary = await worker.runOnce(NOW);

    expect(summary).toMatchObject({ claimed: 1, unknown_result: 1, failed: 0, retry_wait: 0, dead_letter: 0, succeeded: 0 });
    expect(summary.results[0]).toMatchObject({ status: 'UNKNOWN_RESULT', error_code: 'TIMEOUT', final: false });

    const update = db.finalize[0];
    expect(update[3]).toBe('UNKNOWN_RESULT');
    expect(update[7]).toBe('2026-12-16T08:00:30.000Z'); // RECONCILE_BACKOFF_SECONDS
    expect(update[8]).toBeNull(); // no platform_post_ref is ever invented
    expect(update[11]).toBe(true); // reconciliation_required
    expect(update[12]).toBeNull(); // reconciled_at
    expect(update[13]).toBeNull(); // published_at
    expect(db.attemptUpdates[0][2]).toBe('UNKNOWN');
    expect(db.trafficInserts).toHaveLength(0);
  });

  it('[mock:timeout] on the FINAL attempt still becomes UNKNOWN_RESULT — it is never dead-lettered as a failure', async () => {
    const db = new FakeDb();
    const { worker } = makeWorker(db);
    db.claimed = [claimedRow({ attempt_count: 3 })];
    db.context.set(DIST_ID, ctxRow(worker.id, { caption: 'slow [mock:timeout]', attempt_count: 3, max_attempts: 3 }));

    const summary = await worker.runOnce(NOW);

    expect(summary).toMatchObject({ unknown_result: 1, dead_letter: 0, failed: 0 });
    expect(summary.results[0].status).toBe('UNKNOWN_RESULT');
  });

  it('[mock:lost-response] -> UNKNOWN_RESULT even though the provider accepted the publish', async () => {
    const db = new FakeDb();
    const { worker, adapter } = makeWorker(db);
    db.claimed = [claimedRow()];
    db.context.set(DIST_ID, ctxRow(worker.id, { caption: 'ship it [mock:lost-response]' }));

    const summary = await worker.runOnce(NOW);

    expect(summary.unknown_result).toBe(1);
    expect(summary.results[0]).toMatchObject({ status: 'UNKNOWN_RESULT', error_code: 'RESPONSE_LOST', final: false });
    // The provider really did publish — the key is registered — but we did NOT claim success.
    expect(adapter.publishedKeys()).toEqual([PROVIDER_KEY]);
    expect(db.finalize[0][10]).toBe('PUBLISHED'); // external_status observed
    expect(db.finalize[0][11]).toBe(true); // reconciliation_required
    expect(db.finalize[0][13]).toBeNull(); // published_at is NOT written without reconciliation
    expect(db.trafficInserts).toHaveLength(0);
  });

  it('[mock:unknown] -> UNKNOWN_RESULT and the provider itself cannot tell the outcome', async () => {
    const db = new FakeDb();
    const { worker, adapter } = makeWorker(db);
    db.claimed = [claimedRow()];
    db.context.set(DIST_ID, ctxRow(worker.id, { caption: 'hmm [mock:unknown]' }));

    const summary = await worker.runOnce(NOW);

    expect(summary.unknown_result).toBe(1);
    expect(summary.results[0]).toMatchObject({ status: 'UNKNOWN_RESULT', error_code: 'RESULT_UNKNOWN' });
    expect(adapter.publishedKeys()).toEqual([]);
  });
});

describe('MediaDistributionWorker — reconciliation (query the provider, never re-send blindly)', () => {
  it('reconcileOne resolves a lost-response row to SUCCEEDED using the provider state (no second publish)', async () => {
    const db = new FakeDb();
    const { worker, adapter } = makeWorker(db);
    const { publishSpy, querySpy, openTxAtQuery } = spyExternal(adapter, db);
    db.claimed = [claimedRow()];
    db.context.set(DIST_ID, ctxRow(worker.id, { caption: 'ship it [mock:lost-response]' }));
    await worker.runOnce(NOW);
    expect(summary0(await worker.runOnce(new Date(NOW.getTime() + 60_000)))).toBe(0);

    // Merchant triggers reconciliation.
    db.reconcile.set(DIST_ID, reconcileRow());
    const result = await worker.reconcileOne(DIST_ID, TENANT, new Date('2026-12-16T09:00:00.000Z'));

    expect(result).toMatchObject({ status: 'RECONCILED', final: true, reconciled: true, error_code: null });
    expect(querySpy).toHaveBeenCalledTimes(1);
    expect(querySpy.mock.calls[0][0]).toMatchObject({ providerIdempotencyKey: PROVIDER_KEY, distributionId: DIST_ID });
    expect(openTxAtQuery).toEqual([0]); // the provider lookup is also outside any transaction
    expect(publishSpy).toHaveBeenCalledTimes(1); // still only the ORIGINAL publish

    const update = db.reconcileFinalize[0];
    expect(update[3]).toBe('SUCCEEDED');
    expect(update[7]).toBe(`mockpost_${DIST_ID}_1`); // platform_post_ref from the provider
    expect(update[8]).toBe(`mockreq_${DIST_ID}_1`); // external_request_id from the provider
    expect(update[9]).toBe('PUBLISHED');
    expect(update[10]).toBe('2026-12-16T09:00:00.000Z'); // reconciled_at
    expect(update[11]).toBe(NOW.toISOString()); // published_at comes from the provider
    // Reconciled success still writes the (mock, explicitly labelled) traffic events.
    expect(db.trafficInserts).toHaveLength(3);
    expect(JSON.parse(String(db.trafficInserts[0][10]))).toMatchObject({ reconciled: true });
    expect(db.attemptReconcileUpdates).toHaveLength(1);
  });

  it('reconcileOne keeps UNKNOWN_RESULT and writes NOTHING when the provider is still uncertain', async () => {
    const db = new FakeDb();
    const { worker, adapter } = makeWorker(db);
    db.claimed = [claimedRow()];
    db.context.set(DIST_ID, ctxRow(worker.id, { caption: 'hmm [mock:unknown]' }));
    await worker.runOnce(NOW);

    db.reconcile.set(DIST_ID, reconcileRow());
    const result = await worker.reconcileOne(DIST_ID, TENANT, NOW);

    expect(result).toMatchObject({ status: 'UNKNOWN_RESULT', error_code: 'RESULT_UNKNOWN', final: false });
    expect(db.reconcileFinalize).toHaveLength(0);
    expect(db.finalize).toHaveLength(1); // only the original attempt's finalize
    expect(adapter.publishedKeys()).toEqual([]);
  });

  it('reconcileOne reports EXTERNAL_NOT_FOUND and changes nothing when the provider never accepted the request', async () => {
    const db = new FakeDb();
    const { worker } = makeWorker(db);
    db.reconcile.set(DIST_ID, reconcileRow());

    const result = await worker.reconcileOne(DIST_ID, TENANT, NOW);

    expect(result).toMatchObject({ status: 'SKIPPED', error_code: 'EXTERNAL_NOT_FOUND', final: false });
    expect(db.reconcileFinalize).toHaveLength(0);
  });

  it('reconcileOne reports MEDIA_NOT_FOUND for a row outside the tenant', async () => {
    const db = new FakeDb();
    const { worker } = makeWorker(db);
    const result = await worker.reconcileOne(DIST_ID, TENANT, NOW);
    expect(result).toMatchObject({ status: 'SKIPPED', error_code: 'MEDIA_NOT_FOUND', final: false });
  });

  it('reconcileOne is fenced when the generation moved on (a newer worker owns the row)', async () => {
    const db = new FakeDb();
    const { worker } = makeWorker(db);
    db.claimed = [claimedRow()];
    db.context.set(DIST_ID, ctxRow(worker.id, { caption: 'ship it [mock:lost-response]' }));
    await worker.runOnce(NOW);
    db.reconcile.set(DIST_ID, reconcileRow());
    db.reconcileFinalizeRowCount = 0;

    const result = await worker.reconcileOne(DIST_ID, TENANT, NOW);

    expect(result).toMatchObject({ status: 'SKIPPED', error_code: 'FENCED', fenced: true });
    expect(db.trafficInserts).toHaveLength(0);
  });

  it('resolveManually records an explicit human decision (PUBLISHED) with reconciled_at + published_at', async () => {
    const db = new FakeDb();
    const { worker } = makeWorker(db);
    db.reconcile.set(DIST_ID, reconcileRow({ generation: 7 }));

    const result = await worker.resolveManually(DIST_ID, TENANT, 'PUBLISHED', 'confirmed in the provider UI', 'user-1', NOW);

    expect(result).toMatchObject({ status: 'SUCCEEDED', final: true, reconciled: true, error_code: null });
    const update = db.manualResolve[0];
    expect(update[2]).toBe(7); // generation guard
    expect(update[3]).toBe('SUCCEEDED');
    expect(JSON.parse(String(update[4]))).toMatchObject({
      manual_resolution: true,
      outcome: 'PUBLISHED',
      note: 'confirmed in the provider UI',
      actor_id: 'user-1',
    });
    expect(update[8]).toBe(NOW.toISOString()); // reconciled_at
    expect(update[9]).toBe(NOW.toISOString()); // published_at
  });

  it('resolveManually RETRY re-queues the row and never marks it published', async () => {
    const db = new FakeDb();
    const { worker } = makeWorker(db);
    db.reconcile.set(DIST_ID, reconcileRow({ generation: 2 }));

    const result = await worker.resolveManually(DIST_ID, TENANT, 'RETRY', 'provider never got it', 'user-1', NOW);

    expect(result).toMatchObject({ status: 'SKIPPED', final: false, reconciled: true });
    const update = db.manualResolve[0];
    expect(update[3]).toBe('QUEUED');
    expect(update[7]).toBe(NOW.toISOString()); // next_attempt_at
    expect(update[9]).toBeNull(); // published_at stays NULL
    expect(update[10]).toBeNull(); // platform_post_ref stays NULL
  });

  it('resolveManually is fenced when the generation no longer matches', async () => {
    const db = new FakeDb();
    const { worker } = makeWorker(db);
    db.reconcile.set(DIST_ID, reconcileRow({ generation: 2 }));
    db.manualResolveRowCount = 0;

    const result = await worker.resolveManually(DIST_ID, TENANT, 'FAILED', 'nope', 'user-1', NOW);

    expect(result).toMatchObject({ status: 'SKIPPED', error_code: 'FENCED', fenced: true });
  });
});

describe('MediaDistributionWorker — idempotency and crash recovery', () => {
  it('a retry re-uses the SAME provider idempotency key and the provider answers duplicate=true instead of publishing twice', async () => {
    const db = new FakeDb();
    const { worker, adapter } = makeWorker(db);
    db.claimed = [claimedRow()];
    db.context.set(DIST_ID, ctxRow(worker.id));
    await worker.runOnce(NOW);
    expect(adapter.publishedKeys()).toEqual([PROVIDER_KEY]);

    // Second run: the row was re-claimed after a lease expiry (prior intent exists).
    db.claimed = [claimedRow({ attempt_count: 2, generation: 2, prior_status: 'PROCESSING', prior_intent_at: NOW.toISOString() })];
    db.context.set(DIST_ID, ctxRow(worker.id, { attempt_count: 2, generation: 2 }));
    const summary = await worker.runOnce(new Date(NOW.getTime() + 120_000));

    // Recovery queried the provider first and found the publish — no second publish.
    expect(summary.results[0]).toMatchObject({ status: 'RECONCILED', reconciled: true });
    expect(adapter.publishedKeys()).toEqual([PROVIDER_KEY]);
  });

  it('the provider idempotency key is derived once and never changes across retries', async () => {
    const db = new FakeDb();
    const { worker, adapter } = makeWorker(db);
    const { publishSpy } = spyExternal(adapter, db);
    db.claimed = [claimedRow({ attempt_count: 1, provider_idempotency_key: null })];
    db.context.set(DIST_ID, ctxRow(worker.id, { caption: 'boom [mock:fail]' }));
    await worker.runOnce(NOW);

    db.claimed = [claimedRow({ attempt_count: 2, generation: 2, prior_status: 'RETRY_WAIT', prior_intent_at: NOW.toISOString() })];
    db.context.set(DIST_ID, ctxRow(worker.id, { caption: 'boom [mock:fail]', attempt_count: 2, generation: 2 }));
    await worker.runOnce(new Date(NOW.getTime() + 120_000));

    expect(publishSpy.mock.calls.map((call) => call[0].providerIdempotencyKey)).toEqual([PROVIDER_KEY, PROVIDER_KEY]);
    expect(db.attachUpdates.map((params) => params[2])).toEqual([PROVIDER_KEY, PROVIDER_KEY]);
  });

  it('a re-claimed row whose external call may already have been issued ALWAYS queries the provider before publishing', async () => {
    const db = new FakeDb();
    const { worker, adapter } = makeWorker(db);
    const { publishSpy, querySpy } = spyExternal(adapter, db);
    // First attempt publishes successfully.
    db.claimed = [claimedRow()];
    db.context.set(DIST_ID, ctxRow(worker.id));
    await worker.runOnce(NOW);
    expect(publishSpy).toHaveBeenCalledTimes(1);

    // The row is re-claimed after a lease expiry: an external call MAY already have
    // been issued, so the provider MUST be asked first.
    db.claimed = [
      claimedRow({ attempt_count: 2, generation: 4, prior_status: 'PUBLISHING', prior_intent_at: NOW.toISOString() }),
    ];
    db.context.set(DIST_ID, ctxRow(worker.id, { attempt_count: 2, generation: 4 }));

    const summary = await worker.runOnce(new Date(NOW.getTime() + 120_000));

    expect(querySpy).toHaveBeenCalledTimes(1);
    expect(publishSpy).toHaveBeenCalledTimes(1); // no second publish
    expect(summary.results[0]).toMatchObject({ status: 'RECONCILED', reconciled: true });
    expect(adapter.publishedKeys()).toEqual([PROVIDER_KEY]);
  });

  it('a row that never intended to publish is published directly (no provider lookup)', async () => {
    const db = new FakeDb();
    const { worker, adapter } = makeWorker(db);
    const { publishSpy, querySpy } = spyExternal(adapter, db);
    db.claimed = [claimedRow({ prior_status: 'QUEUED', prior_intent_at: null })];
    db.context.set(DIST_ID, ctxRow(worker.id));

    const summary = await worker.runOnce(NOW);

    expect(querySpy).not.toHaveBeenCalled();
    expect(publishSpy).toHaveBeenCalledTimes(1);
    expect(summary.succeeded).toBe(1);
  });

  it('after a failed finalize (DB error) the next run queries the provider instead of blindly re-sending', async () => {
    const db = new FakeDb();
    const { worker, adapter } = makeWorker(db);
    const { publishSpy, querySpy } = spyExternal(adapter, db);
    db.failOn = (text) => text.includes('AND lease_owner = $16');
    db.claimed = [claimedRow()];
    db.context.set(DIST_ID, ctxRow(worker.id));

    const first = await worker.runOnce(NOW);
    expect(first).toMatchObject({ claimed: 1, errored: 1, succeeded: 0 });
    expect(first.results[0]).toMatchObject({ status: 'ERROR', error_code: 'WORKER_TRANSACTION_FAILED' });
    expect(db.rollbacks).toBe(1);
    expect(db.trafficInserts).toHaveLength(0);

    // The provider already accepted the publish; the row is re-claimed after the lease expires.
    db.failOn = null;
    db.claimed = [claimedRow({ attempt_count: 2, generation: 2, prior_status: 'PROCESSING', prior_intent_at: NOW.toISOString() })];
    db.context.set(DIST_ID, ctxRow(worker.id, { attempt_count: 2, generation: 2 }));
    const second = await worker.runOnce(new Date(NOW.getTime() + 120_000));

    expect(publishSpy).toHaveBeenCalledTimes(1); // still only the first external call
    expect(querySpy).toHaveBeenCalledTimes(1);
    expect(second.results[0]).toMatchObject({ status: 'RECONCILED', reconciled: true });
  });
});

describe('MediaDistributionWorker — fencing (a late worker never overwrites a newer result)', () => {
  it('fences the attempt and never calls the adapter when the PROCESSING -> PUBLISHING intent loses the guard', async () => {
    const db = new FakeDb();
    const { worker, adapter } = makeWorker(db);
    const { publishSpy } = spyExternal(adapter, db);
    db.beginPublishRowCount = 0;
    db.claimed = [claimedRow()];
    db.context.set(DIST_ID, ctxRow(worker.id));

    const summary = await worker.runOnce(NOW);

    expect(publishSpy).not.toHaveBeenCalled();
    expect(summary).toMatchObject({ claimed: 1, skipped: 1, fenced: 1, succeeded: 0 });
    expect(summary.results[0]).toMatchObject({ status: 'SKIPPED', error_code: 'FENCED', fenced: true });
    expect(db.fenceUpdates).toHaveLength(1);
    expect(db.fenceUpdates[0][3]).toBe('FENCED');
    expect(db.finalize).toHaveLength(0);
    expect(db.trafficInserts).toHaveLength(0);
  });

  it('fences the attempt and writes NO traffic when the finalize CAS no longer matches (late worker)', async () => {
    const db = new FakeDb();
    const { worker } = makeWorker(db);
    db.finalizeRowCount = 0;
    db.claimed = [claimedRow()];
    db.context.set(DIST_ID, ctxRow(worker.id));

    const summary = await worker.runOnce(NOW);

    expect(summary).toMatchObject({ claimed: 1, skipped: 1, fenced: 1, succeeded: 0 });
    expect(summary.results[0]).toMatchObject({ status: 'SKIPPED', error_code: 'FENCED', fenced: true });
    expect(db.trafficInserts).toHaveLength(0);
    expect(db.attemptUpdates).toHaveLength(0);
    expect(db.fenceUpdates).toHaveLength(1);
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
    expect(db.finalize[0][3]).toBe('FAILED');
    expect(db.finalize[0][5]).toBe('AUTH_EXPIRED');
    expect(db.finalize[0][11]).toBe(false); // definite -> no reconciliation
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
      const { publishSpy, querySpy } = spyExternal(adapter, db);
      db.claimed = [claimedRow()];
      db.context.set(DIST_ID, ctxRow(worker.id, override));

      const summary = await worker.runOnce(NOW);

      expect(publishSpy).not.toHaveBeenCalled();
      expect(querySpy).not.toHaveBeenCalled();
      expect(summary.failed).toBe(1);
      expect(summary.results[0]).toMatchObject({ status: 'FAILED', error_code: expectedCode, final: true });
      expect(db.finalize[0][5]).toBe(expectedCode);
      expect(db.trafficInserts).toHaveLength(0);
      expect(db.commits).toBe(3);
    },
  );
});

describe('MediaDistributionWorker — lease, crash recovery and batch semantics', () => {
  it('returns an empty summary without touching attempts when nothing is due', async () => {
    const db = new FakeDb();
    const { worker } = makeWorker(db);
    const summary = await worker.runOnce(NOW);
    expect(summary).toMatchObject({
      claimed: 0,
      succeeded: 0,
      failed: 0,
      retry_wait: 0,
      dead_letter: 0,
      unknown_result: 0,
      skipped: 0,
      errored: 0,
    });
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

  it('expires stale PROCESSING/PUBLISHING attempts of re-claimed rows (crash recovery)', async () => {
    const db = new FakeDb();
    const { worker } = makeWorker(db);
    db.claimed = [claimedRow(), claimedRow({ id: DIST_2, provider_idempotency_key: PROVIDER_KEY_2 })];

    const summary = await worker.runOnce(NOW);

    expect(db.expiredAttemptIds).toEqual([[DIST_ID, DIST_2]]);
    // No CONTEXT_SQL row -> both rows are treated as lease-lost and skipped.
    expect(summary).toMatchObject({ claimed: 2, skipped: 2, succeeded: 0, failed: 0, errored: 0 });
    expect(summary.results.map((r) => r.status)).toEqual(['SKIPPED', 'SKIPPED']);
  });

  it('skips a row when the CONTEXT_SQL lookup finds no row owned by this worker (lease lost)', async () => {
    const db = new FakeDb();
    const { worker, adapter } = makeWorker(db);
    const { publishSpy } = spyExternal(adapter, db);
    db.claimed = [claimedRow()];
    db.context.set(DIST_ID, ctxRow(worker.id, { lease_owner: 'another-worker' }));

    const summary = await worker.runOnce(NOW);

    expect(summary).toMatchObject({ claimed: 1, skipped: 1 });
    expect(summary.results[0]).toMatchObject({ status: 'SKIPPED', error_code: null, final: false });
    expect(publishSpy).not.toHaveBeenCalled();
    expect(db.finalize).toHaveLength(0);
  });

  it('rolls back the claim transaction on a DB error and propagates it (no partial claim)', async () => {
    const db = new FakeDb();
    db.failOn = (text) => text.startsWith('INSERT INTO media_distribution_attempt');
    const { worker } = makeWorker(db);
    db.claimed = [claimedRow({ attempt_count: 2 })];
    db.context.set(DIST_ID, ctxRow(worker.id, { attempt_count: 2 }));

    await expect(worker.runOnce(NOW)).rejects.toThrow('simulated database failure');

    expect(db.begins).toBe(1);
    expect(db.commits).toBe(0);
    expect(db.rollbacks).toBe(1);
    expect(db.releases).toBe(1);
    expect(db.trafficInserts).toHaveLength(0);
    expect(db.finalize).toHaveLength(0);
    expect(db.openTx).toBe(0);
  });

  it('processes a mixed batch, with aggregated counters and per-row transactions', async () => {
    const db = new FakeDb();
    const { worker } = makeWorker(db);
    db.claimed = [claimedRow(), claimedRow({ id: DIST_2, attempt_count: 1, provider_idempotency_key: PROVIDER_KEY_2 })];
    db.context.set(DIST_ID, ctxRow(worker.id));
    db.context.set(
      DIST_2,
      ctxRow(worker.id, { id: DIST_2, provider_idempotency_key: PROVIDER_KEY_2, caption: 'nope [mock:fail]', channel_status: 'PAUSED' }),
    );

    const summary = await worker.runOnce(NOW);

    expect(summary).toMatchObject({
      claimed: 2,
      succeeded: 1,
      failed: 1,
      retry_wait: 0,
      dead_letter: 0,
      unknown_result: 0,
      skipped: 0,
      errored: 0,
    });
    expect(summary.results.map((r) => [r.distribution_id, r.status, r.error_code])).toEqual([
      [DIST_ID, 'SUCCEEDED', null],
      [DIST_2, 'FAILED', 'CHANNEL_PAUSED'],
    ]);
    // 1 claim tx + 2 x (intent tx + finalize tx).
    expect(db.begins).toBe(5);
    expect(db.commits).toBe(5);
    expect(db.rollbacks).toBe(0);
    expect(db.releases).toBe(5);
    // Only the successful row produced traffic.
    expect(db.trafficInserts).toHaveLength(3);
    expect(db.trafficInserts.every((p) => p[6] === DIST_ID)).toBe(true);
    expect(db.openTx).toBe(0);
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

/** Helper used by the reconciliation test to assert the follow-up run claims nothing. */
function summary0(summary: { claimed: number }): number {
  return summary.claimed;
}

/* -------------------------------------------------------------------------- */
/* §3.2 failureFromError regression — retryable must be `!isDefinite`          */
/* -------------------------------------------------------------------------- */

describe('MediaDistributionWorker — failure classification (9 behaviours)', () => {
  const classify = (worker: MediaDistributionWorker, code: string) =>
    (
      worker as unknown as {
        failureFromError: (n: { code: string; message: string; retryable: boolean }) => {
          retryable: boolean;
          uncertain: boolean;
          errorCode: string | null;
          externalStatus: string | null;
        };
      }
    ).failureFromError({ code, message: `simulated ${code}`, retryable: false });

  const definiteCases: Array<[string, string]> = [
    ['NOT_CONNECTED', 'channel not connected'],
    ['AUTH_EXPIRED', 'authorization expired'],
    ['INSUFFICIENT_SCOPE', 'missing publish scope'],
    ['CHANNEL_PAUSED', 'channel paused'],
    ['CHANNEL_ERROR', 'deterministic business error'],
  ];

  it.each(definiteCases)('%s (%s) is a definite failure: never retried and not uncertain', (_code, label) => {
    const db = new FakeDb();
    const { worker } = makeWorker(db);
    const normalized = classify(worker, _code);
    expect(normalized.errorCode).toBe(_code);
    expect(normalized.retryable).toBe(false);
    expect(normalized.uncertain).toBe(false);
    expect(normalized.externalStatus).toBe('FAILED');
    const decision = classifyPublishOutcome({
      publish: {
        status: 'FAILED',
        retryable: normalized.retryable,
        errorCode: _code,
        errorMessage: label,
        platformPostRef: null,
        result: null,
        uncertain: normalized.uncertain,
        externalRequestId: null,
        externalStatus: normalized.externalStatus,
        resultPayload: null,
        duplicate: false,
      },
      attemptCount: 1,
      maxAttempts: 3,
      now: NOW,
    });
    expect(decision.status).toBe('FAILED');
    expect(decision.reconciliationRequired).toBe(false);
  });

  const transientCases: Array<[string, string]> = [
    ['ADAPTER_ERROR', 'temporary network failure'],
    ['PUBLISH_FAILED', 'temporary server failure'],
    ['TIMEOUT', 'transport timeout'],
    ['RATE_LIMITED', 'provider rate limit'],
  ];

  it.each(transientCases)('%s (%s) is retryable even when the adapter normalized it as retryable=false (regression)', (code) => {
    const db = new FakeDb();
    const { worker } = makeWorker(db);
    const normalized = classify(worker, code);
    // NOTE: the input says retryable:false on purpose — the OLD buggy code used
    // that value (`definite` array was always truthy) and returned false here.
    expect(normalized.retryable).toBe(true);
    expect(normalized.errorCode).toBe(code);
    expect(normalized.uncertain).toBe(true);
    expect(normalized.externalStatus).toBe('UNKNOWN');
  });

  it.each(['TIMEOUT', 'RESPONSE_LOST', 'RESULT_UNKNOWN'])(
    'uncertain %s maps to UNKNOWN_RESULT with reconciliation_required (never FAILED/SUCCEEDED)',
    (code) => {
      const db = new FakeDb();
      const { worker } = makeWorker(db);
      const normalized = classify(worker, code);
      const decision = classifyPublishOutcome({
        publish: {
          status: 'TIMEOUT',
          retryable: normalized.retryable,
          errorCode: code,
          errorMessage: code,
          platformPostRef: null,
          result: null,
          uncertain: normalized.uncertain,
          externalRequestId: null,
          externalStatus: normalized.externalStatus,
          resultPayload: null,
          duplicate: false,
        },
        attemptCount: 1,
        maxAttempts: 3,
        now: NOW,
      });
      expect(decision.status).toBe('UNKNOWN_RESULT');
      expect(decision.reconciliationRequired).toBe(true);
      expect(decision.attemptStatus).toBe('UNKNOWN');
      expect(decision.platformPostRef).toBeNull();
      expect(decision.nextAttemptAt?.getTime()).toBe(NOW.getTime() + 30_000);
    },
  );

  it('a definite transient failure at the last attempt becomes DEAD_LETTER (not UNKNOWN_RESULT)', () => {
    const db = new FakeDb();
    const { worker } = makeWorker(db);
    const normalized = classify(worker, 'PUBLISH_FAILED');
    expect(normalized.retryable).toBe(true);
    const publish = {
      status: 'FAILED' as const,
      retryable: normalized.retryable,
      errorCode: 'PUBLISH_FAILED',
      errorMessage: 'temporary server failure',
      platformPostRef: null,
      result: null,
      uncertain: false, // provider definitively refused — no reconciliation needed
      externalRequestId: null,
      externalStatus: 'FAILED',
      resultPayload: null,
      duplicate: false,
    };
    const last = classifyPublishOutcome({ publish, attemptCount: 3, maxAttempts: 3, now: NOW });
    expect(last.status).toBe('DEAD_LETTER');
    const before = classifyPublishOutcome({ publish, attemptCount: 2, maxAttempts: 3, now: NOW });
    expect(before.status).toBe('RETRY_WAIT');
  });

  it('every failed publish attempt carries the SAME stable provider idempotency key', async () => {
    const db = new FakeDb();
    const { worker, adapter } = makeWorker(db);
    const { publishSpy } = spyExternal(adapter, db);
    const expectedKey = deriveProviderIdempotencyKey(DIST_ID);
    expect(expectedKey).toBe(`media-pub:${DIST_ID}:publish`);

    db.claimed = [claimedRow({ attempt_count: 1 })];
    db.context.set(DIST_ID, ctxRow(worker.id, { caption: 'fail [mock:fail]' }));
    await worker.runOnce(NOW);
    expect(db.finalize[0][3]).toBe('RETRY_WAIT');

    db.claimed = [claimedRow({ attempt_count: 2, generation: 2, prior_status: 'RETRY_WAIT', prior_intent_at: NOW.toISOString() })];
    db.context.set(DIST_ID, ctxRow(worker.id, { caption: 'fail [mock:fail]', attempt_count: 2, generation: 2 }));
    await worker.runOnce(new Date(NOW.getTime() + 120_000));

    expect(publishSpy).toHaveBeenCalledTimes(2);
    expect(publishSpy.mock.calls.map((call) => call[0].providerIdempotencyKey)).toEqual([expectedKey, expectedKey]);
    expect(db.attemptInserts.map((params) => params[10])).toEqual([expectedKey, expectedKey]);
  });
});
