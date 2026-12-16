import { Inject, Injectable } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { MediaDomainError, mediaError } from './media.errors';

/**
 * Media data-access primitives.
 *
 * Every query runs on a `pg` PoolClient obtained from the shared DATABASE_POOL
 * and wrapped in a transaction whose RLS context is bound with SET LOCAL:
 *
 *   readTenant()  -> withTenant(pool, {tenantId, userId}) only.
 *                    RLS policy `tenant_id = public.gcos_tenant_id()` scopes all
 *                    reads; an id belonging to another tenant is simply invisible
 *                    (rowCount 0 -> 404 MEDIA_NOT_FOUND).
 *   writeTenant() -> withTenant(...) + resolveMerchantId() so every INSERT can
 *                    persist tenant_id + the AUTHORITATIVE merchant_id.
 *   withPlatformContext() -> transaction-local platform dual GUCs
 *                    (app.platform_ops_scope='1' + app.platform_actor_id) used
 *                    ONLY by the cross-tenant distribution worker.
 *
 * Merchant binding evidence
 * -------------------------
 * SessionGuard (auth/session.guard.ts) resolves {userId, tenantId, role} from
 * app_session + membership; it does NOT carry a merchant id. The only
 * authoritative tenant -> merchant binding in the schema is
 * public.merchant_entity_binding (infrastructure/db/0043, UNIQUE(tenant_id),
 * entity_id -> public.identity_entity, written by IdentityService.submitKyb
 * through PostgresMerchantEntityBinding when identity persistence mode is
 * postgres). `merchant_profile` is keyed by tenant_id itself and therefore is
 * NOT a separate merchant identity. Media NEVER copies tenant_id into
 * merchant_id: resolveMerchantId() reads the ACTIVE binding entity_id and fails
 * closed with MEDIA_MERCHANT_BINDING_REQUIRED (409) when no binding exists.
 */

export interface MediaActor {
  readonly tenantId: string;
  readonly userId: string;
  readonly role?: string;
  readonly sessionId?: string;
}

export interface MediaWriteContext {
  readonly tenantId: string;
  readonly userId: string;
  readonly merchantId: string;
}

/**
 * Resolve the tenant's authoritative merchant id from merchant_entity_binding.
 * Must be called inside a tenant-scoped transaction (the table has FORCE RLS).
 */
export async function resolveMerchantId(client: PoolClient, tenantId: string): Promise<string> {
  const result = await client.query<{ entity_id: string }>(
    `SELECT entity_id
       FROM public.merchant_entity_binding
      WHERE tenant_id = $1 AND status = 'ACTIVE'
      LIMIT 1`,
    [tenantId],
  );
  const row = result.rows[0];
  if (!row || typeof row.entity_id !== 'string' || row.entity_id.length === 0) {
    throw mediaError.merchantBindingRequired();
  }
  return row.entity_id;
}

/**
 * Transaction with the platform dual-GUC context (cross-tenant worker only).
 * Both GUCs are transaction-local (set_config(..., true)) so a pooled connection
 * can never leak platform scope after COMMIT/ROLLBACK.
 */
export async function withPlatformContext<T>(
  pool: Pool,
  actorId: string,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  if (typeof actorId !== 'string' || actorId.length === 0) {
    throw new Error('MEDIA_PLATFORM_ACTOR_REQUIRED');
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.platform_ops_scope', '1', true)`);
    await client.query(`SELECT set_config('app.platform_actor_id', $1, true)`, [actorId.slice(0, 120)]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // connection already broken: the lease-expiry claim path recovers the row
    }
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Convert pg / constraint failures into domain errors without leaking DB text.
 * Returns the MediaDomainError to throw, or null when the error is NOT a known
 * constraint/domain failure (caller rethrows the original -> opaque 500).
 */
export function translateDbError(
  error: unknown,
  options?: { uniqueMessage?: string },
): MediaDomainError | null {
  if (error instanceof MediaDomainError) return error;
  const code = (error as { code?: unknown } | null)?.code;
  if (code === '23505') {
    return mediaError.conflict(options?.uniqueMessage ?? 'Resource conflicts with an existing record');
  }
  if (code === '23503') {
    return mediaError.invalidInput('Referenced resource does not exist');
  }
  if (code === '23514' || code === '23502' || code === '22P02' || code === '22001' || code === '22003') {
    return mediaError.invalidInput('Input violates a data constraint');
  }
  return null;
}

export function paginationMeta(
  page: number,
  pageSize: number,
  total: number,
): { page: number; page_size: number; total: number; has_more: boolean } {
  return { page, page_size: pageSize, total, has_more: page * pageSize < total };
}

@Injectable()
export class MediaRepository {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  /** Direct pool access — ONLY for the distribution worker's claim query. */
  get db(): Pool {
    return this.pool;
  }

  /** Tenant-scoped read transaction (RLS via SET LOCAL app.tenant_id/user_id). */
  readTenant<T>(actor: MediaActor, fn: (client: PoolClient) => Promise<T>): Promise<T> {
    return withTenant(this.pool, { tenantId: actor.tenantId, userId: actor.userId }, fn);
  }

  /**
   * Tenant-scoped transaction without an end-user actor (system rollup refresh).
   * Only app.tenant_id is bound; used by the worker's best-effort analytics refresh.
   */
  runInTenant<T>(tenantId: string, fn: (client: PoolClient) => Promise<T>): Promise<T> {
    return withTenant(this.pool, { tenantId }, fn);
  }

  /** Tenant-scoped write transaction that also resolves the authoritative merchant id. */
  writeTenant<T>(
    actor: MediaActor,
    fn: (client: PoolClient, ctx: MediaWriteContext) => Promise<T>,
  ): Promise<T> {
    return withTenant(
      this.pool,
      { tenantId: actor.tenantId, userId: actor.userId },
      async (client) => {
        const merchantId = await resolveMerchantId(client, actor.tenantId);
        return fn(client, { tenantId: actor.tenantId, userId: actor.userId, merchantId });
      },
    );
  }
}
