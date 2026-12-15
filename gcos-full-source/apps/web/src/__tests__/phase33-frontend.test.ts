import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { API_OPERATIONS, API_PATHS } from '../lib/api-endpoints';
import { CAPABILITY } from '../lib/capability';
import {
  STATUS_TONE,
  TRANSACTION_COLUMNS,
  buildTransactionFacts,
  describeStatus,
  describeTransactionType,
  displayMinorAmount,
  findTransaction,
} from '../lib/phase33-facts';

const read = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');

describe('Phase33 事实标注纯函数', () => {
  it('五类状态都有非空文字，不只靠颜色', () => {
    const samples = ['SUCCEEDED', 'PROCESSING', 'PENDING', 'FAILED', 'UNKNOWN', 'nonsense', ''];
    const labels = samples.map((s) => describeStatus(s).label);
    for (const label of labels) expect(label.trim().length).toBeGreaterThan(0);
    expect(describeStatus('SUCCEEDED').kind).toBe('succeeded');
    expect(describeStatus('PROCESSING').kind).toBe('processing');
    expect(describeStatus('PENDING').kind).toBe('pending');
    expect(describeStatus('FAILED').kind).toBe('failed');
    expect(describeStatus('nonsense').kind).toBe('unknown');
    expect(describeStatus('nonsense').label).toContain('未知');
    expect(describeStatus('').label).toContain('未知');
    for (const kind of Object.keys(STATUS_TONE) as Array<keyof typeof STATUS_TONE>) {
      expect(STATUS_TONE[kind]).toBeTruthy();
    }
  });

  it('未登记状态不被推断为成功', () => {
    expect(describeStatus('WEIRD_NEW_STATE').kind).not.toBe('succeeded');
    expect(describeStatus('NOT_VERIFIED').kind).toBe('pending');
    expect(describeStatus('NOT_ATTEMPTED').kind).toBe('pending');
  });

  it('金额只展示整数 minor 与显式币种，不换算、不混加', () => {
    expect(displayMinorAmount(15800, 'USD')).toBe('15800 minor · USD');
    expect(displayMinorAmount(120000, 'JPY')).toBe('120000 minor · JPY');
    expect(displayMinorAmount(100, '')).toBe('100 minor · 币种未提供');
    expect(displayMinorAmount('100', 'USD')).toBe('金额未提供 · USD');
    expect(displayMinorAmount(100, 'USD')).not.toContain('1.58');
  });

  it('事实清单只来自服务端字段，不补造事件时间线', () => {
    const row = {
      reference: 'TX-1',
      type: 'REFUND',
      order_no: 'ORD-1',
      status: 'PENDING',
      amount_minor: 500,
      currency: 'EUR',
      ledger_status: 'NOT_ATTEMPTED',
      created_at: '2026-12-13T00:00:00.000Z',
      counterparty: 'buyer@example.com',
      ledger_journal_id: 'J-9',
      evidence_digest: 'sha256:abc',
    };
    const facts = buildTransactionFacts(row);
    const byLabel = new Map(facts.map((f) => [f.label, f.value]));
    expect(byLabel.get('金额与币种')).toBe('500 minor · EUR');
    expect(byLabel.get('账本记录状态')).toContain('待确认');
    expect(byLabel.get('交易类型')).toContain('退款');
    expect(facts.some((f) => /事件/.test(f.label))).toBe(false);
    expect(describeTransactionType('UNSEEN')).toBe('UNSEEN');
  });

  it('详情按参考号定位，缺失时返回 null', () => {
    const rows = [{ reference: 'A' }, { reference: 'B' }];
    expect(findTransaction(rows, 'B')?.reference).toBe('B');
    expect(findTransaction(rows, 'C')).toBeNull();
    expect(findTransaction(rows, null)).toBeNull();
  });

  it('交易列字段与后端 MerchantTransactionView 对齐', () => {
    const keys = TRANSACTION_COLUMNS.map((c) => c.key);
    expect(keys).toContain('reference');
    expect(keys).not.toContain('id');
    expect(keys).not.toContain('pricing_currency');
    const service = read('../../api/src/merchant/merchant-operations.service.ts');
    for (const field of [
      'reference',
      'type',
      'amount_minor',
      'currency',
      'status',
      'ledger_status',
    ]) {
      expect(service).toContain(field);
    }
  });
});

