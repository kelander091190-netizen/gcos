import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { API_PATHS, API_OPERATIONS } from '../lib/api-endpoints';
import { MAX_API_RETRIES, shouldRetry, type ApiFail } from '../lib/api-client';

const read = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');
const fail = (code: string, retryable = false): ApiFail => ({
  ok: false,
  error: { code, message: 'x', request_id: 'r', retryable },
});

describe('Phase31 地基组件与错误策略', () => {
  it('DEMO_MODE 默认关闭：只有显式 true 才启用演示数据', () => {
    const client = read('lib/api-client.ts');
    expect(client).toContain("NEXT_PUBLIC_DEMO_MODE === 'true'");
    expect(client).not.toContain("NEXT_PUBLIC_DEMO_MODE !== 'false'");
  });

  it('4xx 不重试，5xx / 网络错误最多重试 3 次', () => {
    expect(MAX_API_RETRIES).toBe(3);
    expect(shouldRetry(fail('HTTP_400', true))).toBe(false);
    expect(shouldRetry(fail('VALIDATION_ERROR', true))).toBe(false);
    expect(shouldRetry(fail('HTTP_500'))).toBe(true);
    expect(shouldRetry(fail('NETWORK_ERROR'))).toBe(true);
    expect(shouldRetry(fail('HTTP_429'))).toBe(true);
  });

  it('四态与异步写组件存在且被页面复用', () => {
    expect(read('components/ui/ResourceState.tsx')).toContain('loading');
    expect(read('components/ui/ResourceState.tsx')).toContain('error');
    expect(read('components/ui/ResourceState.tsx')).toContain('empty');
    expect(read('components/ui/AsyncButton.tsx')).toContain('AsyncButton');
    expect(read('components/ui/Tabs.tsx')).toContain('role="tablist"');
    expect(read('components/ui/Modal.tsx')).toContain('aria-modal="true"');
    expect(read('components/domain/ApiTable.tsx')).toContain('ResourceState');
  });

  it('middleware 按会话 Cookie 区分商户与平台并跳转登录', () => {
    const mw = read('middleware.ts');
    expect(mw).toContain('gcos_session');
    expect(mw).toContain('gcos_platform_session');
    expect(mw).toContain('/platform/login');
  });
});

describe('Phase31 订阅/事故端点白名单（按真实后端路由补入）', () => {
  it('包含 subscription 与 incident 的真实路径与 operationId', () => {
    expect(API_PATHS.subscription.merchant_subscription_get).toBe('/merchant/subscription');
    expect(API_PATHS.subscription.merchant_subscription_events_get).toBe('/merchant/subscription/events');
    expect(API_PATHS.incident.platform_ops_incidents_get).toBe('/platform/ops/incidents');
    expect(API_PATHS.incident.platform_ops_incidents_id_transitions_post).toBe('/platform/ops/incidents/:id/transitions');
    expect(API_OPERATIONS.some((o) => o.operationId === 'merchantSubscriptionCurrent')).toBe(true);
    expect(API_OPERATIONS.some((o) => o.operationId === 'platformIncidentTransition')).toBe(true);
  });
});

describe('Phase31 页面真实接线', () => {
  const wired = [
    'app/dashboard/orders/page.tsx',
    'app/dashboard/products/page.tsx',
    'app/dashboard/refunds/page.tsx',
    'app/dashboard/settlement/page.tsx',
    'app/dashboard/settings/team/page.tsx',
    'app/dashboard/settings/profile/page.tsx',
    'app/platform/(console)/merchants/page.tsx',
    'app/platform/(console)/refunds/page.tsx',
    'app/platform/(console)/disputes/page.tsx',
    'app/dashboard/settings/subscription/page.tsx',
    'app/platform/(console)/incidents/page.tsx',
    'app/platform/(console)/settings/feature-flags/page.tsx',
  ];
  for (const p of wired) {
    it(`${p} 使用真实数据 hook/表格`, () => {
      const src = read(p);
      expect(/useApiList|useApiDetail|ApiTable|templateGallery/.test(src)).toBe(true);
    });
  }

  it('ops/tasks 已接真实 0048 ops_task 端点且不含静态假任务', () => {
    const src = read('app/platform/(console)/ops/tasks/page.tsx');
    expect(src).toContain('API_PATHS.ops.platform_ops_tasks_get');
    expect(src).toContain('useApiList');
    expect(src).not.toContain('BLOCKED');
    expect(src).not.toContain('const TASKS');
  });
});

describe('Phase31 W3 单一引擎边界', () => {
  it('W2 模板页调用统一 templateGallery，不存在第二套渲染引擎', () => {
    const quick = read('app/dashboard/website/quick/page.tsx');
    const tpl = read('app/dashboard/website/template/page.tsx');
    expect(quick).toContain('templateGallery');
    expect(tpl).toContain('templateGallery');
    expect(quick).not.toContain('renderBlocks');
    expect(tpl).not.toContain('renderBlocks');
  });

  it('W3 编辑器与模板中心仍走 lib/w3 内核', () => {
    const editor = read('app/dashboard/website/editor/page.tsx');
    const templates = read('app/dashboard/website/templates/page.tsx');
    expect(editor).toContain('@/lib/w3/api');
    expect(templates).toContain('@/lib/w3/api');
    expect(read('lib/w3/api.ts')).toContain('export async function templateGallery');
  });
});
