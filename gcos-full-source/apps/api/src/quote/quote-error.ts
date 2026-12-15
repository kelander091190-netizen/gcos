import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { apiError, ApiErrorCode } from '../common/api-error';

/**
 * Quote-service error mapping (S1-B).
 *
 * FROZEN RULE (OPEN-3 + D3, founder-approved): SQLSTATE -> ErrorCode resolution
 * stays in the Quote service layer's CONCRETE business context, NEVER in the
 * global exception filter. In particular:
 *  - `22023` is shared by 11+ distinct errors in 0013. It must NOT be mapped to
 *    409 by SQLSTATE alone. We require SQLSTATE + exact stable message.
 *  - `QUOTE_AMOUNT_MISMATCH` (422) is a DISTINCT code from
 *    `QUOTE_IDEMPOTENCY_CONFLICT` (409); no broad mapping may conflate them.
 *  - `P0002`, `23505`, timeouts and connection failures are NOT 409.
 */

/** Shape of a node-postgres error we care about. */
interface PgLikeError {
  code?: unknown;
  message?: unknown;
  detail?: unknown;
}

function asPgError(e: unknown): PgLikeError | null {
  return e && typeof e === 'object' ? (e as PgLikeError) : null;
}

const SQLSTATE_IDEMPOTENCY_CONFLICT = '22023';
const MSG_IDEMPOTENCY_CONFLICT = 'QUOTE_IDEMPOTENCY_CONFLICT';
const DETAIL_SAME_HASH_DIFF_CONTENT = 'gcos:quote_access:same_hash_different_content';

/** Stable marker for the amount-mismatch RAISE to be added by the (pending)
 *  DB increment patch. Detection is double-condition to avoid conflation. */
const MSG_AMOUNT_MISMATCH = 'QUOTE_AMOUNT_MISMATCH';
const SQLSTATE_AMOUNT_MISMATCH = '22023';

/**
 * PRIMARY gate for 409: SQLSTATE 22023 AND exact message. A dedicated DETAIL
 * marker is an accepted secondary signal (if a message wrapper is introduced).
 * A bare 22023 (e.g. QUOTE_ACCESS_INVALID) never reaches 409.
 */
export function isQuoteIdempotencyConflict(e: unknown): boolean {
  const d = asPgError(e);
  if (!d) return false;
  if (d.code === SQLSTATE_IDEMPOTENCY_CONFLICT && d.message === MSG_IDEMPOTENCY_CONFLICT) {
    return true;
  }
  return d.detail === DETAIL_SAME_HASH_DIFF_CONTENT;
}

/** Amount mismatch (422): SQLSTATE 22023 + exact QUOTE_AMOUNT_MISMATCH message.
 *  Deliberately independent of the 409 gate — never a broad SQLSTATE match. */
export function isQuoteAmountMismatch(e: unknown): boolean {
  const d = asPgError(e);
  if (!d) return false;
  return d.code === SQLSTATE_AMOUNT_MISMATCH && d.message === MSG_AMOUNT_MISMATCH;
}

/** P0002 from the Quote facades is the uniform anti-enumeration NOT_FOUND. */
export function isQuoteNotFound(e: unknown): boolean {
  const d = asPgError(e);
  return !!d && d.code === 'P0002';
}

/**
 * Task #72: the approved_currency whitelist gate in packages/shared
 * (`assertCurrencyApproved`) throws a plain Error with an exact stable message.
 * Detecting it here (business context, never by SQLSTATE) lets the Quote path
 * return an explicit POLICY_NOT_ALLOWED refusal instead of an opaque 500.
 * Only the exact fail-closed text is admitted; no pg error carries it.
 */
const CURRENCY_NOT_APPROVED_RE = /^pricing_currency [A-Z]{3}: not approved \(fail-closed\)$/;

export function isCurrencyNotApproved(e: unknown): boolean {
  const d = asPgError(e);
  if (!d || d.code !== undefined) return false;
  return typeof d.message === 'string' && CURRENCY_NOT_APPROVED_RE.test(d.message);
}

/** 42501 tenant-context mismatch -> safe access denial, never 409. */
export function isTenantMismatch(e: unknown): boolean {
  const d = asPgError(e);
  return !!d && d.code === '42501';
}

/** A plain 22023 that is NOT one of the tagged business errors -> 400. */
export function isPlainValidationError(e: unknown): boolean {
  const d = asPgError(e);
  if (!d || d.code !== '22023') return false;
  return !isQuoteIdempotencyConflict(e) && !isQuoteAmountMismatch(e);
}

/** Build the JSON-envelope message the global filter parses for error.code. */
function envelope(code: ApiErrorCode, message: string, requestId: string): string {
  return JSON.stringify(apiError(code, message, requestId));
}

/**
 * Map a DB/service-layer error to a structured HttpException. Unknown errors
 * are logged by the caller's context and returned as INTERNAL_ERROR with NO
 * DB detail leaked to the client. Order of checks matters: the two precise
 * business errors are checked BEFORE the generic 22023 / P0002 rules.
 */
export function mapQuoteError(e: unknown, requestId: string): HttpException {
  // Already-mapped structured exceptions (thrown by the service's own guard
  // helpers) must pass through untouched — never re-map an HttpException to 500.
  if (e instanceof HttpException) return e;
  if (isQuoteIdempotencyConflict(e)) {
    return new ConflictException(
      envelope('QUOTE_IDEMPOTENCY_CONFLICT', '请求冲突，请重新发起操作', requestId),
    );
  }
  if (isQuoteAmountMismatch(e)) {
    return new UnprocessableEntityException(
      envelope('QUOTE_AMOUNT_MISMATCH', '订单金额与报价不一致，请重新获取报价后再试', requestId),
    );
  }
  if (isCurrencyNotApproved(e)) {
    // Explicit business refusal (fail-closed): the product currency is not in
    // approved_currency. Never fabricates approval, never leaks the whitelist.
    return new UnprocessableEntityException(
      envelope('POLICY_NOT_ALLOWED', '该币种未获批准，暂时无法创建报价', requestId),
    );
  }
  if (isTenantMismatch(e)) {
    return new ForbiddenException(envelope('TENANT_ACCESS_DENIED', '无权访问该资源', requestId));
  }
  if (isQuoteNotFound(e)) {
    // Uniform anti-enumeration: no resource-existence leak, no SQLSTATE echo.
    return new NotFoundException(envelope('NOT_FOUND', '请求的内容不存在或暂不可用', requestId));
  }
  if (isPlainValidationError(e)) {
    return new BadRequestException(envelope('VALIDATION_ERROR', '请求参数无效', requestId));
  }
  // 23505 (unexpected), timeouts, connection failures, unknown -> 500, no leak.
  return new HttpException(
    envelope('INTERNAL_ERROR', '服务暂时不可用，请稍后再试', requestId),
    500,
  );
}
