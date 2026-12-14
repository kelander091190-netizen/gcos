import type { Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import type {
  RelayableEntry,
  RelayableStatus,
  PendingOutboxSource,
  NotificationDeliveryPort,
} from './notification-relay';

/**
 * Phase-2 P2: PostgreSQL-backed outbox source + lifecycle for the internal
 * notification relay. Requires migration 0031 (FILE CREATION ONLY) to be
 * applied in an authorized environment first; otherwise operations fail
 * closed (throw) — never silently fall back to an in-memory pending list.
 *
 * Delivery port stays NOOP by default. This class adds cross-process
 * persistence, fenced lease (generation), bounded attempts and dead-lettering
 * around the EXISTING relay; it does not send email/SMS/HTTP/webhook itself.
 */

export interface PostgresOutboxOptions {
  readonly pool: Pool;
  readonly workerId: string;
  readonly nowMs?: () => number;
  readonly leaseMs?: number;
  readonly maxAttempts?: number;
  readonly batchSize?: number;
}

function toEntry(row: Record<string, unknown>): RelayableEntry {
  return {
    id: String(row.id),
    status: String(row.status) as RelayableStatus,
    attempts: Number(row.attempts),
  };
}

export class PostgresOutboxSource implements PendingOutboxSource {
  constructor(private readonly options: PostgresOutboxOptions) {}

  async listPending(): Promise<readonly RelayableEntry[]> {
    // A pure pending read (no claim) — used by health/status inspection.
    const r = await this.options.pool.query(
      `SELECT id, status, attempts FROM public.ops_outbox_entry
        WHERE status = 'PENDING'
        ORDER BY created_at ASC LIMIT $1`,
      [this.options.batchSize ?? 50],
    );
    return (r.rows ?? []).map((row) => toEntry(row as Record<string, unknown>));
  }
}

/** Fenced claim + mark lifecycle; invoke relayOnce() from a scheduled job. */
export class PostgresOutboxRelay {
  constructor(private readonly options: PostgresOutboxOptions) {}

  private now(): number {
    return (this.options.nowMs ?? (() => Date.now()))();
  }

  /** Claim a bounded batch with SKIP LOCKED + generation fencing (0031). */
  async claim(): Promise<readonly RelayableEntry[]> {
    const r = await this.options.pool.query(
      `SELECT * FROM public.gcos_ops_outbox_claim($1, $2, $3, $4)`,
      [
        this.options.workerId,
        this.options.batchSize ?? 50,
        this.now(),
        this.options.leaseMs ?? 30_000,
      ],
    );
    return (r.rows ?? []).map((row) => toEntry(row as Record<string, unknown>));
  }

  /**
   * Mark one claimed entry. SENT/DEAD_LETTER are terminal; PENDING releases
   * the lease for a later retry. Only status/attempts/lease fields change —
   * the intent body (principal/type/title/body) is never modified.
   */
  async mark(id: string, status: RelayableStatus, error: string | null = null): Promise<void> {
    const maxAttempts = this.options.maxAttempts ?? 5;
    // Phase-3 fix: gcos_app has NO direct UPDATE grant (least privilege).
    // All lifecycle writes go through the 0031 SECURITY DEFINER function,
    // which also fences stale workers by lease_owner.
    await this.options.pool.query(
      `SELECT public.gcos_ops_outbox_mark($1::char(26), $2::text, $3::text, $4::integer, $5::text)`,
      [id, status, error, maxAttempts, this.options.workerId],
    );
  }

  /**
   * Phase 9 process-level fault-injection hook. INERT unless GCOS_P9_FAULT_HOOK
   * equals the current stage. It only writes a marker and optionally sleeps;
   * it never changes business data or delivery semantics.
   */
  private async faultHook(stage: 'AFTER_CLAIM' | 'AFTER_DELIVER_BEFORE_MARK'): Promise<void> {
    if (process.env.GCOS_P9_FAULT_HOOK !== stage) return;
    const signal = process.env.GCOS_P9_FAULT_SIGNAL_FILE;
    if (signal) {
      appendFileSync(
        signal,
        `${stage}|${this.options.workerId}|${process.pid}|${new Date().toISOString()}\n`,
      );
    }
    const pause = Number(process.env.GCOS_P9_FAULT_PAUSE_MS ?? '0');
    if (Number.isFinite(pause) && pause > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, pause));
    }
  }

  /** Run one full claim → deliver → mark pass using the injected (NOOP) sink. */
  async runOnce(delivery: NotificationDeliveryPort): Promise<{
    claimed: number;
    sent: number;
    pending: number;
    deadLettered: number;
    batchId: string;
  }> {
    const claimed = await this.claim();
    await this.faultHook('AFTER_CLAIM');
    let sent = 0;
    let pending = 0;
    let deadLettered = 0;
    for (const entry of claimed) {
      let result: RelayableStatus;
      let error: string | null = null;
      try {
        result = await delivery.deliver(entry);
      } catch (e) {
        result = 'PENDING';
        error = e instanceof Error ? e.message : 'DELIVERY_FAILED';
      }
      await this.faultHook('AFTER_DELIVER_BEFORE_MARK');
      await this.mark(entry.id, result, error);
      if (result === 'SENT') sent++;
      else if (result === 'DEAD_LETTER') deadLettered++;
      else pending++;
    }
    return {
      claimed: claimed.length,
      sent,
      pending,
      deadLettered,
      batchId: randomUUID(),
    };
  }
}
