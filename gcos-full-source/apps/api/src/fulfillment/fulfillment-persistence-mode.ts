/**
 * Phase 20 fulfillment rollout mode.
 *
 * - memory   : legacy in-process repository remains the sole authority (default).
 * - postgres : 0043 service_* tables are the sole authority; invalid config fails
 *              closed. This mode is NOT enabled by default and is not a cutover.
 */
export const FULFILLMENT_PERSISTENCE_MODES = ['memory', 'postgres'] as const;
export type FulfillmentPersistenceMode = (typeof FULFILLMENT_PERSISTENCE_MODES)[number];

export const FULFILLMENT_PERSISTENCE_MODE_ENV = 'FULFILLMENT_PERSISTENCE_MODE';

export function readFulfillmentPersistenceMode(
  env: NodeJS.ProcessEnv = process.env,
): FulfillmentPersistenceMode {
  const raw = (env[FULFILLMENT_PERSISTENCE_MODE_ENV] ?? 'memory').trim().toLowerCase();
  if ((FULFILLMENT_PERSISTENCE_MODES as readonly string[]).includes(raw)) {
    return raw as FulfillmentPersistenceMode;
  }
  throw new Error('FULFILLMENT_PERSISTENCE_MODE_INVALID');
}
