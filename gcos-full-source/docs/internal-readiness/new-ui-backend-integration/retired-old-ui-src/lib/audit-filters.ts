import type { AuditRow } from './platform-api';

export type AuditFilters = { actor: string; target: string; action: string };
export const EMPTY_AUDIT_FILTERS: AuditFilters = { actor: '', target: '', action: '' };

/** Client-side narrowing of an already-authorized /platform/audit response. */
export function filterAuditRows(rows: AuditRow[], filters: AuditFilters): AuditRow[] {
  const actor = filters.actor.trim().toLowerCase();
  const target = filters.target.trim().toLowerCase();
  const action = filters.action.trim().toLowerCase();
  return rows.filter((a) => {
    if (actor && !a.actor_user_id.toLowerCase().includes(actor)) return false;
    if (target && !(a.target_id ?? '').toLowerCase().includes(target)) return false;
    if (action && !a.action_type.toLowerCase().includes(action)) return false;
    return true;
  });
}
