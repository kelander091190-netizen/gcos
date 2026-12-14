import { Queue, Worker as BullWorker, Job } from 'bullmq';
import { createRedisConnection } from './connections';
import { FILE_SCAN_QUEUE, type FileScanJobData } from '@gcos/shared';
import { createDbPool, processScanJob, type ScanContext } from '@gcos/scan-core';
import { createS3Client, getBucket } from './minio';
import {
  clampRelayBatch,
  LocalNoopRelay,
  PostgresNoopDelivery,
  NOTIFICATION_RELAY_INTERVAL_MS,
  NOTIFICATION_RELAY_MAX_BATCH,
  NOTIFICATION_RELAY_QUEUE,
  relayPendingBatch,
  type NotificationDeliveryPort,
  type NotificationRelayJobData,
  type PendingOutboxSource,
  type RelayBatchResult,
  type RelayTrigger,
} from './notification-relay';
import { PostgresOutboxRelay, PostgresOutboxSource } from './postgres-outbox-source';

/**
 * Resolve the worker outbox persistence mode. Absent value keeps the legacy
 * local NOOP relay (internal simulation). An EXPLICIT value must be a known
 * mode — a typo like "postgress" must never silently degrade to local while
 * the operator believes PG persistence is active (no disguised memory mode).
 */
export function readWorkerOutboxPersistence(
  env: NodeJS.ProcessEnv = process.env,
): 'memory' | 'postgres' {
  const raw = (env.OPS_OUTBOX_PERSISTENCE ?? '').trim().toLowerCase();
  if (raw === '') return 'memory';
  if (raw === 'memory' || raw === 'postgres') return raw;
  throw new Error(`OPS_OUTBOX_PERSISTENCE_INVALID: ${raw}`);
}

export interface HealthJobData {
  tenantId?: string;
  probe?: boolean;
}

export interface GcosWorkerOptions {
  scanContext?: ScanContext;
  relaySource?: PendingOutboxSource;
  relayDelivery?: NotificationDeliveryPort;
  relayBatchSize?: number;
}

export const NOTIFICATION_RELAY_SCHEDULE_JOB_ID = 'notification-relay-schedule';

/**
 * GCOS worker:
 *  - M1-A.1 no-op health queue (m1a1-health) — retained for compatibility.
 *  - MVP-02.1 file virus-scan queue (gcos-file-scan) — real ClamAV + MinIO + PG.
 *  - F-domain internal outbox relay queue (gcos-notification-relay) — fenced
 *    Postgres relay claim/mark with a NOOP delivery adapter by default.
 *
 * Order/payment/refund/finance business workflows stay in the API domain. The
 * relay only processes LOCAL PENDING outbox intents with a bounded batch and a
 * structured result; NOOP delivery never sends email/SMS/HTTP/webhook, and a
 * SENT outbox entry is not proof of real external delivery.
 */
export class GcosWorker {
  private readonly healthWorker: BullWorker<HealthJobData>;
  private readonly scanWorker: BullWorker<FileScanJobData>;
  private readonly relayWorker: BullWorker<NotificationRelayJobData>;
  private readonly relaySource: PendingOutboxSource;
  private readonly relayDelivery: NotificationDeliveryPort;
  private readonly relayBatchSize: number;
  /** Phase 8: postgres mode uses the fenced claim/mark relay as real authority. */
  private readonly postgresRelay: PostgresOutboxRelay | null;
  private stopped = false;
  private readonly scanContext: ScanContext;

