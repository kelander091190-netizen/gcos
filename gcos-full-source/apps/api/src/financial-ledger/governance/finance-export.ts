/**
 * FIN-005 — observation-only financial export scope + period-lock guard.
 *
 * This module deliberately performs NO ledger write and NO money movement.
 * It formats already-observed financial rows into a deterministic CSV and
 * refuses to produce an "exportable" result for a period that is not LOCKED or
 * CLOSED. Every exported row keeps its fact-mode label so a simulated record
 * can never be presented as a verified financial fact.
 */

import type {
  FinancialFactMode,
  FinancialObservationRowView,
} from '../observation/financial-observation.types';
import type { PeriodState } from '../domain/approval-and-period-lock';

export interface FinanceExportScope {
  readonly period: string;
  readonly periodState: PeriodState;
  readonly rows: readonly FinancialObservationRowView[];
  readonly generatedAt: string;
}

export type FinanceExportVerdict =
  | { readonly allowed: true; readonly csv: string; readonly rowCount: number; readonly factMode: FinancialFactMode }
  | { readonly allowed: false; readonly code: FinanceExportRejectCode; readonly message: string };

export type FinanceExportRejectCode =
  | 'FINANCE_EXPORT_PERIOD_INVALID'
  | 'FINANCE_EXPORT_PERIOD_OPEN'
  | 'FINANCE_EXPORT_EMPTY'
  | 'FINANCE_EXPORT_TOO_LARGE'
  | 'FINANCE_EXPORT_PAGINATION_FAILED'
  | 'FINANCE_EXPORT_INVALID_AMOUNT';

const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Page size for the observation cursor scan. Small enough to bound memory. */
export const FINANCE_EXPORT_PAGE_SIZE = 1000;
/** Hard cap on in-scope rows. Exceeding it is an explicit REJECTION, never a
 *  silent truncation. Keeps the whole export bounded in memory. */
export const FINANCE_EXPORT_MAX_ROWS = 100_000;
/** Safety bound on pages scanned, so a broken cursor cannot loop forever. */
export const FINANCE_EXPORT_MAX_PAGES = Math.ceil(FINANCE_EXPORT_MAX_ROWS / FINANCE_EXPORT_PAGE_SIZE) + 1;

/**
 * Deterministic CSV field escaping (RFC 4180 style, no locale dependence)
 * plus CSV formula-injection mitigation (P0-02).
 *
 * A cell whose first meaningful character is one of `= + - @` is a formula
 * trigger in Excel/LibreOffice/Google Sheets. Leading whitespace or control
 * characters before the trigger are also dangerous, because some consumers
 * trim them before evaluating. We neutralise by prefixing a single quote
 * (a standard, spreadsheet-agnostic "treat as text" marker) BEFORE the RFC
 * 4180 quoting/escaping pass, so quote/comma/CRLF escaping is preserved.
 */
function csvCell(value: string | null): string {
  let v = value ?? '';
  if (/^[\s\p{Cc}]*[=+\-@]/u.test(v)) v = `'${v}`;
  if (/[",\r\n]/.test(v)) return `"${v.replace(/"/g, '""')}"`;
  return v;
}

/**
 * Strict numeric cell for amount_minor and similar integer-minor fields.
 * Accepts only canonical optional-leading-minus base-10 integers, so a valid
 * negative amount is preserved verbatim while any formula-looking or
 * malformed value is rejected rather than emitted. Returns null on failure.
 */
function strictIntegerMinor(value: string | null): string | null {
  if (typeof value !== 'string' || !/^-?\d+$/.test(value)) return null;
  return value;
}

export const FINANCE_EXPORT_HEADER =
  'period,observation_id,owner_scope,tenant_id,account_code,source_event_id,amount_minor,currency,provider_reference,payload_sha256,observed_at,fact_mode' as const;

/**
 * Decide whether an observation-only export is admissible and, if so, build a
 * deterministic CSV. Export is only allowed for LOCKED/CLOSED periods so that
 * financial figures cannot change underneath a completed export.
 */
export function evaluateFinanceExport(scope: FinanceExportScope): FinanceExportVerdict {
  if (!PERIOD_RE.test(scope.period)) {
    return {
      allowed: false,
      code: 'FINANCE_EXPORT_PERIOD_INVALID',
      message: 'Invalid accounting period (expected YYYY-MM)',
    };
  }
  if (scope.periodState === 'OPEN') {
    return {
      allowed: false,
      code: 'FINANCE_EXPORT_PERIOD_OPEN',
      message: 'Accounting period must be LOCKED or CLOSED before export',
    };
  }
  if (scope.rows.length === 0) {
    return {
      allowed: false,
      code: 'FINANCE_EXPORT_EMPTY',
      message: 'No observation rows in scope',
    };
  }

  // Strict numeric validation: a malformed/formula-looking amount must never
  // reach the CSV. Validate the WHOLE batch first (fail closed), so a single
  // bad row cannot produce a partially emitted export.
  for (const row of scope.rows) {
    if (strictIntegerMinor(row.amountMinor) === null) {
      return {
        allowed: false,
        code: 'FINANCE_EXPORT_INVALID_AMOUNT',
        message: 'A row has an invalid amount_minor; refusing to export',
      };
    }
  }

  const lines = scope.rows.map((row) => {
    // Numeric fields are validated integers and are emitted verbatim (NOT via
    // csvCell): csvCell's formula guard would otherwise prefix a valid
    // negative like -12345. They contain no comma/quote/CRLF, so no escaping
    // is needed and a legitimate negative amount is preserved.
    const amount = strictIntegerMinor(row.amountMinor) as string;
    const text = [
      scope.period,
      row.observationId,
      row.ownerScope,
      row.tenantId,
      row.accountCode,
      row.sourceEventId,
      row.currency,
      row.providerReference,
      row.payloadSha256,
      row.observedAt,
      row.factMode,
    ].map(csvCell);
    // Re-insert the validated numeric cell at column index 6 (amount_minor).
    text.splice(6, 0, amount);
    return text.join(',');
  });
  const csv = [FINANCE_EXPORT_HEADER, ...lines].join('\r\n') + '\r\n';
  const modes = [...new Set(scope.rows.map((r) => r.factMode))];
  const factMode: FinancialFactMode =
    modes.length === 1 ? (modes[0] as FinancialFactMode) : 'UNVERIFIED';

  return { allowed: true, csv, rowCount: scope.rows.length, factMode };
}
