/**
 * Phase38 R1.2 — real NestJS quota-expiry worker.
 *
 * A reservation is a durable hold on server-authoritative quota. If the
 * process that reserved it crashes before confirm/release, the hold would
 * otherwise block capacity forever. This worker periodically sweeps stale
 * RESERVED rows via DatabaseQuotaRepository.expireStale(), which calls the
 * database-level gcos_quota_expire_stale() (global advisory lock, RESERVED-only,
 * active-media aware, never touches CONFIRMED).
 *
 * Lifecycle:
 *   - onModuleInit starts a setInterval ONLY when SUBSCRIPTION_PERSISTENCE_MODE
 *     is 'postgres' AND the repository has a real PG pool. In memory mode it is
 *     a no-op, so existing unit tests stay deterministic.
 *   - the timer is unref'd so it never keeps the Node process alive on its own.
 *   - onModuleDestroy clears the timer.
 *   - runOnce(now) is public for diagnostics and deterministic tests; the TTL
 *     is configurable via QUOTA_EXPIRY_TTL_MS (default 30 minutes).
 */
import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import type { Pool } from 'pg';
import { DATABASE_POOL } from '../db/database.module';
import { DatabaseQuotaRepository } from './database-quota.repository';
import { readUnifiedPersistenceMode } from './unified-persistence-mode';

export const QUOTA_EXPIRY_TTL_ENV = 'QUOTA_EXPIRY_TTL_MS';
export const QUOTA_EXPIRY_INTERVAL_ENV = 'QUOTA_EXPIRY_INTERVAL_MS';

export const DEFAULT_QUOTA_EXPIRY_TTL_MS = 30 * 60 * 1000; // 30 minutes
export const DEFAULT_QUOTA_EXPIRY_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

function positiveEnvMs(env: NodeJS.ProcessEnv, key: string, fallback: number): number {
  const raw = env[key];
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function quotaExpiryTtlMs(env: NodeJS.ProcessEnv = process.env): number {
  return positiveEnvMs(env, QUOTA_EXPIRY_TTL_ENV, DEFAULT_QUOTA_EXPIRY_TTL_MS);
}

export function quotaExpiryIntervalMs(env: NodeJS.ProcessEnv = process.env): number {
  return positiveEnvMs(env, QUOTA_EXPIRY_INTERVAL_ENV, DEFAULT_QUOTA_EXPIRY_INTERVAL_MS);
}

@Injectable()
export class QuotaExpiryWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('QuotaExpiryWorker');
  private readonly ttlMs: number;
  private readonly intervalMs: number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  constructor(
    @Inject(DatabaseQuotaRepository) private readonly repo: DatabaseQuotaRepository,
    @Optional() @Inject(DATABASE_POOL) private readonly pool?: Pool,
  ) {
    this.ttlMs = quotaExpiryTtlMs();
    this.intervalMs = quotaExpiryIntervalMs();
  }

  onModuleInit(): void {
    // Fail-closed: only a real postgres persistence mode with a real pool ticks.
    if (readUnifiedPersistenceMode() !== 'postgres') return;
    if (!this.pool || !this.repo.hasExpiryPool()) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, this.intervalMs);
    if (typeof this.timer.unref === 'function') this.timer.unref();
    this.logger.log(
      `QuotaExpiryWorker enabled (interval=${this.intervalMs}ms, ttl=${this.ttlMs}ms)`,
    );
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Configured TTL in milliseconds (exposed for diagnostics/tests). */
  get ttl(): number {
    return this.ttlMs;
  }

  /** Whether the interval is currently active (exposed for tests). */
  get active(): boolean {
    return this.timer !== null;
  }

  /**
   * Sweep once. `now` is the reference clock; reservations created strictly
   * before `now - ttl` are eligible. Returns the number expired.
   */
  async runOnce(now: Date = new Date()): Promise<number> {
    if (!this.repo.hasExpiryPool()) return 0;
    const olderThan = new Date(now.getTime() - this.ttlMs);
    return this.repo.expireStale(olderThan);
  }

  private async tick(): Promise<void> {
    if (this.running) return; // never overlap two sweeps
    this.running = true;
    try {
      const expired = await this.runOnce();
      this.logger.log(`QuotaExpiryWorker sweep completed: expired=${expired}`);
    } catch (error) {
      // Failure must alert, never crash the process or silently swallow.
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`QuotaExpiryWorker sweep FAILED: ${message}`);
    } finally {
      this.running = false;
    }
  }
}
