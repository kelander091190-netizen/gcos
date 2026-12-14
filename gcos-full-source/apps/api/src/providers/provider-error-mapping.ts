import { apiError, type ApiErrorCode } from '../common/api-error';
import type {
  ProviderCapability,
  ProviderError,
  ProviderFailureCode,
  ProviderId,
} from './provider.types';

/**
 * Phase33 unified Provider error taxonomy. Each category maps to a pre-existing
 * ProviderFailureCode (no new failure vocabulary). The raw Provider response is
 * NEVER copied into the returned ProviderError or the browser envelope: only a
 * fixed, category-level safe message is emitted.
 */
export const PROVIDER_ERROR_CATEGORIES = [
  'TIMEOUT',
  'TEMPORARY_UNAVAILABLE',
  'INVALID_ARGUMENT',
  'ACCOUNT_NOT_CONFIGURED',
  'CHARGEBACK',
  'RISK_BLOCK',
  'AUTHENTICATION_FAILED',
  'RATE_LIMITED',
  'UNKNOWN_STATE',
  'REFUND_UNSUPPORTED',
  'CORRIDOR_CURRENCY_UNSUPPORTED',
] as const;

export type ProviderErrorCategory = (typeof PROVIDER_ERROR_CATEGORIES)[number];

interface FailureMapping {
  readonly code: ProviderFailureCode;
  readonly retryable: boolean;
  readonly apiCode: ApiErrorCode;
  readonly safeMessage: string;
}

const MAPPINGS: Readonly<Record<ProviderErrorCategory, FailureMapping>> = {
  TIMEOUT: {
    code: 'PROVIDER_TIMEOUT_UNKNOWN',
    retryable: true,
    apiCode: 'PROVIDER_NOT_CONFIGURED',
    safeMessage: 'PROVIDER_REQUEST_TIMEOUT_UNKNOWN_OUTCOME',
  },
  TEMPORARY_UNAVAILABLE: {
    code: 'PROVIDER_ERROR',
    retryable: true,
    apiCode: 'PROVIDER_NOT_CONFIGURED',
    safeMessage: 'PROVIDER_TEMPORARILY_UNAVAILABLE',
  },
  INVALID_ARGUMENT: {
    code: 'INVALID_ARGUMENT',
    retryable: false,
    apiCode: 'PROVIDER_WEBHOOK_INVALID',
    safeMessage: 'PROVIDER_ARGUMENT_INVALID',
  },
  ACCOUNT_NOT_CONFIGURED: {
    code: 'NOT_CONFIGURED',
    retryable: false,
    apiCode: 'PROVIDER_NOT_CONFIGURED',
    safeMessage: 'PROVIDER_ACCOUNT_NOT_CONFIGURED',
  },
  CHARGEBACK: {
    code: 'PROVIDER_RESTRICTED',
    retryable: false,
    apiCode: 'PROVIDER_WEBHOOK_INVALID',
    safeMessage: 'PROVIDER_TRANSACTION_DISPUTED',
  },
  RISK_BLOCK: {
    code: 'PROVIDER_RESTRICTED',
    retryable: false,
    apiCode: 'PROVIDER_WEBHOOK_INVALID',
    safeMessage: 'PROVIDER_TRANSACTION_RESTRICTED',
  },
  AUTHENTICATION_FAILED: {
    code: 'PROVIDER_ERROR',
    retryable: false,
    apiCode: 'PROVIDER_NOT_CONFIGURED',
    safeMessage: 'PROVIDER_AUTHENTICATION_FAILED',
  },
  RATE_LIMITED: {
    code: 'PROVIDER_ERROR',
    retryable: true,
    apiCode: 'PROVIDER_NOT_CONFIGURED',
    safeMessage: 'PROVIDER_RATE_LIMITED',
  },
  UNKNOWN_STATE: {
    code: 'PROVIDER_TIMEOUT_UNKNOWN',
    retryable: true,
    apiCode: 'PROVIDER_NOT_CONFIGURED',
    safeMessage: 'PROVIDER_STATE_UNKNOWN',
  },
  REFUND_UNSUPPORTED: {
    code: 'UNSUPPORTED_BY_PROVIDER',
    retryable: false,
    apiCode: 'PROVIDER_NOT_CONFIGURED',
    safeMessage: 'PROVIDER_REFUND_UNSUPPORTED',
  },
  CORRIDOR_CURRENCY_UNSUPPORTED: {
    code: 'UNSUPPORTED_BY_PROVIDER',
    retryable: false,
    apiCode: 'PROVIDER_NOT_CONFIGURED',
    safeMessage: 'PROVIDER_CORRIDOR_OR_CURRENCY_UNSUPPORTED',
  },
};

/**
 * Build a non-authoritative ProviderError from a category. `rawProviderDetail`
 * is intentionally accepted and ignored so callers never have an excuse to
 * forward a Provider body verbatim; it is never stored or returned.
 */
export function classifyProviderFailure(input: {
  readonly category: ProviderErrorCategory;
  readonly providerId: ProviderId;
  readonly capability: ProviderCapability;
  readonly bindingId?: string;
  readonly rawProviderDetail?: unknown;
}): ProviderError {
  const mapping = MAPPINGS[input.category];
  return {
    code: mapping.code,
    providerId: input.providerId,
    capability: input.capability,
    ...(input.bindingId ? { bindingId: input.bindingId } : {}),
    retryable: mapping.retryable,
    authoritative: false,
    message: mapping.safeMessage,
  };
}

/** Browser-facing envelope. Exposes only a fixed category-level message. */
export function toProviderApiError(category: ProviderErrorCategory, requestId: string) {
  return apiError(MAPPINGS[category].apiCode, MAPPINGS[category].safeMessage, requestId);
}

/** Testable access to the retry policy without instantiating an error. */
export function isRetryableCategory(category: ProviderErrorCategory): boolean {
  return MAPPINGS[category].retryable;
}
