import { Injectable } from '@nestjs/common';

/**
 * Phase 21B+22 Workstream C — server-side conditional query over the
 * authoritative platform audit list.
 *
 * The frozen SECURITY DEFINER function `gcos_platform_audit_list(token, limit)`
 * remains the single source of audit rows and is called with the authenticated
 * platform token hash. This service applies bounded, parameterized predicates
 * IN MEMORY to the returned append-only rows; it never relaxes the function's
 * authorization, never reads `platform_audit_log` directly, and never returns
 * more rows than the caller's `limit` (clamped 1..500, same as the function).
 *
 * All filters are optional. Unknown/malformed filter values fail closed to
 * "no match" rather than being ignored (which would widen results).
 */
export interface PlatformAuditQuery {
  limit?: number;
  offset?: number | string;
  sort?: string;
  actionType?: string;
  targetType?: string;
  actorRole?: string;
  result?: string;
  targetId?: string;
  from?: string; // ISO-8601 inclusive lower bound
  to?: string; // ISO-8601 inclusive upper bound
}

export interface PlatformAuditRow {
  id?: string;
  actor_user_id?: string;
  actor_role?: string;
  action_type?: string;
  target_type?: string;
  target_id?: string | null;
  reason?: string | null;
  result?: string;
  created_at?: string;
}

const VALID_RESULTS = new Set(['success', 'success', 'allowed', 'denied', 'failed', 'conflict']);
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

function clampLimit(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < 1) return 100;
  return Math.min(Math.floor(n), 500);
}

function clampOffset(value: unknown): number {
  if (value === undefined || value === null || value === '') return 0;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.floor(n);
}

function parseSort(value: unknown): 'asc' | 'desc' | null {
  if (value === undefined || value === null || value === '') return 'desc';
  const v = String(value).toLowerCase();
  return v === 'asc' || v === 'desc' ? v : null;
}

function isoMs(value: unknown): number | null {
  if (typeof value !== 'string' || !ISO_RE.test(value)) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

@Injectable()
export class PlatformAuditQueryService {
  /**
   * Filter authoritative audit rows. `rows` must be the raw JSON array returned
   * by `gcos_platform_audit_list` for the authenticated platform principal.
   */
  filter(rows: unknown, query: PlatformAuditQuery): PlatformAuditRow[] {
    const list = Array.isArray(rows) ? (rows as PlatformAuditRow[]) : [];
    const limit = clampLimit(query.limit);
    const offset = clampOffset(query.offset);
    const sort = parseSort(query.sort);
    const fromMs = query.from !== undefined ? isoMs(query.from) : null;
    const toMs = query.to !== undefined ? isoMs(query.to) : null;

    // A supplied but malformed time bound / sort must not silently widen the window.
    if (query.from !== undefined && fromMs === null) return [];
    if (query.to !== undefined && toMs === null) return [];
    if (sort === null) return [];
    if (query.result !== undefined && !VALID_RESULTS.has(String(query.result).toLowerCase())) {
      return [];
    }

    // The frozen DEFINER function returns at most 500 authoritative rows. If
    // that window is exhausted while a caller supplied predicates, filtering
    // locally could silently omit a matching row beyond the window. Fail
    // closed instead of returning a partial result.
    const hasPredicate =
      query.actionType !== undefined ||
      query.targetType !== undefined ||
      query.actorRole !== undefined ||
      query.result !== undefined ||
      query.targetId !== undefined ||
      query.from !== undefined ||
      query.to !== undefined;
    if (hasPredicate && list.length >= 500) return [];

    const lower = (v: unknown) => String(v ?? '').toLowerCase();
    const out = list.filter((row) => {
      if (query.actionType !== undefined && lower(row.action_type) !== lower(query.actionType)) {
        return false;
      }
      if (query.targetType !== undefined && lower(row.target_type) !== lower(query.targetType)) {
        return false;
      }
      if (query.actorRole !== undefined && lower(row.actor_role) !== lower(query.actorRole)) {
        return false;
      }
      if (query.result !== undefined && lower(row.result) !== lower(query.result)) {
        return false;
      }
      if (query.targetId !== undefined && String(row.target_id ?? '') !== String(query.targetId)) {
        return false;
      }
      const createdMs = isoMs(row.created_at);
      if (fromMs !== null) {
        if (createdMs === null || createdMs < fromMs) return false;
      }
      if (toMs !== null) {
        if (createdMs === null || createdMs > toMs) return false;
      }
      return true;
    });

    // Deterministic created_at ordering: newest first by default, oldest first
    // when explicitly requested. Still a pure predicate over the DEFINER set.
    out.sort((a, b) => {
      const cmp = String(a.created_at ?? '').localeCompare(String(b.created_at ?? ''));
      return sort === 'asc' ? cmp : -cmp;
    });
    return out.slice(offset, offset + limit);
  }
}
