import { Inject, Injectable, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { Pool } from 'pg';
import { PLATFORM_DATABASE_POOL, isPlatformPoolFallback } from '../db/platform-database.module';
import { SlaAlertService, type SlaAlertTarget } from './alerts/sla-alert.service';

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
  audit_failures: number;
  /** OPS-002: internal outbox alert enqueue failures are never silent. */
  alert_failures: number;
}

/**
 * Deterministic 26-char event id. Deterministic ids make a re-run idempotent at
 * the primary-key level as well as through the status predicates.
 */
// R1.3.3.6: ops_sla_event.id is CHAR(26) (migration 0058). A kind-prefixed id
// exceeded 26 chars (e.g. 'BREACHED'+24=32) and any real row transition failed.
// Use a deterministic 26-hex-char id derived from instance id + kind.
const EVENT_ID = (kind: string): string => `upper(substr(md5(u.id || '${kind}'), 1, 26))`;

/**
 * SLA scanner worker. Every transition is a guarded UPDATE inside one
 * platform-context transaction + append-only ops_sla_event row + an
 * ops_audit_entry row. Re-running is idempotent because:
 *  - the candidate sets are FOR UPDATE SKIP LOCKED (multi-worker safe), and
 *  - the status predicates exclude already-transitioned rows.
 *
 * NOTE: all seven seeded rules are disabled with duration_seconds NULL, so this
 * worker has nothing to transition until a business decision is approved.
 */
