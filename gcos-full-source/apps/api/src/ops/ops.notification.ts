import { Inject, Injectable, Optional } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { PostgresOutboxWriter } from './adapters/postgres-outbox-writer';
import { isPersistentOpsOutboxMode, readOpsOutboxMode, type OpsOutboxMode } from './outbox-mode';
import { OpsAuditService } from './ops.audit';
import { MAX_OUTBOX_ATTEMPTS, OUTBOX_RELAY_MAX_BATCH, type OutboxStatus } from './ops.constants';
import { opsId, opsNow } from './ops.ids';
import { opsNotFound, opsStateConflict } from './ops.errors';
import type {
  NotificationRepositoryPort,
  NotificationSinkPort,
  OutboxRepositoryPort,
} from './ops.ports';
import {
  OPS_NOTIFICATION_REPOSITORY,
  OPS_NOTIFICATION_SINK,
  OPS_OUTBOX_REPOSITORY,
} from './ops.tokens';
import type {
  NotificationEnqueueInput,
  OutboxEntry,
  OutboxRelaySummary,
  OpsActor,
  OpsActorScope,
  UserNotification,
} from './ops.types';

/**
 * Notification center + internal outbox. Delivery is a NOOP sink and produces
 * an explicit LOCAL_DELIVERED marker only — never email/SMS/HTTP/webhook.
 */
export interface OpsOutboxMetrics {
  readonly mode: OpsOutboxMode;
  readonly enqueueAttempts: number;
  readonly memoryEnqueues: number;
  readonly persistentEnqueues: number;
  readonly shadowWrites: number;
  readonly deliveryAttempts: number;
  readonly deadLetters: number;
}

@Injectable()
export class NotificationCenterService {
  private readonly mode: OpsOutboxMode;
  private readonly writer: PostgresOutboxWriter | null;
  private readonly metrics = {
    enqueueAttempts: 0,
    memoryEnqueues: 0,
    persistentEnqueues: 0,
    shadowWrites: 0,
    deliveryAttempts: 0,
    deadLetters: 0,
  };

  constructor(
    @Inject(OPS_NOTIFICATION_REPOSITORY)
    private readonly notifications: NotificationRepositoryPort,
    @Inject(OPS_OUTBOX_REPOSITORY) private readonly outbox: OutboxRepositoryPort,
    @Inject(OPS_NOTIFICATION_SINK) private readonly sink: NotificationSinkPort,
    private readonly audit: OpsAuditService,
    @Optional() @Inject(DATABASE_POOL) private readonly pool?: Pool,
  ) {
    this.mode = readOpsOutboxMode();
    if (isPersistentOpsOutboxMode(this.mode)) {
      if (!this.pool) throw new Error('OPS_OUTBOX_DB_POOL_REQUIRED');
      this.writer = new PostgresOutboxWriter(this.pool);
    } else {
      this.writer = null;
    }
  }

  /** Dedupe by key: a repeated intent returns the original outbox entry. */
  enqueue(input: NotificationEnqueueInput): OutboxEntry {
    this.metrics.enqueueAttempts += 1;
    const existing = this.outbox.findByDedupeKey(input.dedupeKey);
    if (existing) return existing;
    const now = opsNow();
    this.metrics.memoryEnqueues += 1;
    return this.outbox.enqueue({
      id: opsId('opsout'),
      dedupeKey: input.dedupeKey,
      scope: input.scope,
      principalId: input.principalId,
      type: input.type,
      title: input.title,
      body: input.body,
      sourceId: input.sourceId ?? null,
      status: 'PENDING',
      attempts: 0,
      lastError: null,
      createdAt: now,
      updatedAt: now,
    });
  }

  /** Enqueue and attempt delivery in the same local simulation step. */
  enqueueAndDeliver(input: NotificationEnqueueInput): OutboxEntry {
    const entry = this.enqueue(input);
    if (entry.status === 'PENDING') return this.deliver(entry.id);
    return entry;
  }

  /**
   * Persistent enqueue path. Memory mode preserves the legacy local flow;
   * shadow writes to PG plus memory but never delivers; postgres mode makes PG
   * the sole enqueue source and leaves delivery to the Worker.
   */
  async enqueueAsync(input: NotificationEnqueueInput): Promise<OutboxEntry> {
    if (!isPersistentOpsOutboxMode(this.mode) || !this.writer) return this.enqueue(input);
    const persisted = await this.writer.enqueue(input);
    this.metrics.enqueueAttempts += 1;
    this.metrics.persistentEnqueues += 1;
    if (this.mode === 'shadow') {
      this.metrics.shadowWrites += 1;
      this.enqueue(input);
    }
    return persisted;
  }

  /** Persistent mode never delivers from the API process. */
  async enqueueAndDeliverAsync(input: NotificationEnqueueInput): Promise<OutboxEntry> {
    if (!isPersistentOpsOutboxMode(this.mode)) return this.enqueueAndDeliver(input);
    return this.enqueueAsync(input);
  }

  /**
   * Business write and outbox INSERT share one PostgreSQL transaction. The
   * callback receives the transaction client; any throw rolls both back.
   */
  async enqueueWithBusinessTransaction<T>(
    params: { tenantId?: string; userId?: string },
    fn: (client: PoolClient) => Promise<T>,
    input: NotificationEnqueueInput,
  ): Promise<{ result: T; entry: OutboxEntry }> {
    if (!this.pool || !this.writer) throw new Error('OPS_OUTBOX_TRANSACTION_UNAVAILABLE');
    return withTenant(this.pool, params, async (client) => {
      const result = await fn(client);
      const entry = await this.writer!.enqueueInTransaction(client, input);
      this.metrics.persistentEnqueues += 1;
      return { result, entry };
    });
  }

