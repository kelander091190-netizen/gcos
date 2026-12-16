import { Inject, Injectable, Optional } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { newUlid } from '@gcos/shared';
import { PLATFORM_DATABASE_POOL } from '../db/platform-database.module';
import { opsInvalidInput, opsNotFound, opsStateConflict } from './ops.errors';

export const SLA_INSTANCE_STATUSES = [
  'RUNNING',
  'PAUSED',
  'WARNED',
  'BREACHED',
  'MET',
  'CANCELLED',
] as const;
export type SlaInstanceStatus = (typeof SLA_INSTANCE_STATUSES)[number];
export const SLA_TERMINAL: readonly SlaInstanceStatus[] = ['MET', 'CANCELLED', 'BREACHED'];

/** Duration determines due_at. Pure. */
export function computeSlaDueAt(startedAt: Date, durationSeconds: number): Date {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new Error('SLA_DURATION_INVALID');
  }
  return new Date(startedAt.getTime() + Math.floor(durationSeconds) * 1000);
}

/** Warn threshold time = due - duration * (1 - warnRatio). Pure. */
export function computeSlaWarnAt(startedAt: Date, durationSeconds: number, warnRatio: number): Date {
  const durationMs = Math.floor(durationSeconds) * 1000;
  return new Date(startedAt.getTime() + Math.floor(durationMs * warnRatio));
}

/** Resume shifts due_at forward by the paused interval (clock does not run while paused). Pure. */
export function computeResumedDueAt(dueAt: Date, pausedAt: Date, resumedAt: Date): Date {
  const pausedMs = Math.max(0, resumedAt.getTime() - pausedAt.getTime());
  return new Date(dueAt.getTime() + pausedMs);
}

/** Classify an instance against `now`. Pure; used by worker + API projections. */
export function classifySlaInstance(
  instance: { status: SlaInstanceStatus; dueAt: Date | null; warnAt: Date | null },
  now: Date,
): 'OK' | 'WARN_DUE' | 'OVERDUE' | 'PAUSED' | 'CLOSED' {
  if (instance.status === 'PAUSED') return 'PAUSED';
  if (SLA_TERMINAL.includes(instance.status)) return 'CLOSED';
  if (instance.dueAt && now.getTime() >= instance.dueAt.getTime()) return 'OVERDUE';
  if (instance.warnAt && now.getTime() >= instance.warnAt.getTime()) return 'WARN_DUE';
  return 'OK';
}

