/**
 * Worker / T-reap recovery for PAY-EI unfinished tasks.
 *
 * A claimed task is fenced by generation. A crashed worker can never complete
 * a stale lease; only T-reap may reclaim an expired task with a new generation.
 */

import type { PaymentIntakeStore } from './payment-intake.store';
import type { Clock, WorkerTaskRecord, WorkerTickResult } from './types';

export type WorkerTaskHandler = (task: WorkerTaskRecord) => Promise<void>;

export interface PaymentRecoveryWorkerOptions {
  readonly store: PaymentIntakeStore;
  readonly clock: Clock;
  readonly workerId: string;
  readonly handlers: Partial<Record<WorkerTaskRecord['type'], WorkerTaskHandler>>;
  readonly leaseMs?: number;
}

export class PaymentRecoveryWorker {
  constructor(private readonly options: PaymentRecoveryWorkerOptions) {}

  async tick(): Promise<WorkerTickResult> {
    const nowMs = this.options.clock.nowMs();
    const due = await this.options.store.listDueTasks(nowMs, 50);
    const result: WorkerTickResult = { processed: 0, recovered: 0, failed: 0 };

    for (const candidate of due) {
      const task = await this.options.store.claimTask(
        candidate.task_id,
        this.options.workerId,
        nowMs,
        this.options.leaseMs ?? 1000,
      );
      if (!task) continue;

      const handler = this.options.handlers[task.type];
      if (!handler) {
        await this.options.store.failTask(
          task.task_id,
          this.options.workerId,
          task.generation,
          `NO_HANDLER_${task.type}`,
        );
        result.failed += 1;
        continue;
      }

      try {
        await handler(task);
        const completed = await this.options.store.completeTask(
          task.task_id,
          this.options.workerId,
          task.generation,
        );
        if (completed) {
          result.processed += 1;
          if (task.type === 'RECOVER_UNKNOWN') result.recovered += 1;
        }
      } catch (error) {
        await this.options.store.failTask(
          task.task_id,
          this.options.workerId,
          task.generation,
          error instanceof Error ? error.message : String(error),
        );
        result.failed += 1;
      }
    }
    return result;
  }

  async tReap(): Promise<number> {
    return this.options.store.reapExpiredTasks(this.options.clock.nowMs());
  }
}
