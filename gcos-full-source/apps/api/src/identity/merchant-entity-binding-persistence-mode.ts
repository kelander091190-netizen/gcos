/**
 * Phase 20 merchant entity binding rollout mode.
 * - memory   : non-persistent internal simulation (default).
 * - postgres : unexecuted Migration 0043 binding table is the sole authority.
 */
export const MERCHANT_ENTITY_BINDING_PERSISTENCE_MODES = ['memory', 'postgres'] as const;
export type MerchantEntityBindingPersistenceMode =
  (typeof MERCHANT_ENTITY_BINDING_PERSISTENCE_MODES)[number];

export const MERCHANT_ENTITY_BINDING_PERSISTENCE_MODE_ENV =
  'MERCHANT_ENTITY_BINDING_PERSISTENCE_MODE';

export function readMerchantEntityBindingPersistenceMode(
  env: NodeJS.ProcessEnv = process.env,
): MerchantEntityBindingPersistenceMode {
  const raw = (env[MERCHANT_ENTITY_BINDING_PERSISTENCE_MODE_ENV] ?? 'memory').trim().toLowerCase();
  if ((MERCHANT_ENTITY_BINDING_PERSISTENCE_MODES as readonly string[]).includes(raw)) {
    return raw as MerchantEntityBindingPersistenceMode;
  }
  throw new Error('MERCHANT_ENTITY_BINDING_PERSISTENCE_MODE_INVALID');
}
