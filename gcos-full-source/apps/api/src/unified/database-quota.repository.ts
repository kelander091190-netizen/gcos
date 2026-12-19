/**
 * Phase38 R1.1 — DATABASE-level atomic quota reservation.
 *
 * R1's QuotaReservationLedger was a per-process Map/Mutex and was explicitly
 * NOT a distributed guarantee. This repository replaces it for enforcement:
 * every check+reserve runs inside ONE PostgreSQL transaction that takes
 * pg_advisory_xact_lock(tenant, metric, period), RE-READS confirmed usage and
 * live reservations, then inserts the reservation. Two application instances
 * therefore cannot both win the last unit of quota.
 *
 * The caller supplies the authoritative limit from the server plan snapshot;
 * no client input can reach it. A reservation id maps 1:1 to a business fact
 * (idempotency key), so replay returns the same decision and never double-counts.
 */
import { Inject, Injectable, Optional } from '@nestjs/common';
import { newUlid } from '@gcos/shared';
import type { Pool, PoolClient } from 'pg';
import { DATABASE_POOL } from '../db/database.module';
import { PLATFORM_DATABASE_POOL } from '../db/platform-database.module';
import { UnifiedDomainError } from './unified.errors';

export interface QuotaReservation {
  readonly reservationId: string;
  readonly idempotencyKey: string;
  readonly tenantId: string;
  readonly metric: string;
  readonly billingPeriod: string;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly quantity: number;
  readonly quotaLimit: number;
  readonly planId: string;
  readonly subscriptionId: string;
  readonly businessRef: string;
  readonly correlationId: string;
  readonly source: string;
  /** Set to true when the same idempotency key was already RESERVED (replay). */
  readonly replay: boolean;
}

export interface ReserveDecision {
  readonly allowed: boolean;
  readonly code: string;
  readonly reservation: QuotaReservation | null;
  readonly quotaLimit: number;
  readonly used: number;
  readonly reserved: number;
}

interface ReserveInput {
  tenantId: string;
  metric: string;
  billingPeriod: string;
  periodStart: string;
  periodEnd: string;
  quantity: number;
  businessRef: string;
  correlationId: string;
  /** Server-authoritative limit read from the persisted plan snapshot. */
  quotaLimit: number;
  planId: string;
  subscriptionId: string;
}

function jsonb(row: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!row) return {};
  const value =
    row.jsonb ??
    row['gcos_quota_reserve'] ??
    row['gcos_quota_confirm'] ??
    row['gcos_quota_release'];
  if (value && typeof value === 'object') return value as Record<string, unknown>;
  return row as Record<string, unknown>;
}

function asBool(v: unknown): boolean {
  return v === true;
}