  getOutboxMetrics(): OpsOutboxMetrics {
    return { mode: this.mode, ...this.metrics };
  }

  /** Single delivery attempt against the NOOP sink. No external side effect. */
  private attemptDelivery(found: OutboxEntry): OutboxEntry {
    const attempts = found.attempts + 1;
    this.metrics.deliveryAttempts += 1;
    try {
      this.sink.deliver(found);
      const sent = this.outbox.update({
        ...found,
        status: 'SENT',
        attempts,
        lastError: null,
        updatedAt: opsNow(),
      });
      this.notifications.append({
        id: opsId('opsnotif'),
        scope: sent.scope,
        principalId: sent.principalId,
        type: sent.type,
        title: sent.title,
        body: sent.body,
        sourceId: sent.sourceId,
        readAt: null,
        createdAt: opsNow(),
      });
      return sent;
    } catch (error) {
      // A DEAD_LETTER entry that fails a manual retry MUST stay terminal:
      // PENDING -> DEAD_LETTER is forward; DEAD_LETTER -> PENDING would regress.
      const dead = found.status === 'DEAD_LETTER' || attempts >= MAX_OUTBOX_ATTEMPTS;
      if (dead) this.metrics.deadLetters += 1;
      return this.outbox.update({
        ...found,
        status: dead ? 'DEAD_LETTER' : 'PENDING',
        attempts,
        lastError: error instanceof Error ? error.message : String(error),
        updatedAt: opsNow(),
      });
    }
  }

  deliver(id: string): OutboxEntry {
    const found = this.outbox.findById(id);
    if (!found || found.status !== 'PENDING') {
      throw opsNotFound('Outbox 条目');
    }
    return this.attemptDelivery(found);
  }

  /**
   * Platform-only manual retry. Only PENDING/DEAD_LETTER are eligible; SENT is
   * terminal for retry so the state machine can never move backwards.
   */
  retryOutbox(id: string, actor: OpsActor, requestId?: string, reason?: string): OutboxEntry {
    const found = this.outbox.findById(id);
    if (!found) throw opsNotFound('Outbox 条目');
    if (found.status === 'SENT') throw opsStateConflict('SENT', 'RETRY');
    const updated = this.attemptDelivery(found);
    this.audit.record({
      actor,
      action: 'NOTIFICATION_OUTBOX_RETRY',
      target: `outbox:${id}`,
      reason: reason ?? 'manual retry (NOOP sink)',
      result: `${found.status}->${updated.status}`,
      requestId,
    });
    return updated;
  }

  /** Bounded pending relay. Client-supplied limits are clamped server-side. */
  relayOutbox(
    limit: number,
    actor: OpsActor,
    requestId?: string,
    reason?: string,
  ): OutboxRelaySummary {
    const requestedLimit = Number.isFinite(limit) ? Math.floor(limit) : 0;
    const batchSize = Math.max(1, Math.min(requestedLimit, OUTBOX_RELAY_MAX_BATCH));
    const entries = this.outbox
      .listPending()
      .slice(0, batchSize)
      .map((pending) => this.attemptDelivery(pending));
    const sent = entries.filter((entry) => entry.status === 'SENT').length;
    const pending = entries.filter((entry) => entry.status === 'PENDING').length;
    const deadLettered = entries.filter((entry) => entry.status === 'DEAD_LETTER').length;
    this.audit.record({
      actor,
      action: 'NOTIFICATION_OUTBOX_RELAY',
      target: 'outbox:relay',
      reason: reason ?? 'bounded pending relay (NOOP sink)',
      result: `attempted=${entries.length},sent=${sent},pending=${pending},dead=${deadLettered}`,
      requestId,
    });
    return {
      requestedLimit,
      batchSize,
      attempted: entries.length,
      sent,
      pending,
      deadLettered,
      entries,
    };
  }

  relayPending(limit = 100): OutboxEntry[] {
    const results: OutboxEntry[] = [];
    for (const pending of this.outbox.listPending().slice(0, limit)) {
      results.push(this.deliver(pending.id));
    }
    return results;
  }

  list(scope: string, principalId: string): UserNotification[] {
    return this.notifications.list(scope, principalId);
  }

  listUnread(scope: string, principalId: string): UserNotification[] {
    return this.notifications.listUnread(scope, principalId);
  }

  markRead(id: string, scope: string, principalId: string): UserNotification {
    const owned = this.notifications.findOwned(id, scope, principalId);
    if (!owned) throw opsNotFound('通知');
    if (owned.readAt) return owned; // idempotent read, no duplicate audit-worthy write
    const read = this.notifications.markRead(owned.id, opsNow());
    this.audit.record({
      actor: { scope: scope as OpsActorScope, id: principalId },
      action: 'NOTIFICATION_MARK_READ',
      target: `notification:${id}`,
      reason: 'mark read',
    });
    return read;
  }

  /** Platform outbox diagnostics: all entries or one status slice. */
  listOutbox(status?: OutboxStatus): OutboxEntry[] {
    const all = this.outbox.list();
    return (status ? all.filter((entry) => entry.status === status) : all).sort(
      (a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id),
    );
  }
}
