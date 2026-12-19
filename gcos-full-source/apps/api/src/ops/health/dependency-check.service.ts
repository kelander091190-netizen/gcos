import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Pool } from 'pg';
import { DATABASE_POOL } from '../../db/database.module';
import { PLATFORM_DATABASE_POOL } from '../../db/platform-database.module';

/**
 * OPS-001 — real readiness probes. This service deliberately replaces the
 * unconditional `ready=true` claim: readiness is `ok` only when the database
 * answers SELECT 1 and, when configured, Redis answers PING.
 *
 * It lives in the ops bounded context so the shared HealthModule can wire it
 * without importing an ops repository. The wiring is reported to team-lead.
 */
export type DependencyProbeStatus = 'ok' | 'unavailable' | 'not_configured';

export interface DependencyProbe {
  readonly status: DependencyProbeStatus;
  readonly detail: string;
  readonly latencyMs: number | null;
}

export interface DependencyReport {
  readonly ok: boolean;
  readonly status: 'ready' | 'not_ready';
  readonly checkedAt: string;
  readonly version: string;
  readonly dependencies: {
    readonly database: DependencyProbe;
    readonly redis: DependencyProbe;
  };
}

export function readDependencyCheckConfig(env: NodeJS.ProcessEnv = process.env) {
  const int = (key: string, dflt: number): number => {
    const raw = env[key];
    if (raw === undefined || raw === '') return dflt;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : dflt;
  };
  const url = env.REDIS_URL?.trim() || (env.REDIS_HOST?.trim() ? `${env.REDIS_HOST}:${env.REDIS_PORT ?? '6379'}` : '');
  return {
    version: env.API_VERSION ?? '0.1.0-m1a1',
    timeoutMs: int('DEPENDENCY_CHECK_TIMEOUT_MS', 1500),
    redisUrl: url,
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label}_TIMEOUT`)), ms);
    if (typeof timer.unref === 'function') timer.unref();
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

@Injectable()
export class DependencyCheckService {
  private readonly config = readDependencyCheckConfig();

  constructor(
    @Optional() @Inject(DATABASE_POOL) private readonly pool?: Pool,
    @Optional() @Inject(PLATFORM_DATABASE_POOL) private readonly platformPool?: Pool,
  ) {}

  private resolveTimeout(override?: number): number {
    if (override == null || !Number.isFinite(override)) return this.config.timeoutMs;
    return Math.min(10_000, Math.max(100, Math.floor(override)));
  }

  private async probeDatabase(timeoutMs: number): Promise<DependencyProbe> {
    const pool = this.pool ?? this.platformPool;
    if (!pool) {
      return { status: 'unavailable', detail: 'DATABASE_POOL_MISSING', latencyMs: null };
    }
    const started = Date.now();
    try {
      await withTimeout(pool.query('SELECT 1 AS ok'), timeoutMs, 'DATABASE');
      return { status: 'ok', detail: 'SELECT 1', latencyMs: Date.now() - started };
    } catch (error) {
      return {
        status: 'unavailable',
        detail: error instanceof Error ? error.message : String(error),
        latencyMs: Date.now() - started,
      };
    }
  }

  private async probeRedis(timeoutMs: number): Promise<DependencyProbe> {
    if (!this.config.redisUrl) {
      return { status: 'not_configured', detail: 'REDIS_URL/REDIS_HOST_NOT_SET', latencyMs: null };
    }
    const started = Date.now();
    try {
      const { default: Redis } = await import('ioredis');
      const client = new Redis(this.config.redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        connectTimeout: timeoutMs,
        enableOfflineQueue: false,
      });
      try {
        await withTimeout(client.ping(), timeoutMs, 'REDIS');
        return { status: 'ok', detail: 'PING', latencyMs: Date.now() - started };
      } finally {
        client.disconnect();
      }
    } catch (error) {
      return {
        status: 'unavailable',
        detail: error instanceof Error ? error.message : String(error),
        latencyMs: Date.now() - started,
      };
    }
  }

  async check(timeoutMsOverride?: number): Promise<DependencyReport> {
    const timeoutMs = this.resolveTimeout(timeoutMsOverride);
    const [database, redis] = await Promise.all([
      this.probeDatabase(timeoutMs),
      this.probeRedis(timeoutMs),
    ]);
    const ok = database.status === 'ok' && redis.status !== 'unavailable';
    return {
      ok,
      status: ok ? 'ready' : 'not_ready',
      checkedAt: new Date().toISOString(),
      version: this.config.version,
      dependencies: { database, redis },
    };
  }

  /** Projection for the shared HealthService.ready() contract. */
  async readyProjection(requestId: string): Promise<Record<string, unknown>> {
    const report = await this.check();
    return {
      ok: report.ok,
      status: report.status,
      version: report.version,
      request_id: requestId,
      dependencies: {
        database: report.dependencies.database.status === 'ok' ? 'ok' : 'error',
        redis:
          report.dependencies.redis.status === 'ok'
            ? 'ok'
            : report.dependencies.redis.status === 'unavailable'
              ? 'error'
              : 'skipped',
      },
      checked_at: report.checkedAt,
    };
  }
}
