/**
 * PAY-014 Provider key rotation state machine (mock/sandbox metadata only).
 *
 * This module NEVER accepts, stores or returns a real secret. It operates on
 * key METADATA: an opaque keyId and a sha256 fingerprint of a local mock key
 * label. A real Provider credential, rotation API or live fund is out of scope
 * (PAY-013 BLOCKED_AUTH). All transitions fail closed.
 */

export type ProviderKeyEnvironment = 'SANDBOX';
export type ProviderKeySlotState = 'ACTIVE' | 'ROTATING';
export type ProviderKeyRotationEventType =
  | 'SEED'
  | 'START_ROTATION'
  | 'VERIFY_ROTATION'
  | 'ABORT_ROTATION';

export interface ProviderKeyMetadata {
  readonly keyId: string;
  /** sha256 hex of a local mock key label. Never a secret. */
  readonly fingerprint: string;
  readonly createdAt: string;
}

export interface ProviderKeySlot {
  readonly providerId: string;
  readonly environment: ProviderKeyEnvironment;
  readonly state: ProviderKeySlotState;
  readonly activeKey: ProviderKeyMetadata;
  readonly candidateKey: ProviderKeyMetadata | null;
  readonly retiredKeys: readonly ProviderKeyMetadata[];
  readonly updatedAt: string;
}

export interface ProviderKeyRotationEvent {
  readonly eventId: string;
  readonly providerId: string;
  readonly type: ProviderKeyRotationEventType;
  readonly key: ProviderKeyMetadata | null;
  readonly actorId: string;
  readonly createdAt: string;
}

export type ProviderKeyRotationCode =
  | 'ROTATION_APPLIED'
  | 'ROTATION_INVALID_STATE'
  | 'ROTATION_KEY_CONFLICT'
  | 'ROTATION_KEY_INVALID'
  | 'ROTATION_NOT_FOUND';

export interface ProviderKeyRotationResult {
  readonly applied: boolean;
  readonly code: ProviderKeyRotationCode;
  readonly slot: ProviderKeySlot | null;
}

const KEY_ID_RE = /^[A-Za-z0-9_-]{4,64}$/;
const FINGERPRINT_RE = /^[0-9a-f]{64}$/;

export function isValidKeyMetadata(key: ProviderKeyMetadata): boolean {
  return (
    typeof key.keyId === 'string' &&
    KEY_ID_RE.test(key.keyId) &&
    typeof key.fingerprint === 'string' &&
    FINGERPRINT_RE.test(key.fingerprint) &&
    Number.isFinite(Date.parse(key.createdAt))
  );
}

/** Public view: keyId + fingerprint only. A secret field can never appear. */
export function toPublicKeyView(key: ProviderKeyMetadata): Readonly<{
  keyId: string;
  fingerprint: string;
  createdAt: string;
}> {
  return Object.freeze({
    keyId: key.keyId,
    fingerprint: key.fingerprint,
    createdAt: key.createdAt,
  });
}

function fail(code: ProviderKeyRotationCode, slot: ProviderKeySlot | null): ProviderKeyRotationResult {
  return { applied: false, code, slot };
}

/**
 * Apply a rotation event to a slot. `null` slot means no key has been seeded
 * yet; START_ROTATION on a missing slot is denied (a key must be seeded first).
 */
export function applyKeyRotation(
  slot: ProviderKeySlot | null,
  event: ProviderKeyRotationEvent,
): ProviderKeyRotationResult {
  if (event.type === 'SEED') {
    if (slot) return fail('ROTATION_INVALID_STATE', slot);
    if (!event.key || !isValidKeyMetadata(event.key)) {
      return fail('ROTATION_KEY_INVALID', null);
    }
    return {
      applied: true,
      code: 'ROTATION_APPLIED',
      slot: {
        providerId: event.providerId,
        environment: 'SANDBOX',
        state: 'ACTIVE',
        activeKey: event.key,
        candidateKey: null,
        retiredKeys: [],
        updatedAt: event.createdAt,
      },
    };
  }

  if (!slot) return fail('ROTATION_NOT_FOUND', null);
  const knownIds = new Set([
    slot.activeKey.keyId,
    ...(slot.candidateKey ? [slot.candidateKey.keyId] : []),
    ...slot.retiredKeys.map((key) => key.keyId),
  ]);

  if (event.type === 'START_ROTATION') {
    if (slot.state !== 'ACTIVE' || slot.candidateKey) {
      return fail('ROTATION_INVALID_STATE', slot);
    }
    if (!event.key || !isValidKeyMetadata(event.key)) {
      return fail('ROTATION_KEY_INVALID', slot);
    }
    if (knownIds.has(event.key.keyId)) {
      return fail('ROTATION_KEY_CONFLICT', slot);
    }
    return {
      applied: true,
      code: 'ROTATION_APPLIED',
      slot: {
        ...slot,
        state: 'ROTATING',
        candidateKey: event.key,
        updatedAt: event.createdAt,
      },
    };
  }

  if (event.type === 'VERIFY_ROTATION') {
    if (slot.state !== 'ROTATING' || !slot.candidateKey) {
      return fail('ROTATION_INVALID_STATE', slot);
    }
    if (event.key && event.key.keyId !== slot.candidateKey.keyId) {
      return fail('ROTATION_KEY_CONFLICT', slot);
    }
    return {
      applied: true,
      code: 'ROTATION_APPLIED',
      slot: {
        ...slot,
        state: 'ACTIVE',
        activeKey: slot.candidateKey,
        candidateKey: null,
        retiredKeys: [...slot.retiredKeys, slot.activeKey],
        updatedAt: event.createdAt,
      },
    };
  }

  if (event.type === 'ABORT_ROTATION') {
    if (slot.state !== 'ROTATING' || !slot.candidateKey) {
      return fail('ROTATION_INVALID_STATE', slot);
    }
    return {
      applied: true,
      code: 'ROTATION_APPLIED',
      slot: {
        ...slot,
        state: 'ACTIVE',
        candidateKey: null,
        retiredKeys: [...slot.retiredKeys, slot.candidateKey],
        updatedAt: event.createdAt,
      },
    };
  }

  return fail('ROTATION_INVALID_STATE', slot);
}
