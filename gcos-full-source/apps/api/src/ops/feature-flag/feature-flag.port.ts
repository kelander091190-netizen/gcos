import type {
  FeatureFlag,
  FeatureFlagEvent,
  FlagAtomicChange,
  FlagCommitResult,
} from './feature-flag.types';

/**
 * Durable repository boundary for ADM-006.
 *
 * `commit()` MUST be a single transaction in production: flag head, immutable
 * event row and ops audit entry either all commit or all roll back. Missing or
 * non-durable implementations must make the service fail closed; the in-memory
 * implementation used by tests is deliberately NOT bound in OpsModule.
 */
export interface FeatureFlagRepositoryPort {
  isDurable(): boolean;
  findByKey(key: string): Promise<FeatureFlag | null>;
  findVersion(key: string, version: number): Promise<FeatureFlag | null>;
  list(): Promise<readonly FeatureFlag[]>;
  listEvents(key?: string): Promise<readonly FeatureFlagEvent[]>;
  commit(change: FlagAtomicChange): Promise<FlagCommitResult>;
}