  constructor(opts?: GcosWorkerOptions) {
    const connection = createRedisConnection();
    this.scanContext = opts?.scanContext ?? {
      pool: createDbPool(),
      s3: createS3Client(),
      bucket: getBucket(),
    };

    const localRelay = new LocalNoopRelay();
    // Phase-3 runtime: when OPS_OUTBOX_PERSISTENCE=postgres, the relay reads
    // its pending set from the 0031 ops_outbox_entry table via the SAME app
    // DB pool (gcos_app, RLS-scoped). Delivery stays NOOP. PAY-EI 0023 alert
    // outbox is a separate domain and is untouched.
    const postgresMode = readWorkerOutboxPersistence() === 'postgres';
    const relayOpts = {
      pool: this.scanContext.pool,
      workerId: process.env.WORKER_ID ?? 'gcos-worker-local',
      batchSize: Number(process.env.NOTIFICATION_RELAY_BATCH_SIZE ?? '50'),
      // Phase 9 fault-injection override. Default keeps the 0031 30s lease.
      leaseMs: Number(process.env.GCOS_P9_LEASE_MS ?? '30000'),
    };
    // Phase 8 fix: the read-only source cannot write back claim/mark. In
    // postgres mode the REAL Worker uses the fenced PostgresOutboxRelay so the
    // API → PG → Worker → SENT/DLQ lifecycle is actually closed end-to-end.
    // When a test injects a custom source, honour it and keep the old path.
    this.postgresRelay =
      postgresMode && !opts?.relaySource ? new PostgresOutboxRelay(relayOpts) : null;
    const defaultSource: PendingOutboxSource = postgresMode
      ? new PostgresOutboxSource(relayOpts)
      : localRelay;
    this.relaySource = opts?.relaySource ?? defaultSource;
    this.relayDelivery =
      opts?.relayDelivery ?? (postgresMode ? new PostgresNoopDelivery() : localRelay);
    const configuredBatch =
      opts?.relayBatchSize ?? Number(process.env.NOTIFICATION_RELAY_BATCH_SIZE ?? '50');
    this.relayBatchSize = clampRelayBatch(configuredBatch);

    this.healthWorker = new BullWorker<HealthJobData>(
      'm1a1-health',
      async (job: Job<HealthJobData>) => {
        if (!job.data.probe) throw new Error('Only probe jobs are supported in M1-A.1');
        return { processed: true, jobId: job.id };
      },
      { connection, concurrency: Number(process.env.WORKER_CONCURRENCY ?? '1') },
    );

    this.scanWorker = new BullWorker<FileScanJobData>(
      FILE_SCAN_QUEUE,
      async (job: Job<FileScanJobData>) => {
        const result = await processScanJob(this.scanContext, job.data);
        // A business verdict (blocked/quarantined/stale/duplicate) is a SUCCESSFUL job:
        // the security state was written correctly. Only infrastructure exceptions throw.
        return { jobId: job.id, ...result };
      },
      {
        connection,
        concurrency: Number(process.env.SCAN_WORKER_CONCURRENCY ?? '2'),
      },
    );

    this.relayWorker = new BullWorker<NotificationRelayJobData>(
      NOTIFICATION_RELAY_QUEUE,
      async (job: Job<NotificationRelayJobData>) =>
        this.runNotificationRelayOnce(
          job.data?.trigger ?? 'SCHEDULED',
          job.data?.limit ?? this.relayBatchSize,
        ),
      { connection, concurrency: 1 },
    );

    this.healthWorker.on('error', (error) => this.log('health error', error));
    this.scanWorker.on('failed', (job, error) => this.log(`scan ${job?.id} failed`, error));
    this.scanWorker.on('error', (error) => this.log('scan worker error', error));
    this.relayWorker.on('failed', (job, error) => this.log(`relay ${job?.id} failed`, error));
    this.relayWorker.on('error', (error) => this.log('relay worker error', error));
  }

  private log(msg: string, error: Error): void {
    // eslint-disable-next-line no-console
    console.error(`[worker] ${msg}: ${error.message}`);
  }

  /** Manual / scheduled entry point: one bounded relay pass, structured result. */
  async runNotificationRelayOnce(
    trigger: RelayTrigger = 'MANUAL',
    limit: number = this.relayBatchSize,
  ): Promise<RelayBatchResult> {
    let result: RelayBatchResult;
    if (this.postgresRelay) {
      // Real fenced claim → NOOP deliver → mark pass through 0031 DEFINER.
      const batch = await this.postgresRelay.runOnce(this.relayDelivery);
      result = {
        batchId: batch.batchId,
        trigger,
        requestedLimit: limit,
        batchSize: clampRelayBatch(limit),
        attempted: batch.claimed,
        sent: batch.sent,
        pending: batch.pending,
        deadLettered: batch.deadLettered,
        sink: 'NOOP',
        finishedAt: new Date().toISOString(),
      };
    } else {
      result = await relayPendingBatch(
        { source: this.relaySource, delivery: this.relayDelivery },
        { limit: clampRelayBatch(limit), trigger },
      );
    }
    // eslint-disable-next-line no-console
    console.log(JSON.stringify({ event: 'notification_relay', ...result }));
    return result;
  }

  /**
   * Registers a repeatable relay job. Explicitly opt-in via the caller so no
   * relay is scheduled by default in this local simulation.
   */
  async startNotificationRelaySchedule(intervalMs = NOTIFICATION_RELAY_INTERVAL_MS): Promise<void> {
    const queue = new Queue<NotificationRelayJobData>(NOTIFICATION_RELAY_QUEUE, {
      connection: createRedisConnection(),
    });
    try {
      await queue.add(
        'relay',
        { trigger: 'SCHEDULED', limit: this.relayBatchSize },
        { repeat: { every: intervalMs }, jobId: NOTIFICATION_RELAY_SCHEDULE_JOB_ID },
      );
    } finally {
      await queue.close();
    }
  }

  get relayBatchLimit(): number {
    return this.relayBatchSize;
  }

  isRunning(): boolean {
    return !this.stopped;
  }

  async close(): Promise<void> {
    this.stopped = true;
    await this.healthWorker.close();
    await this.scanWorker.close();
    await this.relayWorker.close();
  }
}

/** Exported for static assertions and callers that only need the ceiling. */
export { NOTIFICATION_RELAY_MAX_BATCH, NOTIFICATION_RELAY_QUEUE };
