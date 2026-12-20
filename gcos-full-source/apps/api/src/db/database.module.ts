import { Global, Module, OnApplicationShutdown, Inject } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { isUlid } from '@gcos/shared';
import { loadRuntimeDatabaseConfig } from './database.config';
import {
  TENANT_ASSERTION_GUC,
  issueTenantAssertion,
  tryTenantAssertionSecret,
} from './tenant-assertion';

export const DATABASE_POOL = 'DATABASE_POOL';

export interface DbConfig {
  connectionString: string;
}

/**
 * Build a pg connection string through the single fail-closed configuration
 * entry point. No password, host, port or database defaults exist in source.
 */
export function buildConnectionString(env: NodeJS.ProcessEnv = process.env): string {
  return loadRuntimeDatabaseConfig(env).connectionString;
}

/**
 * Single pg Pool shared by the API (only business API allowed to touch DB).
 * Row-level security context is applied per transaction via SET LOCAL.
 */
@Global()
@Module({
  providers: [
    {
      provide: DATABASE_POOL,
      useFactory: () =>
        new Pool({
          connectionString: buildConnectionString(),
          max: 10,
          idleTimeoutMillis: 30_000,
        }),
    },
  ],
  exports: [DATABASE_POOL],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}

/**
 * Run `fn` in a transaction with tenant + user context bound via SET LOCAL.
 * SET LOCAL is transaction-scoped and auto-reverts on COMMIT/ROLLBACK, so no
 * DISCARD ALL is required and pool reuse cannot leak tenant context.
 *
 * The values still originate from a trusted server-side caller. This function
 * validates their shape before issuing any GUC write; authenticated merchant
 * paths must use withAuthenticatedTenant() with a server-resolved principal.
 */
export async function withTenant<T>(
  pool: Pool,
  params: { tenantId?: string; userId?: string },
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  if (params.tenantId !== undefined && !isUlid(params.tenantId)) {
    throw new Error('DB_TENANT_CONTEXT_INVALID');
  }
  if (params.userId !== undefined && !isUlid(params.userId)) {
    throw new Error('DB_USER_CONTEXT_INVALID');
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (params.tenantId) {
      await client.query('SELECT set_config($1, $2, true)', ['app.tenant_id', params.tenantId]);
    }
    if (params.userId) {
      await client.query('SELECT set_config($1, $2, true)', ['app.user_id', params.userId]);
    }
    // R1.3.2: when the server-side signing secret is configured, issue a
    // short-lived signed assertion for the server-resolved principal and place
    // it in the transport GUC. Migration 0075's quota functions require this
    // for gcos_app callers. The GUC is only a transport: the merchant cannot
    // forge a valid HMAC whose key it cannot read. If no secret is configured,
    // the GUC stays unset and 0075-protected functions fail closed.
    if (params.tenantId) {
      const key = tryTenantAssertionSecret();
      if (key) {
        const assertion = issueTenantAssertion(
          { tenantId: params.tenantId, userId: params.userId },
          key,
        );
        await client.query('SELECT set_config($1, $2, true)', [TENANT_ASSERTION_GUC, assertion]);
      }
    }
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

/**
 * Authenticated merchant path helper. The principal MUST be resolved by the
 * server from app_session + membership (SessionGuard), never from request
 * headers/query/body. This helper rejects absent or malformed principals so a
 * caller cannot silently fall back to an arbitrary tenant id.
 */
export async function withAuthenticatedTenant<T>(
  pool: Pool,
  principal: { readonly tenantId: string; readonly userId?: string } | null | undefined,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  if (!principal || !isUlid(principal.tenantId)) {
    throw new Error('AUTH_TENANT_CONTEXT_REQUIRED');
  }
  if (principal.userId !== undefined && !isUlid(principal.userId)) {
    throw new Error('AUTH_USER_CONTEXT_INVALID');
  }
  return withTenant(pool, { tenantId: principal.tenantId, userId: principal.userId }, fn);
}
