import { Global, Module, OnApplicationShutdown, Inject } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';

export const DATABASE_POOL = 'DATABASE_POOL';

export interface DbConfig {
  connectionString: string;
}

/** Build a pg connection string from environment (NO real secrets in source). */
export function buildConnectionString(): string {
  const user = process.env.APP_DB_USER ?? 'gcos_app';
  const password = process.env.APP_DB_PASSWORD ?? 'gcos_app_dev_only';
  const host = process.env.POSTGRES_HOST ?? '127.0.0.1';
  const port = process.env.POSTGRES_PORT ?? '5432';
  const database = process.env.POSTGRES_DB ?? 'gcos_dev';
  return `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${database}`;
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
 */
export async function withTenant<T>(
  pool: Pool,
  params: { tenantId?: string; userId?: string },
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (params.tenantId) {
      await client.query('SELECT set_config($1, $2, true)', ['app.tenant_id', params.tenantId]);
    }
    if (params.userId) {
      await client.query('SELECT set_config($1, $2, true)', ['app.user_id', params.userId]);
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
