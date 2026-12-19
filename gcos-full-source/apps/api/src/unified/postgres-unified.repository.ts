import { Inject, Injectable } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import { newUlid } from '@gcos/shared';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import type { UsageEvent, UsageRepository } from './usage-metering';
import type {
  Subscription,
  SubscriptionEvent,
  SubscriptionHistoryEntry,
  SubscriptionState,
} from './subscription';
import type { IncidentTransitionRecord, IncidentRepositoryPort } from './incident.repository';
import type { Incident, IncidentEvent, IncidentSeverity, IncidentState } from './incident';
import type {
  SubscriptionLedgerEvent,
  SubscriptionRepositoryPort,
  SubscriptionTransitionRecord,
} from './subscription.repository';
import { UnifiedDomainError } from './unified.errors';

type Row = Record<string, unknown>;

/** pg returns TIMESTAMPTZ as Date; normalise every temporal field to ISO-8601. */
function iso(value: unknown, field: string): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  }
  throw new Error(`UNIFIED_PG_TIME_INVALID:${field}`);
}

function isoOrNull(value: unknown, field: string): string | null {
  return value === null || value === undefined ? null : iso(value, field);
}

function text(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`UNIFIED_PG_FIELD_INVALID:${field}`);
  }
  return value;
}

function numberValue(value: unknown, field: string): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value);
  }
  throw new Error(`UNIFIED_PG_FIELD_INVALID:${field}`);
}

function boolValue(value: unknown, field: string): boolean {
  if (typeof value === 'boolean') return value;
  throw new Error(`UNIFIED_PG_FIELD_INVALID:${field}`);
}

function stringList(value: unknown, field: string): string[] {
  if (!Array.isArray(value)) throw new Error(`UNIFIED_PG_FIELD_INVALID:${field}`);
  return value.map((item) => {
    if (typeof item !== 'string') throw new Error(`UNIFIED_PG_FIELD_INVALID:${field}`);
    return item;
  });
}

function numberRecord(value: unknown, field: string): Record<string, number> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`UNIFIED_PG_FIELD_INVALID:${field}`);
  }
  const out: Record<string, number> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    out[key] = numberValue(raw, `${field}.${key}`);
  }
  return out;
}

function mapSubscriptionEvent(row: Row): SubscriptionTransitionRecord {
  return {
    id: text(row.id, 'id'),
    event: text(row.event, 'event') as SubscriptionLedgerEvent,
    fromState: (row.from_state === null
      ? null
      : text(row.from_state, 'from_state')) as SubscriptionState | null,
    toState: text(row.to_state, 'to_state') as SubscriptionState,
    actorRef: text(row.actor_ref, 'actor_ref'),
    reason: row.reason === null || row.reason === undefined ? null : String(row.reason),
    occurredAt: iso(row.occurred_at, 'occurred_at'),
    eventKey: row.event_key === null || row.event_key === undefined ? null : text(row.event_key, 'event_key'),
  };
}

function mapSubscription(row: Row, events: readonly SubscriptionTransitionRecord[]): Subscription {
  const history: SubscriptionHistoryEntry[] = events
    .filter((item) => item.event !== 'CREATE' && item.fromState !== null)
    .map((item) => ({
      at: item.occurredAt,
      event: item.event as SubscriptionEvent,
      from: item.fromState as SubscriptionState,
      to: item.toState,
    }));

  return {
    id: text(row.id, 'id'),
    tenantId: text(row.tenant_id, 'tenant_id'),
    plan: {
      planId: text(row.plan_id, 'plan_id'),
      version: text(row.plan_version, 'plan_version'),
      features: stringList(row.features, 'features'),
      entitlements: stringList(row.entitlements, 'entitlements'),
      usageLimits: numberRecord(row.usage_limits, 'usage_limits'),
      allowPause: boolValue(row.allow_pause, 'allow_pause'),
      allowDowngrade: boolValue(row.allow_downgrade, 'allow_downgrade'),
    },
    state: text(row.state, 'state') as SubscriptionState,
    effectiveFrom: iso(row.effective_from, 'effective_from'),
    expiresAt: isoOrNull(row.expires_at, 'expires_at'),
    history,
    // 0053 durable renewal idempotency metadata. Older rows predating the
    // columns map to undefined/null and remain valid for the five-state callers.
    billingPeriodKey:
      row.billing_period_key === null || row.billing_period_key === undefined
        ? undefined
        : text(row.billing_period_key, 'billing_period_key'),
    appliedRenewalKeys:
      row.applied_renewal_keys === null || row.applied_renewal_keys === undefined
        ? []
        : stringList(row.applied_renewal_keys, 'applied_renewal_keys'),
  };
}

