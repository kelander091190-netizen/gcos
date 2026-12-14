/**
 * Phase 7 Ops persistence rollout mode.
 *
 * - memory   : legacy in-memory repository is the sole authority (default).
 * - shadow   : memory remains authority; PostgreSQL writes are performed in a
 *              transaction that is ROLLED BACK, used only to compare/project
 *              whether the atomic path would succeed. No dual authority.
 * - postgres : PostgreSQL is the sole authority; business write + outbox INSERT
 *              + audit share one transaction. Missing/invalid config fails
 *              closed (never silently falls back to memory).
 */
export const OPS_PERSISTENCE_MODES = ['memory', 'shadow', 'postgres'] as const;
export type OpsPersistenceMode = (typeof OPS_PERSISTENCE_MODES)[number];
export const OPS_PERSISTENCE_MODE_ENV = 'OPS_PERSISTENCE_MODE';

export function readOpsPersistenceMode(env: NodeJS.ProcessEnv = process.env): OpsPersistenceMode {
  const raw = (env[OPS_PERSISTENCE_MODE_ENV] ?? 'memory').trim().toLowerCase();
  if ((OPS_PERSISTENCE_MODES as readonly string[]).includes(raw)) {
    return raw as OpsPersistenceMode;
  }
  throw new Error('OPS_PERSISTENCE_MODE_INVALID');
}

export function isPersistentOpsMode(mode: OpsPersistenceMode): boolean {
  return mode === 'postgres';
}
