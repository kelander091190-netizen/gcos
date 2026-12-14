import { describe, expect, it } from 'vitest';
import { OpsDomainError } from '../ops.errors';
import { buyerActor, merchantActor, platformActor } from '../ops.types';
import { buildOpsHarness } from './ops-test-harness';

const BUYER = buyerActor('buyer_ref_2');
const MERCHANT = merchantActor('tenant_2', 'user_2');
const PLATFORM = platformActor('opsusr_support_1', 'PLATFORM_SUPPORT');

function capture(fn: () => unknown): OpsDomainError {
  try {
    fn();
  } catch (error) {
    if (error instanceof OpsDomainError) return error;
    throw error;
  }
  throw new Error('expected an OpsDomainError');
}

describe('Support ticket state machine', () => {
  it('walks all states including REOPEN and keeps replies append-only', () => {
    const { tickets } = buildOpsHarness();
    const created = tickets.create({
      actor: BUYER,
      subject: '无法下载',
      body: '支付后没有下载入口',
    });
    expect(created.status).toBe('OPEN');

    expect(
      tickets.assign({ id: created.id, actor: PLATFORM, assigneeId: 'support-01' }).status,
    ).toBe('ASSIGNED');
    expect(tickets.startProgress({ id: created.id, actor: PLATFORM }).status).toBe('IN_PROGRESS');

    const waiting = tickets.reply({ id: created.id, actor: PLATFORM, body: '请提供订单号' });
    expect(waiting.status).toBe('WAITING_CUSTOMER');
    const firstReply = waiting.replies[0];

    const progressing = tickets.reply({ id: created.id, actor: BUYER, body: '订单号 ORD-9' });
    expect(progressing.status).toBe('IN_PROGRESS');
    expect(progressing.replies).toHaveLength(2);
    expect(progressing.replies[0]).toEqual(firstReply);

    expect(tickets.resolve({ id: created.id, actor: PLATFORM, reason: '问题已解决' }).status).toBe(
      'RESOLVED',
    );
    expect(tickets.close({ id: created.id, actor: PLATFORM, reason: '归档' }).status).toBe(
      'CLOSED',
    );
    expect(tickets.reopen({ id: created.id, actor: BUYER, reason: '问题复现' }).status).toBe(
      'REOPEN',
    );
    expect(
      tickets.assign({ id: created.id, actor: PLATFORM, assigneeId: 'support-02' }).status,
    ).toBe('ASSIGNED');
  });

  it('rejects illegal transitions and terminal replies', () => {
    const { tickets } = buildOpsHarness();
    const created = tickets.create({
      actor: MERCHANT,
      subject: '对账问题',
      body: '结算金额不一致',
    });

    expect(
      tickets.assign({ id: created.id, actor: PLATFORM, assigneeId: 'support-01' }).status,
    ).toBe('ASSIGNED');
    expect(tickets.startProgress({ id: created.id, actor: PLATFORM }).status).toBe('IN_PROGRESS');

    const waiting = tickets.reply({ id: created.id, actor: PLATFORM, body: '请补充截图' });
    tickets.reply({ id: waiting.id, actor: MERCHANT, body: '已补充' });
    const resolved = tickets.resolve({ id: created.id, actor: PLATFORM, reason: '已处理完成' });
    expect(resolved.status).toBe('RESOLVED');
    expect(
      capture(() => tickets.reply({ id: created.id, actor: PLATFORM, body: '终态回复' })).code,
    ).toBe('OPS_STATE_CONFLICT');
    expect(
      capture(() => tickets.assign({ id: created.id, actor: PLATFORM, assigneeId: 'x' })).code,
    ).toBe('OPS_STATE_CONFLICT');
  });

  it('blocks cross-tenant and cross-scope access', () => {
    const { tickets } = buildOpsHarness();
    const buyerTicket = tickets.create({ actor: BUYER, subject: '买家工单', body: '需要人工协助' });
    const merchantTicket = tickets.create({
      actor: MERCHANT,
      subject: '商户工单',
      body: '后台异常',
    });

    expect(capture(() => tickets.getForOwner(buyerTicket.id, MERCHANT)).code).toBe('OPS_NOT_FOUND');
    expect(
      capture(() => tickets.getForOwner(merchantTicket.id, buyerActor('other_buyer'))).code,
    ).toBe('OPS_NOT_FOUND');
    expect(
      capture(() => tickets.getForOwner(buyerTicket.id, platformActor('p', 'PLATFORM_OWNER'))).code,
    ).toBe('OPS_FORBIDDEN');
    expect(tickets.listForOwner(merchantActor('other_tenant', 'u'))).toHaveLength(0);
  });
});
