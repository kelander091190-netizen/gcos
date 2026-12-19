import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { filterAuditRows } from '../../../lib/audit-filters';
import type { AuditRow } from '../../../lib/platform-api';

const pageSource = readFileSync(resolve(process.cwd(), 'src/app/platform/audit/page.tsx'), 'utf8');

const rows: AuditRow[] = [
  {
    id: 'a1',
    actor_user_id: '01JACTOR00000000000000001',
    actor_role: 'PLATFORM_ADMIN',
    action_type: 'MERCHANT_STATUS_CHANGE',
    target_type: 'tenant',
    target_id: '01JTENANT00000000000000001',
    reason: '违规投诉核实',
    result: '{"from":"active","to":"suspended"}',
    created_at: '2026-01-02T00:00:00.000Z',
  },
  {
    id: 'a2',
    actor_user_id: '01JACTOR00000000000000002',
    actor_role: 'PLATFORM_OWNER',
    action_type: 'MERCHANT_REVIEW_DECIDED',
    target_type: 'tenant',
    target_id: '01JTENANT00000000000000002',
    reason: '申诉材料通过',
    result: 'APPROVED',
    created_at: '2026-01-01T00:00:00.000Z',
  },
];

describe('Platform audit filters', () => {
  it('matches actor / target / action independently and case-insensitively', () => {
    expect(
      filterAuditRows(rows, { actor: 'actor00000000000000001', target: '', action: '' }),
    ).toHaveLength(1);
    expect(
      filterAuditRows(rows, { actor: '', target: 'tenant00000000000000002', action: '' }),
    ).toHaveLength(1);
    expect(
      filterAuditRows(rows, { actor: '', target: '', action: 'merchant_status' }),
    ).toHaveLength(1);
  });

  it('combines filters with AND semantics and returns all rows when empty', () => {
    expect(
      filterAuditRows(rows, {
        actor: '01JACTOR00000000000000001',
        target: '01JTENANT00000000000000001',
        action: 'MERCHANT_STATUS_CHANGE',
      }),
    ).toEqual([rows[0]]);
    expect(filterAuditRows(rows, { actor: '', target: '', action: '' })).toEqual(rows);
  });

  it('does not widen visibility beyond the rows returned by the API', () => {
    expect(filterAuditRows(rows, { actor: 'not-present', target: '', action: '' })).toEqual([]);
  });

  it('uses the existing guarded API and displays the response request id', () => {
    expect(pageSource).toContain('platformApi.audit(200)');
    expect(pageSource).toContain('setRequestId(r.request_id)');
    expect(pageSource).toContain('Request ID');
    expect(pageSource).not.toMatch(/method:\s*'(POST|PUT|PATCH|DELETE)'/);
  });
});
