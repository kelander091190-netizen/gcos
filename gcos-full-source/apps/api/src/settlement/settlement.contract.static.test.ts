import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SETTLEMENT_DOMAINS } from './types';

const root = resolve(__dirname, '../../../../');
const read = (relative: string) => readFileSync(resolve(root, relative), 'utf8');

const PRODUCT_FILES = [
  'apps/api/src/settlement/types.ts',
  'apps/api/src/settlement/settlement-eligibility.policy.ts',
  'apps/api/src/settlement/settlement-center.service.ts',
  'apps/api/src/settlement/settlement-center.controller.ts',
  'apps/api/src/settlement/settlement.dto.ts',
  'apps/api/src/settlement/settlement.module.ts',
  // The user-confirmed NEW UI does not ship a settlement-api.ts client;
  // settlement data remains server-owned and this static guard covers the page.
  'apps/web/src/app/dashboard/settlement/page.tsx',
  'infrastructure/db/0037_phase13_merchant_rbac_settlement.sql',
  'infrastructure/db/0037_phase13_merchant_rbac_settlement.down.sql',
];

const FORBIDDEN = /\b(balance|available|withdrawable|payout_execute)\b/i;

describe('Phase 13 settlement contract static guards', () => {
  it('defines exactly the seven required domains plus supporting fields', () => {
    expect([...SETTLEMENT_DOMAINS]).toEqual([
      'provider_funds_status',
      'fulfillment_status',
      'dispute_status',
      'observation_status',
      'settlement_eligibility',
      'settlement_request_status',
      'payout_status',
    ]);
    const types = read('apps/api/src/settlement/types.ts');
    for (const field of [
      ...SETTLEMENT_DOMAINS,
      'sources',
      'timeline',
      'ineligible_reasons',
      'fact_mode',
    ]) {
      expect(types).toContain(field);
    }
  });

  it('never exposes a money-state field in API, web or migration source', () => {
    for (const file of PRODUCT_FILES) {
      expect(FORBIDDEN.test(read(file)), file).toBe(false);
    }
  });

  it('keeps application status bounded to review states under tenant RLS', () => {
    const up = read('infrastructure/db/0037_phase13_merchant_rbac_settlement.sql');
    const down = read('infrastructure/db/0037_phase13_merchant_rbac_settlement.down.sql');
    expect(up).toContain("CHECK (status IN ('REQUESTED','REJECTED','CANCELLED'))");
    expect(up).toContain('FORCE  ROW LEVEL SECURITY');
    expect(up).toContain('tenant_id = public.gcos_tenant_id()');
    expect(up).toContain('merchant_permission_audit_append_only');
    expect(up).toContain('settlement_application_append_only');
    expect(up).toContain('GRANT SELECT, INSERT ON public.merchant_permission_audit TO gcos_app');
    expect(down).toContain('DROP POLICY IF EXISTS settlement_application_tenant_isolation');
    expect(down).toContain('DROP TABLE IF EXISTS public.settlement_application');
  });

  it('requires session, CSRF write guard and merchant capability guard', () => {
    const controller = read('apps/api/src/settlement/settlement-center.controller.ts');
    expect(controller).toContain('@UseGuards(SessionGuard)');
    expect(controller).toContain('@UseGuards(CsrfGuard, MerchantRoleGuard)');
    expect(controller).toContain('MerchantPermission.SETTLEMENT_READ');
    expect(controller).toContain('MerchantPermission.SETTLEMENT_REQUEST');
    expect(controller).toContain('@MerchantOwnerOnly()');
    expect(controller).not.toContain("@Post('payout");
  });

  it('denies client tenant input through the DTO whitelist', () => {
    const dto = read('apps/api/src/settlement/settlement.dto.ts');
    expect(dto).not.toContain('tenant_id');
    expect(dto).toContain('idempotencyKey');
  });

  it('renders seven status cards, sources, timeline and ineligible reasons', () => {
    const page = read('apps/web/src/app/dashboard/settlement/page.tsx');
    for (const label of [
      'Provider 资金事实',
      '履约状态',
      '争议状态',
      '观察期状态',
      '结算资格',
      '结算申请状态',
      '资金执行状态',
      '数据来源',
      '事实时间线',
      '不可结算原因',
      'NOT_VERIFIED',
    ]) {
      expect(page).toContain(label);
    }
  });
});
