/** Phase33 C — PostgreSQL append-only fee-snapshot adapter (OBSERVATION_ONLY). */
import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { DATABASE_POOL } from '../db/database.module';
import type { FeeBasis, FeeSnapshot } from './fee-policy.types';
import type {
  FeeSnapshotQuery,
  FeeSnapshotRepositoryPort,
  FeeSnapshotSaveInput,
} from './fee-snapshot.port';

interface FeeSnapshotRow {
  snapshot_key: string;
  tenant_id: string | null;
  order_id: string | null;
  policy_id: string;
  rule_version: string;
  rule_type: string;
  region: string;
  business_type: string;
  plan_id: string;
  approval_ref: string;
  original_amount_minor: string;
  platform_fee_minor: string;
  currency: string;
  basis: FeeBasis;
  fact_label: string;
  calculated_at: Date | string;
}

const COLUMNS = `snapshot_key, tenant_id, owner_scope, order_id, policy_id, rule_version,
  rule_type, region, business_type, plan_id, approval_ref, original_amount_minor,
  platform_fee_minor, currency, basis, fact_label, calculated_at`;
const READ_COLUMNS = `snapshot_key, tenant_id, order_id, policy_id, rule_version, rule_type,
  region, business_type, plan_id, approval_ref, original_amount_minor,
  platform_fee_minor, currency, basis, fact_label, calculated_at`;

function toView(row: FeeSnapshotRow): FeeSnapshot {
  return Object.freeze({
    mode: 'INTERNAL_SIMULATION' as const,
    factLabel: 'INTERNAL_SIMULATION_OBSERVATION_ONLY' as const,
    policyId: String(row.policy_id),
    ruleVersion: String(row.rule_version),
    originalAmountMinor: String(row.original_amount_minor),
    platformFeeMinor: String(row.platform_fee_minor),
    currency: String(row.currency),
    region: String(row.region),
    businessType: String(row.business_type),
    planId: String(row.plan_id),
    approvalRef: String(row.approval_ref),
    basis: Object.freeze({ ...row.basis }),
    calculatedAt: new Date(row.calculated_at).toISOString(),
    snapshotKey: String(row.snapshot_key),
  });
}

/**
 * Persists fee snapshots into the 0052 table. Tenant GUCs are set by the
 * existing `withTenant` session wrapper; this adapter never accepts a
 * client-supplied tenant and never mutates a stored row (no UPDATE/DELETE).
 * Fail-closed: a DB error is thrown, never reported as "no snapshots".
 */
@Injectable()
export class PostgresFeeSnapshotAdapter implements FeeSnapshotRepositoryPort {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async save(
    input: FeeSnapshotSaveInput,
  ): Promise<{ readonly snapshot: FeeSnapshot; readonly duplicate: boolean }> {
    const s = input.snapshot;
    const result = await this.pool.query<{ snapshot_key: string }>(
      `INSERT INTO public.fee_snapshot (${COLUMNS})
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
       ON CONFLICT (snapshot_key) DO NOTHING
       RETURNING snapshot_key`,
      [
        s.snapshotKey,
        input.tenantId,
        input.tenantId === null ? 'PLATFORM' : 'TENANT',
        null,
        s.policyId,
        s.ruleVersion,
        s.basis.ruleType,
        s.region,
        s.businessType,
        s.planId,
        s.approvalRef,
        s.originalAmountMinor,
        s.platformFeeMinor,
        s.currency,
        JSON.stringify(s.basis),
        s.factLabel,
        s.calculatedAt,
      ],
    );
    return { snapshot: Object.freeze({ ...s }), duplicate: (result.rowCount ?? 0) === 0 };
  }

  async getBySnapshotKey(
    snapshotKey: string,
    tenantId: string | null,
  ): Promise<FeeSnapshot | null> {
    const result = await this.pool.query<FeeSnapshotRow>(
      `SELECT ${READ_COLUMNS} FROM public.fee_snapshot
        WHERE snapshot_key = $1 AND tenant_id IS NOT DISTINCT FROM $2`,
      [snapshotKey, tenantId],
    );
    const row = result.rows?.[0];
    return row ? toView(row) : null;
  }

  async list(query: FeeSnapshotQuery): Promise<readonly FeeSnapshot[]> {
    const limit = Math.min(100, Math.max(1, Math.trunc(query.limit)));
    const result = await this.pool.query<FeeSnapshotRow>(
      `SELECT ${READ_COLUMNS} FROM public.fee_snapshot
        WHERE tenant_id IS NOT DISTINCT FROM $1
          AND ($2::text IS NULL OR order_id = $2)
          AND ($3::text IS NULL OR currency = $3)
        ORDER BY calculated_at DESC, snapshot_key ASC
        LIMIT $4`,
      [query.tenantId, query.orderId, query.currency, limit],
    );
    return (result.rows ?? []).map(toView);
  }
}
