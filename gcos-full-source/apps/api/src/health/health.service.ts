import { Injectable } from '@nestjs/common';
import { HealthReadyDto } from '@gcos/contracts';

/**
 * M1-A.1 health service. No business tables/migrations exist yet, so DB/Redis
 * dependency checks report 'skipped' rather than claiming a live connection.
 * Liveness is always live when the process answers.
 */
@Injectable()
export class HealthService {
  constructor(private readonly version: string) {}

  live(requestId: string) {
    return {
      ok: true as const,
      status: 'live' as const,
      version: this.version,
      request_id: requestId,
    };
  }

  ready(requestId: string): HealthReadyDto {
    return {
      ok: true,
      status: 'ready',
      version: this.version,
      request_id: requestId,
      dependencies: { database: 'skipped', redis: 'skipped' },
    };
  }
}
