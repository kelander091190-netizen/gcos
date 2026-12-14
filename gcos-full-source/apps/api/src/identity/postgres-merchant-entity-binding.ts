import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import type { MerchantEntityBinding, MerchantEntityBindingPort } from './merchant-entity-binding';

type Row = Record<string, unknown>;

function text(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`MERCHANT_ENTITY_BINDING_FIELD_INVALID:${field}`);
  }
  return value;
}

function map(value: Row): MerchantEntityBinding {
  return {
    id: text(value.id, 'id'),
    tenantId: text(value.tenant_id, 'tenant_id'),
    entityId: text(value.entity_id, 'entity_id'),
    status: text(value.status, 'status') as MerchantEntityBinding['status'],
    source: 'INTERNAL_SIMULATION',
    createdAt: text(value.created_at, 'created_at'),
    updatedAt: text(value.updated_at, 'updated_at'),
  };
}

/** Phase 20 PG adapter for 0043 merchant_entity_binding. Not enabled by default. */
@Injectable()
export class PostgresMerchantEntityBinding implements MerchantEntityBindingPort {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async getBinding(tenantId: string): Promise<MerchantEntityBinding | null> {
    return withTenant(this.pool, { tenantId }, async (client) => {
      const result = await client.query<Row>(
        `SELECT * FROM public.merchant_entity_binding WHERE tenant_id = $1`,
        [tenantId],
      );
      return result.rows[0] ? map(result.rows[0]) : null;
    });
  }

  async upsertBinding(binding: MerchantEntityBinding): Promise<MerchantEntityBinding> {
    return withTenant(this.pool, { tenantId: binding.tenantId }, async (client) => {
      const result = await client.query<Row>(
        `INSERT INTO public.merchant_entity_binding
           (id, tenant_id, entity_id, status, source, created_at, updated_at)
         VALUES ($1, $2, $3, $4, 'INTERNAL_SIMULATION', $5, $6)
         ON CONFLICT (tenant_id) DO UPDATE
           SET entity_id = EXCLUDED.entity_id, status = EXCLUDED.status,
               updated_at = EXCLUDED.updated_at
         RETURNING *`,
        [
          binding.id,
          binding.tenantId,
          binding.entityId,
          binding.status,
          binding.createdAt,
          binding.updatedAt,
        ],
      );
      return map(result.rows[0]);
    });
  }

  async deleteBinding(tenantId: string): Promise<boolean> {
    return withTenant(this.pool, { tenantId }, async (client) => {
      const result = await client.query(
        `DELETE FROM public.merchant_entity_binding WHERE tenant_id = $1`,
        [tenantId],
      );
      return (result.rowCount ?? 0) > 0;
    });
  }
}
