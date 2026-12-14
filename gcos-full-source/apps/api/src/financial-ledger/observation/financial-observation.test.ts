import { describe, expect, it } from 'vitest';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { PLATFORM_PERMISSION, PlatformGuard } from '../../platform/platform.guard';
import { FinancialObservationController } from './financial-observation.controller';
import { FinancialObservationReadService } from './financial-observation-read.service';
import { InMemoryFinancialObservationAdapter } from './in-memory-financial-observation.adapter';
import { InMemoryReconciliationReadAdapter } from './in-memory-reconciliation-read.adapter';
import type { ObservationSourceRow, ReconciliationCaseView } from './financial-observation.types';

function row(id: string, sourceKind: ObservationSourceRow['sourceKind']): ObservationSourceRow {
  return {
    observationId: id,
    ownerScope: 'TENANT',
    tenantId: '01J0000000000000000000000A',
    accountCode: '9000-MERCHANT-PROCEEDS-OBS',
    sourceEventId: `evt-${id}`,
    amountMinor: '1000',
    currency: 'USD',
    providerReference: null,
    payloadSha256: 'a'.repeat(64),
    observedAt: '2026-01-01T00:00:00Z',
    sourceKind,
  };
}

function service(
  rows: readonly ObservationSourceRow[],
  cases: readonly ReconciliationCaseView[] = [],
) {
  return new FinancialObservationReadService(
    new InMemoryFinancialObservationAdapter(rows),
    new InMemoryReconciliationReadAdapter(cases),
  );
}

const query = { limit: 100, afterObservationId: null };

describe('FinancialObservationReadService', () => {
  it('labels simulated and recorded rows and keeps an unknown row unverified', async () => {
    const result = await service([
      row('obs-1', 'SIMULATED'),
      row('obs-2', 'RECORDED'),
      row('obs-3', 'UNKNOWN'),
    ]).read(query);
    expect(result.rows.map((item) => item.factMode)).toEqual([
      'SIMULATED_MOCK_ONLY',
      'OBSERVATION_ONLY',
      'UNVERIFIED',
    ]);
    expect(result.factMode).toBe('UNVERIFIED');
    expect(result.rows[0]).not.toHaveProperty('sourceKind');
  });

  it('uses the exact observed mode when all rows share one source kind', async () => {
    expect(
      (await service([row('obs-1', 'SIMULATED'), row('obs-2', 'SIMULATED')]).read(query)).factMode,
    ).toBe('SIMULATED_MOCK_ONLY');
    expect((await service([row('obs-1', 'RECORDED')]).read(query)).factMode).toBe(
      'OBSERVATION_ONLY',
    );
    expect((await service([]).read(query)).factMode).toBe('UNVERIFIED');
  });

  it('paginates deterministically and never exposes forbidden financial state', async () => {
    const result = await service([row('obs-2', 'SIMULATED'), row('obs-1', 'SIMULATED')]).read({
      limit: 1,
      afterObservationId: null,
    });
    expect(result.rows.map((item) => item.observationId)).toEqual(['obs-1']);
    const payload = JSON.stringify(result).toLowerCase();
    for (const forbidden of ['wallet', 'balance', 'payout', 'posting']) {
      expect(payload).not.toContain(forbidden);
    }
  });

  it('returns reconciliation cases as read-only observations', async () => {
    const result = await service(
      [],
      [
        {
          caseId: 'case-1',
          tenantId: null,
          sourceEventId: 'evt-1',
          expectedMinor: '1000',
          actualMinor: '900',
          currency: 'USD',
          reasonCode: 'AMOUNT_DIFFERENCE',
          factMode: 'OBSERVATION_ONLY',
        },
      ],
    ).reconciliationView();
    expect(result.factMode).toBe('OBSERVATION_ONLY');
    expect(result.cases[0]?.caseId).toBe('case-1');
  });
});

describe('FinancialObservationController guard', () => {
  it('requires PlatformGuard and platform:ledger:read', () => {
    const reflector = new Reflector();
    expect(
      reflector.get(PLATFORM_PERMISSION, FinancialObservationController.prototype.observation),
    ).toBe('platform:ledger:read');
    expect(reflector.get(GUARDS_METADATA, FinancialObservationController)).toContain(PlatformGuard);
  });
});
