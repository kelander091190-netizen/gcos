import { randomUUID } from 'node:crypto';

/**
 * LOCAL_ONLY outbox relay dispatcher.
 *
 * The relay only reads PENDING entries and hands them to an injected delivery
 * port. The default port is an in-process NOOP sink: NO email, NO SMS, NO HTTP,
 * NO webhook and NO provider call. Cross-service outbox sharing is intentionally
 * out of scope for this INTERNAL_SIMULATION context.
 */
export const NOTIFICATION_RELAY_QUEUE = 'gcos-notification-relay';
export const NOTIFICATION_RELAY_MAX_BATCH = 100;
export const NOTIFICATION_RELAY_INTERVAL_MS = 60_000;

export type RelayTrigger = 'SCHEDULED' | 'MANUAL';
export type RelayableStatus = 'PENDING' | 'SENT' | 'DEAD_LETTER';

export interface RelayableEntry {
  readonly id: string;
  readonly status: RelayableStatus;
  readonly attempts: number;
}

export interface RelayBatchResult {
  readonly batchId: string;
  readonly trigger: RelayTrigger;
  readonly requestedLimit: number;
  readonly batchSize: number;
  readonly attempted: number;
  readonly sent: number;
  readonly pending: number;
  readonly deadLettered: number;
  readonly sink: 'NOOP';
  readonly finishedAt: string;
}

export interface NotificationRelayJobData {
  readonly trigger?: RelayTrigger;
  readonly limit?: number;
}

export interface PendingOutboxSource {
  listPending(): readonly RelayableEntry[] | Promise<readonly RelayableEntry[]>;
}

export interface NotificationDeliveryPort {
  deliver(entry: RelayableEntry): RelayableStatus | Promise<RelayableStatus>;
}

export interface RelayPorts {
  readonly source: PendingOutboxSource;
  readonly delivery: NotificationDeliveryPort;
  readonly now?: () => Date;
  readonly newId?: () => string;
}

/** Server-side clamp: a job may never relay more than the batch ceiling. */
export function clampRelayBatch(limit: number): number {
  const requested = Number.isFinite(limit) ? Math.floor(limit) : 0;
  return Math.max(1, Math.min(requested, NOTIFICATION_RELAY_MAX_BATCH));
}

export async function relayPendingBatch(
  ports: RelayPorts,
  options: { readonly limit: number; readonly trigger: RelayTrigger },
): Promise<RelayBatchResult> {
  const requestedLimit = Number.isFinite(options.limit) ? Math.floor(options.limit) : 0;
  const batchSize = clampRelayBatch(options.limit);
  const pending = await ports.source.listPending();
  const outcomes = await Promise.all(
    pending.slice(0, batchSize).map(async (entry) => ({
      id: entry.id,
      status: await ports.delivery.deliver(entry),
    })),
  );
  const count = (status: RelayableStatus): number =>
    outcomes.filter((outcome) => outcome.status === status).length;
  return {
    batchId: (ports.newId ?? randomUUID)(),
    trigger: options.trigger,
    requestedLimit,
    batchSize,
    attempted: outcomes.length,
    sent: count('SENT'),
    pending: count('PENDING'),
    deadLettered: count('DEAD_LETTER'),
    sink: 'NOOP',
    finishedAt: (ports.now ?? (() => new Date()))().toISOString(),
  };
}

/**
 * PostgreSQL outbox NOOP sink. A 0031 entry is not present in LocalNoopRelay's
 * in-process map, so the local sink would classify it as DEAD_LETTER. This
 * delivery port explicitly marks any claimed PG entry as LOCAL_DELIVERED/SENT
 * without any external side effect.
 */
export class PostgresNoopDelivery implements NotificationDeliveryPort {
  deliver(_entry?: RelayableEntry): 'SENT' {
    return 'SENT';
  }
}

/** In-process pending outbox with a NOOP sink. No sockets, timers or network. */
export class LocalNoopRelay implements PendingOutboxSource, NotificationDeliveryPort {
  private readonly entries = new Map<
    string,
    { id: string; status: RelayableStatus; attempts: number }
  >();

  enqueue(id: string): void {
    if (!this.entries.has(id)) this.entries.set(id, { id, status: 'PENDING', attempts: 0 });
  }

  listPending(): RelayableEntry[] {
    return [...this.entries.values()]
      .filter((entry) => entry.status === 'PENDING')
      .map((entry) => ({ ...entry }));
  }

  deliver(entry: RelayableEntry): RelayableStatus {
    const current = this.entries.get(entry.id);
    if (!current || current.status !== 'PENDING') return current?.status ?? 'DEAD_LETTER';
    current.attempts += 1;
    current.status = 'SENT'; // NOOP sink: explicit LOCAL_DELIVERED marker only
    return current.status;
  }

  snapshot(): RelayableEntry[] {
    return [...this.entries.values()].map((entry) => ({ ...entry }));
  }
}
