import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AUDIT_SOURCE_IDS, buildAuditSearchPath } from './audit-search-path';

const read = (name: string) =>
  readFileSync(resolve(process.cwd(), 'src/app/platform/(console)/audit', name), 'utf8');

describe('SEC-005 platform audit console wiring', () => {
  it('builds a parameterized path with allowlisted sources', () => {
    const path = buildAuditSearchPath({
      sources: ['ops_audit_entry', 'not_a_source'],
      action: 'SLA_%',
      limit: 999,
      cursorAt: '2026-01-01T00:00:00.000Z',
      cursorId: '01J00000000000000000000001',
    });
    expect(path).toContain('/platform/ops/audit/search?');
    expect(path).toContain('sources=ops_audit_entry');
    expect(path).not.toContain('not_a_source');
    expect(path).toContain('action=SLA_%25');
    expect(path).toContain('limit=200');
    expect(path).toContain('cursor_at=2026-01-01T00%3A00%3A00.000Z');
    expect(path).toContain('cursor_id=01J00000000000000000000001');
  });

  it('defaults to all four reviewed sources', () => {
    const path = buildAuditSearchPath();
    for (const source of AUDIT_SOURCE_IDS) expect(path).toContain(`sources=${source}`);
  });

  it('page and panel call the real API and no longer render static demo rows', () => {
    const page = read('page.tsx');
    const panel = read('AuditSearchPanel.tsx');
    expect(page).toContain('AuditSearchPanel');
    expect(page).not.toContain('SimpleTablePageView');
    expect(page).not.toContain('auditPage');
    expect(panel).toContain('buildAuditSearchPath');
    expect(panel).toContain('apiGet');
    expect(panel).toContain('request_id');
    expect(panel).not.toContain('今日事件');
  });
});
