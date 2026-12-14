import { describe, expect, it } from 'vitest';
import { NoopNotificationSink } from '../adapters/noop-notification.sink';
import { OpsDomainError } from '../ops.errors';
import type { NotificationSinkPort } from '../ops.ports';
import type { DeliveryResult } from '../ops.types';
import { buildOpsHarness } from './ops-test-harness';

const INTENT = {
  dedupeKey: 'ticket:t1:reply:r1',
  scope: 'PLATFORM' as const,
  principalId: 'PLATFORM_SUPPORT',
  type: 'TICKET_EVENT',
  title: '工单更新',
  body: '收到新回复',
};

class FailingSink implements NotificationSinkPort {
  constructor(private readonly failures: number) {}
  deliver(): DeliveryResult {
    if (this.attempts < this.failures) {
      this.attempts += 1;
      throw new Error('LOCAL_SINK_UNAVAILABLE');
    }
    return { status: 'LOCAL_DELIVERED', sink: 'NOOP', deliveredAt: new Date().toISOString() };
  }
  attempts = 0;
}

describe('Notification center / outbox', () => {
  it('uses the NOOP sink with an explicit LOCAL_DELIVERED marker', () => {
    const sink = new NoopNotificationSink();
    const result = sink.deliver({
      id: 'outbox_1',
      dedupeKey: 'k',
      scope: 'PLATFORM',
      principalId: 'p',
      type: 'T',
      title: 't',
      body: 'b',
      sourceId: null,
      status: 'PENDING',
      attempts: 0,
      lastError: null,
      createdAt: '',
      updatedAt: '',
    });
    expect(result).toMatchObject({ status: 'LOCAL_DELIVERED', sink: 'NOOP' });
  });

  it('dedupes intents by key and delivers once', () => {
    const { notifications } = buildOpsHarness();
    const first = notifications.enqueueAndDeliver(INTENT);
    const second = notifications.enqueueAndDeliver(INTENT);
    expect(second.id).toBe(first.id);
    expect(second.status).toBe('SENT');
    expect(notifications.list('PLATFORM', 'PLATFORM_SUPPORT')).toHaveLength(1);
    expect(notifications.listUnread('PLATFORM', 'PLATFORM_SUPPORT')).toHaveLength(1);
  });

  it('retries pending entries and sends a failed entry to DEAD_LETTER', () => {
    const { notifications } = buildOpsHarness(new FailingSink(99));
    const queued = notifications.enqueue(INTENT);
    expect(queued.status).toBe('PENDING');

    notifications.deliver(queued.id);
    const retry = notifications.deliver(queued.id);
    expect(retry.status).toBe('PENDING');
    expect(retry.attempts).toBe(2);

    const dead = notifications.relayPending()[0];
    expect(dead.status).toBe('DEAD_LETTER');
    expect(dead.attempts).toBe(3);
    expect(dead.lastError).toBe('LOCAL_SINK_UNAVAILABLE');
    expect(notifications.list('PLATFORM', 'PLATFORM_SUPPORT')).toHaveLength(0);
  });

  it('marks only own notifications as read', () => {
    const { notifications, audit } = buildOpsHarness();
    const created = notifications.enqueueAndDeliver({
      ...INTENT,
      dedupeKey: 'buyer:n1:read',
      scope: 'BUYER',
      principalId: 'buyer_ref_1',
    });
    expect(created.status).toBe('SENT');
    const item = notifications.list('BUYER', 'buyer_ref_1')[0];

    try {
      notifications.markRead(item.id, 'BUYER', 'other_buyer');
      throw new Error('expected OpsDomainError');
    } catch (error) {
      expect((error as OpsDomainError).code).toBe('OPS_NOT_FOUND');
    }

    const read = notifications.markRead(item.id, 'BUYER', 'buyer_ref_1');
    expect(read.readAt).not.toBeNull();
    expect(notifications.listUnread('BUYER', 'buyer_ref_1')).toHaveLength(0);
    expect(audit.list().some((e) => e.action === 'NOTIFICATION_MARK_READ')).toBe(true);
  });
});
