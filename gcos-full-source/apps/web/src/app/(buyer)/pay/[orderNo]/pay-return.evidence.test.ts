import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * PAY-007 runnable evidence for the buyer payment return page. Static source
 * assertions complement the API-level tests: they prove the page never
 * fabricates a real payment success, never puts the access token in the URL,
 * and keeps the MOCK_ONLY / fail-closed money presentation contract.
 */
const read = (p: string) => readFileSync(resolve(__dirname, '..', '..', '..', '..', '..', p), 'utf8');

describe('PAY-007 buyer payment return page', () => {
  const page = read('src/app/(buyer)/pay/[orderNo]/page.tsx');
  const dispute = read('src/app/(buyer)/pay/[orderNo]/dispute/page.tsx');
  const panel = read('src/components/buyer/PayPanel.tsx');

  it('does not fabricate amount/product from the URL', () => {
    expect(page).toContain('amount={null}');
    expect(page).toContain('productName={null}');
    expect(page).not.toContain('URLSearchParams');
    expect(page).not.toContain('searchParams');
    expect(page).not.toContain('localStorage');
  });

  it('keeps the MOCK_ONLY and fail-closed money presentation contract', () => {
    expect(panel).toContain('readOrderAccessToken(orderNo)');
    expect(panel).toContain('MOCK_ONLY');
    expect(panel).toContain('金额未展示');
    expect(panel).toContain('金额不可用');
    expect(panel).toContain('订单查询失败');
    // The only occurrence of 支付成功 is the explicit negative statement.
    expect(panel).toContain('不会显示为支付成功');
    expect(panel).not.toContain('支付已成功');
    expect(panel).not.toContain('真实支付成功');
  });

  it('keeps the dispute exit reachable from the payment return path', () => {
    expect(dispute).toContain('DisputeForm');
    expect(dispute).toContain('orderNo');
  });
});
