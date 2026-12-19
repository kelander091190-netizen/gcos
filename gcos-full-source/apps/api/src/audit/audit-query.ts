/**
 * SEC-005 - unified audit log retrieval.
 *
 * Builds ONE parameterized, RLS-respecting query across the audit tables that
 * already exist in infrastructure/db. No new table and no new permission is
 * introduced: the query runs as the connected role, so each source's existing
 * RLS policy decides visibility. Callers may narrow `sources` to the set their
 * role can SELECT (e.g. merchant paths must not include platform_audit_log).
 *
 * Output is normalized to a single AuditRecord shape; reasoning/action strings
 * are returned raw but callers should pass them through output-guard helpers
 * when rendering.
 */

import type { Pool } from 'pg';

export type AuditScope = 'PLATFORM' | 'MERCHANT' | 'BUYER' | 'SYSTEM';

export interface AuditRecord {
  readonly source: string;
  readonly id: string;
  readonly tenantId: string | null;
  readonly actorScope: AuditScope;
  readonly actorId: string | null;
  readonly action: string;
  readonly targetType: string | null;
  readonly targetId: string | null;
  readonly result: string | null;
  readonly reason: string | null;
  readonly requestId: string | null;
  readonly occurredAt: Date;
}

export interface AuditSource {
  readonly id: string;
  readonly table: string;
  /** SELECT expression list producing the normalized columns (no WHERE). */
  readonly select: string;
  readonly defaultScopes: readonly AuditScope[];
}

/** Explicit registry. Adding a source is a reviewed act, not a dynamic scan. */
export const AUDIT_SOURCES: readonly AuditSource[] = [
  {
    id: 'platform_audit_log',
    table: 'public.platform_audit_log',
    defaultScopes: ['PLATFORM'],
    select: `SELECT 'platform_audit_log'::text AS source,
                    a.id::text AS id,
                    NULL::text AS tenant_id,
                    'PLATFORM'::text AS actor_scope,
                    a.actor_user_id::text AS actor_id,
                    a.action_type AS action,
                    a.target_type AS target_type,
                    a.target_id::text AS target_id,
                    a.result AS result,
                    a.reason AS reason,
                    NULL::text AS request_id,
                    a.created_at AS occurred_at
               FROM public.platform_audit_log a`,
  },
  {
    id: 'ops_audit_entry',
    table: 'public.ops_audit_entry',
    defaultScopes: ['PLATFORM', 'MERCHANT', 'BUYER', 'SYSTEM'],
    select: `SELECT 'ops_audit_entry'::text AS source,
                    a.id::text AS id,
                    NULL::text AS tenant_id,
                    a.actor_scope AS actor_scope,
                    a.actor_id::text AS actor_id,
                    a.action AS action,
                    NULL::text AS target_type,
                    a.target::text AS target_id,
                    a.result AS result,
                    a.reason AS reason,
                    a.request_id::text AS request_id,
                    a.created_at AS occurred_at
               FROM public.ops_audit_entry a`,
  },
  {
    id: 'identity_access_audit',
    table: 'public.identity_access_audit',
    defaultScopes: ['MERCHANT'],
    select: `SELECT 'identity_access_audit'::text AS source,
                    a.id::text AS id,
                    a.tenant_id::text AS tenant_id,
                    'MERCHANT'::text AS actor_scope,
                    a.actor_ref::text AS actor_id,
                    a.action AS action,
                    'identity'::text AS target_type,
                    COALESCE(a.object_id::text, a.case_id::text) AS target_id,
                    a.result AS result,
                    a.purpose AS reason,
                    NULL::text AS request_id,
                    a.created_at AS occurred_at
               FROM public.identity_access_audit a`,
  },
  {
    id: 'provider_webhook_audit',
    table: 'public.provider_webhook_audit',
    defaultScopes: ['SYSTEM'],
    select: `SELECT 'provider_webhook_audit'::text AS source,
                    a.id::text AS id,
                    a.tenant_id::text AS tenant_id,
                    'SYSTEM'::text AS actor_scope,
                    a.provider_id::text AS actor_id,
                    a.event_type AS action,
                    'provider_webhook'::text AS target_type,
                    a.provider_event_id::text AS target_id,
                    a.processing_status AS result,
                    NULL::text AS reason,
                    NULL::text AS request_id,
                    a.observed_at AS occurred_at
               FROM public.provider_webhook_audit a`,
  },
];