function asNumber(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * A thin PG-backed port. It NEVER silently falls back to in-memory state: if a
 * DB error occurs, it throws and the business action must not proceed.
 */
@Injectable()
export class DatabaseQuotaRepository {
  constructor(
    @Optional() @Inject(DATABASE_POOL) private readonly pool?: Pool,
    // R1.3: global stale-reservation cleanup is a PLATFORM operation. It must
    // run on gcos_platform_app; tenant business paths keep the app pool.
    @Optional() @Inject(PLATFORM_DATABASE_POOL) private readonly platformPool?: Pool,
  ) {}

  hasPool(): boolean {
    return this.pool !== undefined;
  }

  /** Whether a pool is available for the platform-only expiry sweep. */
  hasExpiryPool(): boolean {
    return this.platformPool !== undefined || this.pool !== undefined;
  }

  /** Reserve inside the caller's transaction (client). Throws on DB failure. */
  async reserveOn(
    client: PoolClient,
    input: ReserveInput,
    idempotencyKey?: string,
  ): Promise<ReserveDecision> {
    const reservationId = newUlid();
    const key = idempotencyKey ?? `${input.metric}:${input.businessRef}`;
    const res = await client.query(
      `SELECT public.gcos_quota_reserve(
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) AS jsonb`,
      [
        reservationId,
        input.tenantId,
        input.metric,
        input.billingPeriod,
        input.periodStart,
        input.periodEnd,
        input.quantity,
        key,
        input.quotaLimit,
        input.planId,
        input.subscriptionId,
        input.businessRef,
        input.correlationId,
        'SERVER_AUTHORITATIVE',
      ],
    );
    const d = jsonb(res.rows[0]);
    const allowed = asBool(d.allowed);
    const replay = asBool(d.replayed);
    return {
      allowed,
      code: String(d.code ?? (allowed ? 'RESERVED' : 'EXCEEDED')),
      quotaLimit: asNumber(d.quota_limit, input.quotaLimit),
      used: asNumber(d.used),
      reserved: asNumber(d.reserved),
      reservation: allowed
        ? {
            reservationId: String(d.reservation_id ?? reservationId),
            idempotencyKey: key,
            tenantId: input.tenantId,
            metric: input.metric,
            billingPeriod: input.billingPeriod,
            periodStart: input.periodStart,
            periodEnd: input.periodEnd,
            quantity: input.quantity,
            quotaLimit: asNumber(d.quota_limit, input.quotaLimit),
            planId: input.planId,
            subscriptionId: input.subscriptionId,
            businessRef: input.businessRef,
            correlationId: input.correlationId,
            source: 'SERVER_AUTHORITATIVE',
            replay,
          }
        : null,
    };
  }

  /** Find a reservation by its idempotency key inside the caller's transaction. */
  async findByKeyOn(
    client: PoolClient,
    tenantId: string,
    idempotencyKey: string,
  ): Promise<{ id: string; state: string } | null> {
    const r = await client.query(
      `SELECT id, state FROM public.quota_reservation
        WHERE tenant_id = $1 AND idempotency_key = $2`,
      [tenantId, idempotencyKey],
    );
    if (!r.rows[0]) return null;
    return { id: String(r.rows[0].id), state: String(r.rows[0].state) };
  }

  /**
   * Detailed reservation lookup by FULL idempotency key (metric:businessRef).
   * Returns the server-side business fields so callers can validate that the
   * resolved row agrees with the tenant/metric/businessRef they expect before
   * confirming or releasing. Exact key match; snake_case mirrors the DB columns.
   */
  async findDetailedByKeyOn(
    client: PoolClient,
    tenantId: string,
    idempotencyKey: string,
  ): Promise<{
    id: string;
    state: string;
    tenant_id: string;
    metric: string;
    business_ref: string | null;
    billing_period: string;
    quantity: number;
    quota_limit: number;
    idempotency_key: string;
    created_at: string;
  } | null> {
    const r = await client.query(
      `SELECT id, state, tenant_id, metric, business_ref, billing_period,
              quantity, quota_limit, idempotency_key, created_at
         FROM public.quota_reservation
        WHERE tenant_id = $1 AND idempotency_key = $2`,
      [tenantId, idempotencyKey],
    );
    const row = r.rows[0];
    if (!row) return null;
    return {
      id: String(row.id),
      state: String(row.state),
      tenant_id: String(row.tenant_id),
      metric: String(row.metric),
      business_ref:
        row.business_ref === null || row.business_ref === undefined
          ? null
          : String(row.business_ref),
      billing_period: String(row.billing_period),
      quantity: asNumber(row.quantity),
      quota_limit: asNumber(row.quota_limit),
      idempotency_key: String(row.idempotency_key),
      created_at: String(row.created_at),
    };
  }

  /** Confirm (RESERVED -> CONFIRMED) inside the caller's transaction. */
  async confirmOn(client: PoolClient, tenantId: string, reservationId: string): Promise<string> {
    const res = await client.query(`SELECT public.gcos_quota_confirm($1,$2) AS jsonb`, [
      tenantId,
      reservationId,
    ]);
    const d = jsonb(res.rows[0]);
    const code = String(d.code ?? 'CONFIRM_UNKNOWN');
    // Strict success contract: ok must be true AND the code must be an allowed
    // terminal success. Anything else (NOT_FOUND / INVALID_STATE / race lost)
    // fails closed instead of being treated as a benign no-op.
    if (d.ok !== true || !['CONFIRMED', 'ALREADY_CONFIRMED'].includes(code)) {
      throw new UnifiedDomainError('USAGE_FORBIDDEN', `Quota confirm failed: ${code}`, 409);
    }
    return code;
  }

  /** Release (RESERVED -> RELEASED) inside the caller's transaction. */
  async releaseOn(client: PoolClient, tenantId: string, reservationId: string): Promise<string> {
    const res = await client.query(`SELECT public.gcos_quota_release($1,$2) AS jsonb`, [
      tenantId,
      reservationId,
    ]);
    const d = jsonb(res.rows[0]);
    const code = String(d.code ?? 'RELEASE_UNKNOWN');
    if (d.ok !== true || !['RELEASED', 'ALREADY_RELEASED'].includes(code)) {
      throw new UnifiedDomainError('USAGE_FORBIDDEN', `Quota release failed: ${code}`, 409);
    }
    return code;
  }

  /**
   * Release by FULL idempotency key via gcos_quota_release_by_key. Used by the
   * cross-tenant media worker, which knows the key but not the reservation id.
   * Strict success contract mirrors releaseOn; NO_RESERVATION is ok=true and
   * is a benign idempotent no-op for a retry that never reserved.
   */
  async releaseByKeyOn(
    client: PoolClient,
    tenantId: string,
    idempotencyKey: string,
  ): Promise<string> {
    const res = await client.query(`SELECT public.gcos_quota_release_by_key($1,$2) AS jsonb`, [
      tenantId,
      idempotencyKey,
    ]);
    const d = jsonb(res.rows[0]);
    const code = String(d.code ?? 'RELEASE_UNKNOWN');
    if (d.ok !== true || !['RELEASED', 'ALREADY_RELEASED', 'NO_RESERVATION'].includes(code)) {
      throw new UnifiedDomainError('USAGE_FORBIDDEN', `Quota release by key failed: ${code}`, 409);
    }
    return code;
  }

  /** Expire stale reservations. Returns the number expired. */
  async expireStale(olderThan: Date): Promise<number> {
    // R1.3: prefer the dedicated platform pool. When it is absent (legacy
    // direct-construction tests) the call still fails closed at the database
    // guard instead of silently succeeding under an unauthorized role.
    const expiryPool = this.platformPool ?? this.pool;
    if (!expiryPool) return 0;
    const res = await expiryPool.query(`SELECT public.gcos_quota_expire_stale($1) AS expired`, [
      olderThan.toISOString(),
    ]);
    return asNumber(res.rows[0]?.expired);
  }

  /** Count rows by state — used by concurrency evidence and diagnostics. */
  async countByState(tenantId: string, state: string): Promise<number> {
    if (!this.pool) return 0;
    const res = await this.pool.query(
      `SELECT count(*)::int AS n FROM public.quota_reservation
        WHERE tenant_id = $1 AND state = $2`,
      [tenantId, state],
    );
    return asNumber(res.rows[0]?.n);
  }
}
