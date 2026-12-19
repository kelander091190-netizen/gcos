import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { PLATFORM_PERMISSION, PlatformGuard, RequirePlatform } from '../../platform/platform.guard';
import { OPS_PERMISSIONS, OUTBOX_RELAY_MAX_BATCH } from '../ops.constants';
import { OpsDomainError } from '../ops.errors';
import type { NotificationSinkPort } from '../ops.ports';
import { PlatformOpsController } from '../platform-ops.controller';
import type { DeliveryResult, OpsActor } from '../ops.types';
import { buildOpsHarness } from './ops-test-harness';

const ACTOR: OpsActor = { scope: 'PLATFORM', id: 'opsusr_admin_1', role: 'PLATFORM_ADMIN' };

const INTENT = {
  dedupeKey: 'outbox:platform:test',
  scope: 'PLATFORM' as const,
  principalId: 'PLATFORM_SUPPORT',
  type: 'OUTBOX_TEST',
  title: '投递检查',
  body: 'NOOP sink',
};

class ToggleSink implements NotificationSinkPort {
  fail = false;
  deliveries = 0;

  deliver(): DeliveryResult {
    this.deliveries += 1;
    if (this.fail) throw new Error('LOCAL_SINK_UNAVAILABLE');
    return { status: 'LOCAL_DELIVERED', sink: 'NOOP', deliveredAt: new Date().toISOString() };
  }
}

function buildGuard(permissions: string[]): PlatformGuard {
  const pool = {
    query: async () => ({
      rowCount: 1,
      rows: [
        {
          user_id: 'opsusr_admin_1',
          role: 'PLATFORM_ADMIN',
          email: 'admin@gcos.local',
          display_name: 'Admin',
          permissions,
        },
      ],
    }),
  };
  return new PlatformGuard(pool as never, new Reflector());
}

/** No class-level permission: the probe's handler-level bit is authoritative. */
class ProbeController {}

function contextFor(handler: () => unknown): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        cookies: { gcos_platform_session: 'session-token' },
        requestId: 'req-guard',
      }),
      getResponse: () => ({ clearCookie: () => undefined }),
    }),
    getHandler: () => handler,
    // PlatformGuard now reads class-level metadata too (getAllAndOverride);
    // the fake context must implement the full ExecutionContext surface.
    getClass: () => ProbeController,
  } as unknown as ExecutionContext;
}

class OutboxWriteProbe {
  @RequirePlatform(OPS_PERMISSIONS.OUTBOX_MUTATE)
  write(): void {
    return undefined;
  }
}