describe('Phase33 端点白名单', () => {
  it('新页面只使用契约已登记的真实路径', () => {
    expect(API_PATHS.merchant.merchant_transactions_get).toBe('/merchant/transactions');
    expect(API_PATHS.settlement.merchant_settlement_center_get).toBe('/merchant/settlement/center');
    expect(API_PATHS.settlement.merchant_settlement_applications_get).toBe(
      '/merchant/settlement/applications',
    );
    expect(API_PATHS.subscription.merchant_subscription_get).toBe('/merchant/subscription');
    expect(API_PATHS.subscription.merchant_subscription_events_get).toBe(
      '/merchant/subscription/events',
    );
    expect(API_PATHS.ops.platform_ops_settings_get).toBe('/platform/ops/settings');
  });

  it('Phase33 D 组续费/套餐变更端点 operationId 与后端 controller 对齐', () => {
    expect(API_PATHS.subscription.merchant_subscription_renewals_post).toBe(
      '/merchant/subscription/renewals',
    );
    expect(API_PATHS.subscription.merchant_subscription_plan_change_post).toBe(
      '/merchant/subscription/plan-change',
    );
    const byId = new Map(API_OPERATIONS.map((o) => [o.operationId, o]));
    expect(byId.get('merchantSubscriptionRenewal')?.path).toBe('/merchant/subscription/renewals');
    expect(byId.get('merchantSubscriptionPlanChange')?.path).toBe(
      '/merchant/subscription/plan-change',
    );
    expect(byId.get('merchantSubscriptionRenewal')?.method).toBe('POST');
    expect(byId.get('merchantSubscriptionPlanChange')?.method).toBe('POST');
  });

  it('未落地能力均标为 BLOCKED，不伪造 LIVE', () => {
    for (const key of [
      'PLAN_CATALOG',
      'BILLING_HISTORY',
      'FEE_RULES',
      'PLATFORM_PROVIDER',
      'PLATFORM_SUBSCRIPTION',
    ]) {
      expect(CAPABILITY[key]?.state).toBe('BLOCKED');
      expect(CAPABILITY[key]?.release).toBeTruthy();
    }
    expect(CAPABILITY.PLATFORM_PROVIDER?.label).toContain('NOT_LIVE');
  });
});

