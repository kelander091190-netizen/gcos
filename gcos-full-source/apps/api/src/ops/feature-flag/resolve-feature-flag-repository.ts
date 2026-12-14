import type { OpsPersistenceMode } from '../persistence/ops-persistence-mode';
import type { FeatureFlagRepositoryPort } from './feature-flag.port';

/**
 * ADM-006 repository mode switch.
 *
 * - `memory` / `shadow` -> the test in-memory repository. It is only ever
 *   selected by an explicit test/dev factory call; OpsModule does not bind it
 *   (production stays fail-closed until an authorized durable adapter exists).
 * - `postgres` -> the durable repository, but ONLY if it reports isDurable()===
 *   true; otherwise fail closed. There is no fallback to a non-durable repo.
 */
export function resolveFeatureFlagRepository(
  mode: OpsPersistenceMode,
  memory: FeatureFlagRepositoryPort,
  postgres: FeatureFlagRepositoryPort | null | undefined,
): FeatureFlagRepositoryPort {
  if (mode !== 'memory' && mode !== 'shadow' && mode !== 'postgres') {
    throw new Error('OPS_PERSISTENCE_MODE_INVALID');
  }
  if (mode === 'postgres') {
    if (!postgres || !postgres.isDurable()) {
      throw new Error('FLAG_PERSISTENCE_UNAVAILABLE');
    }
    return postgres;
  }
  return memory;
}
