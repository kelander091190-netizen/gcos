import { Global, Inject, Module, OnApplicationShutdown } from '@nestjs/common';
import { Pool } from 'pg';
import { DATABASE_POOL } from './database.module';

/**
 * Token for the pool used by PLATFORM-scoped background workers
 * (Outbox worker, SLA worker, file scan worker).
 *
 * TODO(D-001): the final architecture (dedicated platform role / dedicated
 * database / dedicated pool) is NOT decided yet. Until D-001 is resolved this
 * module must NOT change behaviour: it either uses the pool described by
 * PLATFORM_DATABASE_URL or falls back to the shared application pool.
 *
 * Security invariants that must survive D-001:
 *  - the connection role stays `gcos_app` (NOSUPERUSER, NOBYPASSRLS). This
 *    module NEVER grants superuser or BYPASSRLS.
 *  - platform access is still expressed through the transaction-local double
 *    GUC (app.platform_ops_scope + app.platform_actor_id), never through a
 *    privileged connection.
 */
export const PLATFORM_DATABASE_POOL = 'PLATFORM_DATABASE_POOL';
export const PLATFORM_DATABASE_URL_ENV_KEY = 'PLATFORM_DATABASE_URL';

export interface PlatformPoolResolution {
  readonly pool: Pool;
  readonly fallbackToSharedPool: boolean;
}

/**
 * Resolve the platform pool without ever widening privileges.
 * An unset or blank PLATFORM_DATABASE_URL is an explicit fallback, reported in
 * health() as `fallback_to_shared_pool: true`.
 */
export function resolvePlatformPool(
  env: NodeJS.ProcessEnv,
  sharedPool: Pool,
  createPool: (connectionString: string) => Pool = (cs) =>
    new Pool({ connectionString: cs, max: 5, idleTimeoutMillis: 30_000 }),
): PlatformPoolResolution {
  const raw = env[PLATFORM_DATABASE_URL_ENV_KEY];
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return { pool: sharedPool, fallbackToSharedPool: true };
  }
  const url = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('PLATFORM_DATABASE_URL_INVALID');
  }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error('PLATFORM_DATABASE_URL_INVALID');
  }
  // Never accept a privileged role through configuration: the platform pool is
  // still an ordinary RLS-bound application role.
  const role = decodeURIComponent(parsed.username || '');
  if (/^(postgres|superuser)$/i.test(role)) {
    throw new Error('PLATFORM_DATABASE_URL_PRIVILEGED_ROLE_FORBIDDEN');
  }
  if (/[?&]options=[^&]*(superuser|bypassrls)/i.test(url)) {
    throw new Error('PLATFORM_DATABASE_URL_PRIVILEGED_ROLE_FORBIDDEN');
  }
  return { pool: createPool(url), fallbackToSharedPool: false };
}

/**
 * Run `fn` in a platform-scoped transaction: both GUCs are transaction-local,
 * so COMMIT / ROLLBACK / an exception all revert them and a pooled connection
 * can never carry a previous request's platform or tenant context.
 */
export async function withPlatformContext<T>(
  pool: Pool,
  actorId: string,
  fn: (client: import('pg').PoolClient) => Promise<T>,
): Promise<T> {
  if (typeof actorId !== 'string' || actorId.trim().length === 0) {
    throw new Error('PLATFORM_ACTOR_REQUIRED');
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.platform_ops_scope', '1', true)");
    await client.query('SELECT set_config($1, $2, true)', ['app.platform_actor_id', actorId.slice(0, 80)]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

@Global()
@Module({
  providers: [
    {
      provide: PLATFORM_DATABASE_POOL,
      inject: [DATABASE_POOL],
      useFactory: (sharedPool: Pool) => {
        const resolved = resolvePlatformPool(process.env, sharedPool);
        // Recorded for health(); the worker reads it through markPlatformPoolFallback.
        markPlatformPoolFallback(resolved.fallbackToSharedPool);
        return resolved.pool;
      },
    },
  ],
  exports: [PLATFORM_DATABASE_POOL],
})
export class PlatformDatabaseModule implements OnApplicationShutdown {
  constructor(@Inject(PLATFORM_DATABASE_POOL) private readonly pool: Pool) {}

  async onApplicationShutdown(): Promise<void> {
    // Only end a pool this module created; the shared pool is owned by DatabaseModule.
    if (!platformPoolFallback) await this.pool.end();
  }
}

let platformPoolFallback = true;
export function isPlatformPoolFallback(): boolean {
  return platformPoolFallback;
}
export function markPlatformPoolFallback(value: boolean): void {
  platformPoolFallback = value;
}
