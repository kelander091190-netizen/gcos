import type { OpsPersistenceMode } from './ops-persistence-mode';

/**
 * Six-port repository bundle. Each field holds an INITIALIZED adapter handle
 * (the concrete port implementation in memory mode, or a durable PostgreSQL
 * adapter in postgres mode). We deliberately type the fields as `object` so the
 * resolver is agnostic to the sync/async call convention of the underlying
 * adapter: the resolver's responsibility is authority selection + completeness,
 * never business method dispatch.
 *
 * In `memory`/`shadow` mode all six ports are backed by the process-local
 * OpsMemoryStore. In `postgres` mode ALL six MUST have a durable adapter; one
 * missing adapter fails the whole resolution closed. There is NO mixed bundle
 * and NO dual-write wrapper: a request can never observe memory as authority
 * for one domain and PostgreSQL for another.
 */
export interface OpsRepositoryBundle {
  readonly disputes: object;
  readonly tickets: object;
  readonly notifications: object;
  readonly outbox: object;
  readonly admin: object;
  readonly audit: object;
}

export const OPS_REPOSITORY_DOMAINS = [
  'disputes',
  'tickets',
  'notifications',
  'outbox',
  'admin',
  'audit',
] as const;

export type OpsRepositoryDomain = (typeof OPS_REPOSITORY_DOMAINS)[number];

export class OpsRepositoryIncompleteError extends Error {
  readonly code = 'OPS_REPOSITORY_INCOMPLETE';
  readonly missing: readonly OpsRepositoryDomain[];

  constructor(missing: readonly OpsRepositoryDomain[]) {
    super(`OPS_REPOSITORY_INCOMPLETE: ${missing.join(',')}`);
    this.name = 'OpsRepositoryIncompleteError';
    this.missing = missing;
    Object.setPrototypeOf(this, OpsRepositoryIncompleteError.prototype);
  }
}

/**
 * Return the domains of a candidate bundle that are not usable. `null` is the
 * canonical "adapter did not initialize" signal; a non-object value is also
 * rejected so a half-built provider cannot masquerade as ready.
 */
export function missingOpsRepositoryDomains(
  candidate: Partial<Record<OpsRepositoryDomain, unknown>> | null | undefined,
): readonly OpsRepositoryDomain[] {
  if (!candidate || typeof candidate !== 'object') return [...OPS_REPOSITORY_DOMAINS];
  return OPS_REPOSITORY_DOMAINS.filter(
    (domain) => candidate[domain] === null || candidate[domain] === undefined || typeof candidate[domain] !== 'object',
  );
}

/**
 * Mode switch for the six Ops ports.
 *
 * - `memory` / `shadow` -> memory bundle. Shadow's PostgreSQL projection stays a
 *   rolled-back comparison in OpsAtomicService; memory is the sole authority.
 * - `postgres` -> the durable bundle, but ONLY when every one of the six
 *   adapters initialized. Any missing adapter throws OpsRepositoryIncompleteError
 *   and the process fails closed rather than silently falling back to memory.
 *
 * Invalid modes are rejected by readOpsPersistenceMode(); we re-validate
 * defensively so a hand-crafted mode cannot bypass the gate.
 */
export function resolveOpsRepository(
  mode: OpsPersistenceMode,
  memory: OpsRepositoryBundle,
  postgres: Partial<OpsRepositoryBundle> | null | undefined,
): OpsRepositoryBundle {
  if (mode !== 'memory' && mode !== 'shadow' && mode !== 'postgres') {
    throw new Error('OPS_PERSISTENCE_MODE_INVALID');
  }
  if (mode === 'postgres') {
    const missing = missingOpsRepositoryDomains(postgres as Partial<Record<OpsRepositoryDomain, unknown>> | null);
    if (missing.length > 0) throw new OpsRepositoryIncompleteError(missing);
    return postgres as OpsRepositoryBundle;
  }
  return memory;
}

/** True when a durable PostgreSQL authority has been fully resolved. */
export function isDurableOpsRepository(bundle: OpsRepositoryBundle): boolean {
  return missingOpsRepositoryDomains(bundle as Partial<Record<OpsRepositoryDomain, unknown>>).length === 0;
}