describe('platform outbox retry / relay', () => {
  it('retries a DEAD_LETTER entry to SENT, appends one notification and audits it', () => {
    const sink = new ToggleSink();
    sink.fail = true;
    const { notifications, audit } = buildOpsHarness(sink);
    const queued = notifications.enqueue(INTENT);
    notifications.deliver(queued.id);
    notifications.deliver(queued.id);
    const dead = notifications.deliver(queued.id);
    expect(dead.status).toBe('DEAD_LETTER');
    expect(dead.attempts).toBe(3);

    sink.fail = false;
    const retried = notifications.retryOutbox(dead.id, ACTOR, 'req-retry', '人工复核后重试');
    expect(retried.status).toBe('SENT');
    expect(retried.attempts).toBe(4);
    expect(retried.lastError).toBeNull();
    expect(notifications.list('PLATFORM', 'PLATFORM_SUPPORT')).toHaveLength(1);
    expect(audit.list().at(-1)).toMatchObject({
      actorScope: 'PLATFORM',
      actorId: ACTOR.id,
      action: 'NOTIFICATION_OUTBOX_RETRY',
      target: `outbox:${dead.id}`,
      reason: '人工复核后重试',
      result: 'DEAD_LETTER->SENT',
      requestId: 'req-retry',
    });
  });

  it('never retries a SENT entry (no state regression)', () => {
    const { notifications } = buildOpsHarness();
    const sent = notifications.enqueueAndDeliver(INTENT);
    expect(sent.status).toBe('SENT');
    try {
      notifications.retryOutbox(sent.id, ACTOR);
      throw new Error('expected OpsDomainError');
    } catch (error) {
      expect((error as OpsDomainError).code).toBe('OPS_STATE_CONFLICT');
    }
    expect(notifications.listOutbox().find((entry) => entry.id === sent.id)?.attempts).toBe(1);
  });

  it('keeps a DEAD_LETTER entry terminal when its retry fails again', () => {
    const sink = new ToggleSink();
    sink.fail = true;
    const { notifications } = buildOpsHarness(sink);
    const queued = notifications.enqueue(INTENT);
    notifications.deliver(queued.id);
    notifications.deliver(queued.id);
    const dead = notifications.deliver(queued.id);
    const retried = notifications.retryOutbox(dead.id, ACTOR);
    expect(retried.status).toBe('DEAD_LETTER');
    expect(retried.attempts).toBe(4);
    expect(notifications.listOutbox('PENDING')).toHaveLength(0);
  });

  it('relays only a bounded batch and returns a structured summary', () => {
    const { notifications, audit } = buildOpsHarness();
    for (let i = 0; i < 5; i += 1) {
      notifications.enqueue({ ...INTENT, dedupeKey: `outbox:platform:batch:${i}` });
    }
    const summary = notifications.relayOutbox(2, ACTOR, 'req-relay', '批量重投');
    expect(summary).toMatchObject({
      requestedLimit: 2,
      batchSize: 2,
      attempted: 2,
      sent: 2,
      pending: 0,
      deadLettered: 0,
    });
    expect(summary.entries).toHaveLength(2);
    expect(notifications.listOutbox('PENDING')).toHaveLength(3);
    expect(notifications.listOutbox('SENT')).toHaveLength(2);
    expect(audit.list().at(-1)).toMatchObject({
      action: 'NOTIFICATION_OUTBOX_RELAY',
      result: 'attempted=2,sent=2,pending=0,dead=0',
      reason: '批量重投',
    });
  });

  it('clamps oversized relay limits server-side', () => {
    const { notifications } = buildOpsHarness();
    notifications.enqueue(INTENT);
    const summary = notifications.relayOutbox(OUTBOX_RELAY_MAX_BATCH + 50, ACTOR);
    expect(summary.requestedLimit).toBe(OUTBOX_RELAY_MAX_BATCH + 50);
    expect(summary.batchSize).toBe(OUTBOX_RELAY_MAX_BATCH);
    expect(summary.attempted).toBe(1);
  });

  it('declares explicit frozen-bit permissions on every outbox endpoint', () => {
    const reflector = new Reflector();
    expect(reflector.get(PLATFORM_PERMISSION, PlatformOpsController.prototype.listOutbox)).toBe(
      OPS_PERMISSIONS.OUTBOX_READ,
    );
    expect(reflector.get(PLATFORM_PERMISSION, PlatformOpsController.prototype.relayOutbox)).toBe(
      OPS_PERMISSIONS.OUTBOX_MUTATE,
    );
    expect(reflector.get(PLATFORM_PERMISSION, PlatformOpsController.prototype.retryOutbox)).toBe(
      OPS_PERMISSIONS.OUTBOX_MUTATE,
    );
  });

  it('rejects an outbox write when the platform role lacks the permission bit', async () => {
    const ctx = contextFor(OutboxWriteProbe.prototype.write);
    await expect(buildGuard(['platform:dashboard:read']).canActivate(ctx)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect((ctx.switchToHttp().getRequest() as { platform?: unknown }).platform).toBeUndefined();
  });

  it('allows an outbox write when the platform role carries the permission bit', async () => {
    await expect(
      buildGuard([OPS_PERMISSIONS.OUTBOX_MUTATE]).canActivate(
        contextFor(OutboxWriteProbe.prototype.write),
      ),
    ).resolves.toBe(true);
  });
});
