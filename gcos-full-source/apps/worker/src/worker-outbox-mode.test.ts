import { describe, it, expect } from 'vitest';
import { readWorkerOutboxPersistence } from './worker';

describe('readWorkerOutboxPersistence (no disguised memory mode)', () => {
  it('defaults to local memory when the variable is absent', () => {
    expect(readWorkerOutboxPersistence({})).toBe('memory');
    expect(readWorkerOutboxPersistence({ OPS_OUTBOX_PERSISTENCE: '  ' })).toBe('memory');
  });

  it('accepts explicit memory and postgres', () => {
    expect(readWorkerOutboxPersistence({ OPS_OUTBOX_PERSISTENCE: 'memory' })).toBe('memory');
    expect(readWorkerOutboxPersistence({ OPS_OUTBOX_PERSISTENCE: 'POSTGRES' })).toBe('postgres');
  });

  it('fails closed on an invalid value instead of silently using local memory', () => {
    expect(() => readWorkerOutboxPersistence({ OPS_OUTBOX_PERSISTENCE: 'postgress' })).toThrow(
      'OPS_OUTBOX_PERSISTENCE_INVALID',
    );
    expect(() => readWorkerOutboxPersistence({ OPS_OUTBOX_PERSISTENCE: 'true' })).toThrow(
      'OPS_OUTBOX_PERSISTENCE_INVALID',
    );
  });
});