@Injectable()
export class SlaWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly config = readSlaWorkerConfig();
  private timer: NodeJS.Timeout | null = null;
  private inFlight = false;
  private lastRunAt: string | null = null;
  private lastError: string | null = null;
  private readonly metrics = {
    runs: 0,
    warned: 0,
    breached: 0,
    escalated: 0,
    audit_failures: 0,
    alert_failures: 0,
  };

  constructor(
    @Optional() @Inject(PLATFORM_DATABASE_POOL) private readonly pool?: Pool,
    @Optional() @Inject(SlaAlertService) private readonly alerts?: SlaAlertService,
  ) {}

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
    const summary: SlaRunSummary = {
      run_at: now.toISOString(),
      warned: 0,
      breached: 0,
      escalated: 0,
      audit_failures: 0,
      alert_failures: 0,
    };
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
           SELECT i.id, i.tenant_id, i.business_type, i.business_ref, r.escalation_role, r.priority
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
             RETURNING i.id, i.tenant_id, due.business_type, due.business_ref,
                       due.escalation_role, due.priority
         ), ev AS (
           INSERT INTO public.ops_sla_event (id, instance_id, tenant_id, event_type, detail)
           SELECT ${EVENT_ID('BREACHED')}, u.id, u.tenant_id, 'BREACHED',
                  jsonb_build_object('breached_at', $1)
             FROM upd u
           RETURNING instance_id
         ), aud AS (
           INSERT INTO public.ops_audit_entry
             (id, actor_scope, actor_id, actor_role, action, target, reason, result, request_id, created_at)
           SELECT upper(substr(md5(u.id || 'AUDIT_BREACHED'), 1, 26)), 'SYSTEM', 'system:sla-worker', 'SYSTEM',
                  'SLA_BREACHED', 'sla:' || u.id, 'due_at passed', 'SUCCESS', NULL, now()
             FROM upd u
           RETURNING target
         )
         SELECT u.id AS instance_id, u.business_type, u.business_ref, u.escalation_role
           FROM upd u`,
        [now.toISOString(), this.config.batch],
      );
      summary.breached = breached.rowCount ?? 0;

      // 1b) escalate breached high/urgent instances not yet escalated
      const escalated = await client.query(
        `WITH esc AS (
           SELECT i.id, i.tenant_id, i.business_type, i.business_ref, r.escalation_role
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
             RETURNING i.id, i.tenant_id, esc.business_type, esc.business_ref, esc.escalation_role
         ), ev AS (
           INSERT INTO public.ops_sla_event (id, instance_id, tenant_id, event_type, detail)
           SELECT ${EVENT_ID('ESCALATED')}, u.id, u.tenant_id, 'ESCALATED',
                  jsonb_build_object('escalation_role', u.escalation_role)
             FROM upd u
           RETURNING instance_id
         ), aud AS (
           INSERT INTO public.ops_audit_entry
             (id, actor_scope, actor_id, actor_role, action, target, reason, result, request_id, created_at)
           SELECT upper(substr(md5(u.id || 'AUDIT_ESCALATED'), 1, 26)), 'SYSTEM', 'system:sla-worker', 'SYSTEM',
                  'SLA_ESCALATED', 'sla:' || u.id, 'escalation_role=' || coalesce(u.escalation_role, 'NONE'),
                  'SUCCESS', NULL, now()
             FROM upd u
           RETURNING target
         )
         SELECT u.id AS instance_id, u.business_type, u.business_ref, u.escalation_role
           FROM upd u`,
        [this.config.batch],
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
         ), ev AS (
           INSERT INTO public.ops_sla_event (id, instance_id, tenant_id, event_type, detail)
           SELECT ${EVENT_ID('WARNED')}, u.id, u.tenant_id, 'WARNED',
                  jsonb_build_object('warned_at', $1)
             FROM upd u
           RETURNING instance_id
         )
         INSERT INTO public.ops_audit_entry
           (id, actor_scope, actor_id, actor_role, action, target, reason, result, request_id, created_at)
         SELECT upper(substr(md5(u.id || 'AUDIT_WARNED'), 1, 26)), 'SYSTEM', 'system:sla-worker', 'SYSTEM',
                'SLA_WARNED', 'sla:' || u.id, 'warn threshold reached', 'SUCCESS', NULL, now()
           FROM upd u
         RETURNING target`,
        [now.toISOString(), this.config.batch],
      );
      summary.warned = warned.rowCount ?? 0;

      await client.query('COMMIT');

      // OPS-002: after the transactional state transition, enqueue internal
      // outbox intents. Alerts are outside the DB transaction by design; a
      // failure is counted and exposed, never silently swallowed.
      if (this.alerts) {
        const toTargets = (rows: readonly Record<string, unknown>[]): SlaAlertTarget[] =>
          rows.map((row) => ({
            instanceId: String(row.instance_id),
            escalationRole: row.escalation_role == null ? null : String(row.escalation_role),
            businessRef: row.business_ref == null ? null : String(row.business_ref),
          }));
        try {
          await this.alerts.enqueueAlerts('SLA_BREACH', toTargets(breached.rows as Record<string, unknown>[]));
          const escalatedTargets = toTargets(escalated.rows as Record<string, unknown>[]);
          await this.alerts.enqueueAlerts('SLA_ESCALATED', escalatedTargets);
          // SUP-002: ticket SLAs assign the ticket through the controlled
          // TicketService path; non-ticket business types have no ticket to move.
          for (const row of escalated.rows as Array<Record<string, unknown>>) {
            if (row.business_type === 'TICKET' && row.business_ref && row.escalation_role) {
              this.alerts.escalateTicket({
                ticketId: String(row.business_ref),
                instanceId: String(row.instance_id),
                escalationRole: String(row.escalation_role),
              });
            }
          }
        } catch (err) {
          summary.alert_failures += 1;
          this.metrics.alert_failures += 1;
          this.lastError = `SLA_ALERT_ENQUEUE_FAILED: ${err instanceof Error ? err.message : String(err)}`;
        }
      }

      this.metrics.runs += 1;
      this.metrics.warned += summary.warned;
      this.metrics.breached += summary.breached;
      this.metrics.escalated += summary.escalated;
      this.lastRunAt = summary.run_at;
      if (summary.alert_failures === 0) this.lastError = null;
      return summary;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      this.lastRunAt = new Date().toISOString();
      this.lastError = err instanceof Error ? err.message : String(err);
      // An audit gap is never silently accepted: the run fails and health()
      // exposes the counter.
      if (this.lastError.includes('ops_audit_entry')) this.metrics.audit_failures += 1;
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
      pool: { fallback_to_shared_pool: isPlatformPoolFallback() },
    };
    if (!this.pool) return { ...base, counts: null };
    try {
      const r = await this.pool.query(
        "SELECT status, count(*)::int AS n FROM public.ops_sla_instance GROUP BY status",
      );
      const counts: Record<string, number> = {};
      for (const row of r.rows as Array<{ status: string; n: number }>) counts[row.status] = Number(row.n);
      const rules = await this.pool.query(
        `SELECT enabled, decision_status, count(*)::int AS n
           FROM public.ops_sla_rule GROUP BY enabled, decision_status`,
      );
      const rulesSummary = (rules.rows as Array<{ enabled: boolean; decision_status: string; n: number }>).map(
        (row) => ({ enabled: row.enabled, decision_status: row.decision_status, n: Number(row.n) }),
      );
      return { ...base, counts, rules: rulesSummary };
    } catch (err) {
      return { ...base, counts: null, db_error: err instanceof Error ? err.message : String(err) };
    }
  }
}
