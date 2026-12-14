import { newUlid } from '@gcos/shared';
import type { OpsAuditEntry } from '../ops.types';
import type { FeatureFlagRepositoryPort } from './feature-flag.port';
import type {
  FeatureFlag,
  FeatureFlagEvent,
  FlagAtomicChange,
  FlagCommitResult,
} from './feature-flag.types';

/**
 * TEST-ONLY repository. It atomically swaps the flag head and appends the
 * event + audit entry in one in-process critical section. It is never bound by
 * OpsModule: production must use a durable adapter that implements the same
 * transactional commit contract against the three ADM-006 tables.
 */
export class InMemoryFeatureFlagRepository implements FeatureFlagRepositoryPort {
  private readonly heads = new Map<string, FeatureFlag>();
  private readonly keyById = new Map<string, string>();
  private readonly versions = new Map<string, Map<number, FeatureFlag>>();
  private readonly events: FeatureFlagEvent[] = [];
  private readonly audits: OpsAuditEntry[] = [];

  constructor(private readonly durable = true) {}

  isDurable(): boolean {
    return this.durable;
  }

  seed(flag: FeatureFlag): FeatureFlag {
    const copy = structuredClone(flag);
    this.heads.set(copy.key, copy);
    this.keyById.set(copy.id, copy.key);
    const history = this.versions.get(copy.key) ?? new Map<number, FeatureFlag>();
    history.set(copy.version, structuredClone(copy));
    this.versions.set(copy.key, history);
    return structuredClone(copy);
  }

  async findByKey(key: string): Promise<FeatureFlag | null> {
    const flag = this.heads.get(key);
    return flag ? structuredClone(flag) : null;
  }

  async findVersion(key: string, version: number): Promise<FeatureFlag | null> {
    const flag = this.versions.get(key)?.get(version);
    return flag ? structuredClone(flag) : null;
  }

  async list(): Promise<readonly FeatureFlag[]> {
    return [...this.heads.values()].map((flag) => structuredClone(flag));
  }

  async listEvents(key?: string): Promise<readonly FeatureFlagEvent[]> {
    return this.events
      .filter((event) => key === undefined || this.keyById.get(event.flagId) === key)
      .map((event) => structuredClone(event));
  }

  listAudit(): readonly OpsAuditEntry[] {
    return this.audits.map((entry) => structuredClone(entry));
  }

  async commit(change: FlagAtomicChange): Promise<FlagCommitResult> {
    const current = this.heads.get(change.flag.key) ?? null;
    if (change.created) {
      if (current || change.expectedVersion !== 0 || change.flag.version !== 1) {
        return this.conflict();
      }
    } else {
      if (!current || current.version !== change.expectedVersion) return this.conflict();
      if (change.flag.version !== current.version + 1) return this.conflict();
    }

    const next = structuredClone(change.flag);
    this.heads.set(next.key, next);
    this.keyById.set(next.id, next.key);
    const history = this.versions.get(next.key) ?? new Map<number, FeatureFlag>();
    history.set(next.version, structuredClone(next));
    this.versions.set(next.key, history);
    this.events.push({ ...structuredClone(change.event), id: newUlid() });
    this.audits.push({ ...structuredClone(change.audit), id: newUlid() });
    return { committed: true, conflict: false, flag: structuredClone(next) };
  }

  private conflict(): FlagCommitResult {
    return { committed: false, conflict: true, flag: null };
  }
}
