import { Inject, Injectable, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { Pool } from 'pg';
import { DATABASE_POOL } from '../db/database.module';

export function readSlaWorkerConfig(env: NodeJS.ProcessEnv = process.env) {
  const int = (key: string, dflt: number, min: number, max: number): number => {
    const raw = env[key];
    if (raw === undefined || raw === '') return dflt;
    const n = Number(raw);
    if (!Number.isFinite(n) || !Number.isInteger(n)) return dflt;
    return Math.min(max, Math.max(min, n));
  };
  return {
    enabled: env.OPS_SLA_WORKER_ENABLED === '1',
    intervalMs: int('OPS_SLA_WORKER_INTERVAL_MS', 15000, 200, 600_000),
    batch: int('OPS_SLA_WORKER_BATCH', 100, 1, 500),
  };
}

export interface SlaRunSummary {
  run_at: string;
  warned: number;
  breached: number;
  escalated: number;
}

/**
 * SLA scanner worker. Every transition is a guarded UPDATE inside one
 * platform-context transaction + append-only ops_sla_event row. Re-running is
 * idempotent because status predicates exclude already-transitioned rows.
 */
@Injectable()
export class SlaWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly config = readSlaWorkerConfig();
  private timer: NodeJS.Timeout | null = null;
  private inFlight = false;
  private lastRunAt: string | null = null;
  private lastError: string | null = null;
  private readonly metrics = { runs: 0, warned: 0, breached: 0, escalated: 0 };

  constructor(@Optional() @Inject(DATABASE_POOL) private readonly pool?: Pool) {}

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

  async runOnce(now: Date = new Date()): Promise<SlaRunSummary> {
    const summary: SlaRunSummary = { run_at: now.toISOString(), warned: 0, breached: 0, escalated: 0 };
    if (!this.pool || this.inFlight) return summary;
    this.inFlight = true;
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.platform_ops_scope','1',true)");
      await client.query("SELECT set_config('app.platform_actor_id','system:sla-worker',true)");

      // 1) breach: due_at passed
      const breached = await client.query(
        `WITH due AS (
           SELECT i.id, i.tenant_id, r.escalation_role, r.priority
             FROM public.ops_sla_instance i
             JOIN public.ops_sla_rule r ON r.id = i.rule_id
            WHERE i.status IN ('RUNNING','WARNED')
              AND i.due_at IS NOT NULL AND i.due_at <= $1
            ORDER BY i.due_at ASC
            FOR UPDATE OF i SKIP LOCKED
            LIMIT $2
         ), upd AS (
           UPDATE public.ops_sla_instance i
              SET status='BREACHED', breached_at=$1, updated_at=now()
             FROM due WHERE i.id = due.id
             RETURNING i.id, i.tenant_id, due.escalation_role, due.priority
         )
         INSERT INTO public.ops_sla_event (id, instance_id, tenant_id, event_type, detail)
         SELECT $3 || upper(substr(md5(u.id || 'BREACHED'), 1, 22)), u.id, u.tenant_id, 'BREACHED',
                jsonb_build_object('breached_at', $1)
           FROM upd u
         RETURNING instance_id`,
        [now.toISOString(), this.config.batch, 'BR' + Date.now().toString(36).toUpperCase()],
      );
      summary.breached = breached.rowCount ?? 0;

      // 1b) escalate breached high/urgent instances not yet escalated
      const escalated = await client.query(
        `WITH esc AS (
           SELECT i.id, i.tenant_id, r.escalation_role
             FROM public.ops_sla_instance i
             JOIN public.ops_sla_rule r ON r.id = i.rule_id
            WHERE i.status = 'BREACHED' AND i.escalated_at IS NULL
              AND r.escalation_role IS NOT NULL
              AND r.priority IN ('HIGH','URGENT')
            FOR UPDATE OF i SKIP LOCKED
            LIMIT $1
         ), upd AS (
           UPDATE public.ops_sla_instance i
              SET escalated_at = now(), updated_at = now()
             FROM esc WHERE i.id = esc.id
             RETURNING i.id, i.tenant_id, esc.escalation_role
         )
         INSERT INTO public.ops_sla_event (id, instance_id, tenant_id, event_type, detail)
         SELECT $2 || upper(substr(md5(u.id || 'ESCALATED'), 1, 22)), u.id, u.tenant_id, 'ESCALATED',
                jsonb_build_object('escalation_role', u.escalation_role)
           FROM upd u
         RETURNING instance_id`,
        [this.config.batch, 'ES' + Date.now().toString(36).toUpperCase()],
      );
      summary.escalated = escalated.rowCount ?? 0;

      // 2) warn: now >= started_at + duration*warn_ratio (computed from due_at and duration)
      const warned = await client.query(
        `WITH due AS (
           SELECT i.id, i.tenant_id
             FROM public.ops_sla_instance i
             JOIN public.ops_sla_rule r ON r.id = i.rule_id
            WHERE i.status = 'RUNNING'
              AND i.due_at IS NOT NULL
              AND i.due_at > $1
              AND $1 >= i.due_at - make_interval(secs => r.duration_seconds * (1 - r.warn_ratio))
            ORDER BY i.due_at ASC
            FOR UPDATE OF i SKIP LOCKED
            LIMIT $2
         ), upd AS (
           UPDATE public.ops_sla_instance i
              SET status='WARNED', warned_at=$1, updated_at=now()
             FROM due WHERE i.id = due.id
             RETURNING i.id, i.tenant_id
         )
         INSERT INTO public.ops_sla_event (id, instance_id, tenant_id, event_type, detail)
         SELECT $3 || upper(substr(md5(u.id || 'WARNED'), 1, 22)), u.id, u.tenant_id, 'WARNED',
                jsonb_build_object('warned_at', $1)
           FROM upd u
         RETURNING instance_id`,
        [now.toISOString(), this.config.batch, 'WA' + Date.now().toString(36).toUpperCase()],
      );
      summary.warned = warned.rowCount ?? 0;

      await client.query('COMMIT');
      this.metrics.runs += 1;
      this.metrics.warned += summary.warned;
      this.metrics.breached += summary.breached;
      this.metrics.escalated += summary.escalated;
      this.lastRunAt = summary.run_at;
      this.lastError = null;
      return summary;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      this.lastRunAt = new Date().toISOString();
      this.lastError = err instanceof Error ? err.message : String(err);
      throw err;
    } finally {
      client.release();
      this.inFlight = false;
    }
  }

  async health(): Promise<Record<string, unknown>> {
    const base = {
      enabled: this.config.enabled,
      running: this.isRunning(),
      interval_ms: this.config.intervalMs,
      last_run_at: this.lastRunAt,
      last_error: this.lastError,
      metrics: { ...this.metrics },
    };
    if (!this.pool) return { ...base, counts: null };
    try {
      const r = await this.pool.query(
        "SELECT status, count(*)::int AS n FROM public.ops_sla_instance GROUP BY status",
      );
      const counts: Record<string, number> = {};
      for (const row of r.rows as Array<{ status: string; n: number }>) counts[row.status] = Number(row.n);
      return { ...base, counts };
    } catch (err) {
      return { ...base, counts: null, db_error: err instanceof Error ? err.message : String(err) };
    }
  }
}
