import { describe, expect, it } from 'vitest';
import {
  evaluateFinanceExport,
  FINANCE_EXPORT_HEADER,
  type FinanceExportScope,
} from './finance-export';
import type { FinancialObservationRowView } from '../observation/financial-observation.types';

function row(overrides: Partial<FinancialObservationRowView> = {}): FinancialObservationRowView {
  return {
    observationId: '01JTESTOBSERVATION00000000001',
    ownerScope: 'PLATFORM',
    tenantId: null,
    accountCode: 'REVENUE',
    sourceEventId: '01JTESTEVENT00000000000001',
    amountMinor: '12345',
    currency: 'USD',
    providerReference: null,
    payloadSha256: 'a'.repeat(64),
    observedAt: '2026-12-01T00:00:00.000Z',
    factMode: 'SIMULATED_MOCK_ONLY',
    ...overrides,
  };
}

function scope(overrides: Partial<FinanceExportScope> = {}): FinanceExportScope {
  return {
    period: '2026-12',
    periodState: 'LOCKED',
    rows: [row()],
    generatedAt: '2026-12-19T00:00:00.000Z',
    ...overrides,
  };
}

describe('FIN-005 finance export (observation-only, period-locked)', () => {
  it('rejects an invalid accounting period', () => {
    const v = evaluateFinanceExport(scope({ period: '2026-13' }));
    expect(v).toMatchObject({ allowed: false, code: 'FINANCE_EXPORT_PERIOD_INVALID' });
  });

  it('rejects export while the period is OPEN', () => {
    const v = evaluateFinanceExport(scope({ periodState: 'OPEN' }));
    expect(v).toMatchObject({ allowed: false, code: 'FINANCE_EXPORT_PERIOD_OPEN' });
  });

  it('allows LOCKED and CLOSED periods', () => {
    expect(evaluateFinanceExport(scope({ periodState: 'LOCKED' })).allowed).toBe(true);
    expect(evaluateFinanceExport(scope({ periodState: 'CLOSED' })).allowed).toBe(true);
  });

  it('rejects an empty scope', () => {
    const v = evaluateFinanceExport(scope({ rows: [] }));
    expect(v).toMatchObject({ allowed: false, code: 'FINANCE_EXPORT_EMPTY' });
  });

  it('produces deterministic CSV with header and fact-mode label', () => {
    const v = evaluateFinanceExport(scope());
    expect(v.allowed).toBe(true);
    if (!v.allowed) return;
    const lines = v.csv.split('\r\n').filter(Boolean);
    expect(lines[0]).toBe(FINANCE_EXPORT_HEADER);
    expect(lines).toHaveLength(2);
    expect(v.csv).toContain('SIMULATED_MOCK_ONLY');
    expect(v.csv.endsWith('\r\n')).toBe(true);
    // determinism
    expect(evaluateFinanceExport(scope())).toEqual(v);
  });

  it('escapes CSV special characters in provider reference', () => {
    const v = evaluateFinanceExport(
      scope({ rows: [row({ providerReference: 'a,b"c\nd' })] }),
    );
    expect(v.allowed).toBe(true);
    if (!v.allowed) return;
    expect(v.csv).toContain('"a,b""c\nd"');
  });

  it('aggregates fact mode to UNVERIFIED for mixed rows', () => {
    const v = evaluateFinanceExport(
      scope({
        rows: [row(), row({ factMode: 'OBSERVATION_ONLY', observationId: 'b'.repeat(26) })],
      }),
    );
    expect(v.allowed).toBe(true);
    if (!v.allowed) return;
    expect(v.factMode).toBe('UNVERIFIED');
  });
});
