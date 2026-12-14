import { Inject, Injectable } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import { newUlid } from '@gcos/shared';
import { DATABASE_POOL, withTenant } from '../../db/database.module';
import type { EntitlementRevocationPort } from '../refund.ports';

/**
 * R2 PostgreSQL entitlement revocation adapter.
 *
 * A full successful refund persists exactly one entitlement_revoke_task per
 * refund (UNIQUE refund_id). Claim is generation-CAS protected; finishing the
 * task marks it DONE and revokes the entitlement in the SAME Migration 0025
 * DEFINER transaction. No claim is made against an unrelated refund's task.
 */
@Injectable()
export class PostgresEntitlementRevocationAdapter implements EntitlementRevocationPort {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  private async inTenant<T>(tenantId: string, fn: (client: PoolClient) => Promise<T>): Promise<T> {
    return withTenant(this.pool, { tenantId }, fn);
  }

  private async task(
    client: PoolClient,
    tenantId: string,
    refundId: string,
  ): Promise<Record<string, unknown> | null> {
    const result = await client.query<{ payload: Record<string, unknown> | null }>(
      `SELECT public.gcos_refund_get_revoke_task($1, $2) AS payload`,
      [tenantId, refundId],
    );
    return result.rows[0]?.payload ?? null;
  }

  async revokeAllForFullRefund(input: {
    readonly tenantId: string;
    readonly orderId: string;
    readonly refundId: string;
    readonly evidenceDigest: string;
  }): Promise<{
    readonly revoked: boolean;
    readonly alreadyRevoked: boolean;
    readonly entitlementId: string | null;
  }> {
    return this.inTenant(input.tenantId, async (client) => {
      const refundResult = await client.query<{ payload: Record<string, unknown> | null }>(
        `SELECT public.gcos_refund_get($1, $2) AS payload`,
        [input.tenantId, input.refundId],
      );
      const refund = refundResult.rows[0]?.payload;
      const entitlementId =
        typeof refund?.entitlement_id === 'string' ? refund.entitlement_id.trim() : null;

      await client.query(`SELECT public.gcos_refund_ensure_revoke_task($1::jsonb)`, [
        JSON.stringify({
          tenantId: input.tenantId,
          refundId: input.refundId,
          taskId: newUlid(),
          orderId: input.orderId,
          entitlementId,
          evidenceSha256: input.evidenceDigest,
        }),
      ]);

      let current = await this.task(client, input.tenantId, input.refundId);
      if (!current) return { revoked: false, alreadyRevoked: false, entitlementId };
      if (current.state === 'DONE') {
        return { revoked: false, alreadyRevoked: true, entitlementId };
      }
      if (current.state === 'DEAD_LETTER') {
        return { revoked: false, alreadyRevoked: false, entitlementId };
      }
      if (current.state === 'PENDING') {
        await client.query(`SELECT public.gcos_refund_claim_revoke_task($1, $2)`, [
          input.tenantId,
          `refund-worker:${input.refundId}`,
        ]);
        current = await this.task(client, input.tenantId, input.refundId);
        if (!current || current.state !== 'IN_PROGRESS') {
          return { revoked: false, alreadyRevoked: false, entitlementId };
        }
      }
      const taskId = String(current.taskId);
      const generation = Number(current.generation);
      if (!Number.isSafeInteger(generation) || generation < 1) {
        throw new Error('REFUND_REVOKE_GENERATION_INVALID');
      }
      await client.query(`SELECT public.gcos_refund_finish_revoke_task($1::jsonb)`, [
        JSON.stringify({
          tenantId: input.tenantId,
          taskId,
          generation,
          state: 'DONE',
          lastErrorCode: null,
        }),
      ]);
      return { revoked: true, alreadyRevoked: false, entitlementId };
    });
  }
}
