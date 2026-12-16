import type { PoolClient } from 'pg';
import type { OpsActor } from '../ops.types';

/**
 * Server-side RLS context for the ops persistence adapters.
 *
 * 0056 enables FORCE RLS on order_access / ops_dispute / ops_dispute_evidence
 * with three context branches:
 *   - merchant tenant : app.tenant_id = tenant_id
 *   - buyer own       : app.user_id = buyer_ref (and no app.tenant_id)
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
    await client.query(`SELECT set_config('app.user_id', $1, true)`, [actor.id]);
    return;
  }
  if (actor.scope === 'MERCHANT') {
    const tid = tenantId ?? actor.id;
    if (!tid) throw new Error('OPS_CONTEXT_TENANT_REQUIRED');
    await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tid]);
    await client.query(`SELECT set_config('app.user_id', $1, true)`, [actor.id]);
  }
}

/** Platform read context for internal read paths that are platform-only. */
export async function applyOpsPlatformReadContext(client: {
  query: (text: string, values?: unknown[]) => Promise<unknown>;
}): Promise<void> {
  await client.query(`SELECT set_config('app.platform_ops_scope', '1', true)`);
  await client.query(`SELECT set_config('app.platform_actor_id', 'system:ops-platform-read', true)`);
}
