import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { API_OPERATIONS, API_PATHS } from '../lib/api-endpoints';
import { CAPABILITY } from '../lib/capability';

const read = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');

describe('Phase36 D组端点白名单（与后端 controller 对齐）', () => {
  it('三方差异端点登记 operationId 与路径', () => {
    expect(API_PATHS.observation.platform_reconciliation_differences_get).toBe(
      '/platform/reconciliation/differences',
    );
    const byId = new Map(API_OPERATIONS.map((o) => [o.operationId, o]));
    const op = byId.get('platformReconciliationDifferences');
    expect(op).toBeDefined();
    expect(op?.method).toBe('GET');
    expect(op?.path).toBe('/platform/reconciliation/differences');
  });

  it('未计价用量对账单端点登记 operationId 与路径', () => {
    expect(API_PATHS.usage.merchant_usage_bill_get).toBe('/merchant/usage/bill');
    const byId = new Map(API_OPERATIONS.map((o) => [o.operationId, o]));
    const op = byId.get('merchantUsageBill');
    expect(op).toBeDefined();
    expect(op?.method).toBe('GET');
    expect(op?.path).toBe('/merchant/usage/bill');
  });
});

describe('Phase36 CR-19 三方差异显式租户作用域', () => {
  it('面板在未选择租户时 path=null，不发跨租户默认查询', () => {
    const src = read('components/domain/ReconciliationDifferencesPanel.tsx');
    expect(src).toContain("API_PATHS.observation.platform_reconciliation_differences_get");
    expect(src).toContain('appliedTenantId.length > 0');
    expect(src).toContain('?tenantId=${encodeURIComponent(appliedTenantId)}');
    expect(src).toContain('请先选择租户');
    expect(src).toContain('listKeys: [\'differences\']');
    expect(src).toContain('OBSERVATION_ONLY');
    expect(src).toContain('整数 minor');
    // 无任何修正/放行写动作端点或按钮（OBSERVATION_ONLY）
    expect(src).not.toContain('platform/reconciliation/differences/:');
    expect(src).not.toContain('apiPost');
    expect(src).not.toContain('apiPatch');
  });

  it('对账页接入差异面板且保留 OBSERVATION_ONLY 披露', () => {
    const src = read('app/platform/(console)/reconciliation/page.tsx');
    expect(src).toContain('ReconciliationDifferencesPanel');
    expect(src).toContain('契约登记');
    expect(src).toContain('未选择租户时页面不发起任何请求');
    expect(src).toContain('GET /platform/reconciliation/differences');
  });
});

describe('Phase36 BILLING_HISTORY 口径：未计价用量对账单', () => {
  it('用量对账单明确不收费不开票，非账单/支付历史', () => {
    const src = read('components/domain/UsageStatementPanel.tsx');
    expect(src).toContain('API_PATHS.usage.merchant_usage_bill_get');
    expect(src).toContain('NOT_PRICED');
    expect(src).toContain('monetaryEffect: NONE');
    expect(src).toContain('不收费、不开票');
    expect(src).toContain('unitsByMetric');
    expect(src).toContain('INTERNAL_SIMULATION');
    expect(src).toContain('不是账单或支付历史');
    expect(src).not.toContain('账单金额');
    expect(src).not.toContain('扣款记录');
  });

  it('订阅页用用量对账单替换账单历史能力横幅占位', () => {
    const src = read('app/dashboard/settings/subscription/page.tsx');
    expect(src).toContain('UsageStatementPanel');
    expect(src).toContain('cap="BILLING_HISTORY"');
    expect(src).toContain('label: \'用量对账单\'');
    expect(src).not.toContain('label: \'账单历史\'');
  });

  it('能力目录 BILLING_HISTORY 仍是 BLOCKED 但注明未计价对账单', () => {
    expect(CAPABILITY.BILLING_HISTORY.state).toBe('BLOCKED');
    expect(CAPABILITY.BILLING_HISTORY.release).toContain('未计价用量对账单');
  });
});

describe('Phase36 CR-18 身份页事实标注', () => {
  it('不再出现 Provider authoritative，改为模拟/未执行标记', () => {
    const src = read('app/dashboard/settings/identity/page.tsx');
    // 断言没有把权威文案渲染给用户（排除注释中的历史引用）
    expect(src).not.toContain('>Provider authoritative<');
    expect(src).not.toContain('"Provider authoritative"');
    expect(src).toContain('INTERNAL_SIMULATION');
    expect(src).toContain('NOT_PERFORMED');
    expect(src).toContain('NOT_LIVE');
    expect(src).toContain('identity.types.ts:40-42');
  });
});

describe('Phase36 D-01~D-06 页面收敛', () => {
  it('D-01/D-02 平台总览不再用 mock-data 或死链 /platform/trust', () => {
    const src = read('app/platform/(console)/page.tsx');
    expect(src).toContain('API_PATHS.platform.platform_dashboard_get');
    // 没有实际的 mock-data import（排除注释中的说明文字）
    expect(src).not.toContain('from "@/lib/mock-data"');
    expect(src).not.toContain("from '@/lib/mock-data'");
    // 没有指向死链的 href（排除注释中的说明文字）
    expect(src).not.toContain('href="/platform/trust"');
    expect(src).toContain('href: "/platform/disputes"');
    expect(src).toContain('ResourceState');
  });

  it('D-03 系统运维逐项标注 NOOP', () => {
    const src = read('app/platform/(console)/system/page.tsx');
    expect((src.match(/NOOP/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect(src).toContain('不代表真实系统健康状态');
    expect(src).toContain('示例');
  });

  it('D-04 功能开关仅布尔键可切换，非布尔键只读', () => {
    const src = read('app/platform/(console)/settings/feature-flags/page.tsx');
    expect(src).toContain('isBooleanValue');
    expect(src).toContain('非布尔键 · 只读');
    expect(src).toContain('reason.trim().length >= 3');
    expect(src).toContain('useApiList');
  });

  it('D-06 仪表盘欢迎语来自 /auth/me 而非硬编码姓名', () => {
    const src = read('app/dashboard/page.tsx');
    expect(src).toContain('API_PATHS.auth.auth_me_get');
    expect(src).toContain('welcomeName');
    expect(src).toContain('merchant_name');
    expect(src).not.toContain('欢迎回来，Koto Studio');
  });
});
