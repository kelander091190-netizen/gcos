import { RateLimitRule } from '../common/rate-limit/rate-limit-rule';

/**
 * Redis-level protection for claim endpoints. The authoritative D-2 per-order
 * and per-IP limits are also enforced transactionally by buyer_claim_rate;
 * these rules add fail-closed edge protection without changing the shared
 * rate-limit implementation.
 */
export const BUYER_CLAIM_REQUEST_RATE_LIMIT: RateLimitRule = {
  name: 'buyer-claim-request',
  limit: 20,
  windowMs: 60 * 60 * 1000,
  dimensions: ['ip', 'endpoint'],
  failClosed: true,
};

export const BUYER_CLAIM_CONFIRM_RATE_LIMIT: RateLimitRule = {
  name: 'buyer-claim-confirm',
  limit: 20,
  windowMs: 60 * 60 * 1000,
  dimensions: ['ip', 'endpoint'],
  failClosed: true,
};

/** Buyer-trusted order creation edge protection; D-2 IP dimension is kept. */
export const BUYER_ORDER_CREATE_RATE_LIMIT: RateLimitRule = {
  name: 'buyer-order-create',
  limit: 20,
  windowMs: 5 * 60 * 1000,
  dimensions: ['ip', 'principal', 'business', 'endpoint'],
  failClosed: true,
};

/** D-7 checkout: independent bucket, unchanged buyer D-2 protected surface. */
export const BUYER_CHECKOUT_RATE_LIMIT: RateLimitRule = {
  name: 'buyer-checkout',
  limit: 20,
  windowMs: 5 * 60 * 1000,
  dimensions: ['ip', 'principal', 'business', 'endpoint'],
  failClosed: true,
};
