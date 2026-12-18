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
  | 'FINANCE_EXPORT_EMPTY';

const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Deterministic CSV field escaping (RFC 4180 style, no locale dependence). */
function csvCell(value: string | null): string {
  const v = value ?? '';
  if (/[",\r\n]/.test(v)) return `"${v.replace(/"/g, '""')}"`;
  return v;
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

  const lines = scope.rows.map((row) =>
    [
      scope.period,
      row.observationId,
      row.ownerScope,
      row.tenantId,
      row.accountCode,
      row.sourceEventId,
      row.amountMinor,
      row.currency,
      row.providerReference,
      row.payloadSha256,
      row.observedAt,
      row.factMode,
    ]
      .map(csvCell)
      .join(','),
  );
  const csv = [FINANCE_EXPORT_HEADER, ...lines].join('\r\n') + '\r\n';
  const modes = [...new Set(scope.rows.map((r) => r.factMode))];
  const factMode: FinancialFactMode =
    modes.length === 1 ? (modes[0] as FinancialFactMode) : 'UNVERIFIED';

  return { allowed: true, csv, rowCount: scope.rows.length, factMode };
}
