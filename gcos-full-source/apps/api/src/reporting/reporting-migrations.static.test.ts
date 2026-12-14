import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const sql = readFileSync(resolve(__dirname, 'reporting-sql.ts'), 'utf8');
const types = readFileSync(resolve(__dirname, 'reporting.types.ts'), 'utf8');
const service = readFileSync(resolve(__dirname, 'reporting.service.ts'), 'utf8');
const up = readFileSync(
  resolve(__dirname, '../../../../infrastructure/db/0038_phase13_reporting_governance.sql'),
  'utf8',
);
const down = readFileSync(
  resolve(__dirname, '../../../../infrastructure/db/0038_phase13_reporting_governance.down.sql'),
  'utf8',
);
const merchantPage = readFileSync(
  resolve(__dirname, '../../../../apps/web/src/app/dashboard/reports/page.tsx'),
  'utf8',
);
// NEW UI places platform console pages under a route group.
const platformPage = readFileSync(
  resolve(__dirname, '../../../../apps/web/src/app/platform/(console)/reports/page.tsx'),
  'utf8',
);

describe('Phase 13 reporting SQL safety', () => {
  it('binds tenant and half-open UTC range in every merchant fact query', () => {
    for (const marker of [
      'PAID_ORDERS_SQL',
      'ORDER_STATUS_SQL',
      'REFUNDS_SQL',
      'FULFILLMENT_SQL',
      'PRODUCT_SALES_SQL',
      'FINANCIAL_OBSERVATION_SQL',
      'ORDER_SERIES_SQL',
      'REFUND_SERIES_SQL',
    ]) {
      const start = sql.indexOf(`export const ${marker}`);
      expect(start).toBeGreaterThanOrEqual(0);
      const next = sql.indexOf('export const ', start + 10);
      const block = sql.slice(start, next === -1 ? undefined : next);
      expect(block).toContain('$1');
      expect(block).toContain('>= $2::timestamptz');
      expect(block).toContain('<  $3::timestamptz');
      expect(block.match(/\$\{[^}]+\}/)).toBeNull();
    }
  });

  it('groups money by currency and uses distinct primary keys', () => {
    expect(sql).toContain('GROUP BY o.pricing_currency');
    expect(sql).toContain('GROUP BY r.currency');
    expect(sql).toContain('COUNT(DISTINCT o.id)');
    expect(sql).toContain('COUNT(DISTINCT r.refund_id)');
    expect(sql).toContain('SUM(o.amount_minor)::text');
    expect(sql).toContain("to_char(o.paid_at AT TIME ZONE 'UTC', 'YYYY-MM-DD')");
    expect(sql).toContain("to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD')");
    // Order and refund series are independent; no join can multiply money.
    expect(sql).not.toMatch(/ORDER_SERIES_SQL[\s\S]{0,600}JOIN public\.refund_request/);
  });

  it('labels mock facts and does not expose real-income or balance concepts', () => {
    expect(types).toContain("REPORT_FACT_MODE = 'SIMULATED_MOCK_ONLY'");
    expect(types).toContain("REPORT_PAYMENT_MODE = 'MOCK_PAYMENT'");
    expect(types).toContain('paymentMode: typeof REPORT_PAYMENT_MODE');
    // P17-C: refund series now reads through the tenant-checked DEFINER helper;
    // the mock-only predicate is the first WHERE term inside that recordset.
    expect(sql).toContain('public.gcos_refund_list_by_tenant($1)');
    expect(sql).toContain('WHERE r.is_mock_refund = TRUE');
    expect(sql).toContain('COUNT(DISTINCT o.id) FILTER (WHERE o.is_mock_payment)');
    expect(service).not.toMatch(/真实收入|可提现余额|withdrawable/i);
  });

  it('never substitutes zero for missing settled facts', () => {
    expect(types).toContain("readonly availability: 'NOT_AVAILABLE'");
    expect(service).toContain("availability: 'NOT_AVAILABLE'");
    expect(service).toContain('不返回 0 或“已结算”');
  });

  it('renders UTC range, sources, mock warning and per-currency groups without balance claims', () => {
    for (const page of [merchantPage, platformPage]) {
      expect(page).toContain('REPORTING_MOCK_WARNING');
      expect(page).toContain('UTC');
      expect(page).toContain('币种');
      expect(page).not.toMatch(/真实收入|可提现余额|withdrawable/i);
    }
    expect(merchantPage).toContain('来源标识');
    expect(platformPage).toContain('/platform/ops/governance');
  });
});

describe('Phase 13 migration 0038', () => {
  it('declares the exact snapshot fields, uniqueness and append-only grants', () => {
    for (const field of [
      'scope',
      'tenant_key',
      'metric_key',
      'utc_bucket',
      'currency',
      'value_minor',
      'source_digest',
      'created_at',
    ]) {
      expect(up).toContain(field);
    }
    expect(up).toContain('UNIQUE (scope, tenant_key, metric_key, utc_bucket, currency)');
    expect(up).toContain('GRANT SELECT, INSERT ON public.reporting_metric_snapshot TO gcos_app');
    expect(up).not.toMatch(/GRANT[^\n]*DELETE[^\n]*reporting_metric_snapshot/i);
    expect(up).not.toMatch(/GRANT[^\n]*UPDATE[^\n]*reporting_metric_snapshot/i);
  });

  it('forces RLS for tenant rows and isolates platform rows by server GUC', () => {
    expect(up).toContain('ENABLE ROW LEVEL SECURITY');
    expect(up).toContain('FORCE ROW LEVEL SECURITY');
    expect(up).toContain("scope = 'MERCHANT' AND tenant_key = gcos_tenant_id()");
    expect(up).toContain("tenant_key = 'PLATFORM'");
    expect(up).toContain("current_setting('app.platform_context', true) = '1'");
  });

  it('has a paired down migration that only removes this table', () => {
    expect(down).toContain('DROP TABLE IF EXISTS public.reporting_metric_snapshot');
    expect(down).not.toMatch(/DROP TABLE[^\n]*(ops_|refund_request|customer_order)/i);
  });

  it('adds no frozen function or permission bit', () => {
    expect(up).not.toMatch(/CREATE OR REPLACE FUNCTION\s+gcos_platform_dashboard/i);
    expect(up).not.toMatch(/platform:dashboard:read[^.]*GRANT/i);
    expect(up).not.toMatch(/UPDATE\s+public\.(customer_order|refund_request|journal)/i);
  });
});
