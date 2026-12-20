/**
 * Phase38 R1.1 — real business metering bridge.
 *
 * This is the SINGLE entry point real business services call when a business
 * fact reaches its committed success state (or fails). It is deliberately
 * dependency-injected as an OPTIONAL provider so existing unit tests of the
 * media/file services remain unchanged. In the real application module it is
 * backed by the DB-level quota repository and the trusted metering derivation.
 *
 * Contract:
 *   onBusinessReserved()  -> reserve quota in DB (before doing paid/metered work)
 *   onBusinessSucceeded() -> append usage + confirm reservation IN ONE transaction
 *   onBusinessFailed()    -> release reservation (business failure must not meter)
 *
 * Every field is derived server-side. The caller passes only:
 *   tenantId  (authenticated session tenant — never a client body field)
 *   action    (from the fixed server-owned action enum)
 *   businessRef (immutable id of the real business fact)
 *   sizeBytes (server-observed size, FILE_STORED only)
 */
import { Injectable, Optional } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import { Inject } from '@nestjs/common';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { DatabaseQuotaRepository, type QuotaReservation } from './database-quota.repository';
import { DbQuotaEnforcementService } from './db-quota-enforcement.service';
import {
  ACTION_METRIC,
  deriveTrustedUsageEvent,
  serverQuantityFor,
  type MeteredBusinessAction,
} from './trusted-usage-metering';
import { UnifiedDomainError } from './unified.errors';
import { readUnifiedPersistenceMode } from './unified-persistence-mode';

export interface BusinessMeteringContext {
  readonly tenantId: string;
  readonly userId: string;
  readonly action: MeteredBusinessAction;
  readonly businessRef: string;
  readonly correlationId?: string;
  readonly sizeBytes?: number;
  readonly occurredAt?: string;
}

export interface BusinessMeteringReceipt {
  readonly reservationId: string;
  readonly eventId: string;
  readonly usageAppended: boolean;
  readonly mode: 'DATABASE_AUTHORITATIVE';
}

/**
 * Bridges a real business service to server-authoritative metering/quota.
 * `enabled` is false when no DB pool is configured (e.g. pure unit tests), in
 * which case every method is a no-op and no usage is fabricated.
 */
@Injectable()
export class BusinessMeteringBridge {
  private readonly enabled: boolean;

