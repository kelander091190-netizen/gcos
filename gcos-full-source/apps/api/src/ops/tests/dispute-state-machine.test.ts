import { describe, expect, it } from 'vitest';
import { OpsDomainError } from '../ops.errors';
import { buyerActor, merchantActor, platformActor } from '../ops.types';
import { buildOpsHarness } from './ops-test-harness';

const BUYER = buyerActor('buyer_ref_1');
const MERCHANT = merchantActor('tenant_1', 'user_1');
const PLATFORM = platformActor('opsusr_owner_1', 'PLATFORM_OWNER');

function capture(fn: () => unknown): OpsDomainError {
  try {
    fn();
  } catch (error) {
    if (error instanceof OpsDomainError) return error;
    throw error;
  }
  throw new Error('expected an OpsDomainError');
}

describe('Dispute state machine (INTERNAL_SIMULATION / LOCAL_ONLY)', () => {
  it('walks the full legal path and freezes terminal state', () => {
    const { disputes } = buildOpsHarness();
    const created = disputes.createBuyer({ actor: BUYER, orderNo: 'ORD-1', reason: '商品未交付' });
    expect(created.status).toBe('OPEN');
    expect(created.evidence).toHaveLength(0);

    expect(
      disputes.linkTenant({
        id: created.id,
        actor: PLATFORM,
        tenantId: 'tenant_1',
        reason: '复核后关联商户',
      }).tenantId,
    ).toBe('tenant_1');

    expect(
      disputes.requestEvidence({ id: created.id, actor: PLATFORM, reason: '请提交订单凭证' })
        .status,
    ).toBe('EVIDENCE_REQUESTED');

    const responded = disputes.respondMerchant({
      id: created.id,
      actor: MERCHANT,
      tenantId: 'tenant_1',
      content: '商户发货凭证',
    });
    expect(responded.status).toBe('RESPONDED');
    expect(responded.evidence).toHaveLength(1);
    expect(responded.evidence[0].sha256).toMatch(/^[a-f0-9]{64}$/);

    expect(
      disputes.underReview({ id: created.id, actor: PLATFORM, reason: '进入复核队列' }).status,
    ).toBe('UNDER_REVIEW');

    const resolved = disputes.resolve({
      id: created.id,
      actor: PLATFORM,
      decision: 'RESOLVED_BUYER',
      reason: '证据支持买家',
    });
    expect(resolved.status).toBe('RESOLVED_BUYER');
    expect(resolved.resolutionReason).toBe('证据支持买家');
    expect(resolved.resolvedBy).toBe(PLATFORM.id);

    expect(
      capture(() =>
        disputes.requestEvidence({ id: created.id, actor: PLATFORM, reason: '再次补证' }),
      ).code,
    ).toBe('OPS_TERMINAL_STATE');
    expect(
      capture(() => disputes.close({ id: created.id, actor: PLATFORM, reason: '终态关闭' })).code,
    ).toBe('OPS_TERMINAL_STATE');
    expect(
      capture(() =>
        disputes.appendBuyerEvidence({ id: created.id, actor: BUYER, content: '终态追加' }),
      ).code,
    ).toBe('OPS_TERMINAL_STATE');
  });

  it('rejects illegal transitions', () => {
    const { disputes } = buildOpsHarness();
    const created = disputes.createBuyer({ actor: BUYER, orderNo: 'ORD-2', reason: '金额不符' });

    expect(
      capture(() =>
        disputes.resolve({
          id: created.id,
          actor: PLATFORM,
          decision: 'RESOLVED_MERCHANT',
          reason: '跳过复核',
        }),
      ).code,
    ).toBe('OPS_STATE_CONFLICT');

    disputes.linkTenant({
      id: created.id,
      actor: PLATFORM,
      tenantId: 'tenant_1',
      reason: '关联商户用于验证',
    });
    expect(
      capture(() =>
        disputes.respondMerchant({
          id: created.id,
          actor: MERCHANT,
          tenantId: 'tenant_1',
          content: '未请求证据前回应',
        }),
      ).code,
    ).toBe('OPS_STATE_CONFLICT');
    expect(disputes.get(created.id).evidence).toHaveLength(0);
  });

  it('enforces platform-only adjudication and tenant/buyer isolation', () => {
    const { disputes } = buildOpsHarness();
    const created = disputes.createBuyer({ actor: BUYER, orderNo: 'ORD-3', reason: '描述不符' });

    expect(
      capture(() =>
        disputes.resolve({
          id: created.id,
          actor: BUYER,
          decision: 'RESOLVED_BUYER',
          reason: '买家自行裁决',
        }),
      ).code,
    ).toBe('OPS_FORBIDDEN');

    expect(capture(() => disputes.getForMerchant(created.id, 'other_tenant')).code).toBe(
      'OPS_NOT_FOUND',
    );
    expect(capture(() => disputes.getForBuyer(created.id, 'other_buyer')).code).toBe(
      'OPS_NOT_FOUND',
    );
    expect(disputes.listForMerchant('tenant_1')).toHaveLength(0);
  });

  it('keeps evidence append-only with stable sha256', () => {
    const { disputes } = buildOpsHarness();
    const created = disputes.createBuyer({ actor: BUYER, orderNo: 'ORD-4', reason: '物流异常' });
    const first = disputes.appendBuyerEvidence({
      id: created.id,
      actor: BUYER,
      content: '聊天截图',
    });
    const firstEntry = first.evidence[0];
    disputes.requestEvidence({ id: created.id, actor: PLATFORM, reason: '补充物流单号' });
    const second = disputes.appendBuyerEvidence({
      id: created.id,
      actor: BUYER,
      content: '运单号 123',
    });

    expect(second.evidence).toHaveLength(2);
    expect(second.evidence[0]).toEqual(firstEntry);
    expect(second.evidence[1].sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(second.evidence[1].sha256).not.toBe(firstEntry.sha256);
  });
});
