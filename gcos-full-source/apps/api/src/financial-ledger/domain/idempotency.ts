export interface IdempotencyKey {
  readonly scope: string;
  readonly tenantId: string | null;
  readonly key: string;
}

export interface IdempotencyRecord {
  readonly idempotencyKey: IdempotencyKey;
  readonly requestHash: string;
  readonly firstEventId: string;
  readonly firstJournalId: string | null;
  readonly outcome:
    'INSERTED' | 'DUPLICATE_NOOP' | 'FINANCIAL_IDEMPOTENCY_CONFLICT' | 'NEEDS_REVIEW';
}

export type IdempotencyDecision =
  | { readonly kind: 'INSERT' }
  | { readonly kind: 'DUPLICATE_NOOP'; readonly journalId: string | null }
  | { readonly kind: 'FINANCIAL_IDEMPOTENCY_CONFLICT'; readonly firstDigest: string };

/**
 * PostgreSQL treats NULLs as distinct in unique indexes. Platform-level keys
 * therefore collapse tenant_id IS NULL to the empty string, matching the
 * COALESCE(tenant_id, '') unique index in Migration 0024.
 */
export function idempotencyTenantValue(tenantId: string | null): string {
  return tenantId ?? '';
}

export function idempotencyIndexIdentity(key: IdempotencyKey): string {
  return `${key.scope}:${idempotencyTenantValue(key.tenantId)}:${key.key}`;
}

export function evaluateIdempotency(
  existing: IdempotencyRecord | null,
  incomingRequestHash: string,
): IdempotencyDecision {
  if (!existing) return { kind: 'INSERT' };
  if (existing.requestHash === incomingRequestHash) {
    return { kind: 'DUPLICATE_NOOP', journalId: existing.firstJournalId };
  }
  return {
    kind: 'FINANCIAL_IDEMPOTENCY_CONFLICT',
    firstDigest: existing.requestHash,
  };
}
