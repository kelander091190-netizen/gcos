import { ForbiddenException } from '@nestjs/common';
import { Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import { SettlementCenterService } from './settlement-center.service';
import { SETTLEMENT_DOMAINS } from './types';

const TENANT = '01J00000000000000000000001';
const USER = '01J00000000000000000000002';
const principal = { tenantId: TENANT, userId: USER };
const input = {
  orderNo: 'GC-20261207-ABC12345',
  reason: '七域事实齐备后的审核请求',
  idempotencyKey: 'phase13-settlement-request-0001',
};

interface Fixtures {
  provider?: Record<string, unknown>;
  fulfillment?: Record<string, unknown>[];
  refunds?: Record<string, unknown>[];
  disputes?: Record<string, unknown>[];
  observation?: Record<string, unknown>[];
  onboarding?: string;
  providerOnboarding?: string;
  applications?: Record<string, unknown>[];
}

function makePool(fixtures: Fixtures): {
  pool: Pool;
  counts: { settlementInserts: number };
} {
  const counts = { settlementInserts: 0 };
  const client = {
    async query(sql: string) {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
        return { rowCount: 0, rows: [] };
      }
      if (sql.includes('INSERT INTO public.settlement_application')) {
        counts.settlementInserts += 1;
        return {
          rowCount: 1,
          rows: [
            {
              application_id: '01J00000000000000000000009',
              order_no: input.orderNo,
              status: 'REQUESTED',
              fact_mode: fixtures.provider?.fact_mode ?? 'OBSERVATION_ONLY',
              created_at: '2026-12-07T00:00:00.000Z',
            },
          ],
        };
      }
      if (sql.includes('INSERT INTO public.merchant_permission_audit')) {
        return { rowCount: 1, rows: [] };
      }
      if (sql.includes('FROM public.provider_merchant_account')) {
        return {
          rowCount: fixtures.provider ? 1 : 0,
          rows: fixtures.provider ? [fixtures.provider] : [],
        };
      }
      if (sql.includes('FROM public.order_fulfillment_bridge')) {
        const rows = fixtures.fulfillment ?? [];
        return { rowCount: rows.length, rows };
      }
      if (sql.includes('FROM public.refund_request')) {
        const rows = fixtures.refunds ?? [];
        return { rowCount: rows.length, rows };
      }
      if (sql.includes('FROM public.ops_dispute')) {
        const rows = fixtures.disputes ?? [];
        return { rowCount: rows.length, rows };
      }
      if (
        sql.includes('FROM public.financial_observation') ||
        sql.includes('gcos_financial_observation_list_by_tenant')
      ) {
        const rows = fixtures.observation ?? [];
        return { rowCount: rows.length, rows };
      }
      if (sql.includes('FROM public.merchant_onboarding')) {
        return {
          rowCount: fixtures.onboarding ? 1 : 0,
          rows: fixtures.onboarding ? [{ status: fixtures.onboarding }] : [],
        };
      }
      if (sql.includes('FROM public.provider_onboarding_status')) {
        return {
          rowCount: fixtures.providerOnboarding ? 1 : 0,
          rows: fixtures.providerOnboarding ? [{ status: fixtures.providerOnboarding }] : [],
        };
      }
      if (sql.includes('FROM public.settlement_application')) {
        const rows = fixtures.applications ?? [];
        return { rowCount: rows.length, rows };
      }
      return { rowCount: 0, rows: [] };
    },
    release: () => undefined,
  };
  return { pool: { connect: async () => client } as unknown as Pool, counts };
}

const unconfigured: Fixtures = {
  provider: {
    payout_eligibility_status: 'NOT_CONFIGURED',
    provider_status_source: 'UNVERIFIED',
    provider_last_verified_at: null,
    payment_activation_status: 'NOT_CONFIGURED',
  },
};

const verified: Fixtures = {
  provider: {
    payout_eligibility_status: 'ELIGIBLE',
    provider_status_source: 'VERIFIED',
    provider_last_verified_at: '2026-12-07T00:00:00.000Z',
    payment_activation_status: 'ENABLED',
    fact_mode: 'OBSERVATION_ONLY',
  },
  fulfillment: [{ status: 'fulfilled', updated_at: '2026-12-07T00:00:00.000Z' }],
  refunds: [],
  disputes: [],
  observation: [
    { observation_id: '01J00000000000000000000008', observed_at: '2026-12-07T00:00:00.000Z' },
  ],
  onboarding: 'approved',
  providerOnboarding: 'enabled',
};

describe('SettlementCenterService', () => {
  it('returns all seven domains with sources, timeline and fact mode', async () => {
    const { pool } = makePool(unconfigured);
    const service = new SettlementCenterService(pool);
    const result = await service.getCenter(principal);
    for (const domain of SETTLEMENT_DOMAINS) {
      expect(result).toHaveProperty(domain);
    }
    expect(result).toHaveProperty('sources');
    expect(result).toHaveProperty('timeline');
    expect(result).toHaveProperty('ineligible_reasons');
    expect(result).toHaveProperty('fact_mode');
    expect(result.provider_funds_status.status).toBe('NOT_CONFIGURED');
    expect(result.payout_status.status).toBe('NOT_SUPPORTED');
    expect(result.fact_mode).toBe('UNVERIFIED');
    expect(result.ineligible_reasons).toContain('PROVIDER_FUNDS_NOT_VERIFIED');
  });

  it('refuses an application when capability is not enabled', async () => {
    const { pool, counts } = makePool(unconfigured);
    const service = new SettlementCenterService(pool);
    await expect(service.createApplication(principal, input)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(service.createApplication(principal, input)).rejects.toThrow(
      /SETTLEMENT_APPLICATION_NOT_SUPPORTED/,
    );
    expect(counts.settlementInserts).toBe(0);
  });

  it('refuses an application when Provider facts are not verified', async () => {
    const { pool, counts } = makePool({
      ...verified,
      provider: {
        payout_eligibility_status: 'NOT_CONFIGURED',
        provider_status_source: 'UNVERIFIED',
        provider_last_verified_at: null,
        payment_activation_status: 'ENABLED',
      },
    });
    const service = new SettlementCenterService(pool);
    await expect(service.createApplication(principal, input)).rejects.toThrow(
      /SETTLEMENT_NOT_ELIGIBLE/,
    );
    expect(counts.settlementInserts).toBe(0);
  });

  it('records a REQUESTED application only after all gates pass', async () => {
    const { pool, counts } = makePool(verified);
    const service = new SettlementCenterService(pool);
    const result = await service.createApplication(principal, input);
    expect(result.status).toBe('REQUESTED');
    expect(result.fact_mode).toBe('OBSERVATION_ONLY');
    expect(counts.settlementInserts).toBe(1);
  });
});