/**
 * PostgreSQL-backed subscription repository (Migration 0044).
 *
 * Every statement runs inside withTenant(), so `app.tenant_id` is bound with
 * SET LOCAL and the FORCE RLS policy on both tables is the authority for
 * tenant isolation. A stale transition is rejected by the `state = $expected`
 * predicate, never by a read-then-write race.
 */
@Injectable()
export class PostgresSubscriptionRepository implements SubscriptionRepositoryPort {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async get(tenantId: string): Promise<Subscription | null> {
    return withTenant(this.pool, { tenantId }, async (client) => {
      const found = await client.query<Row>(
        `SELECT * FROM public.merchant_subscription WHERE tenant_id = $1`,
        [tenantId],
      );
      if (!found.rows[0]) return null;
      const events = await this.loadEvents(client, tenantId);
      return mapSubscription(found.rows[0], events);
    });
  }

  async create(
    subscription: Subscription,
    record: SubscriptionTransitionRecord,
  ): Promise<Subscription> {
    return withTenant(this.pool, { tenantId: subscription.tenantId }, async (client) => {
      const inserted = await client.query<Row>(
        `INSERT INTO public.merchant_subscription
           (id, tenant_id, plan_id, plan_version, features, entitlements, usage_limits,
            allow_pause, allow_downgrade, state, effective_from, expires_at,
            billing_period_key, applied_renewal_keys)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb,$8,$9,$10,$11,$12,$13,$14::jsonb)
         ON CONFLICT (tenant_id) DO NOTHING
         RETURNING *`,
        [
          subscription.id,
          subscription.tenantId,
          subscription.plan.planId,
          subscription.plan.version,
          JSON.stringify(subscription.plan.features),
          JSON.stringify(subscription.plan.entitlements),
          JSON.stringify(subscription.plan.usageLimits),
          subscription.plan.allowPause,
          subscription.plan.allowDowngrade,
          subscription.state,
          subscription.effectiveFrom,
          subscription.expiresAt,
          subscription.billingPeriodKey ?? null,
          JSON.stringify(subscription.appliedRenewalKeys ?? []),
        ],
      );
      if (!inserted.rows[0]) {
        throw new UnifiedDomainError(
          'SUBSCRIPTION_STATE_CONFLICT',
          'Subscription already exists for this tenant',
          409,
        );
      }
      await this.insertEvent(client, subscription.tenantId, subscription.id, record);
      return mapSubscription(inserted.rows[0], [record]);
    });
  }

  async transition(
    expectedFromState: SubscriptionState,
    next: Subscription,
    record: SubscriptionTransitionRecord,
  ): Promise<Subscription> {
    return withTenant(this.pool, { tenantId: next.tenantId }, async (client) => {
      // Phase33: persist the full plan snapshot as well as state/expiry, so an
      // UPGRADE/DOWNGRADE actually revokes entitlements in PG mode. Values are
      // identical to the stored row for the original five-state transitions.
      const updated = await client.query<Row>(
        `UPDATE public.merchant_subscription
            SET plan_id = $3, plan_version = $4, features = $5::jsonb,
                entitlements = $6::jsonb, usage_limits = $7::jsonb,
                allow_pause = $8, allow_downgrade = $9,
                state = $10, effective_from = $11, expires_at = $12,
                billing_period_key = $14, applied_renewal_keys = $15::jsonb,
                updated_at = now()
          WHERE tenant_id = $1 AND id = $2 AND state = $13
          RETURNING *`,
        [
          next.tenantId,
          next.id,
          next.plan.planId,
          next.plan.version,
          JSON.stringify(next.plan.features),
          JSON.stringify(next.plan.entitlements),
          JSON.stringify(next.plan.usageLimits),
          next.plan.allowPause,
          next.plan.allowDowngrade,
          next.state,
          next.effectiveFrom,
          next.expiresAt,
          expectedFromState,
          next.billingPeriodKey ?? null,
          JSON.stringify(next.appliedRenewalKeys ?? []),
        ],
      );
      if (!updated.rows[0]) {
        throw new UnifiedDomainError(
          'SUBSCRIPTION_STATE_CONFLICT',
          'Subscription state changed since it was read',
          409,
        );
      }
      await this.insertEvent(client, next.tenantId, next.id, record);
      const events = await this.loadEvents(client, next.tenantId);
      return mapSubscription(updated.rows[0], events);
    });
  }

