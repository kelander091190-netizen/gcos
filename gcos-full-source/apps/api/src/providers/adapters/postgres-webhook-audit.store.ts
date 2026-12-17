import { Inject, Injectable, Optional } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { newUlid } from '@gcos/shared';
import { DATABASE_POOL, withTenant } from '../../db/database.module';
import { PLATFORM_DATABASE_POOL } from '../../db/platform-database.module';
import type { ProviderWebhookAuditStore } from '../provider-binding.store';
import type { ProviderId, ProviderWebhookAuditRecord } from '../provider.types';

/**
 * Phase36 PG adapter for Migration 0054 provider_webhook_audit (append-only).
 * NOT enabled by default: cutover requires explicit WEBHOOK_AUDIT_PERSISTENCE_MODE.
 *
 * Authority semantics:
 *  - Every intake attempt produces one audit row. Tenant-resolved records are
 *    written in a tenant-bound transaction (gcos_tenant_id tenant branch).
 *    Rejected / tenant-unresolved records have tenant_id NULL and are written
 *    under the fail-closed PLATFORM dual-GUC branch with a SERVER-SIDE actor
 *    id (never derived from the unverified payload).
 *  - APPEND-ONLY MULTI-ROW: EVERY intake attempt is recorded. A replay of the
 *    same raw event legitimately yields two rows (first RECORDED_PENDING_REVIEW,
 *    then DUPLICATE_SUPPRESSED). Each row has its own ULID PK; there is NO
 *    UNIQUE(provider_id,provider_event_id) and NO ON CONFLICT — event-level
 *    dedupe belongs to the 0036 business event table, not to the audit log.
 *  - Append-only: no UPDATE/DELETE path exists in this adapter; 0054's guard
 *    trigger and grants block them at the DB layer.
 *  - authoritative is always FALSE; only a payload SHA-256 is persisted, never
 *    raw Provider payload / secrets / PII.
 */
const PLATFORM_AUDIT_ACTOR = 'PROVIDER_WEBHOOK_INGEST';

type Row = Record<string, unknown>;

const INSERT_SQL = `
  INSERT INTO public.provider_webhook_audit
    (id, provider_id, provider_event_id, event_type, tenant_id,
     signature_verified, duplicate, processing_status,
     associated_payment_reference, payload_sha256, authoritative,
     observed_at, created_at)
  VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,FALSE,$11,now())
`;

const SELECT_SQL = `
  SELECT id, provider_id, provider_event_id, event_type, tenant_id,
         signature_verified, duplicate, processing_status,
         associated_payment_reference, payload_sha256, authoritative,
         observed_at, created_at
    FROM public.provider_webhook_audit
   WHERE provider_id = $1 AND provider_event_id = $2
   ORDER BY observed_at ASC
`;

@Injectable()
export class PostgresWebhookAuditStore implements ProviderWebhookAuditStore {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    // D-001: the platform branch (null-tenant audit rows) MUST run on the
    // dedicated platform pool (gcos_platform_app). No fallback to the shared
    // merchant pool: absent platform pool fails closed at first use.
    @Optional() @Inject(PLATFORM_DATABASE_POOL) private readonly platformPool?: Pool,
  ) {}

  /** Fail-closed PLATFORM transaction for null-tenant audit rows (platform pool). */
  private async withPlatformAudit<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    if (!this.platformPool) throw new Error('PLATFORM_DATABASE_POOL_REQUIRED');
    const client = await this.platformPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.platform_ops_scope', '1', true)`);
      await client.query(`SELECT set_config('app.platform_actor_id', $1, true)`, [
        PLATFORM_AUDIT_ACTOR,
      ]);
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  private params(record: ProviderWebhookAuditRecord): unknown[] {
    return [
      newUlid(),
      record.providerId,
      record.providerEventId,
      record.eventType,
      record.tenantId,
      record.signatureVerified,
      record.duplicate,
      record.processingStatus,
      record.associatedPaymentReference,
      record.payloadSha256,
      record.observedAt,
    ];
  }

  async append(record: ProviderWebhookAuditRecord): Promise<void> {
    const p = this.params(record);
    if (record.tenantId !== null) {
      await withTenant(this.pool, { tenantId: record.tenantId }, async (client) => {
        await client.query(INSERT_SQL, p);
      });
      return;
    }
    await this.withPlatformAudit(async (client) => {
      await client.query(INSERT_SQL, p);
    });
  }

  async listByProviderEvent(
    providerId: ProviderId,
    providerEventId: string,
  ): Promise<readonly ProviderWebhookAuditRecord[]> {
    // Server-side audit lookup across tenants: PLATFORM dual-GUC branch.
    return this.withPlatformAudit(async (client) => {
      const r = await client.query(SELECT_SQL, [providerId, providerEventId]);
      return r.rows.map((row) => this.toRecord(row as Row));
    });
  }

  private toRecord(row: Row): ProviderWebhookAuditRecord {
    const ts = (v: unknown): string =>
      v ? new Date(String(v)).toISOString() : new Date(0).toISOString();
    return {
      providerId: String(row.provider_id),
      providerEventId: String(row.provider_event_id),
      eventType: String(row.event_type),
      tenantId: row.tenant_id === null || row.tenant_id === undefined ? null : String(row.tenant_id),
      signatureVerified: Boolean(row.signature_verified),
      duplicate: Boolean(row.duplicate),
      processingStatus: String(row.processing_status) as ProviderWebhookAuditRecord['processingStatus'],
      associatedPaymentReference:
        row.associated_payment_reference === null || row.associated_payment_reference === undefined
          ? null
          : String(row.associated_payment_reference),
      payloadSha256: String(row.payload_sha256),
      authoritative: false,
      observedAt: ts(row.observed_at),
    };
  }
}