export interface SlaRuleRow {
  id: string;
  code: string;
  version: number;
  business_type: string;
  trigger_event: string;
  duration_seconds: number | null;
  pause_allowed: boolean;
  priority: string;
  warn_ratio: string | number;
  escalation_role: string | null;
  enabled: boolean;
  decision_status: string;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface SlaInstanceRow {
  id: string;
  rule_id: string;
  rule_code: string;
  rule_version: number;
  business_type: string;
  business_ref: string;
  tenant_id: string | null;
  status: SlaInstanceStatus;
  started_at: Date | string;
  due_at: Date | string | null;
  paused_at: Date | string | null;
  paused_total_seconds: number | string;
  warned_at: Date | string | null;
  breached_at: Date | string | null;
  escalated_at: Date | string | null;
  completed_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

const PLATFORM_ACTOR = 'system:sla-service';
const PLATFORM_SCOPE = '1';

async function withPlatform<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.platform_ops_scope', $1, true)", [PLATFORM_SCOPE]);
    await client.query("SELECT set_config('app.platform_actor_id', $1, true)", [PLATFORM_ACTOR]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export interface StartSlaInput {
  ruleCode: string;
  businessType: string;
  businessRef: string;
  tenantId?: string | null;
  startedAt?: Date;
}

/**
 * Persistent SLA engine. Rules are versioned and may only be ENABLED when they
 * carry an APPROVED business duration; the seeded rules are disabled and marked
 * PENDING_BUSINESS_DECISION so no time commitment is invented.
 */
@Injectable()
export class SlaService {
  constructor(@Optional() @Inject(PLATFORM_DATABASE_POOL) private readonly pool?: Pool) {}

  private requirePool(): Pool {
    if (!this.pool) throw new Error('SLA_DB_UNAVAILABLE');
    return this.pool;
  }

  async listRules(): Promise<SlaRuleRow[]> {
    const pool = this.requirePool();
    return withPlatform(pool, async (c) => {
      const r = await c.query('SELECT * FROM public.ops_sla_rule ORDER BY code ASC, version DESC');
      return r.rows as SlaRuleRow[];
    });
  }

  async createRuleVersion(
    input: {
      code: string;
      businessType: string;
      triggerEvent: string;
      durationSeconds?: number | null;
      pauseAllowed?: boolean;
      priority?: string;
      warnRatio?: number;
      escalationRole?: string | null;
      decisionStatus?: 'APPROVED' | 'PENDING_BUSINESS_DECISION';
      enabled?: boolean;
    },
  ): Promise<SlaRuleRow> {
    const pool = this.requirePool();
    const code = input.code.trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9_]{2,63}$/.test(code)) throw opsInvalidInput('SLA 规则 code 非法');
    if (input.durationSeconds != null && (!Number.isInteger(input.durationSeconds) || input.durationSeconds <= 0)) {
      throw opsInvalidInput('duration_seconds 必须为正整数');
    }
    if (input.enabled && (input.durationSeconds == null || input.decisionStatus !== 'APPROVED')) {
      throw opsInvalidInput('未获业务批准且无确定时限的规则不得启用');
    }
    return withPlatform(pool, async (c) => {
      const v = await c.query('SELECT COALESCE(MAX(version), 0) + 1 AS next FROM public.ops_sla_rule WHERE code = $1', [code]);
      const version = Number(v.rows[0]?.next ?? 1);
      const r = await c.query(
        `INSERT INTO public.ops_sla_rule
           (id, code, version, business_type, trigger_event, duration_seconds, pause_allowed,
            priority, warn_ratio, escalation_role, enabled, decision_status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         RETURNING *`,
        [
          newUlid(), code, version, input.businessType, input.triggerEvent,
          input.durationSeconds ?? null, input.pauseAllowed === true,
          input.priority ?? 'MEDIUM', input.warnRatio ?? 0.8, input.escalationRole ?? null,
          input.enabled === true, input.decisionStatus ?? 'PENDING_BUSINESS_DECISION',
        ],
      );
      return r.rows[0] as SlaRuleRow;
    });
  }

  async setRuleEnabled(code: string, version: number, enabled: boolean): Promise<SlaRuleRow> {
    const pool = this.requirePool();
    return withPlatform(pool, async (c) => {
      const cur = await c.query('SELECT * FROM public.ops_sla_rule WHERE code=$1 AND version=$2', [code, version]);
      const row = cur.rows[0] as SlaRuleRow | undefined;
      if (!row) throw opsNotFound('SLA 规则');
      if (enabled && (row.duration_seconds == null || row.decision_status !== 'APPROVED')) {
        throw opsStateConflict(row.decision_status, 'ENABLE');
      }
      const r = await c.query(
        'UPDATE public.ops_sla_rule SET enabled=$1, updated_at=now() WHERE id=$2 RETURNING *',
        [enabled, row.id],
      );
      return r.rows[0] as SlaRuleRow;
    });
  }

  /** Start (or return existing) SLA clock for a business entity. Idempotent by unique key. */
  async startInstance(input: StartSlaInput): Promise<{ instance: SlaInstanceRow; created: boolean }> {
    const pool = this.requirePool();
    const startedAt = input.startedAt ?? new Date();
    return withPlatform(pool, async (c) => {
      const ruleRes = await c.query(
        `SELECT * FROM public.ops_sla_rule
          WHERE code = $1 AND enabled = true AND decision_status = 'APPROVED'
            AND duration_seconds IS NOT NULL
          ORDER BY version DESC LIMIT 1`,
        [input.ruleCode],
      );
      const rule = ruleRes.rows[0] as SlaRuleRow | undefined;
      if (!rule) throw opsStateConflict('DISABLED', 'SLA_START');
      const existing = await c.query(
        'SELECT * FROM public.ops_sla_instance WHERE rule_code=$1 AND business_type=$2 AND business_ref=$3',
        [rule.code, input.businessType, input.businessRef],
      );
      if (existing.rows[0]) return { instance: existing.rows[0] as SlaInstanceRow, created: false };
      const dueAt = computeSlaDueAt(startedAt, Number(rule.duration_seconds));
      const id = newUlid();
      const ins = await c.query(
        `INSERT INTO public.ops_sla_instance
           (id, rule_id, rule_code, rule_version, business_type, business_ref, tenant_id, status, started_at, due_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'RUNNING',$8,$9) RETURNING *`,
        [id, rule.id, rule.code, rule.version, input.businessType, input.businessRef, input.tenantId ?? null, startedAt, dueAt],
      );
      await c.query(
        `INSERT INTO public.ops_sla_event (id, instance_id, tenant_id, event_type, detail)
         VALUES ($1,$2,$3,'STARTED',$4::jsonb)`,
        [newUlid(), id, input.tenantId ?? null, JSON.stringify({ rule_code: rule.code, rule_version: rule.version, due_at: dueAt.toISOString() })],
      );
      return { instance: ins.rows[0] as SlaInstanceRow, created: true };
    });
  }

  async pauseInstance(id: string, reason?: string): Promise<SlaInstanceRow> {
    const pool = this.requirePool();
    return withPlatform(pool, async (c) => {
      const cur = await c.query('SELECT * FROM public.ops_sla_instance WHERE id=$1 FOR UPDATE', [id]);
      const row = cur.rows[0] as SlaInstanceRow | undefined;
      if (!row) throw opsNotFound('SLA 实例');
      if (row.status !== 'RUNNING' && row.status !== 'WARNED') throw opsStateConflict(row.status, 'PAUSE');
      const rule = await c.query('SELECT pause_allowed FROM public.ops_sla_rule WHERE id=$1', [row.rule_id]);
      if (!rule.rows[0]?.pause_allowed) throw opsStateConflict('PAUSE_NOT_ALLOWED', 'PAUSE');
      const r = await c.query(
        `UPDATE public.ops_sla_instance SET status='PAUSED', paused_at=now(), updated_at=now()
          WHERE id=$1 AND status IN ('RUNNING','WARNED') RETURNING *`,
        [id],
      );
      await c.query(
        `INSERT INTO public.ops_sla_event (id, instance_id, tenant_id, event_type, detail)
         VALUES ($1,$2,$3,'PAUSED',$4::jsonb)`,
        [newUlid(), id, row.tenant_id, JSON.stringify({ reason: reason ?? null })],
      );
      return r.rows[0] as SlaInstanceRow;
    });
  }

  async resumeInstance(id: string): Promise<SlaInstanceRow> {
    const pool = this.requirePool();
    return withPlatform(pool, async (c) => {
      const cur = await c.query('SELECT * FROM public.ops_sla_instance WHERE id=$1 FOR UPDATE', [id]);
      const row = cur.rows[0] as SlaInstanceRow | undefined;
      if (!row) throw opsNotFound('SLA 实例');
      if (row.status !== 'PAUSED') throw opsStateConflict(row.status, 'RESUME');
      const now = new Date();
      const pausedAt = new Date(row.paused_at as Date | string);
      const newDue = row.due_at ? computeResumedDueAt(new Date(row.due_at as Date | string), pausedAt, now) : null;
      const delta = Math.max(0, Math.floor((now.getTime() - pausedAt.getTime()) / 1000));
      const r = await c.query(
        `UPDATE public.ops_sla_instance
            SET status='RUNNING', due_at=$2, paused_at=NULL,
                paused_total_seconds=paused_total_seconds+$3, updated_at=now()
          WHERE id=$1 AND status='PAUSED' RETURNING *`,
        [id, newDue, delta],
      );
      await c.query(
        `INSERT INTO public.ops_sla_event (id, instance_id, tenant_id, event_type, detail)
         VALUES ($1,$2,$3,'RESUMED',$4::jsonb)`,
        [newUlid(), id, row.tenant_id, JSON.stringify({ paused_seconds: delta, due_at: newDue ? newDue.toISOString() : null })],
      );
      return r.rows[0] as SlaInstanceRow;
    });
  }

  async completeInstance(id: string, outcome: 'MET' | 'CANCELLED'): Promise<SlaInstanceRow> {
    const pool = this.requirePool();
    return withPlatform(pool, async (c) => {
      const cur = await c.query('SELECT * FROM public.ops_sla_instance WHERE id=$1 FOR UPDATE', [id]);
      const row = cur.rows[0] as SlaInstanceRow | undefined;
      if (!row) throw opsNotFound('SLA 实例');
      if (row.status === 'MET' || row.status === 'CANCELLED' || row.status === 'BREACHED') {
        throw opsStateConflict(row.status, outcome);
      }
      const r = await c.query(
        `UPDATE public.ops_sla_instance SET status=$2, completed_at=now(), updated_at=now()
          WHERE id=$1 RETURNING *`,
        [id, outcome],
      );
      await c.query(
        `INSERT INTO public.ops_sla_event (id, instance_id, tenant_id, event_type, detail)
         VALUES ($1,$2,$3,$4,'{}'::jsonb)`,
        [newUlid(), id, row.tenant_id, outcome],
      );
      return r.rows[0] as SlaInstanceRow;
    });
  }

  async listInstances(filter?: { status?: string; tenantId?: string }): Promise<SlaInstanceRow[]> {
    const pool = this.requirePool();
    return withPlatform(pool, async (c) => {
      const where: string[] = ['1=1'];
      const args: unknown[] = [];
      if (filter?.status) {
        args.push(filter.status);
        where.push(`status = $${args.length}`);
      }
      if (filter?.tenantId) {
        args.push(filter.tenantId);
        where.push(`tenant_id = $${args.length}`);
      }
      const r = await c.query(
        `SELECT * FROM public.ops_sla_instance WHERE ${where.join(' AND ')} ORDER BY due_at NULLS LAST, created_at DESC LIMIT 500`,
        args,
      );
      return r.rows as SlaInstanceRow[];
    });
  }

  async getInstance(id: string): Promise<{ instance: SlaInstanceRow; events: Array<Record<string, unknown>> }> {
    const pool = this.requirePool();
    return withPlatform(pool, async (c) => {
      const r = await c.query('SELECT * FROM public.ops_sla_instance WHERE id=$1', [id]);
      const row = r.rows[0] as SlaInstanceRow | undefined;
      if (!row) throw opsNotFound('SLA 实例');
      const ev = await c.query('SELECT * FROM public.ops_sla_event WHERE instance_id=$1 ORDER BY created_at ASC', [id]);
      return { instance: row, events: ev.rows as Array<Record<string, unknown>> };
    });
  }

  async summary(): Promise<Record<string, unknown>> {
    const pool = this.requirePool();
    return withPlatform(pool, async (c) => {
      const r = await c.query(
        `SELECT status, count(*)::int AS n FROM public.ops_sla_instance GROUP BY status`,
      );
      const by: Record<string, number> = {};
      for (const row of r.rows as Array<{ status: string; n: number }>) by[row.status] = Number(row.n);
      const overdue = await c.query(
        `SELECT count(*)::int AS n FROM public.ops_sla_instance
          WHERE status IN ('RUNNING','WARNED') AND due_at IS NOT NULL AND due_at <= now()`,
      );
      return {
        by_status: by,
        overdue_now: Number(overdue.rows[0]?.n ?? 0),
        total: Object.values(by).reduce((a, b) => a + b, 0),
      };
    });
  }
}
