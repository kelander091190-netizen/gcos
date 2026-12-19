import 'reflect-metadata';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { PLATFORM_PERMISSION } from '../platform/platform.guard';
import {
  MerchantReportingController,
  PlatformReportingController,
} from './reporting.controller';
import { ReportingService, reportTokenFromCookie } from './reporting.service';
import { REPORT_DEDUPE_RULE, REPORT_FACT_MODE, REPORT_TIMEZONE } from './reporting.types';

const QUERY = { from: '2026-12-01T00:00:00Z', to: '2026-12-08T00:00:00Z' };
const TENANT = '01J00000000000000000000001';

function fakeOpsRead() {
  return {
    mode: 'memory' as const,
    snapshot: async () => ({
      disputes: { OPEN: 2 },
      tickets: { OPEN: 1 },
      notifications: { total: 3, unread: 1 },
      outbox: { PENDING: 1, SENT: 2, DEAD_LETTER: 1 },
      lastErrorReasons: [{ reason: 'LOCAL_SINK_UNAVAILABLE', count: 1 }],
    }),
  };
}

function fakePool(kind: 'dashboard' | 'aggregate' | 'merchant') {
  const sql: string[] = [];
  const client = {
    query: async (text: string) => {
      sql.push(text);
      if (text === 'SELECT 1') return { rows: [] };
      if (text.includes('gcos_platform_dashboard')) {
        return {
          rows: [
            {
              data: {
                merchant_total: 5,
                merchant_active: 4,
                merchant_suspended: 1,
                store_total: 6,
                product_published: 7,
                order_total: 8,
                order_mock_paid: 3,
              },
            },
          ],
        };
      }
      if (text.includes('gcos_platform_report_aggregates')) {
        return {
          rows: [
            {
              data: {
                status_distribution: { paid: 3 },
                amount_by_currency: [{ currency: 'USD', amount_minor: '3000', count: 3 }],
                daily_series: [{ utc_day: '2026-12-01', currency: 'USD', order_count: 3, amount_minor: '3000' }],
              },
            },
          ],
        };
      }
      return { rows: [{ total: 4, active: 3, count: 2, succeeded_count: 1, currency: 'USD', amount_minor: '2000', status: 'paid', utc_day: '2026-12-01', product_id: 'p1', product_name: 'n' }] };
    },
    release: () => undefined,
  };
  return {
    query: async (text: string) => client.query(text),
    connect: async () => client,
    sql,
    kind,
  };
}

describe('AN-003 platform operations report acceptance', () => {
  it('governance is read-only, NOOP and never claims external delivery or tasks', async () => {
    const service = new ReportingService(fakePool('merchant') as never, fakeOpsRead() as never);
    const view = await service.governance();
    expect(view).toMatchObject({
      schemaVersion: '1.0',
      timezone: REPORT_TIMEZONE,
      factMode: REPORT_FACT_MODE,
      externalDelivery: 'NOOP_NO_EXTERNAL_IO',
      outbox: { byStatus: { DEAD_LETTER: 1 } },
      tasks: { availability: 'NOT_AVAILABLE' },
    });
    expect(view.notes.join(' ')).toContain('NOOP sink');
  });

  it('platform overview keeps unavailable facts explicit and reads complete aggregates', async () => {
    const primary = fakePool('dashboard');
    const platform = fakePool('aggregate');
    const service = new ReportingService(primary as never, fakeOpsRead() as never, platform as never);
    const report = await service.platformOverview('token-hash', QUERY);
    expect(report).toMatchObject({
      scope: 'PLATFORM',
      timezone: 'UTC',
      metrics: {
        merchants: { total: 5, active: 4, suspended: 1 },
        orders: { mockPaid: 3, amountByCurrency: [{ currency: 'USD', amountMinor: '3000' }] },
        refunds: { availability: 'NOT_AVAILABLE' },
        providerStatus: { availability: 'NOT_AVAILABLE' },
        tasks: { availability: 'NOT_AVAILABLE' },
        outbox: { externalDelivery: 'NOOP_NO_EXTERNAL_IO' },
        riskEvents: { observationOnly: true },
      },
      boundedRead: { aggregateComplete: true, platformOrders: 400 },
    });
    expect(report.sources.some((s) => s.availability === 'NOT_AVAILABLE')).toBe(true);
  });

  it('merchant overview derives tenant from auth and never reports settlement as 0', async () => {
    const pool = fakePool('merchant');
    const service = new ReportingService(pool as never, fakeOpsRead() as never);
    const report = await service.merchantOverview({ tenantId: TENANT, userId: TENANT } as never, QUERY);
    expect(report.scope).toBe('MERCHANT');
    expect(report.metrics.settlementStatus).toMatchObject({ availability: 'NOT_AVAILABLE' });
    expect(pool.sql.join(' ')).toContain('set_config');
    expect(report.dedupe.rule).toBe(REPORT_DEDUPE_RULE);
  });

  it('report endpoints require frozen read bits and tokens are hashed', () => {
    const reflector = new Reflector();
    expect(
      reflector.get(PLATFORM_PERMISSION, MerchantReportingController.prototype.overview),
    ).toBeUndefined(); // merchant path uses SessionGuard, not a platform bit
    expect(reflector.get(PLATFORM_PERMISSION, PlatformReportingController.prototype.overview)).toBe(
      'platform:dashboard:read',
    );
    expect(reflector.get(PLATFORM_PERMISSION, PlatformReportingController.prototype.governance)).toBe(
      'platform:dashboard:read',
    );
    expect(reportTokenFromCookie('raw-cookie')).not.toBe('raw-cookie');
  });
});
