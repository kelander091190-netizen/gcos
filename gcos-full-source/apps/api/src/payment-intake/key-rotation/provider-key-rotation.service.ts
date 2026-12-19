/**
 * PAY-014 key rotation service. Persistence is append-only via a port: an
 * in-memory adapter for INTERNAL_SIMULATION tests and a PostgreSQL adapter that
 * reuses the existing `ops_idempotency_request` table (no new migration).
 * The current slot is reconstructed by replaying events, so no UPDATE/DELETE
 * grant is required. Only key metadata is persisted; no secret is ever read.
 */
import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { newUlid } from '@gcos/shared';
import { DATABASE_POOL } from '../../db/database.module';
import {
  applyKeyRotation,
  isValidKeyMetadata,
  toPublicKeyView,
  type ProviderKeyEnvironment,
  type ProviderKeyMetadata,
  type ProviderKeyRotationEvent,
  type ProviderKeyRotationEventType,
  type ProviderKeyRotationResult,
  type ProviderKeySlot,
} from './provider-key-rotation';

export interface KeyRotationStorePort {
  append(event: ProviderKeyRotationEvent): Promise<void>;
  replay(providerId: string, environment: ProviderKeyEnvironment): Promise<ProviderKeySlot | null>;
}

export const KEY_ROTATION_STORE = 'KEY_ROTATION_STORE';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function eventHash(event: ProviderKeyRotationEvent): string {
  return createHash('sha256').update(JSON.stringify(event)).digest('hex');
}

export class InMemoryKeyRotationStore implements KeyRotationStorePort {
  private readonly events = new Map<string, ProviderKeyRotationEvent[]>();

  async append(event: ProviderKeyRotationEvent): Promise<void> {
    const k = `${event.providerId}:SANDBOX`;
    const bucket = this.events.get(k) ?? [];
    if (bucket.some((item) => item.eventId === event.eventId)) {
      throw new Error('KEY_ROTATION_EVENT_CONFLICT');
    }
    bucket.push(clone(event));
    this.events.set(k, bucket);
  }

  async replay(
    providerId: string,
    environment: ProviderKeyEnvironment,
  ): Promise<ProviderKeySlot | null> {
    const bucket = this.events.get(`${providerId}:${environment}`) ?? [];
    let slot: ProviderKeySlot | null = null;
    for (const event of bucket) {
      slot = applyKeyRotation(slot, event).slot;
    }
    return slot ? clone(slot) : null;
  }
}

/** Append-only PostgreSQL adapter over the existing ops idempotency store. */
export class PostgresKeyRotationStore implements KeyRotationStorePort {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async append(event: ProviderKeyRotationEvent): Promise<void> {
    const digest = eventHash(event);
    await this.pool.query(
      `INSERT INTO public.ops_idempotency_request
         (id, scope, principal_id, tenant_id, tenant_key, operation,
          idempotency_key, request_hash, result_ref, created_at)
       VALUES ($1,'PLATFORM',$2,NULL,'PLATFORM','TICKET_STATUS',$3,$4,$5, to_timestamp($6 / 1000.0))`,
      [
        newUlid(),
        `provider-key:${event.providerId}`,
        `${event.type}:${newUlid()}`,
        digest,
        JSON.stringify({ ...event, requestHash: digest }),
        Date.parse(event.createdAt),
      ],
    );
  }

  async replay(
    providerId: string,
    _environment: ProviderKeyEnvironment,
  ): Promise<ProviderKeySlot | null> {
    const r = await this.pool.query<{ result_ref: string }>(
      `SELECT result_ref FROM public.ops_idempotency_request
        WHERE scope='PLATFORM' AND principal_id=$1 AND operation='TICKET_STATUS'
        ORDER BY created_at ASC`,
      [`provider-key:${providerId}`],
    );
    let slot: ProviderKeySlot | null = null;
    for (const row of r.rows) {
      try {
        const stored = JSON.parse(row.result_ref) as ProviderKeyRotationEvent & { requestHash?: string };
        const hash = stored.requestHash;
        delete stored.requestHash;
        if (hash !== eventHash(stored)) continue;
        if (stored.providerId !== providerId) continue;
        slot = applyKeyRotation(slot, stored).slot;
      } catch {
        continue;
      }
    }
    return slot ? clone(slot) : null;
  }
}

@Injectable()
export class ProviderKeyRotationService {
  constructor(@Inject(KEY_ROTATION_STORE) private readonly store: KeyRotationStorePort) {}

  /** Seed a local MOCK_ONLY sandbox key. No secret is accepted or stored. */
  async seed(input: {
    providerId: string;
    keyId: string;
    fingerprint: string;
    actorId: string;
    environment?: ProviderKeyEnvironment;
  }): Promise<ProviderKeyRotationResult> {
    const environment = input.environment ?? 'SANDBOX';
    if (environment !== 'SANDBOX') {
      return { applied: false, code: 'ROTATION_INVALID_STATE', slot: null };
    }
    const key: ProviderKeyMetadata = {
      keyId: input.keyId,
      fingerprint: input.fingerprint,
      createdAt: new Date().toISOString(),
    };
    if (!isValidKeyMetadata(key)) {
      return { applied: false, code: 'ROTATION_KEY_INVALID', slot: null };
    }
    const existing = await this.store.replay(input.providerId, environment);
    if (existing) return { applied: false, code: 'ROTATION_INVALID_STATE', slot: existing };
    const event: ProviderKeyRotationEvent = {
      eventId: newUlid(),
      providerId: input.providerId,
      type: 'SEED',
      key,
      actorId: input.actorId,
      createdAt: key.createdAt,
    };
    const outcome = applyKeyRotation(null, event);
    if (!outcome.applied || !outcome.slot) return outcome;
    await this.store.append(event);
    return { ...outcome, slot: clone(outcome.slot) };
  }

  async rotate(
    providerId: string,
    type: ProviderKeyRotationEventType,
    input: { keyId?: string; fingerprint?: string; actorId: string },
  ): Promise<ProviderKeyRotationResult> {
    const slot = await this.store.replay(providerId, 'SANDBOX');
    const key: ProviderKeyMetadata | null =
      type === 'START_ROTATION' && input.keyId && input.fingerprint
        ? {
            keyId: input.keyId,
            fingerprint: input.fingerprint,
            createdAt: new Date().toISOString(),
          }
        : null;
    const event: ProviderKeyRotationEvent = {
      eventId: newUlid(),
      providerId,
      type,
      key,
      actorId: input.actorId,
      createdAt: new Date().toISOString(),
    };
    const outcome = applyKeyRotation(slot, event);
    if (!outcome.applied || !outcome.slot) return outcome;
    await this.store.append(event);
    return { ...outcome, slot: clone(outcome.slot) };
  }

  async view(providerId: string): Promise<Record<string, unknown> | null> {
    const slot = await this.store.replay(providerId, 'SANDBOX');
    if (!slot) return null;
    return {
      provider_id: slot.providerId,
      environment: slot.environment,
      state: slot.state,
      active_key: toPublicKeyView(slot.activeKey),
      candidate_key: slot.candidateKey ? toPublicKeyView(slot.candidateKey) : null,
      retired_keys: slot.retiredKeys.map(toPublicKeyView),
      updated_at: slot.updatedAt,
      fact_mode: 'MOCK_ONLY',
    };
  }
}
