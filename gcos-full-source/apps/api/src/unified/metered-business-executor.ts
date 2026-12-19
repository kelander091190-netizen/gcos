/**
 * Phase38 R1.1 — real business action executor with DB-level quota atomicity.
 *
 * Every metered business action runs through:
 *   Reserve (DB advisory lock) -> Execute real business work -> Confirm + meter
 *   Reserve -> Execute FAILED -> Release (no usage, no charge)
 *
 * Unlike R1's in-process ledger, the reserve decision is durable and shared by
 * all application instances. Business success, reservation confirm and usage
 * append happen in ONE tenant transaction, so a successful action can never be
 * left permanently unmetered.
 *
 * This is used by real services (file storage, media publish). Platform
 * simulation endpoints are NOT a metering source.
 */
import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { Inject } from '@nestjs/common';
import type { Pool } from 'pg';
import { DatabaseQuotaRepository, type QuotaReservation } from './database-quota.repository';
import { DbQuotaEnforcementService } from './db-quota-enforcement.service';
import { deriveTrustedUsageEvent, type MeteredBusinessAction } from './trusted-usage-metering';
import { UnifiedDomainError } from './unified.errors';

export interface MeteredExecution<T> {
  readonly result: T;
  readonly reservation: QuotaReservation;
  readonly eventId: string;
  readonly usageAppended: boolean;
  readonly businessRef: string;
  readonly action: MeteredBusinessAction;
}

@Injectable()
export class MeteredBusinessExecutor {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    private readonly quotas: DbQuotaEnforcementService,
    private readonly dbQuota: DatabaseQuotaRepository,
  ) {}

  /**
   * Execute real business work inside one tenant transaction with a DB-level
   * quota reservation. The `work` callback receives the SAME client so the
   * business writes, confirm and usage append are atomic.
   */
  async execute<T>(input: {
    tenantId: string;
    userId: string;
    action: MeteredBusinessAction;
    businessRef: string;
    correlationId?: string;
    sizeBytes?: number;
    work: (client: PoolClient, reservation: QuotaReservation) => Promise<T>;
  }): Promise<MeteredExecution<T>> {
    const { tenantId, userId, action, businessRef } = input;
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      // 1) Reserve (DB advisory lock, authoritative limit, re-read under lock).
      const reservation = await this.quotas.reserveOn(
        client,
        tenantId,
        action,
        businessRef,
        1,
        input.correlationId ?? '',
      );
      try {
        // 2) Execute the REAL business action on the same transaction.
        const result = await input.work(client, reservation);

        // 3) Confirm + append trusted usage in the SAME transaction.
        const confirm = await this.dbQuota.confirmOn(client, tenantId, reservation.reservationId);
        if (confirm === 'NOT_FOUND' || confirm === 'INVALID_STATE') {
          throw new UnifiedDomainError('USAGE_FORBIDDEN', `Quota confirm failed: ${confirm}`, 409);
        }
        const occurredAt = new Date().toISOString();
        const derived = deriveTrustedUsageEvent({
          action,
          businessRef,
          tenantId,
          occurredAt,
          sizeBytes: input.sizeBytes,
        });
        if (!derived.event) {
          throw new UnifiedDomainError(
            'USAGE_INVALID',
            `Trusted metering rejected: ${derived.code}`,
            422,
          );
        }
        const ins = await client.query(
          `INSERT INTO public.usage_event (id, tenant_id, event_id, metric, quantity, occurred_at)
           VALUES ($1,$2,$3,$4,$5,$6)
           ON CONFLICT (tenant_id, event_id) DO NOTHING
           RETURNING event_id`,
          [
            `M${Buffer.from(derived.event.eventId).toString('hex').slice(0, 25).padEnd(25, '0')}`,
            tenantId,
            derived.event.eventId,
            derived.event.metric,
            derived.event.quantity,
            derived.event.occurredAt,
          ],
        );
        return {
          result,
          reservation,
          eventId: derived.event.eventId,
          usageAppended: (ins.rowCount ?? 0) === 1,
          businessRef,
          action,
        };
      } catch (error) {
        // 4) Business FAILED -> release; no usage is written.
        const reservationRow = await this.dbQuota.findByKeyOn(
          client,
          tenantId,
          `${this.metricOf(action)}:${businessRef}`,
        );
        if (reservationRow && reservationRow.state === 'RESERVED') {
          await this.dbQuota.releaseOn(client, tenantId, reservationRow.id).catch(() => undefined);
        }
        throw error;
      }
    });
  }

  private metricOf(action: MeteredBusinessAction): string {
    return (
      {
        VIDEO_PUBLISH: 'video_publish',
        POST_PUBLISH: 'post_publish',
        FILE_STORED: 'file_storage_mb',
      } as const
    )[action];
  }
}
