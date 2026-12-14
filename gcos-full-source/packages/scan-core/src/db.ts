import { Pool, PoolClient } from 'pg';

export const DB_POOL = Symbol('DB_POOL');

/** Build the SAME gcos_app connection string the API uses (RLS-scoped, NO BYPASSRLS). */
export function buildAppConnectionString(): string {
  const user = process.env.APP_DB_USER ?? 'gcos_app';
  const password = process.env.APP_DB_PASSWORD ?? 'gcos_app_dev_only';
  const host = process.env.POSTGRES_HOST ?? '127.0.0.1';
  const port = process.env.POSTGRES_PORT ?? '5432';
  const database = process.env.POSTGRES_DB ?? 'gcos_dev';
  return `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${database}`;
}

export function createDbPool(): Pool {
  return new Pool({
    connectionString: buildAppConnectionString(),
    max: 4,
    idleTimeoutMillis: 30_000,
  });
}

/**
 * Run fn in a transaction with tenant context bound via SET LOCAL (same as API).
 * RLS on file_object/scan_result is therefore enforced for worker writes too —
 * the worker does NOT use BYPASSRLS or a superuser role.
 */
export async function withTenant<T>(
  pool: Pool,
  tenantId: string,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT set_config($1, $2, true)', ['app.tenant_id', tenantId]);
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
