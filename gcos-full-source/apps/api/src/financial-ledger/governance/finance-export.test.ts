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

/**
 * P0-02 CSV formula-injection mitigation. Untrusted text cells that begin with
 * a formula trigger (after optional whitespace/control chars) are prefixed
 * with a single quote; RFC 4180 escaping is preserved; numeric amount_minor is
 * strictly validated so a legitimate negative is NOT broken.
 */
/** Extract the RAW (still-escaped) CSV token of one column from the data row.
 *  Quoted fields with embedded commas/quotes/CRLF are kept intact so escaping
 *  can be asserted directly. */
function rawCell(csv: string, colIndex: number): string {
  const rows = csv.split('\r\n');
  const dataRow = rows.slice(1).join('\r\n'); // rejoin in case a quoted field had CRLF
  const tokens: string[] = [];
  let token = '';
  let quoted = false;
  for (let i = 0; i < dataRow.length; i++) {
    const ch = dataRow[i];
    if (quoted) {
      token += ch;
      if (ch === '"') {
        if (dataRow[i + 1] === '"') { token += '"'; i++; }
        else quoted = false;
      }
    } else if (ch === '"') {
      token += ch; quoted = true;
    } else if (ch === ',') {
      tokens.push(token); token = '';
    } else if (ch === '\r' || ch === '\n') {
      // End of the data row (a quoted CRLF would have been consumed above).
      tokens.push(token); token = '';
      break;
    } else {
      token += ch;
    }
  }
  tokens.push(token);
  return tokens[colIndex];
}

function cellFor(payload: string): string {
  const v = evaluateFinanceExport(scope({ rows: [row({ providerReference: payload })] }));
  if (!v.allowed) throw new Error('export unexpectedly rejected');
  // provider_reference is column index 8 in the header.
  return rawCell(v.csv, 8);
}

describe('P0-02 CSV formula injection mitigation', () => {
  it('neutralises =SUM(...)', () => {
    expect(cellFor('=SUM(A1:A9)')).toBe("'=SUM(A1:A9)");
  });

  it('neutralises + and - and @ formula triggers', () => {
    expect(cellFor('+CMD')).toBe("'+CMD");
    expect(cellFor('-2+3')).toBe("'-2+3");
    expect(cellFor('@SUM')).toBe("'@SUM");
  });

  it('neutralises leading-space and control-char prefixed formulas', () => {
    // Contains a double quote -> RFC 4180 wrapping + doubled quotes, with the
    // formula guard prefix inside the quoted field.
    expect(cellFor('  =HYPERLINK("x")')).toBe('"\'  =HYPERLINK(""x"")"');
    expect(cellFor('\t=1+1')).toBe("'\t=1+1");
    expect(cellFor('\u0001@cmd')).toBe("'\u0001@cmd");
  });

  it('preserves quote/comma/CRLF escaping alongside the guard', () => {
    expect(cellFor('=a,b"c\r\nd')).toBe('"\'=a,b""c\r\nd"');
    expect(cellFor('a,b"c\nd')).toBe('"a,b""c\nd"');
  });

  it('leaves ordinary text untouched', () => {
    expect(cellFor('INVOICE-2026')).toBe('INVOICE-2026');
    expect(cellFor('provider_abc')).toBe('provider_abc');
  });

  it('preserves a legitimate NEGATIVE amount_minor verbatim', () => {
    const v = evaluateFinanceExport(scope({ rows: [row({ amountMinor: '-12345' })] }));
    expect(v.allowed).toBe(true);
    if (!v.allowed) return;
    const dataLine = v.csv.split('\r\n')[1];
    expect(dataLine.split(',')[6]).toBe('-12345'); // no apostrophe prefix
  });

  it('retains a positive amount_minor verbatim', () => {
    const v = evaluateFinanceExport(scope({ rows: [row({ amountMinor: '0' })] }));
    expect(v.allowed).toBe(true);
    if (!v.allowed) return;
    expect(v.csv.split('\r\n')[1].split(',')[6]).toBe('0');
  });

  it('rejects a malformed / formula-looking amount_minor instead of emitting it', () => {
    for (const bad of ['=SUM(A1)', '1,2', '12.5', 'abc', '--1', '']) {
      const v = evaluateFinanceExport(scope({ rows: [row({ amountMinor: bad })] }));
      expect(v).toMatchObject({ allowed: false, code: 'FINANCE_EXPORT_INVALID_AMOUNT' });
    }
  });

  it('guards other untrusted text fields (account_code, source_event_id)', () => {
    const v = evaluateFinanceExport(
      scope({ rows: [row({ accountCode: '=1+1', sourceEventId: '@cmd' })] }),
    );
    expect(v.allowed).toBe(true);
    if (!v.allowed) return;
    const cols = v.csv.split('\r\n')[1].split(',');
    expect(cols[4]).toBe("'=1+1"); // account_code
    expect(cols[5]).toBe("'@cmd"); // source_event_id
  });
});
