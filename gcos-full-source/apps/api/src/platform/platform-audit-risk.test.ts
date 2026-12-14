import { describe, it, expect } from 'vitest';
import { PlatformAuditQueryService, type PlatformAuditRow } from './platform-audit-query.service';
import { scoreRisks, assessSla, type RiskInput, type SlaInput } from './platform-risk-policy';

describe('PlatformAuditQueryService (server-side conditional query)', () => {
  const rows: PlatformAuditRow[] = [
    {
      id: 'a1',
      actor_role: 'PLATFORM_ADMIN',
      action_type: 'MERCHANT_STATUS_CHANGE',
      target_type: 'tenant',
      target_id: 'T1',
      result: 'success',
      created_at: '2026-12-01T10:00:00.000Z',
    },
    {
      id: 'a2',
      actor_role: 'PLATFORM_OWNER',
      action_type: 'REFUND_DECIDE',
      target_type: 'refund',
      target_id: 'R1',
      result: 'denied',
      created_at: '2026-12-02T10:00:00.000Z',
    },
    {
      id: 'a3',
      actor_role: 'PLATFORM_ADMIN',
      action_type: 'MERCHANT_STATUS_CHANGE',
      target_type: 'tenant',
      target_id: 'T2',
      result: 'failed',
      created_at: '2026-12-03T10:00:00.000Z',
    },
  ];
  const svc = new PlatformAuditQueryService();

  it('filters by actionType + targetType + result', () => {
    const out = svc.filter(rows, {
      actionType: 'MERCHANT_STATUS_CHANGE',
      targetType: 'tenant',
      result: 'success',
    });
    expect(out).toHaveLength(1);
    expect(out[0].id).toBe('a1');
  });

  it('filters by time window inclusive', () => {
    const out = svc.filter(rows, {
      from: '2026-12-02T00:00:00.000Z',
      to: '2026-12-03T23:59:59.000Z',
    });
    expect(out.map((r) => r.id)).toEqual(['a3', 'a2']);
  });

  it('malformed time bound / result fails closed to empty', () => {
    expect(svc.filter(rows, { from: 'not-a-date' })).toEqual([]);
    expect(svc.filter(rows, { result: 'DROP TABLE' })).toEqual([]);
  });

  it('clamps limit to 1..500 and never exceeds authoritative rows', () => {
    expect(svc.filter(rows, { limit: 0 })).toHaveLength(3); // default 100
    expect(svc.filter(rows, { limit: 9999 })).toHaveLength(3);
    expect(svc.filter(rows, { limit: 1 })).toHaveLength(1);
    expect(svc.filter('not-an-array', {})).toEqual([]);
  });

  it('supports deterministic offset and sort order', () => {
    expect(svc.filter(rows, { limit: 2, offset: 1 }).map((r) => r.id)).toEqual(['a2', 'a1']);
    expect(svc.filter(rows, { limit: 2, sort: 'asc' }).map((r) => r.id)).toEqual(['a1', 'a2']);
    expect(svc.filter(rows, { sort: 'sideways' })).toEqual([]);
  });

  it('fails closed when the 500-row authoritative window is exhausted under a predicate', () => {
    const full = Array.from({ length: 500 }, (_, i) => ({
      id: `w${i}`,
      action_type: 'MERCHANT_STATUS_CHANGE',
      created_at: '2026-12-09T00:00:00.000Z',
    }));
    expect(svc.filter(full, { actionType: 'MERCHANT_STATUS_CHANGE' })).toEqual([]);
    expect(svc.filter(full, {})).toHaveLength(100); // no predicate: safe bounded window
  });
});

describe('PlatformRiskPolicy (pure domain)', () => {
  const now = Date.parse('2026-12-09T12:00:00.000Z');

  it('aggregates per-tenant weight and escalates severity', () => {
    const items: RiskInput[] = [
      { kind: 'REFUND_UNKNOWN', tenant_id: 'T1', reference: 'R1' },
      { kind: 'REFUND_LEDGER_REVIEW', tenant_id: 'T1', reference: 'R2' },
      { kind: 'ORDER_ENTITLEMENT_MISSING', tenant_id: 'T2', reference: 'O1' },
    ];
    const scored = scoreRisks(items);
    expect(scored[0].tenant_id).toBe('T1');
    expect(scored[0].severity).toBe('HIGH'); // 30 + 20 = 50
    expect(scored.find((s) => s.reference === 'O1')?.severity).toBe('LOW');
  });

  it('single suspended merchant is HIGH; combined issues can reach CRITICAL', () => {
    const items: RiskInput[] = [
      { kind: 'MERCHANT_SUSPENDED', tenant_id: 'T1', reference: 'T1' },
      { kind: 'REFUND_UNKNOWN', tenant_id: 'T1', reference: 'R1' },
    ];
    const scored = scoreRisks(items);
    expect(scored.every((s) => s.severity === 'CRITICAL')).toBe(true); // 40 + 30 = 70
  });

  it('SLA never extends on updatedAt and stops on terminal states', () => {
    const base: SlaInput = {
      id: 'K1',
      kind: 'TICKET',
      status: 'OPEN',
      openedAt: '2026-12-09T00:00:00.000Z',
      updatedAt: '2026-12-09T11:59:00.000Z',
    };
    const track = assessSla(base, 'MEDIUM', now); // 48h SLA, 12h elapsed
    expect(track.state).toBe('ON_TRACK');
    expect(track.dueAt).toBe('2026-12-11T00:00:00.000Z');

    const terminal = assessSla({ ...base, status: 'RESOLVED' }, 'MEDIUM', now);
    expect(terminal.state).toBe('NONE');
  });

  it('SLA breaches and fails closed on malformed timestamps', () => {
    const breach = assessSla(
      {
        id: 'D1',
        kind: 'DISPUTE',
        status: 'UNDER_REVIEW',
        openedAt: '2026-12-08T00:00:00.000Z',
        updatedAt: '2026-12-09T00:00:00.000Z',
      },
      'CRITICAL', // 8h SLA, 36h elapsed
      now,
    );
    expect(breach.state).toBe('BREACHED');

    const bad = assessSla(
      { id: 'D2', kind: 'DISPUTE', status: 'OPEN', openedAt: 'garbage', updatedAt: 'garbage' },
      'LOW',
      now,
    );
    expect(bad.state).toBe('BREACHED');
    expect(bad.reason).toContain('fails closed');
  });
});
