import { Inject, Injectable, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { hostname } from 'node:os';
import { Pool } from 'pg';
import { newUlid } from '@gcos/shared';
import { DATABASE_POOL } from '../db/database.module';
import { NoopNotificationSink } from './adapters/noop-notification.sink';
import { OPS_NOTIFICATION_SINK } from './ops.tokens';
import type { NotificationSinkPort } from './ops.ports';
import type { OutboxEntry } from './ops.types';
import type { OutboxStatus } from './ops.constants';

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
  };
}

export interface OutboxRunSummary {
  readonly run_at: string;
  readonly claimed: number;
  readonly sent: number;
  readonly failed: number;
  readonly dead_lettered: number;
}

export interface OutboxWorkerHealth {
  readonly enabled: boolean;
  readonly running: boolean;
  readonly worker_id: string;
  readonly config: { interval_ms: number; lease_ms: number; batch: number; max_attempts: number };
  readonly last_run_at: string | null;
  readonly last_error: string | null;
  readonly metrics: { runs: number; claimed: number; sent: number; failed: number; dead_lettered: number };
  readonly backlog: {
    available: boolean;
    pending: number;
    sent: number;
    dead_letter: number;
    oldest_pending_created_at: string | null;
    error?: string;
  };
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
 * Automatic Outbox Worker (internal NOOP sink only — no email/SMS/HTTP).
 * - atomic multi-worker claim via gcos_ops_outbox_claim_v2 (FOR UPDATE SKIP LOCKED)
 * - lease + generation fencing via complete/fail SECURITY DEFINER functions
 * - exponential backoff, bounded attempts, DEAD_LETTER, manual replay
 * - crash recovery: lease expiry makes rows claimable again
 * - tenant context: none required (outbox is platform-scoped infra, NOOP sink)
 */
@Injectable()
export class OutboxWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly config = readOutboxWorkerConfig();
  readonly workerId = `outbox-worker:${hostname()}:${process.pid}:${randomBytes(6).toString('hex')}`;
  private timer: NodeJS.Timeout | null = null;
  private inFlight = false;
  private lastRunAt: string | null = null;
  private lastError: string | null = null;
  private readonly metrics = { runs: 0, claimed: 0, sent: 0, failed: 0, dead_lettered: 0 };
  private sink: NotificationSinkPort;

  constructor(
    @Optional() @Inject(DATABASE_POOL) private readonly pool?: Pool,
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

  async runOnce(nowMs: number = Date.now()): Promise<OutboxRunSummary> {
    const runAt = new Date(nowMs).toISOString();
    const summary = { run_at: runAt, claimed: 0, sent: 0, failed: 0, dead_lettered: 0 };
    if (!this.pool || this.inFlight) return summary;
    this.inFlight = true;
    try {
      const res = await this.pool.query(
        'SELECT * FROM public.gcos_ops_outbox_claim_v2($1, $2, $3, $4)',
        [this.workerId, this.config.batch, nowMs, this.config.leaseMs],
      );
      const rows = res.rows as OutboxRow[];
      (summary as { claimed: number }).claimed = rows.length;
      for (const row of rows) {
        try {
          this.sink.deliver(rowToEntry(row));
          await this.pool.query('SELECT public.gcos_ops_outbox_complete_v2($1, $2)', [
            row.id,
            this.workerId,
          ]);
          (summary as { sent: number }).sent += 1;
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          const backoffMs = computeOutboxBackoffMs(
            Number(row.attempts) + 1,
            this.config.baseBackoffMs,
          );
          try {
            const marked = await this.pool.query(
              'SELECT public.gcos_ops_outbox_fail_v2($1, $2, $3, $4, $5) AS status',
              [row.id, this.workerId, message, backoffMs, this.config.maxAttempts],
            );
            if (marked.rows[0]?.status === 'DEAD_LETTER') {
              (summary as { dead_lettered: number }).dead_lettered += 1;
            } else {
              (summary as { failed: number }).failed += 1;
            }
            await this.audit(
              marked.rows[0]?.status === 'DEAD_LETTER' ? 'OUTBOX_DEAD_LETTER' : 'OUTBOX_DELIVERY_FAILED',
              `outbox:${row.id}`,
              `${message} (backoff_ms=${backoffMs})`,
            ).catch(() => undefined);
          } catch {
            // Fenced or DB unavailable: lease will expire and another worker retries.
            (summary as { failed: number }).failed += 1;
          }
        }
      }
      this.metrics.runs += 1;
      this.metrics.claimed += summary.claimed;
      this.metrics.sent += summary.sent;
      this.metrics.failed += summary.failed;
      this.metrics.dead_lettered += summary.dead_lettered;
      this.lastRunAt = runAt;
      this.lastError = null;
      return summary;
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      this.lastRunAt = runAt;
      throw err;
    } finally {
      this.inFlight = false;
    }
  }

  /** DEAD_LETTER -> PENDING replay (platform RBAC enforced at controller). */
  async replay(id: string): Promise<OutboxEntry> {
    if (!this.pool) throw new Error('OUTBOX_DB_UNAVAILABLE');
    const res = await this.pool.query('SELECT * FROM public.gcos_ops_outbox_replay($1)', [id]);
    const row = res.rows[0] as OutboxRow | undefined;
    if (!row) throw new Error('OPS_OUTBOX_NOT_FOUND');
    await this.audit('OUTBOX_REPLAY', `outbox:${id}`, 'dead-letter replayed').catch(() => undefined);
    return rowToEntry(row);
  }

  async health(): Promise<OutboxWorkerHealth> {
    let backlog: OutboxWorkerHealth['backlog'] = {
      available: false,
      pending: 0,
      sent: 0,
      dead_letter: 0,
      oldest_pending_created_at: null,
    };
    if (this.pool) {
      try {
        const r = await this.pool.query(
          `SELECT status, count(*)::int AS n,
                  min(created_at) FILTER (WHERE status = 'PENDING') AS oldest
             FROM public.ops_outbox_entry GROUP BY status`,
        );
        const by = new Map<string, { n: number; oldest?: Date | string }>();
        for (const row of r.rows as Array<{ status: string; n: number; oldest?: Date | string }>) {
          by.set(row.status, { n: Number(row.n), oldest: row.oldest });
        }
        backlog = {
          available: true,
          pending: by.get('PENDING')?.n ?? 0,
          sent: by.get('SENT')?.n ?? 0,
          dead_letter: by.get('DEAD_LETTER')?.n ?? 0,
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
          oldest_pending_created_at: null,
          error: err instanceof Error ? err.message : String(err),
        };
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
      backlog,
    };
  }

  private async audit(action: string, target: string, reason: string): Promise<void> {
    if (!this.pool) return;
    const id = newUlid();
    await this.pool.query(
      `INSERT INTO public.ops_audit_entry
         (id, actor_scope, actor_id, actor_role, action, target, reason, result, request_id, created_at)
       VALUES ($1, 'SYSTEM', $2, 'SYSTEM', $3, $4, $5, 'success', NULL, now())`,
      [id, this.workerId.slice(0, 80), action, target, reason.slice(0, 500)],
    );
  }
}
