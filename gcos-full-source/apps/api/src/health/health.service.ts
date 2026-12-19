import { Injectable, Optional } from '@nestjs/common';
import { HealthReadyDto } from '@gcos/contracts';
import { DependencyCheckService } from '../ops/health/dependency-check.service';

/**
 * Health service. Liveness is local; readiness is derived from real dependency
 * probes supplied by OpsModule. If no checker is available, readiness fails
 * closed instead of claiming a healthy state.
 */
@Injectable()
export class HealthService {
  constructor(
    private readonly version: string,
    @Optional() private readonly dependencies?: DependencyCheckService,
  ) {}

  live(requestId: string) {
    return {
      ok: true as const,
      status: 'live' as const,
      version: this.version,
      request_id: requestId,
    };
  }

  async ready(requestId: string): Promise<HealthReadyDto> {
    if (!this.dependencies) {
      return {
        ok: false,
        status: 'degraded',
        version: this.version,
        request_id: requestId,
        dependencies: { database: 'down', redis: 'down' },
      };
    }

    const report = await this.dependencies.check();
    return {
      ok: report.ok,
      status: report.ok ? 'ready' : 'degraded',
      version: report.version || this.version,
      request_id: requestId,
      dependencies: {
        database: report.dependencies.database.status === 'ok' ? 'up' : 'down',
        redis:
          report.dependencies.redis.status === 'ok'
            ? 'up'
            : report.dependencies.redis.status === 'unavailable'
              ? 'down'
              : 'skipped',
      },
    };
  }
}
