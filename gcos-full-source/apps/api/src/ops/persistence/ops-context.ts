import type { PoolClient } from 'pg';
import { isUlid } from '@gcos/shared';
import type { OpsActor } from '../ops.types';
import {
  BUYER_ASSERTION_GUC,
  BUYER_REF_GUC,
  buyerAssertionSecretFromEnv,
  issueBuyerAssertion,
} from '../../db/buyer-assertion';
import {
  TENANT_ASSERTION_GUC,
  issueTenantAssertion,
  tenantAssertionSecretFromEnv,
} from '../../db/tenant-assertion';

/**
 * R1.3.3.3 (fail-closed): establish a trusted buyer context inside the CURRENT
 * transaction. `app.buyer_ref` / `app.user_id` are only transports; 0077's
 * `gcos_trusted_buyer_id()` ignores them unless the signed assertion is valid.
 * The buyer ref must be the server-resolved principal (BuyerSessionGuard),
 * never a raw request field.
 *
 * The buyer assertion secret is MANDATORY on a buyer-identity path. A missing,
 * empty or malformed secret throws `BUYER_ASSERTION_SECRET_INVALID` before any
 * context is set — there is no silent skip, no fallback to a bare `app.user_id`
 * GUC, and no anonymous-buyer interpretation. The error is observable to
 * logging/monitoring but never contains the key material.
 */
export async function applyBuyerAssertionContext(
  client: { query: (text: string, values?: unknown[]) => Promise<unknown> },
  buyerRef: string,
): Promise<void> {
  if (!/^guest_[0-9A-HJKMNP-TV-Z]{26}$/.test(buyerRef)) {
    throw new Error('OPS_CONTEXT_BUYER_INVALID');
  }
  // Fail closed: resolve (and validate) the 32-byte server secret first. Any
  // absence/format error aborts before we write even a transport GUC.
  const key = buyerAssertionSecretFromEnv();
  const assertion = issueBuyerAssertion(buyerRef, key);
  await client.query(`SELECT set_config($1, $2, true)`, [BUYER_REF_GUC, buyerRef]);
  // Legacy transport for code paths that still read app.user_id as a buyer
  // reference. It is NOT an identity source under 0077.
  await client.query(`SELECT set_config('app.user_id', $1, true)`, [buyerRef]);
  await client.query(`SELECT set_config($1, $2, true)`, [BUYER_ASSERTION_GUC, assertion]);
}

/**
 * Server-side RLS context for the ops persistence adapters.
 *
 * 0056 enables FORCE RLS on order_access / ops_dispute / ops_dispute_evidence
 * with three context branches:
 *   - merchant tenant : app.tenant_id = tenant_id
 *   - buyer own       : signed Buyer Assertion + app.buyer_ref (0077)
 *   - platform dual   : app.platform_ops_scope = '1' + non-empty app.platform_actor_id
 *
 * All values come from the server-resolved actor / persisted row, never from
 * raw request input. Transaction-local (`is_local = true`) so nothing leaks
 * back into the pooled connection after COMMIT/ROLLBACK.
 */
export async function applyOpsActorContext(
  client: PoolClient | { query: (text: string, values?: unknown[]) => Promise<unknown> },
  actor: OpsActor | undefined,
  tenantId?: string | null,
): Promise<void> {
  if (!actor) return;
  if (actor.scope === 'PLATFORM') {
    if (!actor.id) throw new Error('OPS_CONTEXT_PLATFORM_ACTOR_REQUIRED');
    await client.query(`SELECT set_config('app.platform_ops_scope', '1', true)`);
    await client.query(`SELECT set_config('app.platform_actor_id', $1, true)`, [actor.id]);
    return;
  }
  if (actor.scope === 'BUYER') {
    if (!actor.id) throw new Error('OPS_CONTEXT_BUYER_REQUIRED');
    await applyBuyerAssertionContext(client, actor.id);
    return;
  }
  if (actor.scope === 'MERCHANT') {
    const tid = tenantId ?? actor.id;
    if (!tid) throw new Error('OPS_CONTEXT_TENANT_REQUIRED');
    await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tid]);
    await client.query(`SELECT set_config('app.user_id', $1, true)`, [actor.id]);
  }
}

/**
 * R1.3.3.4 (P1-01): trusted merchant/tenant read context for the ordinary
 * application pool (`gcos_app`). Under 0075/0076/0077 a raw `app.tenant_id`
 * GUC is NOT sufficient identity for `gcos_app`: RLS uses
 * `gcos_trusted_tenant_id()`, which requires a signed Tenant Assertion.
 * A service-scoped tenant assertion (empty user) is accepted by 0077 as a
 * tenant-scoped read; it does not grant a merchant user identity.
 *
 * Fail closed: the server secret is resolved (and validated) before any GUC is
 * written. Missing / empty / malformed secret throws
 * `TENANT_ASSERTION_SECRET_INVALID` before any context is set — no silent
 * skip, no bare-GUC fallback, and the error never contains key material.
 */
export async function applyOpsTenantReadContext(
  client: { query: (text: string, values?: unknown[]) => Promise<unknown> },
  tenantId: string,
): Promise<void> {
  if (!isUlid(tenantId)) throw new Error('OPS_CONTEXT_TENANT_INVALID');
  const key = tenantAssertionSecretFromEnv();
  const assertion = issueTenantAssertion({ tenantId }, key);
  await client.query(`SELECT set_config($1, $2, true)`, ['app.tenant_id', tenantId]);
  await client.query(`SELECT set_config($1, $2, true)`, [TENANT_ASSERTION_GUC, assertion]);
}

/** Platform read context for internal read paths that are platform-only. */
export async function applyOpsPlatformReadContext(client: {
  query: (text: string, values?: unknown[]) => Promise<unknown>;
}): Promise<void> {
  await client.query(`SELECT set_config('app.platform_ops_scope', '1', true)`);
  await client.query(`SELECT set_config('app.platform_actor_id', 'system:ops-platform-read', true)`);
}
