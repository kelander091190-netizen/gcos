import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, join } from 'node:path';

const root = resolve(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

describe('Phase G — 买家退款真实接线', () => {
  const page = read('app/(buyer)/refunds/page.tsx');

  it('列表、申请、详情都调用真实契约端点', () => {
    expect(page).toContain('API_PATHS.refund.buyer_refunds_get');
    expect(page).toContain('API_PATHS.refund.buyer_orders_orderNo_refund_requests_post');
    expect(page).toContain('API_PATHS.refund.buyer_refunds_refundId_get');
  });

  it('申请带 CSRF 与幂等键，金额按币种小数位解析，不前端计算', () => {
    expect(page).toContain('buyerCsrfHeaders()');
    expect(page).toContain("'idempotency-key'");
    expect(page).toContain('decimalStringToMinor(amount, currency)');
    expect(page).toContain('amount_minor: parsed.amountMinor');
    expect(page).not.toMatch(/\/\s*100\b/);
  });

  it('展示服务端状态历史与冻结语义，不伪造成功', () => {
    expect(page).toContain('statusHistory');
    expect(page).toContain('REFUND_AUTHORITATIVE_EVIDENCE_MISSING');
    expect(page).toContain('MOCK_ONLY');
  });
});

describe('Phase G — 买家/商户争议真实接线', () => {
  const form = read('components/buyer/DisputeForm.tsx');
  const list = read('app/(buyer)/disputes/page.tsx');
  const detail = read('app/(buyer)/disputes/[id]/page.tsx');
  const mList = read('app/dashboard/disputes/page.tsx');
  const mDetail = read('app/dashboard/disputes/[id]/page.tsx');

  it('争议创建 DTO 无非法 detail 字段，带 CSRF 与幂等键', () => {
    expect(form).toContain('buyerCsrfHeaders()');
    expect(form).toContain('idempotencyKey:');
    expect(form).not.toContain('detail: detail.trim()');
    expect(form).toContain('reason: combinedReason');
  });

  it('买家列表/详情使用真实 API 并支持举证与撤回', () => {
    expect(list).toContain('API_PATHS.ops.buyer_ops_disputes_get');
    expect(detail).toContain('API_PATHS.ops.buyer_ops_disputes_id_get');
    expect(detail).toContain('API_PATHS.ops.buyer_ops_disputes_id_evidence_post');
    expect(detail).toContain('API_PATHS.ops.buyer_ops_disputes_id_cancel_post');
    expect(detail).toContain('EVIDENCE_REQUESTED');
  });

  it('商户争议列表不再消费 merchantDisputesPage 示例配置', () => {
    expect(mList).toContain('useApiList');
    expect(mList).toContain('API_PATHS.ops.merchant_ops_disputes_get');
    expect(mList).not.toContain('merchantDisputesPage');
    expect(mList).not.toContain('SimpleTablePageView');
    expect(mDetail).toContain('API_PATHS.ops.merchant_ops_disputes_id_respond_post');
    expect(mDetail).toContain('NOT_IMPLEMENTED');
  });
});

describe('Phase G — 平台任务/SLA/审计与退款决策', () => {
  const refunds = read('app/platform/(console)/refunds/page.tsx');
  const dispute = read('app/platform/(console)/disputes/[id]/page.tsx');
  const sla = read('app/platform/(console)/sla/page.tsx');
  const audit = read('app/platform/(console)/operations-audit/page.tsx');
  const nav = read('config/navigation.ts');

  it('平台退款页接结果查询与 MOCK 提交端点', () => {
    expect(refunds).toContain('API_PATHS.refund.platform_refunds_refundId_result_get');
    expect(refunds).toContain('API_PATHS.refund.platform_refunds_refundId_submit_post');
    expect(refunds).toContain('channel: "MOCK"');
    expect(refunds).toContain('MOCK_ONLY');
  });

  it('平台争议详情支持证据审核与租户关联', () => {
    expect(dispute).toContain('API_PATHS.ops.platform_ops_disputes_id_request_evidence_post');
    expect(dispute).toContain('API_PATHS.ops.platform_ops_disputes_id_link_tenant_post');
    expect(dispute).toContain('evidence');
  });

  it('SLA 已有权威端点后接入真实自动化 API，操作审计走真实端点', () => {
    expect(sla).toContain('SlaAutomation');
    const automation = read('components/platform/SlaAutomation.tsx');
    expect(automation).toContain('/sla/rules');
    expect(automation).toContain('PENDING_BUSINESS_DECISION');
    expect(automation).not.toContain('NOT_IMPLEMENTED');
    expect(sla).not.toContain('TK-');
    expect(audit).toContain('API_PATHS.ops.platform_ops_audit_get');
    expect(nav).toContain('href: "/platform/sla"');
    expect(nav).toContain('href: "/platform/operations-audit"');
    expect(nav).toContain('运营任务中心');
  });
});

describe('Phase G — E3 静态假数据清理（security-lead §2 回应）', () => {
  it('正式页面不再 import mock-data', () => {
    const files = walk(join(root, 'app')).concat(walk(join(root, 'components')));
    const offenders = files.filter((f) => /from\s+['"]@\/lib\/mock-data['"]/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('dashboard 三页去掉示例订单/商品/趋势图，演示态不展示假数据', () => {
    const orders = read('app/dashboard/orders/page.tsx');
    const products = read('app/dashboard/products/page.tsx');
    const home = read('app/dashboard/page.tsx');
    expect(orders).not.toContain('from "@/lib/mock-data"');
    expect(orders).toContain('演示模式：不请求真实订单接口');
    expect(products).not.toContain('from "@/lib/mock-data"');
    expect(products).toContain('演示模式：不请求真实商品接口');
    expect(home).not.toContain('merchantStats');
    expect(home).not.toContain('function TrendChart');
    expect(home).toContain('演示模式：未连接报表端点');
  });

  it('履约状态机与平台商户示例已移除', () => {
    const fulfillment = read('app/dashboard/fulfillment/page.tsx');
    const merchants = read('app/platform/(console)/merchants/page.tsx');
    expect(fulfillment).not.toContain('serviceStates');
    expect(fulfillment).toContain('NOT_IMPLEMENTED');
    expect(fulfillment).toContain('BLOCKED_MIGRATION_0043');
    expect(merchants).not.toContain('platformMerchants');
    expect(merchants).toContain('演示模式：不请求真实商户接口');
  });

  it('apiDeps 路径修正，角色权限/工单处理命中 REAL_ENDPOINTS', () => {
    const cfg = read('lib/console-pages.ts');
    const view = read('components/domain/SimpleTablePageView.tsx');
    expect(cfg).toContain('GET /platform/ops/governance');
    expect(cfg).not.toContain('GET /merchant/reports/ops/governance');
    expect(view).toMatch(/角色权限:\s*\{[\s\S]{0,200}?path: '\/platform\/ops\/users'/);
    expect(view).toMatch(/工单处理:\s*\{[\s\S]{0,200}?path: '\/platform\/ops\/tickets'/);
  });

  it('死配置仍未被正式页面消费', () => {
    const files = walk(join(root, 'app'));
    const consumers = files.filter((f) => {
      const s = readFileSync(f, 'utf8');
      return /merchantTransactionsPage|financePage/.test(s);
    });
    expect(consumers).toEqual([]);
  });
});

describe('Phase G — 平台任务中心真实接线（0048 ops_task）', () => {
  const endpoints = read('lib/api-endpoints.ts');
  const list = read('app/platform/(console)/ops/tasks/page.tsx');
  const detail = read('app/platform/(console)/ops/tasks/[id]/page.tsx');
  const nav = read('config/navigation.ts');

  it('登记真实任务端点，不再保留 BLOCKED 文案', () => {
    for (const key of [
      'platform_ops_tasks_get',
      'platform_ops_tasks_id_get',
      'platform_ops_tasks_id_assign_post',
      'platform_ops_tasks_id_start_post',
      'platform_ops_tasks_id_complete_post',
      'platform_ops_tasks_id_cancel_post',
    ]) {
      expect(endpoints, `缺少契约键 ${key}`).toContain(key);
    }
    expect(list).not.toContain('后端不存在');
    expect(list).not.toContain('BLOCKED');
    expect(nav).not.toContain('badge: "BLOCKED"');
  });

  it('列表走真实 API，支持筛选/分页/权限态与服务端 slaOverdue', () => {
    expect(list).toContain('useApiList');
    expect(list).toContain('API_PATHS.ops.platform_ops_tasks_get');
    expect(list).toContain('params.set("state"');
    expect(list).toContain('params.set("priority"');
    expect(list).toContain('offset');
    expect(list).toContain('PermissionDeniedState');
    expect(list).toContain('slaOverdue');
    expect(list).not.toContain('const TASKS');
    expect(list).not.toContain('new Date(');
  });

  it('详情接 assign/start/complete/cancel 并展示服务端结果', () => {
    expect(detail).toContain('API_PATHS.ops.platform_ops_tasks_id_get');
    expect(detail).toContain('API_PATHS.ops.platform_ops_tasks_id_assign_post');
    expect(detail).toContain('API_PATHS.ops.platform_ops_tasks_id_start_post');
    expect(detail).toContain('API_PATHS.ops.platform_ops_tasks_id_complete_post');
    expect(detail).toContain('API_PATHS.ops.platform_ops_tasks_id_cancel_post');
    expect(detail).toContain('csrfHeaders()');
    expect(detail).toContain('assigneeRef');
    expect(detail).toContain('onSuccess');
  });
});
