/**
 * NEW_GAP-001 - application-side tenant GUC protection.
 *
 * Preferred merchant path once migration 0067 is applied. Unlike withTenant()
 * in database.module.ts, this helper never issues a raw set_config for the
 * tenant id: it calls a SECURITY DEFINER function that validates the tenant and
 * membership and writes a companion seal, then verifies the seal before any
 * business query runs. A forged app.tenant_id (raw set_config from injected
 * SQL) fails the verifier and the transaction is aborted.
 *
 * Fail-closed: if 0067 is not applied, the function call errors and no query
 * runs. Do NOT use this helper against a database that has not applied 0067.
 *
 * Wiring note (shared module is frozen, not edited here): import these helpers
 * from the merchant repository/services that currently call withTenant(), or
 * have the DB module re-export them. The 0067 SQL is the authoritative boundary;
 * this helper only removes the application-side raw-set_config path.
 */

import type { Pool, PoolClient } from 'pg';
import { isUlid } from '@gcos/shared';
import {
  TENANT_ASSERTION_GUC,
  issueTenantAssertion,
  tryTenantAssertionSecret,
} from './tenant-assertion';

export const TENANT_CONTEXT_SET_SQL = 'SELECT public.gcos_internal_set_tenant_context($1, $2)';
export const TENANT_CONTEXT_VERIFY_SQL = 'SELECT public.gcos_internal_tenant_context_valid() AS valid';

export interface TenantPrincipal {
  readonly tenantId: string;
  readonly userId?: string;
}

function assertPrincipals(params: TenantPrincipal): void {
  if (!isUlid(params.tenantId)) throw new Error('DB_TENANT_CONTEXT_INVALID');
  if (params.userId !== undefined && !isUlid(params.userId)) throw new Error('DB_USER_CONTEXT_INVALID');
}

/** Run fn in a transaction whose tenant context was set and sealed by 0067. */
export async function withVerifiedTenant<T>(
  pool: Pool,
  params: TenantPrincipal,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  assertPrincipals(params);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(TENANT_CONTEXT_SET_SQL, [params.tenantId, params.userId ?? null]);
    const check = await client.query(TENANT_CONTEXT_VERIFY_SQL);
    if (check.rows?.[0]?.valid !== true) {
      throw new Error('TENANT_CONTEXT_NOT_VERIFIED');
    }
    // R1.3.2: also issue the server-signed assertion required by 0075 quota
    // functions. The 0067 seal guards RLS tenant GUCs; this token guards the
    // SECURITY DEFINER quota state transitions against a forged GUC.
    const key = tryTenantAssertionSecret();
    if (!key) {
      throw new Error('TENANT_ASSERTION_SECRET_REQUIRED');
    }
    const assertion = issueTenantAssertion(
      { tenantId: params.tenantId, userId: params.userId },
      key,
    );
    await client.query('SELECT set_config($1, $2, true)', [TENANT_ASSERTION_GUC, assertion]);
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

/** Authenticated variant: principal must come from SessionGuard, not input. */
export async function withVerifiedAuthenticatedTenant<T>(
  pool: Pool,
  principal: TenantPrincipal | null | undefined,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  if (!principal || !isUlid(principal.tenantId)) {
    throw new Error('AUTH_TENANT_CONTEXT_REQUIRED');
  }
  if (principal.userId !== undefined && !isUlid(principal.userId)) {
    throw new Error('AUTH_USER_CONTEXT_INVALID');
  }
  return withVerifiedTenant(pool, principal, fn);
}