export interface AuditQuery {
  readonly sources?: readonly string[];
  readonly tenantId?: string;
  readonly actorScope?: AuditScope;
  readonly actorId?: string;
  readonly action?: string;
  readonly from?: Date;
  readonly to?: Date;
  readonly limit?: number;
  /** Keyset cursor: return rows strictly older than this (occurred_at, id). */
  readonly cursor?: { readonly occurredAt: Date; readonly id: string };
}

export interface BuiltAuditQuery {
  readonly sql: string;
  readonly params: unknown[];
}

const ACTION_RE = /^[A-Za-z0-9_.%:*-]{1,128}$/;
const ID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;

/** Validate bounds and build the SQL. Throws before touching the pool. */
export function buildAuditQuery(query: AuditQuery): BuiltAuditQuery {
  const limit = query.limit ?? 50;
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new Error('AUDIT_LIMIT_INVALID');
  if (query.action && !ACTION_RE.test(query.action)) throw new Error('AUDIT_ACTION_INVALID');
  if (query.tenantId && !ID_RE.test(query.tenantId)) throw new Error('AUDIT_TENANT_INVALID');
  if (query.actorId && !ID_RE.test(query.actorId)) throw new Error('AUDIT_ACTOR_INVALID');
  if (query.from && query.to && query.from.getTime() > query.to.getTime()) throw new Error('AUDIT_RANGE_INVALID');
  if (query.cursor && !ID_RE.test(query.cursor.id)) throw new Error('AUDIT_CURSOR_INVALID');

  const requested = query.sources ?? AUDIT_SOURCES.map((s) => s.id);
  const selected = AUDIT_SOURCES.filter((s) => requested.includes(s.id));
  if (selected.length === 0) throw new Error('AUDIT_SOURCE_REQUIRED');

  const union = selected.map((s) => s.select).join('\n  UNION ALL\n  ');
  const params: unknown[] = [
    query.tenantId ?? null,
    query.actorScope ?? null,
    query.actorId ?? null,
    query.action ?? null,
    query.from ?? null,
    query.to ?? null,
    query.cursor?.occurredAt ?? null,
    query.cursor?.id ?? null,
    limit,
  ];
  const sql = `SELECT u.source, u.id, u.tenant_id, u.actor_scope, u.actor_id,
                      u.action, u.target_type, u.target_id, u.result, u.reason,
                      u.request_id, u.occurred_at
                 FROM (
  ${union}
                 ) u
                WHERE ($1::text IS NULL OR u.tenant_id = $1)
                  AND ($2::text IS NULL OR u.actor_scope = $2)
                  AND ($3::text IS NULL OR u.actor_id = $3)
                  AND ($4::text IS NULL OR u.action LIKE $4)
                  AND ($5::timestamptz IS NULL OR u.occurred_at >= $5)
                  AND ($6::timestamptz IS NULL OR u.occurred_at <= $6)
                  AND ($7::timestamptz IS NULL OR (u.occurred_at, u.id) < ($7, $8))
                ORDER BY u.occurred_at DESC, u.id DESC
                LIMIT $9::int`;
  return { sql, params };
}

/** Map a pg row into the normalized shape (defensive on unexpected NULLs). */
export function toAuditRecord(row: Record<string, unknown>): AuditRecord {
  return {
    source: String(row.source),
    id: String(row.id),
    tenantId: row.tenant_id == null ? null : String(row.tenant_id),
    actorScope: String(row.actor_scope) as AuditScope,
    actorId: row.actor_id == null ? null : String(row.actor_id),
    action: String(row.action),
    targetType: row.target_type == null ? null : String(row.target_type),
    targetId: row.target_id == null ? null : String(row.target_id),
    result: row.result == null ? null : String(row.result),
    reason: row.reason == null ? null : String(row.reason),
    requestId: row.request_id == null ? null : String(row.request_id),
    occurredAt: row.occurredAt instanceof Date ? row.occurredAt : new Date(String(row.occurred_at)),
  };
}

export class AuditQueryService {
  constructor(private readonly pool: Pool) {}

  async search(query: AuditQuery): Promise<AuditRecord[]> {
    const built = buildAuditQuery(query);
    const result = await this.pool.query(built.sql, built.params);
    return result.rows.map((row) => toAuditRecord({ ...row, occurredAt: row.occurred_at }));
  }
}