  async listEvents(tenantId: string): Promise<SubscriptionTransitionRecord[]> {
    return withTenant(this.pool, { tenantId }, async (client) => this.loadEvents(client, tenantId));
  }

  private async loadEvents(
    client: PoolClient,
    tenantId: string,
  ): Promise<SubscriptionTransitionRecord[]> {
    const result = await client.query<Row>(
      `SELECT * FROM public.merchant_subscription_event
        WHERE tenant_id = $1 ORDER BY occurred_at ASC, created_at ASC`,
      [tenantId],
    );
    return result.rows.map(mapSubscriptionEvent);
  }

  private async insertEvent(
    client: PoolClient,
    tenantId: string,
    subscriptionId: string,
    record: SubscriptionTransitionRecord,
  ): Promise<void> {
    await client.query(
      `INSERT INTO public.merchant_subscription_event
         (id, tenant_id, subscription_id, event, from_state, to_state, actor_ref, reason, occurred_at, event_key)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        record.id,
        tenantId,
        subscriptionId,
        record.event,
        record.fromState,
        record.toState,
        record.actorRef,
        record.reason,
        record.occurredAt,
        record.eventKey ?? null,
      ],
    );
  }
}

/**
 * PostgreSQL-backed usage metering store (Migration 0044).
 *
 * Idempotency is enforced by the UNIQUE (tenant_id, event_id) constraint and
 * `ON CONFLICT DO NOTHING`; a duplicate replay returns false instead of
 * inflating the counters. Rows are append-only: no UPDATE/DELETE grant exists.
 */
@Injectable()
export class PostgresUsageRepository implements UsageRepository {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async insertOnce(event: UsageEvent): Promise<boolean> {
    return withTenant(this.pool, { tenantId: event.tenantId }, async (client) => {
      const result = await client.query<Row>(
        `INSERT INTO public.usage_event (id, tenant_id, event_id, metric, quantity, occurred_at)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (tenant_id, event_id) DO NOTHING
         RETURNING id`,
        [newUlid(), event.tenantId, event.eventId, event.metric, event.quantity, event.occurredAt],
      );
      return (result.rowCount ?? 0) > 0;
    });
  }

  async list(
    tenantId: string,
    metric: string,
    from: string,
    to: string,
  ): Promise<readonly UsageEvent[]> {
    return withTenant(this.pool, { tenantId }, async (client) => {
      const result = await client.query<Row>(
        `SELECT event_id, tenant_id, metric, quantity, occurred_at
           FROM public.usage_event
          WHERE tenant_id = $1 AND metric = $2
            AND occurred_at >= $3::timestamptz AND occurred_at < $4::timestamptz
          ORDER BY occurred_at ASC`,
        [tenantId, metric, from, to],
      );
      return result.rows.map((row) => ({
        eventId: text(row.event_id, 'event_id'),
        tenantId: text(row.tenant_id, 'tenant_id'),
        metric: text(row.metric, 'metric'),
        quantity: numberValue(row.quantity, 'quantity'),
        occurredAt: iso(row.occurred_at, 'occurred_at'),
      }));
    });
  }
}

function mapIncident(row: Row, events: readonly IncidentTransitionRecord[]): Incident {
  const history: IncidentEvent[] = events.map((item) => ({
    at: item.occurredAt,
    actor: item.actorRef,
    from: item.fromState,
    to: item.toState,
    reason: item.reason,
  }));

  return {
    id: text(row.id, 'id'),
    title: text(row.title, 'title'),
    severity: text(row.severity, 'severity') as IncidentSeverity,
    ownerId: row.owner_ref === null || row.owner_ref === undefined ? null : String(row.owner_ref),
    createdAt: iso(row.created_at, 'created_at'),
    state: text(row.state, 'state') as IncidentState,
    events: history,
  };
}

/** Platform-scoped incident repository. ops_incident has no tenant column. */
@Injectable()
export class PostgresIncidentRepository implements IncidentRepositoryPort {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async create(incident: Incident, record: IncidentTransitionRecord): Promise<Incident> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const inserted = await client.query<Row>(
        `INSERT INTO public.ops_incident (id, title, severity, state, owner_ref, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$6)
         ON CONFLICT (id) DO NOTHING
         RETURNING *`,
        [
          incident.id,
          incident.title,
          incident.severity,
          incident.state,
          incident.ownerId,
          incident.createdAt,
        ],
      );
      if (!inserted.rows[0]) throw new Error('INCIDENT_ID_CONFLICT');
      await this.insertEvent(client, incident.id, record);
      await client.query('COMMIT');
      return mapIncident(inserted.rows[0], [record]);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async get(incidentId: string): Promise<Incident | null> {
    const found = await this.pool.query<Row>(`SELECT * FROM public.ops_incident WHERE id = $1`, [
      incidentId,
    ]);
    if (!found.rows[0]) return null;
    return mapIncident(found.rows[0], await this.loadEvents(incidentId));
  }

  async list(limit: number): Promise<Incident[]> {
    const result = await this.pool.query<Row>(
      `SELECT * FROM public.ops_incident ORDER BY created_at DESC LIMIT $1`,
      [limit],
    );
    const incidents: Incident[] = [];
    for (const row of result.rows) {
      incidents.push(mapIncident(row, await this.loadEvents(String(row.id))));
    }
    return incidents;
  }

  async transition(
    expectedFromState: IncidentState,
    next: Incident,
    record: IncidentTransitionRecord,
  ): Promise<Incident> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const updated = await client.query<Row>(
        `UPDATE public.ops_incident
            SET state = $2, owner_ref = $3, updated_at = now()
          WHERE id = $1 AND state = $4
          RETURNING *`,
        [next.id, record.toState, next.ownerId, expectedFromState],
      );
      if (!updated.rows[0]) throw new Error('INCIDENT_STATE_CONFLICT');
      await this.insertEvent(client, next.id, record);
      const events = await this.loadEventsWith(client, next.id);
      await client.query('COMMIT');
      return mapIncident(updated.rows[0], events);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async listEvents(incidentId: string): Promise<IncidentTransitionRecord[]> {
    return this.loadEvents(incidentId);
  }

  private async loadEvents(incidentId: string): Promise<IncidentTransitionRecord[]> {
    const client = await this.pool.connect();
    try {
      return await this.loadEventsWith(client, incidentId);
    } finally {
      client.release();
    }
  }

  private async loadEventsWith(
    client: PoolClient,
    incidentId: string,
  ): Promise<IncidentTransitionRecord[]> {
    const result = await client.query<Row>(
      `SELECT * FROM public.ops_incident_event
        WHERE incident_id = $1 ORDER BY occurred_at ASC, created_at ASC`,
      [incidentId],
    );
    return result.rows.map((row) => ({
      id: text(row.id, 'id'),
      fromState:
        row.from_state === null || row.from_state === undefined
          ? null
          : (text(row.from_state, 'from_state') as IncidentState),
      toState: text(row.to_state, 'to_state') as IncidentState,
      actorRef: text(row.actor_ref, 'actor_ref'),
      reason: text(row.reason, 'reason'),
      occurredAt: iso(row.occurred_at, 'occurred_at'),
    }));
  }

  private async insertEvent(
    client: PoolClient,
    incidentId: string,
    record: IncidentTransitionRecord,
  ): Promise<void> {
    await client.query(
      `INSERT INTO public.ops_incident_event
         (id, incident_id, from_state, to_state, actor_ref, reason, occurred_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [
        record.id,
        incidentId,
        record.fromState,
        record.toState,
        record.actorRef,
        record.reason,
        record.occurredAt,
      ],
    );
  }
}