describe('Phase33 页面真实接线与事实标注', () => {
  it('交易页由真实列表视图驱动，桌面表格 + 移动卡片双布局', () => {
    const page = read('app/dashboard/transactions/page.tsx');
    expect(page).toContain('TransactionLedgerView');
    expect(page).not.toContain('merchantTransactionsPage');
    const view = read('components/domain/TransactionLedgerView.tsx');
    expect(view).toContain('API_PATHS.merchant.merchant_transactions_get');
    expect(view).toContain('useApiList');
    expect(view).toContain('CapabilityBanner');
    expect(view).toContain('hidden overflow-x-auto md:block');
    expect(view).toContain('md:hidden');
    expect(view).toContain('OBSERVATION_ONLY');
    expect(view).toContain('NOT_LIVE');
    expect(view).toContain('无独立 detail 端点');
    expect(view).not.toContain('提现');
    expect(view).not.toContain('已到账');
  });

  it('SimpleTablePageView 交易字段不再使用不存在的 id / pricing_currency', () => {
    const src = read('components/domain/SimpleTablePageView.tsx');
    // 白盒断言只核对字段语义，不绑定 prettier 的引号风格。
    const block = src.match(/(['"]?)交易与财务\1\s*:\s*\{[\s\S]*?\n\s*\},/)?.[0] ?? '';
    expect(block).toMatch(/fields\s*:/);
    for (const field of ['reference', 'type', 'amount_minor', 'currency', 'status', 'ledger_status']) {
      expect(block).toContain(field);
    }
    expect(block).not.toContain('pricing_currency');
    expect(src).toContain('describeStatus');
  });

  it('资金页标注 OBSERVATION_ONLY / NOT_LIVE 且费用能力横幅存在', () => {
    const src = read('app/dashboard/settlement/page.tsx');
    // 端点必须走 API_PATHS 契约键，不再允许裸路径字符串（P0 契约治理）。
    expect(src).toContain('API_PATHS.settlement.merchant_settlement_center_get');
    expect(src).toContain('API_PATHS.settlement.merchant_settlement_applications_get');
    expect(src).not.toContain("'/merchant/settlement/center'");
    expect(src).toContain('OBSERVATION_ONLY');
    expect(src).toContain('NOT_LIVE');
    expect(src).toMatch(/cap\s*=\s*['"]FEE_RULES['"]/);
    expect(src).not.toContain('点击提现');
  });

  it('订阅页套餐目录与账单历史以能力横幅披露，不硬编码账单', () => {
    const src = read('app/dashboard/settings/subscription/page.tsx');
    expect(src).toContain('cap="PLAN_CATALOG"');
    expect(src).toContain('cap="BILLING_HISTORY"');
    expect(src).toContain('不收费、不开票');
    expect(src).toContain('describeStatus');
    expect(src).not.toContain('const BILLS');
    expect(src).not.toContain('const PLANS');
  });

  it('平台设置含 Provider / 费用规则 / 订阅管理三个缺口 Tab', () => {
    const src = read('app/platform/(console)/settings/page.tsx');
    expect(src).toContain('PlatformProviderPanel');
    expect(src).toContain('PlatformFeeRulesPanel');
    expect(src).toContain('PlatformSubscriptionPanel');
    const panels = read('components/domain/PlatformCapabilityPanels.tsx');
    expect(panels).toContain('cap="PLATFORM_PROVIDER"');
    expect(panels).toContain('cap="FEE_RULES"');
    expect(panels).toContain('cap="PLATFORM_SUBSCRIPTION"');
    expect((panels.match(/NOT_LIVE/g) ?? []).length).toBeGreaterThanOrEqual(3);
    expect(panels).not.toContain('card_payments');
  });

  it('对账页启用能力横幅并披露三方差异端点未登记', () => {
    const src = read('app/platform/(console)/reconciliation/page.tsx');
    expect(src).toContain("cap: 'RECONCILIATION'");
    expect(src).toContain('OBSERVATION_ONLY');
    expect(src).toContain('NOT_LIVE');
    expect(src).toContain('契约登记');
  });

  it('订阅续费与套餐变更走真实写端点且标注模拟不扣款', () => {
    const page = read('app/dashboard/settings/subscription/page.tsx');
    expect(page).toContain('SubscriptionLifecycleActions');
    const src = read('components/domain/SubscriptionLifecycleActions.tsx');
    expect(src).toContain('API_PATHS.subscription.merchant_subscription_renewals_post');
    expect(src).toContain('API_PATHS.subscription.merchant_subscription_plan_change_post');
    expect(src).toContain('csrfHeaders()');
    expect(src).toContain('INTERNAL_SIMULATION');
    expect(src).toContain('不扣款');
    expect(src).toContain('不代表真实扣款');
    expect(src).not.toContain('扣款成功');
    expect(src).not.toContain('充值');
  });

  it('买家通知不再硬编码假支付成功', () => {
    const src = read('app/(buyer)/notifications/page.tsx');
    expect(src).toContain('API_PATHS.ops.buyer_ops_notifications_get');
    expect(src).toContain('ResourceState');
    expect(src).not.toContain('支付成功');
    expect(src).not.toContain('const ITEMS');
  });

  it('新增/修改文件不含静态假交易或假账单数组', () => {
    const files = [
      'components/domain/TransactionLedgerView.tsx',
      'components/domain/PlatformCapabilityPanels.tsx',
      'app/dashboard/transactions/page.tsx',
      'app/dashboard/settlement/page.tsx',
      'app/dashboard/settings/subscription/page.tsx',
      'app/platform/(console)/settings/page.tsx',
      'app/platform/(console)/reconciliation/page.tsx',
    ];
    for (const file of files) {
      const src = read(file);
      expect(src).not.toMatch(/const\s+(FAKE|MOCK|DEMO)_?(TXN|BILL|PLAN|PAYMENT)/i);
      expect(src).not.toMatch(/\[\{[^\]]*TXN-\d+/);
    }
  });
});
