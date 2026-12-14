import { RateLimitRule } from '../common/rate-limit/rate-limit-rule';

/** PAY-008 refund request edge protection; fail-closed like buyer checkout. */
export const BUYER_REFUND_REQUEST_RATE_LIMIT: RateLimitRule = {
  name: 'buyer-refund-request',
  limit: 20,
  windowMs: 5 * 60 * 1000,
  dimensions: ['ip', 'principal', 'business', 'endpoint'],
  failClosed: true,
};
