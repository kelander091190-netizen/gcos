/**
 * P0-03 — Trusted, business-action-driven usage metering.
 *
 * The old `POST /merchant/usage/events` let a merchant submit eventId, metric,
 * quantity and occurredAt directly. That is not a trusted measurement: a
 * merchant could inflate/deflate its own usage or fabricate facts.
 *
 * This module derives every measurement field from a SERVER-SIDE business
 * action fact:
 *   - eventId     = deterministic hash of (tenantId, action, businessRef)
 *   - metric      = fixed server mapping from action
 *   - quantity    = fixed server rule (or a bounded, verified quantity)
 *   - tenantId    = authenticated tenant from the request context
 *   - occurredAt  = server time
 *
 * A failed business action never emits a metering fact. Replaying the same
 * business action is idempotent because the derived eventId is stable and the
 * repository enforces UNIQUE (tenant_id, event_id).
 */

import { createHash } from 'node:crypto';
import type { UsageEvent } from './usage-metering';

export const METERED_BUSINESS_ACTIONS = ['VIDEO_PUBLISH', 'POST_PUBLISH', 'FILE_STORED'] as const;
export type MeteredBusinessAction = (typeof METERED_BUSINESS_ACTIONS)[number];

/** Server-owned action → metric mapping. Clients cannot choose a metric. */
export const ACTION_METRIC: Readonly<Record<MeteredBusinessAction, string>> = Object.freeze({
  VIDEO_PUBLISH: 'video_publish',
  POST_PUBLISH: 'post_publish',
  FILE_STORED: 'file_storage_mb',
});

/**
 * Server-owned quantity rule. Publication actions are one unit per successful
 * action. FILE_STORED quantity is derived from the ACTUAL stored byte count by
 * the server, never from a request field. A caller may NOT supply an arbitrary
 * quantity — this prevents self-reduction of consumption.
 */
export const ACTION_QUANTITY: Readonly<Record<MeteredBusinessAction, number>> = Object.freeze({
  VIDEO_PUBLISH: 1,
  POST_PUBLISH: 1,
  FILE_STORED: 1,
});

export const FILE_STORAGE_MB = 1024 * 1024;

/** Server-side size basis for FILE_STORED; absent in INTERNAL_SIMULATION => 1 MB. */
export function serverQuantityFor(action: MeteredBusinessAction, sizeBytes?: number): number {
  if (action === 'FILE_STORED' && typeof sizeBytes === 'number' && Number.isFinite(sizeBytes)) {
    return Math.max(1, Math.ceil(sizeBytes / FILE_STORAGE_MB));
  }
  return ACTION_QUANTITY[action];
}

export interface BusinessActionFact {
  readonly action: MeteredBusinessAction;
  /** Immutable reference to the successful business action (video id, post id, file id). */
  readonly businessRef: string;
  /** Authoritative tenant from the authenticated session — never a client field. */
  readonly tenantId: string;
  /** Server time (ISO-8601); injected for deterministic tests. */
  readonly occurredAt: string;
  /** Optional server-only size basis for FILE_STORED. Never accepted from merchants. */
  readonly sizeBytes?: number;
}

export type TrustedMeteringCode = 'DERIVED' | 'INVALID_ACTION' | 'INVALID_FACT';

export interface TrustedMeteringResult {
  readonly code: TrustedMeteringCode;
  readonly event: UsageEvent | null;
}

/**
 * Derive a usage event from a trusted business fact. Pure and deterministic:
 * the same business action always produces the same idempotency key.
 */
export function deriveTrustedUsageEvent(fact: BusinessActionFact): TrustedMeteringResult {
  if (!METERED_BUSINESS_ACTIONS.includes(fact.action)) {
    return { code: 'INVALID_ACTION', event: null };
  }
  if (
    typeof fact.businessRef !== 'string' ||
    fact.businessRef.length === 0 ||
    fact.businessRef.length > 200 ||
    typeof fact.tenantId !== 'string' ||
    fact.tenantId.length === 0 ||
    !Number.isFinite(Date.parse(fact.occurredAt))
  ) {
    return { code: 'INVALID_FACT', event: null };
  }
  const digest = createHash('sha256')
    .update(`${fact.tenantId}\u0000${fact.action}\u0000${fact.businessRef}`)
    .digest('hex')
    .slice(0, 32);
  return {
    code: 'DERIVED',
    event: {
      eventId: `METER-${fact.action}-${digest}`,
      tenantId: fact.tenantId,
      metric: ACTION_METRIC[fact.action],
      quantity: serverQuantityFor(fact.action, fact.sizeBytes),
      occurredAt: fact.occurredAt,
    },
  };
}
