/** SEC-005: platform audit query builder. No client-controlled tenant/scope. */
export const AUDIT_SOURCE_IDS = [
  'platform_audit_log',
  'ops_audit_entry',
  'identity_access_audit',
  'provider_webhook_audit',
] as const;

export interface AuditSearchFilters {
  readonly sources?: readonly string[];
  readonly action?: string;
  readonly from?: string;
  readonly to?: string;
  readonly limit?: number;
  readonly cursorAt?: string;
  readonly cursorId?: string;
}

/** Only allowlisted sources are sent; keyset cursor is always paired. */
export function buildAuditSearchPath(filters: AuditSearchFilters = {}): string {
  const params = new URLSearchParams();
  const sources = (filters.sources ?? AUDIT_SOURCE_IDS).filter((id) =>
    (AUDIT_SOURCE_IDS as readonly string[]).includes(id),
  );
  for (const source of sources) params.append('sources', source);
  if (filters.action) params.set('action', filters.action);
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  if (filters.limit) params.set('limit', String(Math.min(200, Math.max(1, filters.limit))));
  if (filters.cursorAt && filters.cursorId) {
    params.set('cursor_at', filters.cursorAt);
    params.set('cursor_id', filters.cursorId);
  }
  return `/platform/ops/audit/search?${params.toString()}`;
}
