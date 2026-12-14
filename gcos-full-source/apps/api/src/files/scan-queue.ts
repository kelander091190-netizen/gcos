import { Injectable, Module, OnApplicationShutdown } from '@nestjs/common';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import { FILE_SCAN_QUEUE, type FileScanJobData } from '@gcos/shared';

export const SCAN_QUEUE = 'SCAN_QUEUE';

function redisConnection(): Redis {
  const connection = new Redis({
    host: process.env.REDIS_HOST ?? 'localhost',
    port: Number(process.env.REDIS_PORT ?? '6379'),
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    // DI smoke / unit tests instantiate the provider without a live Redis.
    // Never open a socket at construction time.
    lazyConnect: true,
  });
  // ioredis 'error' is an EventEmitter event with no default listener in Node;
  // without this handler a transient Redis failure crashes the API process.
  connection.on('error', (error: Error) => {
    // eslint-disable-next-line no-console
    console.error(`[scan-queue] redis connection error: ${error.message}`);
  });
  return connection;
}

/**
 * Internal producer: the API only ENQUEUES scan jobs; it never accepts scan results
 * from the public internet. The internal Worker writes final verdicts to PG.
 */
@Injectable()
export class ScanQueueService implements OnApplicationShutdown {
  private readonly connection: Redis;
  private queue: Queue<FileScanJobData, { jobId: string }> | null = null;

  constructor() {
    this.connection = redisConnection();
  }

  /** BullMQ starts connecting on construction; only create it when a job is enqueued. */
  private getQueue(): Queue<FileScanJobData, { jobId: string }> {
    if (!this.queue) {
      this.queue = new Queue<FileScanJobData, { jobId: string }>(FILE_SCAN_QUEUE, {
        connection: this.connection,
        defaultJobOptions: {
          attempts: Number(process.env.SCAN_JOB_ATTEMPTS ?? '3'),
          backoff: { type: 'exponential', delay: 5000 },
          removeOnComplete: 1000,
          removeOnFail: 5000,
        },
      });
    }
    return this.queue;
  }

  /** Enqueue with a deterministic jobId = idempotency key (dedupes producer retries). */
  async enqueue(data: FileScanJobData): Promise<string> {
    const job = await this.getQueue().add('scan', data, { jobId: data.jobId });
    return job.id ?? data.jobId;
  }

  async onApplicationShutdown(): Promise<void> {
    try {
      if (this.queue) await this.queue.close();
    } catch (error) {
      // A lazy connection that was never opened reports "Connection is closed"
      // on quit; that is an expected shutdown path, not an infrastructure error.
      if (this.connection.status !== 'wait') throw error;
    } finally {
      this.connection.disconnect();
    }
  }
}

@Module({
  providers: [ScanQueueService],
  exports: [ScanQueueService],
})
export class ScanQueueModule {}
