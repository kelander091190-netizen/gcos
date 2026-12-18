import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';

const root = resolve(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

describe('Phase J — 平台商户审核页真实接线', () => {
  const page = read('app/platform/(console)/merchant-reviews/page.tsx');

  it('只调用 M26-A 的真实 DEFINER 投影端点，无硬编码商户', () => {
    expect(page).toContain('"/platform/merchant-reviews"');
    expect(page).toContain('/decide');
    expect(page).not.toContain('mock-data');
    expect(page).not.toContain('示例商户');
    expect(page).not.toContain('T-1042');
  });

  it('决策体与 DTO 字段一致，带 CSRF 与 step-up 密码', () => {
    expect(page).toContain('decision,');
    expect(page).toContain('reasonCode: reasonCode.trim()');
    expect(page).toContain('confirmPassword: password');
    expect(page).toContain('csrfHeaders()');
  });

  it('只展示后端状态机允许的决策项，终态不出按钮', () => {
    expect(page).toContain('NOT_SUBMITTED: ["PENDING"]');
    expect(page).toContain('PENDING: ["APPROVED", "REJECTED", "NEEDS_INFO"]');
    expect(page).toContain('NEEDS_INFO: ["PENDING"]');
    expect(page).toContain('APPROVED: []');
    expect(page).toContain('REJECTED: []');
  });

  it('权限位、拒绝态与 request_id 均存在', () => {
    expect(page).toContain('platform:merchant:read');
    expect(page).toContain('platform:merchant:suspend');
    expect(page).toContain('PermissionDeniedState');
    expect(page).toContain('request_id');
    expect(read('config/navigation.ts')).toContain('href: "/platform/merchant-reviews"');
  });

  it('决策前申请 merchant_review_decision 的 operation-bound step-up 票据', () => {
    expect(page).toContain('"/platform/auth/mfa/step-up/challenge"');
    expect(page).toContain('operation: "merchant_review_decision"');
    expect(page).toContain('code: mfaCode.trim()');
    // 后端 DTO 字段名按 platform-auth.controller.ts:23-26 核对
    const dto = readFileSync(resolve(root, '../../api/src/platform/platform-auth.controller.ts'), 'utf8');
    expect(dto).toContain('class PlatformStepUpChallengeDto');
    expect(dto).toContain("operation!: (typeof HIGH_RISK_OPERATIONS)[number]");
    expect(dto).toMatch(/code!:\s*string/);
  });

  it('决策请求携带 x-step-up-token，无票据不得提交，票据不写持久存储', () => {
    expect(page).toContain('"x-step-up-token": stepUpToken');
    expect(page).toContain('if (!stepUpToken)');
    expect(page).not.toContain('localStorage');
    expect(page).not.toContain('sessionStorage');
    expect(page).not.toContain('console.log');
    expect(page).toContain('setStepUpDenied(true)');
  });
});

describe('Phase J — Feature Flags 接真实 flag 端点', () => {
  const page = read('app/platform/(console)/settings/feature-flags/page.tsx');

  it('五类端点全部调用，不再只切 settings 布尔键', () => {
    expect(page).toContain('"/platform/ops/feature-flags"');
    expect(page).toContain('/mutations');
    expect(page).toContain('/events');
    expect(page).toContain('/evaluation');
    expect(page).toContain('Feature Flag 列表');
    expect(page.indexOf('"/platform/ops/feature-flags"')).toBeLessThan(page.indexOf('useApiList<Setting>'));
  });

  it('写操作先取 operation-bound step-up 令牌，令牌只在内存', () => {
    expect(page).toContain('"/platform/auth/mfa/step-up/challenge"');
    expect(page).toContain('operation: "feature_flag_change"');
    expect(page).toContain('"x-step-up-token"');
    expect(page).not.toContain('localStorage');
    expect(page).not.toContain('sessionStorage');
  });

  it('创建/变更 DTO 字段与后端一致', () => {
    expect(page).toContain('defaultEnabled: createForm.defaultEnabled === "true"');
    expect(page).toContain('expectedVersion: Number(mutationForm.expectedVersion)');
    expect(page).toContain('reason: mutationForm.reason.trim()');
    for (const value of ['SUBMIT', 'APPROVE', 'REJECT', 'ENABLE', 'DISABLE', 'ROLLBACK', 'ARCHIVE']) {
      expect(page).toContain(value);
    }
  });

  it('保留原系统配置功能（既有断言不回退）', () => {
    expect(page).toContain('LegacySettingsSection');
    expect(page).toContain('isBooleanValue');
    expect(page).toContain('非布尔键 · 只读');
    expect(page).toContain('reason.trim().length >= 3');
    expect(page).toContain('useApiList');
    expect(page).toContain('PermissionDeniedState');
  });
});

describe('Phase J — 商户工单写操作', () => {
  const page = read('app/dashboard/tickets/page.tsx');

  it('不再使用只读 SimpleTablePageView，改为真实列表/详情/写端点', () => {
    expect(page).not.toContain('SimpleTablePageView');
    expect(page).toContain('"/merchant/ops/tickets"');
    expect(page).toContain('/reply');
    expect(page).toContain('/reopen');
    expect(page).toContain('apiGet<unknown>(`/merchant/ops/tickets/${encodeURIComponent(id)}`)');
  });

  it('建单/回复/重开请求体与 DTO 一致且带 CSRF', () => {
    expect(page).toContain('subject: createForm.subject.trim()');
    expect(page).toContain('idempotencyKey: newIdempotencyKey()');
    expect(page).toContain('{ body: replyBody.trim() }');
    expect(page).toContain('{ reason: reopenReason.trim() }');
    expect(page).toContain('csrfHeaders()');
  });

  it('拒绝态、错误态、request_id 与状态限制都在', () => {
    expect(page).toContain('PermissionDeniedState');
    expect(page).toContain('request_id');
    expect(page).toContain('["RESOLVED", "CLOSED"]');
    expect(page).not.toContain('mock-data');
  });
});