  constructor(
    @Optional() @Inject(DATABASE_POOL) private readonly pool?: Pool,
    @Optional()
    @Inject(DbQuotaEnforcementService)
    private readonly quota?: DbQuotaEnforcementService,
    @Optional() @Inject(DatabaseQuotaRepository) private readonly dbQuota?: DatabaseQuotaRepository,
  ) {
    // Only active when the unified slice is in postgres mode AND all DB-backed
    // dependencies are present. In the default memory mode this is a no-op, so
    // every existing unit/integration test keeps its prior behaviour.
    this.enabled =
      readUnifiedPersistenceMode() === 'postgres' &&
      Boolean(pool && quota && dbQuota && dbQuota.hasPool());
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  private assertEnabled(): void {
    if (!this.enabled || !this.pool || !this.quota || !this.dbQuota) {
      throw new UnifiedDomainError(
        'USAGE_INVALID',
        'Database-authoritative metering is not configured',
        503,
      );
    }
  }

  /** Reserve before a metered business action. Returns a durable handle. */
  async reserve(ctx: BusinessMeteringContext): Promise<QuotaReservation> {
    this.assertEnabled();
    return this.quota!.reserve(
      ctx.tenantId,
      ctx.userId,
      ctx.action,
      ctx.businessRef,
      1,
      ctx.correlationId ?? '',
    );
  }

  /**
   * Business succeeded: confirm + append usage in ONE tenant transaction.
   * If either fails, the whole transaction rolls back — no business success
   * can be permanently unmetered.
   */
  async succeed(
    ctx: BusinessMeteringContext,
    reservation: QuotaReservation,
  ): Promise<BusinessMeteringReceipt> {
    this.assertEnabled();
    return withTenant(
      this.pool!,
      { tenantId: ctx.tenantId, userId: ctx.userId },
      async (client) => {
        const confirmCode = await this.dbQuota!.confirmOn(
          client,
          ctx.tenantId,
          reservation.reservationId,
        );
        if (confirmCode === 'NOT_FOUND' || confirmCode === 'INVALID_STATE') {
          throw new UnifiedDomainError(
            'USAGE_FORBIDDEN',
            `Quota confirm failed: ${confirmCode}`,
            409,
          );
        }
        const occurredAt = ctx.occurredAt ?? new Date().toISOString();
        const derived = deriveTrustedUsageEvent({
          action: ctx.action,
          businessRef: ctx.businessRef,
          tenantId: ctx.tenantId,
          occurredAt,
          sizeBytes: ctx.sizeBytes,
        });
        if (!derived.event) {
          throw new UnifiedDomainError(
            'USAGE_INVALID',
            `Trusted metering rejected: ${derived.code}`,
            422,
          );
        }
        const r = await client.query(
          `INSERT INTO public.usage_event (id, tenant_id, event_id, metric, quantity, occurred_at)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (tenant_id, event_id) DO NOTHING
         RETURNING event_id`,
          [
            `M${Buffer.from(derived.event.eventId).toString('hex').slice(0, 25).padEnd(25, '0')}`,
            ctx.tenantId,
            derived.event.eventId,
            derived.event.metric,
            derived.event.quantity,
            derived.event.occurredAt,
          ],
        );
        return {
          reservationId: reservation.reservationId,
          eventId: derived.event.eventId,
          usageAppended: (r.rowCount ?? 0) === 1,
          mode: 'DATABASE_AUTHORITATIVE' as const,
        };
      },
    );
  }

  /** Business failed: release the reservation; no usage event is written. */
  async fail(ctx: BusinessMeteringContext, reservation: QuotaReservation): Promise<string> {
    this.assertEnabled();
    return withTenant(this.pool!, { tenantId: ctx.tenantId, userId: ctx.userId }, async (client) =>
      this.dbQuota!.releaseOn(client, ctx.tenantId, reservation.reservationId),
    );
  }

  /**
   * Reserve inside the caller's business transaction using the server-derived
   * quantity (FILE_STORED is measured in whole MB from the observed byte size).
   */
  async reserveInTx(
    client: PoolClient,
    ctx: BusinessMeteringContext,
    now = new Date().toISOString(),
  ): Promise<QuotaReservation | null> {
    if (!this.enabled || !this.quota) return null;
    const quantity = serverQuantityFor(ctx.action, ctx.sizeBytes);
    return this.quota.reserveOn(
      client,
      ctx.tenantId,
      ctx.action,
      ctx.businessRef,
      quantity,
      ctx.correlationId ?? '',
      now,
    );
  }

  /**
   * Real-business-service hook: inside the service's OWN transaction, confirm a
   * reservation (matched by businessRef idempotency key) and append the trusted
   * usage event. No new transaction is opened, so business commit + metering
   * commit are atomic. Safe to call when metering is not configured (no-op).
   */
  async onBusinessSuccessInTx(
    client: PoolClient,
    ctx: BusinessMeteringContext,
  ): Promise<BusinessMeteringReceipt | null> {
    if (!this.enabled || !this.dbQuota) return null;
    const metric = this.metricOf(ctx.action);
    // R1.2: the idempotency key is the FULL `metric:businessRef` and is matched
    // exactly. A suffix-only match could credit a different metric's reservation.
    const key = `${metric}:${ctx.businessRef}`;
    const reservation = await this.dbQuota.findDetailedByKeyOn(client, ctx.tenantId, key);
    if (!reservation) {
      // Fail closed: a real success with no reservation must never be metered.
      throw new UnifiedDomainError(
        'USAGE_FORBIDDEN',
        'Quota reservation missing for business success',
        409,
      );
    }
    this.assertReservationIdentity(reservation, ctx, metric, key);

    const state = String(reservation.state);
    if (state === 'CONFIRMED') {
      // Idempotent replay of an already-metered success. The trusted eventId is
      // deterministic, so appendUsageInTx is a safe no-op (ON CONFLICT DO
      // NOTHING) that still returns the existing usage result.
      const receipt = await this.appendUsageInTx(client, ctx);
      return {
        reservationId: String(reservation.id),
        eventId: receipt.eventId,
        usageAppended: receipt.inserted,
        mode: 'DATABASE_AUTHORITATIVE',
      };
    }
    if (state !== 'RESERVED') {
      throw new UnifiedDomainError(
        'USAGE_FORBIDDEN',
        `Quota reservation invalid state for business success: ${state}`,
        409,
      );
    }

    // Only RESERVED may transition: confirm + append usage on the SAME client.
    const confirmCode = await this.dbQuota.confirmOn(client, ctx.tenantId, String(reservation.id));
    if (confirmCode !== 'CONFIRMED' && confirmCode !== 'ALREADY_CONFIRMED') {
      throw new UnifiedDomainError('USAGE_FORBIDDEN', `Quota confirm failed: ${confirmCode}`, 409);
    }
    const receipt = await this.appendUsageInTx(client, ctx);
    return {
      reservationId: String(reservation.id),
      eventId: receipt.eventId,
      usageAppended: receipt.inserted,
      mode: 'DATABASE_AUTHORITATIVE',
    };
  }

  /** Real-business-service failure hook: release a reservation in the caller's tx. */
  async onBusinessFailureInTx(
    client: PoolClient,
    ctx: BusinessMeteringContext,
  ): Promise<string | null> {
    if (!this.enabled || !this.dbQuota) return null;
    const metric = this.metricOf(ctx.action);
    const key = `${metric}:${ctx.businessRef}`;
    const reservation = await this.dbQuota.findDetailedByKeyOn(client, ctx.tenantId, key);
    if (!reservation) return 'NONE';
    this.assertReservationIdentity(reservation, ctx, metric, key);

    const state = String(reservation.state);
    if (state === 'RELEASED' || state === 'EXPIRED') return 'NONE';
    if (state === 'CONFIRMED') {
      // Confirmed means usage was already appended: a failed business path must
      // NEVER release it. Throw so the caller's transaction rolls back.
      throw new UnifiedDomainError(
        'USAGE_FORBIDDEN',
        'Quota reservation already CONFIRMED; release forbidden',
        409,
      );
    }
    if (state !== 'RESERVED') {
      throw new UnifiedDomainError(
        'USAGE_FORBIDDEN',
        `Quota reservation invalid state for business failure: ${state}`,
        409,
      );
    }
    return this.dbQuota.releaseByKeyOn(client, ctx.tenantId, key);
  }

  /** Fail closed when a reservation claims a different business fact. */
  private assertReservationIdentity(
    reservation: {
      tenant_id: string;
      metric: string;
      business_ref: string | null;
      idempotency_key: string;
    },
    ctx: BusinessMeteringContext,
    metric: string,
    key: string,
  ): void {
    if (
      String(reservation.tenant_id) !== ctx.tenantId ||
      String(reservation.metric) !== metric ||
      String(reservation.business_ref ?? '') !== ctx.businessRef ||
      String(reservation.idempotency_key) !== key
    ) {
      throw new UnifiedDomainError(
        'USAGE_FORBIDDEN',
        'Quota reservation identity mismatch (tenant/metric/businessRef)',
        409,
      );
    }
  }

  private metricOf(action: MeteredBusinessAction): string {
    return ACTION_METRIC[action];
  }

  /** Append trusted usage directly on a caller-supplied client (idempotent). */
  async appendUsageInTx(
    client: PoolClient,
    ctx: BusinessMeteringContext,
  ): Promise<{ eventId: string; inserted: boolean }> {
    const occurredAt = ctx.occurredAt ?? new Date().toISOString();
    const derived = deriveTrustedUsageEvent({
      action: ctx.action,
      businessRef: ctx.businessRef,
      tenantId: ctx.tenantId,
      occurredAt,
      sizeBytes: ctx.sizeBytes,
    });
    if (!derived.event) {
      throw new UnifiedDomainError(
        'USAGE_INVALID',
        `Trusted metering rejected: ${derived.code}`,
        422,
      );
    }
    const r = await client.query(
      `INSERT INTO public.usage_event (id, tenant_id, event_id, metric, quantity, occurred_at)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (tenant_id, event_id) DO NOTHING
       RETURNING event_id`,
      [
        `M${Buffer.from(derived.event.eventId).toString('hex').slice(0, 25).padEnd(25, '0')}`,
        ctx.tenantId,
        derived.event.eventId,
        derived.event.metric,
        derived.event.quantity,
        derived.event.occurredAt,
      ],
    );
    return { eventId: derived.event.eventId, inserted: (r.rowCount ?? 0) === 1 };
  }

  /**
   * Cross-tenant platform worker hook: append usage + confirm reservation via
   * the SECURITY DEFINER function, on the worker's OWN transaction client.
   * The worker has no app.tenant_id GUC, so the definer binds it explicitly.
   * All metric/quantity/eventId are server-derived from the reservation.
   */
  async meterAndConfirmOnClient(
    client: PoolClient,
    ctx: BusinessMeteringContext,
  ): Promise<{ usageInserted: number; eventId: string; metric: string; quantity: number } | null> {
    if (!this.enabled) return null;
    const key = `${this.metricOf(ctx.action)}:${ctx.businessRef}`;
    const occurredAt = ctx.occurredAt ?? new Date().toISOString();
    const derived = deriveTrustedUsageEvent({
      action: ctx.action,
      businessRef: ctx.businessRef,
      tenantId: ctx.tenantId,
      occurredAt,
      sizeBytes: ctx.sizeBytes,
    });
    if (!derived.event) {
      throw new UnifiedDomainError(
        'USAGE_INVALID',
        `Trusted metering rejected: ${derived.code}`,
        422,
      );
    }
    const r = await client.query(`SELECT public.gcos_meter_and_confirm($1,$2,$3,$4) AS jsonb`, [
      ctx.tenantId,
      key,
      derived.event.eventId,
      occurredAt,
    ]);
    const d = r.rows[0]?.jsonb as Record<string, unknown> | undefined;
    if (!d || d.ok !== true) {
      throw new UnifiedDomainError(
        'USAGE_INVALID',
        `Meter-and-confirm failed: ${String(d?.code ?? 'UNKNOWN')}`,
        409,
      );
    }
    // R1.2: d.ok alone is not enough. The definer must ALSO report a successful
    // confirm transition; otherwise we would append usage for a reservation
    // that never moved to CONFIRMED.
    const confirm = d.confirm;
    const confirmCode =
      confirm && typeof confirm === 'object'
        ? String((confirm as Record<string, unknown>).code ?? '')
        : '';
    if (
      !confirm ||
      typeof confirm !== 'object' ||
      (confirm as Record<string, unknown>).ok !== true ||
      (confirmCode !== 'CONFIRMED' && confirmCode !== 'ALREADY_CONFIRMED')
    ) {
      throw new UnifiedDomainError(
        'USAGE_INVALID',
        `Meter-and-confirm confirm failed: ${confirmCode || 'MISSING_CONFIRM'}`,
        409,
      );
    }
    return {
      usageInserted: Number(d.usage_inserted ?? 0),
      eventId: String(d.event_id ?? derived.event.eventId),
      metric: String(d.metric ?? derived.event.metric),
      quantity: Number(d.quantity ?? derived.event.quantity),
    };
  }

  /**
   * Cross-tenant platform worker hook: release a reservation by its exact
   * `metric:businessRef` key inside the caller's OWN transaction. No-op when
   * database-authoritative metering is not configured.
   */
  async releaseByKeyOnClient(
    client: PoolClient,
    ctx: BusinessMeteringContext,
  ): Promise<string | null> {
    if (!this.enabled || !this.dbQuota) return null;
    return this.dbQuota.releaseByKeyOn(
      client,
      ctx.tenantId,
      `${this.metricOf(ctx.action)}:${ctx.businessRef}`,
    );
  }
}
