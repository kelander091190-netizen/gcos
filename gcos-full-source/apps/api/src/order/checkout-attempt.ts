import { RequestHashV2Error } from '../quote/quote-request-hash-v2';

/**
 * Checkout attempt replay/state-machine semantics — D-4 (APPROVED — A), D-10
 * (DR-004 NOT adjudicated).
 *
 * PURE decision function. It never touches a DB, clock or token. The caller
 * supplies the persisted attempt (if any), the current fingerprint and an
 * EXPLICIT pending-timeout configuration.
 *
 * CRITICAL — D-4 pending timeout is NOT FROZEN:
 *  - There is NO default timeout constant in this file.
 *  - A pending attempt can only be auto-resumed when a caller supplies an
 *    explicit, externally-frozen timeout value AND the attempt is still within
 *    that window. Missing/undefined/negative config => fail closed with
 *    CHECKOUT_PENDING_TIMEOUT_UNFROZEN. The implementer must not pick a value.
 *  - expired pending => abandoned + explicit recovery required (no retry).
 */
export type CheckoutAttemptStatus = 'pending' | 'succeeded' | 'failed' | 'conflict' | 'abandoned';

export interface PersistedCheckoutAttempt {
  readonly status: CheckoutAttemptStatus;
  /** Local payment-intent identity for the integration chain (checkout attempt id). */
  readonly attemptId?: string | null;
  readonly fingerprint: string;
  readonly orderId: string | null;
  readonly orderNo: string | null;
  readonly resultDigest: string | null;
  readonly errorCode: string | null;
  readonly expiresAt: string | null; // ISO-8601; null means no window persisted
}

export interface CheckoutAttemptConfig {
  /**
   * Explicit pending window in milliseconds. MUST come from a frozen decision.
   * undefined / null / non-positive => fail closed (UNFROZEN).
   */
  readonly pendingTimeoutMs?: number | null;
}

export type CheckoutAttemptDecision =
  | { readonly action: 'PROCEED' }
  | {
      readonly action: 'REPLAY_SUCCESS';
      readonly orderId: string;
      readonly orderNo: string | null;
      readonly resultDigest: string | null;
      readonly attemptId: string | null;
    }
  | { readonly action: 'REPLAY_ERROR'; readonly errorCode: string }
  | { readonly action: 'CONFLICT' }
  | { readonly action: 'RECOVER_PENDING' }
  | { readonly action: 'ABANDON_PENDING' };

function fail(code: string, message: string): never {
  throw new RequestHashV2Error(code, message);
}

/**
 * Decide the idempotency action for a checkout request.
 * @param existing   persisted attempt for (buyer_ref, idempotency_key), or null
 * @param fingerprint current canonical request fingerprint
 * @param config      explicit pending-timeout config (no default)
 * @param nowMs       current epoch ms (injected; pure function)
 */
export function decideCheckoutAttempt(
  existing: PersistedCheckoutAttempt | null,
  fingerprint: string,
  config: CheckoutAttemptConfig,
  nowMs: number,
): CheckoutAttemptDecision {
  if (existing === null) return { action: 'PROCEED' };

  // Different fingerprint under the same (buyer_ref, idempotency_key) is ALWAYS
  // a conflict, regardless of status — never silently return the first result.
  if (existing.fingerprint !== fingerprint) return { action: 'CONFLICT' };

  switch (existing.status) {
    case 'succeeded': {
      // A succeeded attempt must carry an order id (immutable result). Replay
      // returns the stored digest; NO plaintext token is ever re-issued here.
      if (!existing.orderId) {
        fail('ATTEMPT_INCONSISTENT', 'succeeded attempt has no orderId');
      }
      return {
        action: 'REPLAY_SUCCESS',
        orderId: existing.orderId,
        orderNo: existing.orderNo,
        resultDigest: existing.resultDigest,
        attemptId: existing.attemptId ?? null,
      };
    }
    case 'failed':
      return { action: 'REPLAY_ERROR', errorCode: existing.errorCode ?? 'CHECKOUT_FAILED' };
    case 'conflict':
      return { action: 'CONFLICT' };
    case 'abandoned':
      // Abandoned requires explicit recovery; never auto-retry.
      return { action: 'ABANDON_PENDING' };
    case 'pending': {
      const window = config.pendingTimeoutMs;
      if (typeof window !== 'number' || !Number.isFinite(window) || window <= 0) {
        // Fail closed: D-4 timeout value is not frozen. Do not invent one.
        fail(
          'CHECKOUT_PENDING_TIMEOUT_UNFROZEN',
          'pending timeout not frozen; explicit config required',
        );
      }
      if (!existing.expiresAt) {
        // No persisted expiry cannot be evaluated safely.
        fail('ATTEMPT_EXPIRY_MISSING', 'pending attempt has no expires_at');
      }
      const expiryMs = Date.parse(existing.expiresAt);
      if (!Number.isFinite(expiryMs)) {
        fail('ATTEMPT_EXPIRY_INVALID', 'pending attempt expires_at is not ISO-8601');
      }
      if (nowMs >= expiryMs) return { action: 'ABANDON_PENDING' };
      // Still within an explicitly-frozen window: same fingerprint may resume.
      return { action: 'RECOVER_PENDING' };
    }
    default:
      return fail('ATTEMPT_STATUS_UNKNOWN', 'unknown checkout attempt status');
  }
}

/** The error code surfaced when pending recovery is attempted without a frozen window. */
export const PENDING_TIMEOUT_DECISION_ERROR = 'CHECKOUT_PENDING_TIMEOUT_UNFROZEN';
