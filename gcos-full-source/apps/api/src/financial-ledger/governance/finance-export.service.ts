/**
 * FIN-005 application service: produce an observation-only CSV export for a
 * period that has been LOCKED or CLOSED. Reuses FinanceGovernanceService for
 * the authoritative period state and FinancialObservationReadService for the
 * read-only fact-labelled rows. No ledger write, no money movement, no new DB
 * objects.
 *
 * P0-01: the observation source is cursor-paginated. A single 1000-row page
 * silently dropped any target-period rows beyond the first page. This service
 * now scans every page with `afterObservationId` as the cursor, filters by
 * period on the full result, and FAILS CLOSED on cursor anomalies, pagination
 * errors and row-count overflow instead of returning a partial success.
 */
import { Injectable } from '@nestjs/common';
import { FinancialObservationReadService } from '../observation/financial-observation-read.service';
import type { FinancialObservationRowView } from '../observation/financial-observation.types';
import { FinanceGovernanceService } from './finance-governance.service';
import {
  evaluateFinanceExport,
  FINANCE_EXPORT_MAX_PAGES,
  FINANCE_EXPORT_MAX_ROWS,
  FINANCE_EXPORT_PAGE_SIZE,
  type FinanceExportVerdict,
} from './finance-export';

const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function reject(
  code: 'FINANCE_EXPORT_TOO_LARGE' | 'FINANCE_EXPORT_PAGINATION_FAILED',
  message: string,
): FinanceExportVerdict {
  return { allowed: false, code, message };
}

@Injectable()
export class FinanceExportService {
  constructor(
    private readonly governance: FinanceGovernanceService,
    private readonly observations: FinancialObservationReadService,
  ) {}

  async exportPeriod(period: string): Promise<FinanceExportVerdict> {
    // Malformed periods and OPEN periods are refused before any scan.
    if (!PERIOD_RE.test(period)) {
      return evaluateFinanceExport({
        period,
        periodState: 'OPEN',
        rows: [],
        generatedAt: new Date().toISOString(),
      });
    }
    const periodState = (await this.governance.periodState(period)).state;
    if (periodState === 'OPEN') {
      // Let the pure evaluator produce the canonical PERIOD_OPEN verdict.
      return evaluateFinanceExport({
        period,
        periodState,
        rows: [],
        generatedAt: new Date().toISOString(),
      });
    }

    const inScope: FinancialObservationRowView[] = [];
    const seen = new Set<string>();
    let cursor: string | null = null;
    let pages = 0;
    let terminatedByEmptyPage = false;

    try {
      while (pages < FINANCE_EXPORT_MAX_PAGES) {
        const page = await this.observations.read({
          limit: FINANCE_EXPORT_PAGE_SIZE,
          afterObservationId: cursor,
        });
        pages += 1;
        const rows = page?.rows ?? [];
        if (rows.length === 0) {
          terminatedByEmptyPage = true;
          break; // empty/last page -> terminate
        }

        // Cursor integrity: every returned id must be a non-empty string and
        // strictly greater than the previous cursor. A page that violates this
        // would loop forever or duplicate rows -> fail closed.
        let maxId = '';
        for (const row of rows) {
          const id = row.observationId;
          if (typeof id !== 'string' || id.length === 0) {
            return reject('FINANCE_EXPORT_PAGINATION_FAILED', 'Observation page has an invalid id');
          }
          if (cursor !== null && id <= cursor) {
            return reject(
              'FINANCE_EXPORT_PAGINATION_FAILED',
              'Observation page did not advance the cursor',
            );
          }
          if (seen.has(id)) {
            return reject(
              'FINANCE_EXPORT_PAGINATION_FAILED',
              'Observation page returned a duplicate id',
            );
          }
          seen.add(id);
          if (id > maxId) maxId = id;
        }
        if (maxId === '' || (cursor !== null && maxId <= cursor)) {
          return reject('FINANCE_EXPORT_PAGINATION_FAILED', 'Observation cursor cannot advance');
        }

        // Period filter over the FULL scan (not just the first page).
        for (const row of rows) {
          if (typeof row.observedAt === 'string' && row.observedAt.startsWith(period)) {
            inScope.push(row);
            if (inScope.length > FINANCE_EXPORT_MAX_ROWS) {
              return reject(
                'FINANCE_EXPORT_TOO_LARGE',
                `Export exceeds the ${FINANCE_EXPORT_MAX_ROWS}-row safety limit; refusing to truncate silently`,
              );
            }
          }
        }

        cursor = maxId;
      }

      if (!terminatedByEmptyPage) {
        return reject(
          'FINANCE_EXPORT_TOO_LARGE',
          'Export exceeded the maximum page scan; refusing to return a partial result',
        );
      }
    } catch {
      return reject('FINANCE_EXPORT_PAGINATION_FAILED', 'Observation pagination failed');
    }

    return evaluateFinanceExport({
      period,
      periodState,
      rows: inScope,
      generatedAt: new Date().toISOString(),
    });
  }
}
