import { describe, expect, it } from 'vitest';
import { applyKeyRotation, toPublicKeyView, type ProviderKeySlot } from './provider-key-rotation';
import {
  InMemoryKeyRotationStore,
  ProviderKeyRotationService,
} from './provider-key-rotation.service';

/**
 * PAY-014: state machine + persistence carry only key metadata. No secret
 * field exists in any input, event or public view.
 */
const FP_A = 'a'.repeat(64);
const FP_B = 'b'.repeat(64);
const AT = '2026-12-19T00:00:00.000Z';

function seeded(): ProviderKeySlot {
  const outcome = applyKeyRotation(null, {
    eventId: '01JSEED00000000000000000001',
    providerId: 'MOCK_ONLY',
    type: 'SEED',
    key: { keyId: 'mock-key-1', fingerprint: FP_A, createdAt: AT },
    actorId: '01JACTOR0000000000000000001',
    createdAt: AT,
  });
  if (!outcome.slot) throw new Error('seed failed');
  return outcome.slot;
}

describe('PAY-014 key rotation state machine', () => {
  it('seeds one ACTIVE sandbox key', () => {
    const slot = seeded();
    expect(slot.state).toBe('ACTIVE');
    expect(slot.activeKey.keyId).toBe('mock-key-1');
    expect(slot.candidateKey).toBeNull();
  });

  it('moves ACTIVE -> ROTATING -> ACTIVE with the old key retired', () => {
    const start = applyKeyRotation(seeded(), {
      eventId: '01JSTART0000000000000000001',
      providerId: 'MOCK_ONLY',
      type: 'START_ROTATION',
      key: { keyId: 'mock-key-2', fingerprint: FP_B, createdAt: AT },
      actorId: '01JACTOR0000000000000000001',
      createdAt: AT,
    });
    expect(start.slot?.state).toBe('ROTATING');
    expect(start.slot?.candidateKey?.keyId).toBe('mock-key-2');

    const verify = applyKeyRotation(start.slot, {
      eventId: '01JVERIFY000000000000000001',
      providerId: 'MOCK_ONLY',
      type: 'VERIFY_ROTATION',
      key: null,
      actorId: '01JACTOR0000000000000000001',
      createdAt: AT,
    });
    expect(verify.slot?.state).toBe('ACTIVE');
    expect(verify.slot?.activeKey.keyId).toBe('mock-key-2');
    expect(verify.slot?.retiredKeys.map((k) => k.keyId)).toEqual(['mock-key-1']);
  });

  it('aborts a rotation without changing the active key', () => {
    const start = applyKeyRotation(seeded(), {
      eventId: '01JSTART0000000000000000002',
      providerId: 'MOCK_ONLY',
      type: 'START_ROTATION',
      key: { keyId: 'mock-key-3', fingerprint: FP_B, createdAt: AT },
      actorId: '01JACTOR0000000000000000001',
      createdAt: AT,
    });
    const abort = applyKeyRotation(start.slot, {
      eventId: '01JABORT000000000000000001',
      providerId: 'MOCK_ONLY',
      type: 'ABORT_ROTATION',
      key: null,
      actorId: '01JACTOR0000000000000000001',
      createdAt: AT,
    });
    expect(abort.slot?.activeKey.keyId).toBe('mock-key-1');
    expect(abort.slot?.state).toBe('ACTIVE');
  });

  it('rejects duplicate key ids and invalid metadata', () => {
    const duplicate = applyKeyRotation(seeded(), {
      eventId: '01JDUP00000000000000000001',
      providerId: 'MOCK_ONLY',
      type: 'START_ROTATION',
      key: { keyId: 'mock-key-1', fingerprint: FP_B, createdAt: AT },
      actorId: '01JACTOR0000000000000000001',
      createdAt: AT,
    });
    expect(duplicate.applied).toBe(false);
    expect(duplicate.code).toBe('ROTATION_KEY_CONFLICT');

    const invalid = applyKeyRotation(seeded(), {
      eventId: '01JBAD00000000000000000001',
      providerId: 'MOCK_ONLY',
      type: 'START_ROTATION',
      key: { keyId: 'bad', fingerprint: 'not-a-fingerprint', createdAt: AT },
      actorId: '01JACTOR0000000000000000001',
      createdAt: AT,
    });
    expect(invalid.code).toBe('ROTATION_KEY_INVALID');
  });

  it('never returns a secret in the public view', () => {
    const view = toPublicKeyView(seeded().activeKey);
    expect(Object.keys(view).sort()).toEqual(['createdAt', 'fingerprint', 'keyId']);
    expect(JSON.stringify(view)).not.toMatch(/secret|password|token/i);
  });
});

describe('PAY-014 persistent service (append-only replay)', () => {
  it('replays seeded + rotated state from the store', async () => {
    const service = new ProviderKeyRotationService(new InMemoryKeyRotationStore());
    const seed = await service.seed({
      providerId: 'MOCK_ONLY',
      keyId: 'mock-key-1',
      fingerprint: FP_A,
      actorId: '01JACTOR0000000000000000001',
    });
    expect(seed.applied).toBe(true);

    const start = await service.rotate('MOCK_ONLY', 'START_ROTATION', {
      keyId: 'mock-key-2',
      fingerprint: FP_B,
      actorId: '01JACTOR0000000000000000001',
    });
    expect(start.slot?.state).toBe('ROTATING');

    const verify = await service.rotate('MOCK_ONLY', 'VERIFY_ROTATION', {
      actorId: '01JACTOR0000000000000000001',
    });
    expect(verify.slot?.activeKey.keyId).toBe('mock-key-2');

    const view = await service.view('MOCK_ONLY');
    expect(view).toMatchObject({ state: 'ACTIVE', fact_mode: 'MOCK_ONLY' });
    expect(JSON.stringify(view)).not.toMatch(/secret|password|token/i);
  });

  it('denies a second seed and rejects an immediate invalid verify', async () => {
    const service = new ProviderKeyRotationService(new InMemoryKeyRotationStore());
    await service.seed({
      providerId: 'MOCK_ONLY',
      keyId: 'mock-key-1',
      fingerprint: FP_A,
      actorId: '01JACTOR0000000000000000001',
    });
    expect(
      (await service.seed({
        providerId: 'MOCK_ONLY',
        keyId: 'mock-key-2',
        fingerprint: FP_B,
        actorId: '01JACTOR0000000000000000001',
      })).code,
    ).toBe('ROTATION_INVALID_STATE');
    expect(
      (await service.rotate('MOCK_ONLY', 'VERIFY_ROTATION', {
        actorId: '01JACTOR0000000000000000001',
      })).code,
    ).toBe('ROTATION_INVALID_STATE');
  });
});
