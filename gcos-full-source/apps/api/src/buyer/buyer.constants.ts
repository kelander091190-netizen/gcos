/** S1 Buyer / Guest identity constants. Approved values from FOUNDER_DECISIONS_FINAL.md D-2. */

export const BUYER_SESSION_COOKIE = 'gcos_buyer_session';
export const BUYER_CSRF_COOKIE = 'gcos_buyer_csrf';

/** D-2: temporary credential absolute lifetime = 30 days. */
export const BUYER_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** D-2: claim token lifetime = 30 minutes. */
export const BUYER_CLAIM_TOKEN_TTL_MS = 30 * 60 * 1000;
/** D-2: verification code lifetime = 10 minutes. */
export const BUYER_CLAIM_CODE_TTL_MS = 10 * 60 * 1000;
/** D-2: one code may be attempted at most five times. */
export const BUYER_CLAIM_MAX_ATTEMPTS = 5;
/** D-2: five claim attempts per order per hour. */
export const BUYER_CLAIM_ORDER_LIMIT = 5;
/** D-2: twenty claim attempts per IP per hour. */
export const BUYER_CLAIM_IP_LIMIT = 20;
export const BUYER_CLAIM_WINDOW_MS = 60 * 60 * 1000;

export const BUYER_RISK_ACTIVE = 'active';
export const BUYER_RISK_REVIEW = 'review';
export const BUYER_RISK_BLOCKED = 'blocked';

export const BUYER_REF_PATTERN = /^guest_[0-9A-HJKMNP-TV-Z]{26}$/;
export const TOKEN_HASH_PATTERN = /^[0-9a-f]{64}$/;
/** base64url of 32 CSPRNG bytes is 43 characters; allow a conservative upper bound. */
export const OPAQUE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43,128}$/;
