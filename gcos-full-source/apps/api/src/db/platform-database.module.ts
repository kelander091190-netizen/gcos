import { Global, Inject, Module, OnApplicationShutdown } from '@nestjs/common';
import { Pool } from 'pg';

/**
 * Token for the pool used by PLATFORM-scoped code paths (platform ops API,
 * outbox/SLA/scan workers, platform media monitoring, platform task centre).
 *
 * D-001 (closed by migration 0066): the platform role is `gcos_platform_app`.
 * Platform RLS branches key on `current_user = 'gcos_platform_app'`, NOT on a
 * GUC. Therefore:
 *  - platform-scoped access MUST use this pool (connection string from
 *    `PLATFORM_DATABASE_URL`, role `gcos_platform_app`);
 *  - merchant traffic keeps using the shared `DATABASE_POOL` (`gcos_app`);
 *  - there is NO fallback to the shared pool. A missing or blank
 *    `PLATFORM_DATABASE_URL` fails closed with `PLATFORM_DATABASE_URL_REQUIRED`;
 *  - a test double may only be injected by overriding this DI token directly
 *    (never through environment configuration).
 *
 * Security invariants:
 *  - the connection role stays an ordinary RLS-bound application role. This
 *    module NEVER accepts superuser / BYPASSRLS / `postgres`.
 *  - the GUCs `app.platform_ops_scope` / `app.platform_actor_id` are kept only
 *    as actor/audit metadata; they are no longer the authorization basis.
 */
export const PLATFORM_DATABASE_POOL = 'PLATFORM_DATABASE_POOL';
export const PLATFORM_DATABASE_URL_ENV_KEY = 'PLATFORM_DATABASE_URL';
/** The only role allowed to back the platform pool (0066). */
export const PLATFORM_DB_ROLE = 'gcos_platform_app';

export interface PlatformPoolResolution {
  readonly pool: Pool;
  readonly fallbackToSharedPool: false;
}

/**
 * Resolve the platform pool. Fail-closed: no shared-pool fallback exists.
 * `_sharedPool` is accepted only so callers/tests can assert it is never used.
 */
export function resolvePlatformPool(
  env: NodeJS.ProcessEnv,
  _sharedPool?: Pool | null,
  createPool: (connectionString: string) => Pool = (cs) =>
    new Pool({ connectionString: cs, max: 5, idleTimeoutMillis: 30_000 }),
): PlatformPoolResolution {
  const raw = env[PLATFORM_DATABASE_URL_ENV_KEY];
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    throw new Error('PLATFORM_DATABASE_URL_REQUIRED');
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
  // Never accept a privileged role through configuration.
  const role = decodeURIComponent(parsed.username || '');
  if (/^(postgres|superuser)$/i.test(role) || /superuser/i.test(role)) {
    throw new Error('PLATFORM_DATABASE_URL_PRIVILEGED_ROLE_FORBIDDEN');
  }
  if (/[?&]options=[^&]*(superuser|bypassrls)/i.test(url)) {
    throw new Error('PLATFORM_DATABASE_URL_PRIVILEGED_ROLE_FORBIDDEN');
  }
  // D-001: the platform pool must connect as the dedicated platform role.
  if (role !== PLATFORM_DB_ROLE) {
    throw new Error('PLATFORM_DATABASE_URL_ROLE_FORBIDDEN');
  }
  return { pool: createPool(url), fallbackToSharedPool: false };
}

/**
 * Run `fn` in a platform-scoped transaction. Both GUCs are transaction-local,
 * so COMMIT / ROLLBACK / an exception revert them and a pooled connection can
 * never carry a previous request's platform context.
 *
 * NOTE (0066): authorization comes from the connection role
 * (`gcos_platform_app`); these GUCs remain for actor attribution / audit.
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
      useFactory: () => {
        // Fail-closed at bootstrap when PLATFORM_DATABASE_URL is missing.
        // Tests must override this token with an explicit test double.
        return resolvePlatformPool(process.env).pool;
      },
    },
  ],
  exports: [PLATFORM_DATABASE_POOL],
})
export class PlatformDatabaseModule implements OnApplicationShutdown {
  constructor(@Inject(PLATFORM_DATABASE_POOL) private readonly pool: Pool) {}

  async onApplicationShutdown(): Promise<void> {
    // Always a dedicated pool now; test doubles may not implement end().
    const candidate = this.pool as unknown as { end?: () => Promise<void> };
    if (this.pool && typeof candidate.end === 'function') {
      await candidate.end();
    }
  }
}

/**
 * Always false since D-001: retained only so existing health payloads keep the
 * `pool.fallback_to_shared_pool` field with a truthful value.
 */
export function isPlatformPoolFallback(): boolean {
  return false;
}
