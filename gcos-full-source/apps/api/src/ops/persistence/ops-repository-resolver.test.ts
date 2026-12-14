import { describe, expect, it } from 'vitest';
import {
  missingOpsRepositoryDomains,
  OpsRepositoryIncompleteError,
  resolveOpsRepository,
} from './ops-repository-resolver';
import { memoryBundleFrom } from './ops-repository-module';
import type { OpsRepositoryBundle } from './ops-repository-resolver';

const PORT_KEYS: ReadonlyArray<keyof OpsRepositoryBundle> = [
  'disputes', 'tickets', 'notifications', 'outbox', 'admin', 'audit',
];

function makeBundle(value: unknown = {}): OpsRepositoryBundle {
  const bundle: Record<string, unknown> = {};
  for (const key of PORT_KEYS) bundle[key] = value;
  return bundle as unknown as OpsRepositoryBundle;
}

describe('WG32-06 six-port repository resolver', () => {
  it('defaults to the memory bundle in memory mode', () => {
    const memory = makeBundle({ adapter: 'memory' });
    const postgres = makeBundle({ adapter: 'postgres' });
    expect(resolveOpsRepository('memory', memory, postgres)).toBe(memory);
  });

  it('keeps memory authoritative in shadow mode (no partial PG authority)', () => {
    const memory = makeBundle({ adapter: 'memory' });
    const postgres = makeBundle({ adapter: 'postgres' });
    expect(resolveOpsRepository('shadow', memory, postgres)).toBe(memory);
  });

  it('selects the durable bundle in postgres mode only when complete', () => {
    const memory = makeBundle({ adapter: 'memory' });
    const postgres = makeBundle({ adapter: 'postgres' });
    expect(resolveOpsRepository('postgres', memory, postgres)).toBe(postgres);
  });

  it('fails closed in postgres mode when ANY adapter is missing', () => {
    const memory = makeBundle({ adapter: 'memory' });
    for (const missingKey of PORT_KEYS) {
      const postgres: Record<string, unknown> = {};
      for (const key of PORT_KEYS) postgres[key] = { adapter: 'postgres' };
      postgres[missingKey] = null;
      expect(() => resolveOpsRepository('postgres', memory, postgres)).toThrow(OpsRepositoryIncompleteError);
      try {
        resolveOpsRepository('postgres', memory, postgres);
      } catch (error) {
        expect((error as OpsRepositoryIncompleteError).missing).toEqual([missingKey]);
      }
    }
  });

  it('fails closed in postgres mode when the whole durable bundle is absent', () => {
    const memory = makeBundle();
    expect(() => resolveOpsRepository('postgres', memory, null)).toThrow(OpsRepositoryIncompleteError);
    expect(() => resolveOpsRepository('postgres', memory, undefined)).toThrow(OpsRepositoryIncompleteError);
  });

  it('reports all six domains missing for a null bundle, none for a complete one', () => {
    expect(missingOpsRepositoryDomains(null)).toEqual([...PORT_KEYS]);
    expect(missingOpsRepositoryDomains(makeBundle())).toEqual([]);
  });

  it('rejects an invalid mode defensively', () => {
    const memory = makeBundle();
    expect(() => resolveOpsRepository('bogus' as never, memory, makeBundle())).toThrow(
      'OPS_PERSISTENCE_MODE_INVALID',
    );
  });

  it('memoryBundleFrom maps the six in-memory adapters without aliasing', () => {
    const adapters = {
      disputes: { kind: 'd' },
      tickets: { kind: 't' },
      notifications: { kind: 'n' },
      outbox: { kind: 'o' },
      admin: { kind: 'a' },
      audit: { kind: 'u' },
    };
    const bundle = memoryBundleFrom(adapters as never);
    expect(bundle.disputes).toBe(adapters.disputes);
    expect(bundle.audit).toBe(adapters.audit);
  });
});
