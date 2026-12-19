import { describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import { AUDIT_SOURCES, AuditQueryService, buildAuditQuery, toAuditRecord } from './audit-query';

describe('SEC-005 unified audit retrieval', () => {
  it('registers the existing audit tables with a stable id set', () => {
    expect(AUDIT_SOURCES.map((s) => s.id)).toEqual([
      'platform_audit_log',
      'ops_audit_entry',
      'identity_access_audit',
      'provider_webhook_audit',
    ]);
    for (const source of AUDIT_SOURCES) expect(source.select).toContain(`FROM ${source.table}`);
  });

  it('builds a parameterized UNION query with no inlined filter values', () => {
    const { sql, params } = buildAuditQuery({
      sources: ['ops_audit_entry', 'platform_audit_log'],
      tenantId: '01J0000000000000000000000A',
      actorScope: 'PLATFORM',
      from: new Date('2026-01-01T00:00:00Z'),
      limit: 25,
    });
    expect(sql).toContain('UNION ALL');
    expect(sql).toContain('$1::text IS NULL');
    expect(sql).toContain('ORDER BY u.occurred_at DESC');
    expect(sql).not.toContain('01J0000000000000000000000A');
    expect(params[0]).toBe('01J0000000000000000000000A');
    expect(params[1]).toBe('PLATFORM');
    expect(params[8]).toBe(25);
  });

  it('rejects invalid bounds before any DB work', () => {
    expect(() => buildAuditQuery({ limit: 0 })).toThrow('AUDIT_LIMIT_INVALID');
    expect(() => buildAuditQuery({ limit: 201 })).toThrow('AUDIT_LIMIT_INVALID');
    expect(() => buildAuditQuery({ action: "x' OR 1=1--" })).toThrow('AUDIT_ACTION_INVALID');
    expect(() => buildAuditQuery({ sources: ['unknown'] })).toThrow('AUDIT_SOURCE_REQUIRED');
    expect(() => buildAuditQuery({
      from: new Date('2026-02-01T00:00:00Z'),
      to: new Date('2026-01-01T00:00:00Z'),
    })).toThrow('AUDIT_RANGE_INVALID');
  });

  it('supports keyset pagination with a validated cursor', () => {
    const { sql, params } = buildAuditQuery({
      cursor: { occurredAt: new Date('2026-06-01T00:00:00Z'), id: 'row-42' },
    });
    expect(sql).toContain('(u.occurred_at, u.id) < ($7, $8)');
    expect(params[7]).toBe('row-42');
    expect(() => buildAuditQuery({ cursor: { occurredAt: new Date(), id: "a' OR true" } })).toThrow('AUDIT_CURSOR_INVALID');
  });

  it('normalizes rows and maps the service result', async () => {
    const occurred = new Date('2026-06-01T00:00:00Z');
    const row = {
      source: 'ops_audit_entry', id: 'r1', tenant_id: null, actor_scope: 'PLATFORM',
      actor_id: 'actor-1', action: 'REPLAY', target_type: null, target_id: 't1',
      result: 'success', reason: null, request_id: 'req-1', occurred_at: occurred,
    };
    expect(toAuditRecord({ ...row, occurredAt: occurred })).toMatchObject({
      source: 'ops_audit_entry', actorScope: 'PLATFORM', requestId: 'req-1',
    });

    const seen: { sql: string; params: unknown[] }[] = [];
    const pool = {
      query: async (sql: string, params: unknown[]) => { seen.push({ sql, params }); return { rows: [row] }; },
    } as unknown as Pool;
    const service = new AuditQueryService(pool);
    const records = await service.search({ sources: ['ops_audit_entry'], limit: 3 });
    expect(records).toHaveLength(1);
    expect(records[0].occurredAt).toEqual(occurred);
    expect(seen[0].params[8]).toBe(3);
  });
});
