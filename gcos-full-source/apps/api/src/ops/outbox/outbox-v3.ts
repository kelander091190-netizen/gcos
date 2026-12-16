import type { OutboxEntry } from '../ops.types';

/**
 * Outbox worker v3 support module.
 *
 * All state transitions go through the SECURITY DEFINER v3 functions created by
 * migration 0061. This file owns the SQL text, the claim record shape and the
 * pure classification helpers; `outbox-worker.service.ts` owns the orchestration.
 *
 * Hard rules encoded here:
 *  - A delivery attempt is opened in its OWN transaction, the external call is
 *    made with NO open transaction, and the outcome is committed by a CAS.
 *    A database transaction can NEVER roll back a third-party side effect.
 *  - An ambiguous outcome (timeout / unknown transport error) is NOT a failure:
 *    it is recorded as UNKNOWN and reconciled through `queryResult`.
 *  - A late result from a worker whose lease/generation moved on is FENCED and
 *    must never overwrite the current owner's state.
 */

export const OUTBOX_V3_FUNCTIONS = Object.freeze({
  claim: 'public.gcos_ops_outbox_claim_v3',
  renew: 'public.gcos_ops_outbox_renew_v3',
  complete: 'public.gcos_ops_outbox_complete_v3',
  fail: 'public.gcos_ops_outbox_fail_v3',
  deadLetter: 'public.gcos_ops_outbox_dead_letter_v3',
  replay: 'public.gcos_ops_outbox_replay_v3',
});

export const DELIVERY_ATTEMPT_STATUSES = [
  'IN_PROGRESS',
  'SUCCEEDED',
  'FAILED',
  'UNKNOWN',
  'FENCED',
] as const;
export type DeliveryAttemptStatus = (typeof DELIVERY_ATTEMPT_STATUSES)[number];

/** Real audit results. `success` is intentionally NOT used by the worker. */
export const OUTBOX_AUDIT_RESULTS = [
  'SUCCESS',
  'FAILURE',
  'DEAD_LETTER',
  'REPLAY',
  'FENCED',
  'DB_UNAVAILABLE',
  'UNKNOWN',
] as const;
export type OutboxAuditResult = (typeof OUTBOX_AUDIT_RESULTS)[number];

/** Everything needed to fence a late result. */
export interface OutboxClaim {
  readonly entryId: string;
  readonly owner: string;
  readonly generation: number;
  readonly leaseUntilMs: number;
  readonly attemptNo: number;
}

export interface ClaimedOutboxRow {
  id: string;
  dedupe_key: string;
  scope: OutboxEntry['scope'];
  principal_id: string;
  type: string;
  title: string;
  body: string;
  source_id: string | null;
  status: string;
  attempts: number | string;
  last_error: string | null;
  generation: number | string;
  lease_until_ms: number | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

export function toClaim(row: ClaimedOutboxRow, owner: string, nowMs: number, leaseMs: number): OutboxClaim {
  return {
    entryId: String(row.id),
    owner,
    generation: Number(row.generation),
    leaseUntilMs: row.lease_until_ms == null ? nowMs + leaseMs : Number(row.lease_until_ms),
    attemptNo: Number(row.attempts ?? 0) + 1,
  };
}

/**
 * Stable idempotency key for one logical delivery. It is derived from the entry
 * id ONLY, so a re-delivery after a crash, a lease takeover or a replay reuses
 * the same key and a sink that supports idempotency will not double-send.
 * (A sink that cannot honour it must expose `queryResult` or a manual
 * reconciliation path — see OUTBOX_RELIABILITY_REPORT.md.)
 */
export function outboxIdempotencyKey(entryId: string): string {
  return `gcos-outbox:${entryId}`;
}

export type DeliveryOutcome = 'SUCCEEDED' | 'FAILED' | 'UNKNOWN';

/**
 * Transport errors that leave the external state UNKNOWN. A timeout or a
 * connection reset may well have delivered the message; treating it as a
 * failure would silently retry and double-send.
 */
const AMBIGUOUS_PATTERNS = [
  /timeout/i,
  /timed out/i,
  /etimedout/i,
  /econnreset/i,
  /socket hang up/i,
  /econnrefused/i,
  /epipe/i,
  /network/i,
  /temporarily unavailable/i,
  /503/,
  /504/,
  /unknown/i,
];

export function isAmbiguousDeliveryError(message: string): boolean {
  return AMBIGUOUS_PATTERNS.some((re) => re.test(message));
}

export function classifyDeliveryError(message: string): DeliveryOutcome {
  return isAmbiguousDeliveryError(message) ? 'UNKNOWN' : 'FAILED';
}

/** SQLSTATE values raised by the v3 functions. */
export const SQLSTATE_FENCED = '40001';
export const SQLSTATE_AUTHORIZATION = '42501';

export function pgErrorCode(err: unknown): string | null {
  if (err && typeof err === 'object' && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === 'string') return code;
  }
  return null;
}

export function isFencedError(err: unknown): boolean {
  const code = pgErrorCode(err);
  if (code === SQLSTATE_FENCED) return true;
  const message = err instanceof Error ? err.message : String(err);
  return message.includes('OPS_OUTBOX_FENCED');
}

export function isAuthorizationError(err: unknown): boolean {
  const code = pgErrorCode(err);
  if (code === SQLSTATE_AUTHORIZATION) return true;
  const message = err instanceof Error ? err.message : String(err);
  return message.includes('OPS_OUTBOX_REPLAY_FORBIDDEN');
}

/** DB unreachable / relation or function missing — retryable, never a delivery verdict. */
export function isDbUnavailableError(err: unknown): boolean {
  const code = pgErrorCode(err);
  if (code === null) return false;
  return ['08000', '08003', '08006', '08001', '08004', '57P01', '57P02', '57P03', '42883', '42P01', '53300'].includes(
    code,
  );
}

/** Server-side SQL for one delivery attempt row. Never interpolated from input. */
export const OPEN_ATTEMPT_SQL = `
INSERT INTO public.ops_outbox_delivery_attempt
  (id, entry_id, attempt_no, generation, worker_owner, idempotency_key, sink_name, status, started_at, created_at)
VALUES ($1, $2, $3, $4, $5, $6, $7, 'IN_PROGRESS', now(), now())
ON CONFLICT (entry_id, attempt_no) DO NOTHING
RETURNING id`;

/**
 * Terminal transition of an attempt row. The guard `status = 'IN_PROGRESS'` plus
 * the generation/owner predicate keeps a late worker from overwriting a newer
 * attempt; a zero rowCount means FENCED.
 */
export const FINALIZE_ATTEMPT_SQL = `
UPDATE public.ops_outbox_delivery_attempt
   SET status = $3,
       external_ref = $4,
       error_code = $5,
       error_message = $6,
       finished_at = now()
 WHERE id = $1
   AND status = 'IN_PROGRESS'
   AND generation = $2
   AND worker_owner = $7
RETURNING id`;

/** Reconciliation read for an UNKNOWN attempt. */
export const ATTEMPT_BY_KEY_SQL = `
SELECT id, entry_id, attempt_no, generation, worker_owner, idempotency_key, status, external_ref, error_message
  FROM public.ops_outbox_delivery_attempt
 WHERE entry_id = $1
 ORDER BY attempt_no DESC
 LIMIT 20`;
