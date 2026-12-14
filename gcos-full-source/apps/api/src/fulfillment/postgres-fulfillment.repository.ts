import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { FulfillmentDomainError } from './fulfillment.errors';
import type { FulfillmentRepositoryPort } from './fulfillment.repository';
import type {
  ServiceOrder,
  ServiceOrderEvent,
  ServiceProfile,
  ServiceOrderState,
  ServiceOrderEventType,
} from './fulfillment.types';

type Row = Record<string, unknown>;

function text(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`FULFILLMENT_PG_FIELD_INVALID:${field}`);
  }
  return value;
}

function nullableText(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function mapProfile(value: Row): ServiceProfile {
  return {
    id: text(value.id, 'id'),
    tenantId: text(value.tenant_id, 'tenant_id'),
    name: text(value.name, 'name'),
    description: nullableText(value.description),
    internalOnly: true,
    createdAt: text(value.created_at, 'created_at'),
    updatedAt: text(value.updated_at, 'updated_at'),
  };
}

function mapOrder(value: Row): ServiceOrder {
  return {
    id: text(value.id, 'id'),
    tenantId: text(value.tenant_id, 'tenant_id'),
    orderNo: text(value.order_no, 'order_no'),
    serviceProfileId: text(value.service_profile_id, 'service_profile_id'),
    title: text(value.title, 'title'),
    state: text(value.state, 'state') as ServiceOrderState,
    createdAt: text(value.created_at, 'created_at'),
    updatedAt: text(value.updated_at, 'updated_at'),
  };
}

function mapEvent(value: Row): ServiceOrderEvent {
  return {
    id: text(value.id, 'id'),
    tenantId: text(value.tenant_id, 'tenant_id'),
    orderNo: text(value.order_no, 'order_no'),
    type: text(value.type, 'type') as ServiceOrderEventType,
    fromState: text(value.from_state, 'from_state') as ServiceOrderState,
    toState: text(value.to_state, 'to_state') as ServiceOrderState,
    actorRef: text(value.actor_ref, 'actor_ref'),
    note: nullableText(value.note),
    createdAt: text(value.created_at, 'created_at'),
  };
}

/**
 * Phase 20 PostgreSQL-backed fulfillment repository. It depends on unexecuted
 * Migration 0043; the default module wiring keeps the in-memory repository as
 * authority until a separate cutover is authorized.
 */
@Injectable()
export class PostgresFulfillmentRepository implements FulfillmentRepositoryPort {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async upsertProfile(profile: ServiceProfile): Promise<ServiceProfile> {
    return withTenant(this.pool, { tenantId: profile.tenantId }, async (client) => {
      const result = await client.query<Row>(
        `INSERT INTO public.service_profile
           (id, tenant_id, name, description, internal_only, created_at, updated_at)
         VALUES ($1, $2, $3, $4, TRUE, $5, $6)
         ON CONFLICT (tenant_id, id) DO UPDATE
           SET name = EXCLUDED.name, description = EXCLUDED.description,
               updated_at = EXCLUDED.updated_at
         RETURNING *`,
        [
          profile.id,
          profile.tenantId,
          profile.name,
          profile.description,
          profile.createdAt,
          profile.updatedAt,
        ],
      );
      return mapProfile(result.rows[0]);
    });
  }

  async getProfile(tenantId: string, profileId: string): Promise<ServiceProfile | null> {
    return withTenant(this.pool, { tenantId }, async (client) => {
      const result = await client.query<Row>(
        `SELECT * FROM public.service_profile WHERE tenant_id = $1 AND id = $2`,
        [tenantId, profileId],
      );
      return result.rows[0] ? mapProfile(result.rows[0]) : null;
    });
  }

  async listProfiles(tenantId: string): Promise<ServiceProfile[]> {
    return withTenant(this.pool, { tenantId }, async (client) => {
      const result = await client.query<Row>(
        `SELECT * FROM public.service_profile WHERE tenant_id = $1 ORDER BY updated_at DESC`,
        [tenantId],
      );
      return result.rows.map(mapProfile);
    });
  }

  async upsertOrder(order: ServiceOrder): Promise<ServiceOrder> {
    return withTenant(this.pool, { tenantId: order.tenantId }, async (client) => {
      const result = await client.query<Row>(
        `INSERT INTO public.service_order
           (id, tenant_id, order_no, service_profile_id, title, state, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (tenant_id, order_no) DO UPDATE
           SET state = EXCLUDED.state, title = EXCLUDED.title,
               updated_at = EXCLUDED.updated_at
         RETURNING *`,
        [
          order.id,
          order.tenantId,
          order.orderNo,
          order.serviceProfileId,
          order.title,
          order.state,
          order.createdAt,
          order.updatedAt,
        ],
      );
      return mapOrder(result.rows[0]);
    });
  }

  async getOrderByNo(tenantId: string, orderNo: string): Promise<ServiceOrder | null> {
    return withTenant(this.pool, { tenantId }, async (client) => {
      const result = await client.query<Row>(
        `SELECT * FROM public.service_order WHERE tenant_id = $1 AND order_no = $2`,
        [tenantId, orderNo],
      );
      return result.rows[0] ? mapOrder(result.rows[0]) : null;
    });
  }

  async listOrders(tenantId: string): Promise<ServiceOrder[]> {
    return withTenant(this.pool, { tenantId }, async (client) => {
      const result = await client.query<Row>(
        `SELECT * FROM public.service_order WHERE tenant_id = $1 ORDER BY updated_at DESC`,
        [tenantId],
      );
      return result.rows.map(mapOrder);
    });
  }

  async appendEvent(event: ServiceOrderEvent): Promise<ServiceOrderEvent> {
    return withTenant(this.pool, { tenantId: event.tenantId }, async (client) => {
      const result = await client.query<Row>(
        `INSERT INTO public.service_order_event
           (id, tenant_id, order_no, type, from_state, to_state, actor_ref, note, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (tenant_id, id) DO NOTHING
         RETURNING *`,
        [
          event.id,
          event.tenantId,
          event.orderNo,
          event.type,
          event.fromState,
          event.toState,
          event.actorRef,
          event.note,
          event.createdAt,
        ],
      );
      if (!result.rows[0]) {
        throw new FulfillmentDomainError(
          'ORDER_STATE_CONFLICT',
          'Fulfillment event id conflict',
          409,
        );
      }
      return mapEvent(result.rows[0]);
    });
  }

  async listEvents(tenantId: string, orderNo: string): Promise<ServiceOrderEvent[]> {
    return withTenant(this.pool, { tenantId }, async (client) => {
      const result = await client.query<Row>(
        `SELECT * FROM public.service_order_event
          WHERE tenant_id = $1 AND order_no = $2 ORDER BY created_at ASC`,
        [tenantId, orderNo],
      );
      return result.rows.map(mapEvent);
    });
  }
}
