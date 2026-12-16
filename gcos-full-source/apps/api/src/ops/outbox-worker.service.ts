import { Inject, Injectable, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { hostname } from 'node:os';
import { Pool, PoolClient } from 'pg';
import { newUlid } from '@gcos/shared';
import { PLATFORM_DATABASE_POOL, isPlatformPoolFallback } from '../db/platform-database.module';
import { NoopNotificationSink } from './adapters/noop-notification.sink';
import { OPS_NOTIFICATION_SINK } from './ops.tokens';
import type { NotificationSinkPort } from './ops.ports';
import type { OutboxEntry } from './ops.types';
import type { OutboxStatus } from './ops.constants';
import {
  ATTEMPT_BY_KEY_SQL,
  FINALIZE_ATTEMPT_SQL,
  OPEN_ATTEMPT_SQL,
  OUTBOX_V3_FUNCTIONS,
  classifyDeliveryError,
  isAuthorizationError,
  isDbUnavailableError,
  isFencedError,
  outboxIdempotencyKey,
  toClaim,
  type ClaimedOutboxRow,
  type DeliveryAttemptStatus,
  type OutboxAuditResult,
  type OutboxClaim,
} from './outbox/outbox-v3';

/** Exponential backoff: base * 2^(attempt-1), capped at 300s. Pure + unit-testable. */
export function computeOutboxBackoffMs(attempt: number, baseMs = 1000, capMs = 300_000): number {
  const n = Number.isFinite(attempt) ? Math.max(1, Math.floor(attempt)) : 1;
  const raw = baseMs * Math.pow(2, n - 1);
  return Math.min(capMs, Math.max(0, Math.floor(raw)));
}

export function readOutboxWorkerConfig(env: NodeJS.ProcessEnv = process.env) {
  const int = (key: string, dflt: number, min: number, max: number): number => {
    const raw = env[key];
    if (raw === undefined || raw === '') return dflt;
    const n = Number(raw);
    if (!Number.isFinite(n) || !Number.isInteger(n)) return dflt;
    return Math.min(max, Math.max(min, n));
  };
  return {
    enabled: env.OPS_OUTBOX_WORKER_ENABLED === '1',
    intervalMs: int('OPS_OUTBOX_WORKER_INTERVAL_MS', 5000, 200, 300_000),
    leaseMs: int('OPS_OUTBOX_LEASE_MS', 30_000, 1000, 3_600_000),
    maxAttempts: int('OPS_OUTBOX_MAX_ATTEMPTS', 5, 1, 50),
    batch: int('OPS_OUTBOX_BATCH', 20, 1, 200),
    baseBackoffMs: int('OPS_OUTBOX_BACKOFF_BASE_MS', 1000, 0, 60_000),
    /** Lease heartbeat cadence; never longer than a third of the lease. */
    heartbeatMs: int('OPS_OUTBOX_HEARTBEAT_MS', 5000, 500, 600_000),
  };
}

export interface OutboxRunSummary {
  readonly run_at: string;
  readonly claimed: number;
  readonly sent: number;
  readonly failed: number;
  readonly dead_lettered: number;
  readonly unknown: number;
  readonly fenced: number;
  readonly db_unavailable: number;
  /** Non-zero means at least one audit row could not be written: NOT swallowed. */
  readonly audit_failures: number;
}

export interface OutboxWorkerHealth {
  readonly enabled: boolean;
  readonly running: boolean;
  readonly worker_id: string;
  readonly config: { interval_ms: number; lease_ms: number; batch: number; max_attempts: number };
  readonly last_run_at: string | null;
  readonly last_error: string | null;
  /** Top-level counters consumed verbatim by the platform UI. */
  readonly expired_leases: number;
  readonly dead_letter: number;
  readonly fenced_rejections: number;
  readonly audit_failures: number;
  readonly metrics: {
    runs: number;
    claimed: number;
    sent: number;
    failed: number;
    dead_lettered: number;
    unknown: number;
    fenced: number;
    db_unavailable: number;
    audit_failures: number;
  };
  readonly backlog: {
    available: boolean;
    pending: number;
    sent: number;
    dead_letter: number;
    expired_leases: number;
    oldest_pending_created_at: string | null;
    error?: string;
  };
  readonly delivery_attempts: {
    available: boolean;
    by_status: Record<string, number>;
    error?: string;
  };
  readonly pool: { fallback_to_shared_pool: boolean };
}

interface OutboxRow {
  id: string;
  dedupe_key: string;
  scope: OutboxEntry['scope'];
  principal_id: string;
  type: string;
  title: string;
  body: string;
  source_id: string | null;
  status: OutboxStatus;
  attempts: number;
  last_error: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function rowToEntry(r: OutboxRow): OutboxEntry {
  return {
    id: r.id,
    dedupeKey: r.dedupe_key,
    scope: r.scope,
    principalId: r.principal_id,
    type: r.type,
    title: r.title,
    body: r.body,
    sourceId: r.source_id ?? null,
    status: r.status,
    attempts: Number(r.attempts),
    lastError: r.last_error ?? null,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

/**
 * Automatic Outbox Worker v3 (internal NOOP sink only — no email/SMS/HTTP).
 *
 * v3 guarantees (see outbox/outbox-v3.ts and OUTBOX_RELIABILITY_REPORT.md):
 *  - claim via gcos_ops_outbox_claim_v3; every transition is a v3 CAS that
 *    checks owner + generation + lease, so a late worker is FENCED.
 *  - the external delivery runs with NO open database transaction.
 *  - an ambiguous transport error is UNKNOWN, reconciled through
 *    `sink.queryResult`, never silently downgraded to a retryable failure.
 *  - audit rows carry the REAL result and an audit write failure is surfaced.
 */
@Injectable()
export class OutboxWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly config = readOutboxWorkerConfig();
  readonly workerId = `outbox-worker:${hostname()}:${process.pid}:${randomBytes(6).toString('hex')}`;
  private timer: NodeJS.Timeout | null = null;
  private inFlight = false;
  private lastRunAt: string | null = null;
  private lastError: string | null = null;
  private readonly metrics = {
    runs: 0,
    claimed: 0,
    sent: 0,
    failed: 0,
    dead_lettered: 0,
    unknown: 0,
    fenced: 0,
    db_unavailable: 0,
    audit_failures: 0,
  };
  private sink: NotificationSinkPort;

  constructor(
    @Optional() @Inject(PLATFORM_DATABASE_POOL) private readonly pool?: Pool,
    @Optional() @Inject(OPS_NOTIFICATION_SINK) sink?: NotificationSinkPort,
  ) {
    this.sink = sink ?? new NoopNotificationSink();
  }

  onModuleInit(): void {
    if (!this.config.enabled || !this.pool) return;
    this.timer = setInterval(() => {
      void this.runOnce().catch(() => undefined);
    }, this.config.intervalMs);
    if (typeof this.timer.unref === 'function') this.timer.unref();
    void this.runOnce().catch(() => undefined);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  isRunning(): boolean {
    return this.timer !== null;
  }

  /** Sink injection point for tests and for wiring a real adapter later. */
  setSink(sink: NotificationSinkPort): void {
    this.sink = sink;
  }

  async runOnce(nowMs: number = Date.now()): Promise<OutboxRunSummary> {
    const runAt = new Date(nowMs).toISOString();
    const summary = {
      run_at: runAt,
      claimed: 0,
      sent: 0,
      failed: 0,
      dead_lettered: 0,
      unknown: 0,
      fenced: 0,
      db_unavailable: 0,
      audit_failures: 0,
    };
    if (!this.pool || this.inFlight) return summary;
    this.inFlight = true;
    let auditFailures = 0;
    try {
      const res = await this.pool.query(
        `SELECT * FROM ${OUTBOX_V3_FUNCTIONS.claim}($1, $2, $3, $4)`,
        [this.workerId, this.config.batch, nowMs, this.config.leaseMs],
      );
      const rows = res.rows as ClaimedOutboxRow[];
      summary.claimed = rows.length;

      for (const row of rows) {
        const claim = toClaim(row, this.workerId, nowMs, this.config.leaseMs);
        const entry = rowToEntry(row as unknown as OutboxRow);
        const outcome = await this.deliverOne(entry, claim, nowMs);
        auditFailures += outcome.auditFailures;
        if (outcome.bucket === 'sent') summary.sent += 1;
        else if (outcome.bucket === 'dead') summary.dead_lettered += 1;
        else if (outcome.bucket === 'unknown') summary.unknown += 1;
        else if (outcome.bucket === 'fenced') summary.fenced += 1;
        else if (outcome.bucket === 'db') summary.db_unavailable += 1;
        else summary.failed += 1;
      }

      summary.audit_failures = auditFailures;
      this.metrics.runs += 1;
      this.metrics.claimed += summary.claimed;
      this.metrics.sent += summary.sent;
      this.metrics.failed += summary.failed;
      this.metrics.dead_lettered += summary.dead_lettered;
      this.metrics.unknown += summary.unknown;
      this.metrics.fenced += summary.fenced;
      this.metrics.db_unavailable += summary.db_unavailable;
      this.metrics.audit_failures += auditFailures;
      this.lastRunAt = runAt;
      this.lastError = auditFailures > 0 ? `OUTBOX_AUDIT_WRITE_FAILED (${auditFailures})` : null;
      if (auditFailures > 0) {
        // Never swallowed: the caller must be able to observe the audit gap.
        throw new Error(`OUTBOX_AUDIT_WRITE_FAILED: ${auditFailures} audit row(s) not persisted`);
      }
      return summary;
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      this.lastRunAt = runAt;
      throw err;
    } finally {
      this.inFlight = false;
    }
  }

  private async deliverOne(
    entry: OutboxEntry,
    claim: OutboxClaim,
    nowMs: number,
  ): Promise<{ bucket: 'sent' | 'failed' | 'dead' | 'unknown' | 'fenced' | 'db'; auditFailures: number }> {
    const pool = this.pool as Pool;
    const idempotencyKey = outboxIdempotencyKey(claim.entryId);
    const attemptId = newUlid();
    let auditFailures = 0;

    // 1) Open the attempt in its own transaction BEFORE leaving the database.
    try {
      await pool.query(OPEN_ATTEMPT_SQL, [
        attemptId,
        claim.entryId,
        claim.attemptNo,
        claim.generation,
        claim.owner,
        idempotencyKey,
        this.sinkName(),
      ]);
    } catch (err) {
      if (isDbUnavailableError(err) || isFencedError(err)) {
        auditFailures += await this.audit('OUTBOX_ATTEMPT_OPEN', claim, 'DB_UNAVAILABLE', messageOf(err));
        return { bucket: 'db', auditFailures };
      }
      throw err;
    }

    // 2) External delivery: NO transaction is open here.
    const stopHeartbeat = this.startHeartbeat(claim);
    let outcome: 'SUCCEEDED' | 'FAILED' | 'UNKNOWN';
    let errorMessage: string | null = null;
    let externalRef: string | null = null;
    try {
      const result = await this.sink.deliver(entry, {
        idempotencyKey,
        attemptNo: claim.attemptNo,
        generation: claim.generation,
      });
      outcome = 'SUCCEEDED';
      externalRef = result.deliveredAt ?? null;
    } catch (err) {
      errorMessage = messageOf(err).slice(0, 1000);
      outcome = classifyDeliveryError(errorMessage);
    } finally {
      stopHeartbeat();
    }

    // 3) An ambiguous outcome is reconciled, never downgraded to a failure.
    if (outcome === 'UNKNOWN') {
      const reconciled = await this.reconcile(idempotencyKey);
      if (reconciled === 'delivered') {
        outcome = 'SUCCEEDED';
        externalRef = 'reconciled';
      } else if (reconciled === 'not-delivered') {
        outcome = 'FAILED';
      }
    }

    // 4) CAS finalize. A late worker must not overwrite the current owner.
    try {
      if (outcome === 'SUCCEEDED') {
        await pool.query(`SELECT ${OUTBOX_V3_FUNCTIONS.complete}($1, $2, $3, $4)`, [
          claim.entryId,
          claim.owner,
          claim.generation,
          nowMs,
        ]);
        await this.finalizeAttempt(attemptId, claim, 'SUCCEEDED', externalRef, null, errorMessage);
        auditFailures += await this.audit('OUTBOX_DELIVERED', claim, 'SUCCESS', null);
        return { bucket: 'sent', auditFailures };
      }

      if (outcome === 'UNKNOWN') {
        // Deliberately NO fail_v3 call: the entry keeps its lease until it
        // expires and claim_v3 re-issues it with the SAME idempotency key.
        await this.finalizeAttempt(attemptId, claim, 'UNKNOWN', null, 'AMBIGUOUS', errorMessage);
        auditFailures += await this.audit('OUTBOX_DELIVERY_UNKNOWN', claim, 'UNKNOWN', errorMessage);
        return { bucket: 'unknown', auditFailures };
      }

      const backoffMs = computeOutboxBackoffMs(claim.attemptNo, this.config.baseBackoffMs);
      const marked = await pool.query(
        `SELECT ${OUTBOX_V3_FUNCTIONS.fail}($1, $2, $3, $4, $5, $6, $7) AS status`,
        [
          claim.entryId,
          claim.owner,
          claim.generation,
          errorMessage,
          backoffMs,
          this.config.maxAttempts,
          nowMs,
        ],
      );
      const status = marked.rows[0]?.status as string | undefined;
      const dead = status === 'DEAD_LETTER';
      await this.finalizeAttempt(attemptId, claim, 'FAILED', null, dead ? 'DEAD_LETTER' : 'RETRY', errorMessage);
      auditFailures += await this.audit(
        dead ? 'OUTBOX_DEAD_LETTER' : 'OUTBOX_DELIVERY_FAILED',
        claim,
        dead ? 'DEAD_LETTER' : 'FAILURE',
        `${errorMessage ?? 'UNKNOWN'} (backoff_ms=${backoffMs})`,
      );
      return { bucket: dead ? 'dead' : 'failed', auditFailures };
    } catch (err) {
      if (isFencedError(err)) {
        await this.finalizeAttempt(attemptId, claim, 'FENCED', null, 'OPS_OUTBOX_FENCED', messageOf(err));
        auditFailures += await this.audit('OUTBOX_FENCED', claim, 'FENCED', messageOf(err));
        return { bucket: 'fenced', auditFailures };
      }
      auditFailures += await this.audit('OUTBOX_FINALIZE', claim, 'DB_UNAVAILABLE', messageOf(err));
      return { bucket: 'db', auditFailures };
    }
  }

  private sinkName(): string {
    const candidate = this.sink as unknown as { name?: string };
    return typeof candidate.name === 'string' ? candidate.name.slice(0, 64) : 'NOOP';
  }

  private startHeartbeat(claim: OutboxClaim): () => void {
    const pool = this.pool;
    if (!pool) return () => undefined;
    const interval = Math.max(500, Math.min(this.config.heartbeatMs, Math.floor(this.config.leaseMs / 3)));
    const timer = setInterval(() => {
      void pool
        .query(`SELECT ${OUTBOX_V3_FUNCTIONS.renew}($1, $2, $3, $4, $5)`, [
          claim.entryId,
          claim.owner,
          claim.generation,
          Date.now(),
          this.config.leaseMs,
        ])
        .catch(() => undefined);
    }, interval);
    if (typeof timer.unref === 'function') timer.unref();
    return () => clearInterval(timer);
  }

  private async reconcile(idempotencyKey: string): Promise<'delivered' | 'not-delivered' | 'unknown'> {
    if (typeof this.sink.queryResult !== 'function') return 'unknown';
    try {
      const result = await this.sink.queryResult(idempotencyKey);
      if (result === null || result === undefined) return 'unknown';
      return result.delivered ? 'delivered' : 'not-delivered';
    } catch {
      return 'unknown';
    }
  }

  private async finalizeAttempt(
    attemptId: string,
    claim: OutboxClaim,
    status: DeliveryAttemptStatus,
    externalRef: string | null,
    errorCode: string | null,
    errorMessage: string | null,
  ): Promise<void> {
    if (!this.pool) return;
    try {
      await this.pool.query(FINALIZE_ATTEMPT_SQL, [
        attemptId,
        claim.generation,
        status,
        externalRef,
        errorCode,
        errorMessage === null ? null : errorMessage.slice(0, 1000),
        claim.owner,
      ]);
    } catch {
      // A fenced finalize is expected for a late worker; the attempt row stays
      // IN_PROGRESS and the reconciliation query reports it.
    }
  }

  /**
   * DEAD_LETTER -> PENDING replay through the v3 function. The function itself
   * re-checks the platform double GUC (SQLSTATE 42501), so this is a
   * database-side second authorization on top of the route permission bit.
   *
   * The v3 function reads the platform double GUC plus app.platform_actor_role
   * and app.request_id, and writes its own ops_audit_entry row (result REPLAY,
   * reason, request_id) inside the same transaction. We therefore only set the
   * GUCs and never duplicate the audit row.
   */
  async replay(
    id: string,
    reason: string,
    actorId: string,
    requestId: string,
    actorRole: string = 'PLATFORM',
  ): Promise<{ entry: OutboxEntry; audit: OutboxReplayAudit }> {
    if (!this.pool) throw new Error('OUTBOX_DB_UNAVAILABLE');
    const client: PoolClient = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.platform_ops_scope', '1', true)");
      await client.query('SELECT set_config($1, $2, true)', ['app.platform_actor_id', actorId]);
      await client.query('SELECT set_config($1, $2, true)', ['app.platform_actor_role', actorRole]);
      await client.query('SELECT set_config($1, $2, true)', ['app.request_id', requestId]);
      const res = await client.query(`SELECT * FROM ${OUTBOX_V3_FUNCTIONS.replay}($1, $2)`, [
        id,
        reason.slice(0, 500),
      ]);
      const row = res.rows[0] as OutboxRow | undefined;
      if (!row) {
        await client.query('ROLLBACK');
        throw new Error('OPS_OUTBOX_NOT_FOUND');
      }
      const audit: OutboxReplayAudit = {
        action: 'OUTBOX_REPLAY',
        target: id,
        reason: reason.slice(0, 500),
        result: 'REPLAY',
        request_id: requestId,
      };
      await client.query('COMMIT');
      return { entry: rowToEntry(row), audit };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      if (isAuthorizationError(err)) throw new Error('OPS_OUTBOX_REPLAY_FORBIDDEN');
      if (err instanceof Error && err.message.includes('OPS_OUTBOX_REPLAY_INVALID')) {
        throw new Error('OPS_OUTBOX_REPLAY_INVALID');
      }
      throw err;
    } finally {
      client.release();
    }
  }

  /** Read one outbox entry from the durable table (never from memory). */
  async getEntry(id: string): Promise<OutboxEntry> {
    if (!this.pool) throw new Error('OUTBOX_DB_UNAVAILABLE');
    const res = await this.pool.query('SELECT * FROM public.ops_outbox_entry WHERE id = $1', [id]);
    const row = res.rows[0] as OutboxRow | undefined;
    if (!row) throw new Error('OPS_OUTBOX_NOT_FOUND');
    return rowToEntry(row);
  }

  /**
   * Delivery attempts for one entry, in the exact shape the platform UI reads.
   * `status` mirrors the 0061 CHECK constraint:
   * IN_PROGRESS | SUCCEEDED | FAILED | UNKNOWN | FENCED.
   */
  async listDeliveryAttempts(entryId: string): Promise<OutboxDeliveryAttemptView[]> {
    if (!this.pool) throw new Error('OUTBOX_DB_UNAVAILABLE');
    const r = await this.pool.query(ATTEMPT_BY_KEY_SQL, [entryId]);
    return (r.rows as Array<Record<string, unknown>>).map((row) => ({
      status: String(row.status) as OutboxDeliveryAttemptView['status'],
      idempotency_key: String(row.idempotency_key),
      generation: Number(row.generation),
      external_ref: (row.external_ref as string | null) ?? null,
      created_at: new Date(row.created_at as Date | string).toISOString(),
      error: (row.error_message as string | null) ?? null,
    }));
  }

  async health(): Promise<OutboxWorkerHealth> {
    let backlog: OutboxWorkerHealth['backlog'] = {
      available: false,
      pending: 0,
      sent: 0,
      dead_letter: 0,
      expired_leases: 0,
      oldest_pending_created_at: null,
    };
    let attempts: OutboxWorkerHealth['delivery_attempts'] = { available: false, by_status: {} };
    let expiredLeases = 0;
    let deadLetter = 0;
    let fencedRejections = 0;
    if (this.pool) {
      try {
        const r = await this.pool.query(
          `SELECT status, count(*)::int AS n,
                  min(created_at) FILTER (WHERE status = 'PENDING') AS oldest,
                  count(*) FILTER (
                    WHERE status = 'PENDING' AND lease_until_ms IS NOT NULL AND lease_until_ms <= $1
                  )::int AS expired
             FROM public.ops_outbox_entry GROUP BY status`,
          [Date.now()],
        );
        const by = new Map<string, { n: number; oldest?: Date | string; expired: number }>();
        for (const row of r.rows as Array<{ status: string; n: number; oldest?: Date | string; expired: number }>) {
          by.set(row.status, { n: Number(row.n), oldest: row.oldest, expired: Number(row.expired ?? 0) });
        }
        expiredLeases = by.get('PENDING')?.expired ?? 0;
        deadLetter = by.get('DEAD_LETTER')?.n ?? 0;
        backlog = {
          available: true,
          pending: by.get('PENDING')?.n ?? 0,
          sent: by.get('SENT')?.n ?? 0,
          dead_letter: deadLetter,
          expired_leases: expiredLeases,
          oldest_pending_created_at: by.get('PENDING')?.oldest
            ? new Date(by.get('PENDING')!.oldest as Date | string).toISOString()
            : null,
        };
      } catch (err) {
        backlog = {
          available: false,
          pending: 0,
          sent: 0,
          dead_letter: 0,
          expired_leases: 0,
          oldest_pending_created_at: null,
          error: messageOf(err),
        };
      }
      try {
        const a = await this.pool.query(
          'SELECT status, count(*)::int AS n FROM public.ops_outbox_delivery_attempt GROUP BY status',
        );
        const byStatus: Record<string, number> = {};
        for (const row of a.rows as Array<{ status: string; n: number }>) {
          byStatus[row.status] = Number(row.n);
        }
        fencedRejections = byStatus.FENCED ?? 0;
        attempts = { available: true, by_status: byStatus };
      } catch (err) {
        attempts = { available: false, by_status: {}, error: messageOf(err) };
      }
      // Fenced rejections are also evidenced by the audit trail; the attempt
      // table is the primary source, the audit table the durable fallback.
      try {
        const f = await this.pool.query(
          `SELECT count(*)::int AS n FROM public.ops_audit_entry
            WHERE action = 'OUTBOX_FENCED' AND result = 'FENCED'`,
        );
        const audited = Number(f.rows[0]?.n ?? 0);
        if (audited > fencedRejections) fencedRejections = audited;
      } catch {
        // Audit table unavailable: keep the attempt-table figure.
      }
    }
    return {
      enabled: this.config.enabled,
      running: this.isRunning(),
      worker_id: this.workerId,
      config: {
        interval_ms: this.config.intervalMs,
        lease_ms: this.config.leaseMs,
        batch: this.config.batch,
        max_attempts: this.config.maxAttempts,
      },
      last_run_at: this.lastRunAt,
      last_error: this.lastError,
      metrics: { ...this.metrics },
      // Top-level counters read verbatim by the platform UI.
      expired_leases: expiredLeases,
      dead_letter: deadLetter,
      fenced_rejections: fencedRejections,
      audit_failures: this.metrics.audit_failures,
      backlog,
      delivery_attempts: attempts,
      pool: { fallback_to_shared_pool: isPlatformPoolFallback() },
    };
  }

  /** Returns 1 when the audit row was persisted, 0 when it could not be. */
  private async audit(
    action: string,
    claim: OutboxClaim,
    result: OutboxAuditResult,
    reason: string | null,
  ): Promise<number> {
    if (!this.pool) return 0;
    try {
      await this.pool.query(
        `INSERT INTO public.ops_audit_entry
           (id, actor_scope, actor_id, actor_role, action, target, reason, result, request_id, created_at)
         VALUES ($1, 'SYSTEM', $2, 'SYSTEM', $3, $4, $5, $6, NULL, now())`,
        [
          newUlid(),
          this.workerId.slice(0, 80),
          action,
          `outbox:${claim.entryId}`,
          (reason ?? '').slice(0, 500),
          result,
        ],
      );
      return 0;
    } catch {
      return 1;
    }
  }

  /** Reconciliation read used by ops tooling; never mutates. */
  async listAttempts(entryId: string): Promise<Array<Record<string, unknown>>> {
    if (!this.pool) throw new Error('OUTBOX_DB_UNAVAILABLE');
    const r = await this.pool.query(ATTEMPT_BY_KEY_SQL, [entryId]);
    return r.rows as Array<Record<string, unknown>>;
  }
}

export interface OutboxReplayAudit {
  readonly action: 'OUTBOX_REPLAY';
  readonly target: string;
  readonly reason: string;
  readonly result: 'REPLAY';
  readonly request_id: string;
}

export interface OutboxDeliveryAttemptView {
  readonly status: 'IN_PROGRESS' | 'SUCCEEDED' | 'FAILED' | 'UNKNOWN' | 'FENCED';
  readonly idempotency_key: string;
  readonly generation: number;
  readonly external_ref: string | null;
  readonly created_at: string;
  readonly error: string | null;
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
