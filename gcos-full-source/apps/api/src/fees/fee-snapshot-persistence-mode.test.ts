import { describe, expect, it } from 'vitest';
import {
  FEE_SNAPSHOT_PERSISTENCE_MODE_ENV,
  readFeeSnapshotPersistenceMode,
} from './fee-snapshot-persistence-mode';

/**
 * Unit contract for the fail-closed FeeSnapshot persistence switch. No DB, no
 * Provider, no money. Mirrors the unified persistence-mode contract exactly.
 */
describe('fee-snapshot persistence mode (fail-closed env switch)', () => {
  it('defaults to memory when the env is absent', () => {
    expect(readFeeSnapshotPersistenceMode({})).toBe('memory');
  });

  it('accepts explicit memory', () => {
    expect(readFeeSnapshotPersistenceMode({ [FEE_SNAPSHOT_PERSISTENCE_MODE_ENV]: 'memory' })).toBe(
      'memory',
    );
  });

  it('accepts explicit postgres (case-insensitive, trimmed)', () => {
    expect(
      readFeeSnapshotPersistenceMode({ [FEE_SNAPSHOT_PERSISTENCE_MODE_ENV]: '  POSTGRES  ' }),
    ).toBe('postgres');
  });

  it('throws FEE_SNAPSHOT_PERSISTENCE_MODE_INVALID on an unknown value', () => {
    expect(() =>
      readFeeSnapshotPersistenceMode({ [FEE_SNAPSHOT_PERSISTENCE_MODE_ENV]: 'shadow' }),
    ).toThrow('FEE_SNAPSHOT_PERSISTENCE_MODE_INVALID');
  });

  it('throws on an empty/whitespace value (never silently falls back)', () => {
    expect(() =>
      readFeeSnapshotPersistenceMode({ [FEE_SNAPSHOT_PERSISTENCE_MODE_ENV]: '   ' }),
    ).toThrow('FEE_SNAPSHOT_PERSISTENCE_MODE_INVALID');
  });
});
