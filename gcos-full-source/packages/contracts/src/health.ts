/**
 * Health DTOs aligned with docs/07_OPENAPI_P0.yaml /health/live and /health/ready.
 * M1-A.1: health contract only; readiness dependencies are reported as 'skipped'
 * when no business DB tables exist yet (M1-A.1 creates no business migration).
 */

export interface HealthLiveDto {
  ok: true;
  status: 'live';
  version: string;
  request_id: string;
}

export type DependencyStatus = 'up' | 'down' | 'skipped';

export interface HealthReadyDto {
  ok: boolean;
  status: 'ready' | 'degraded';
  version: string;
  request_id: string;
  dependencies: {
    database: DependencyStatus;
    redis: DependencyStatus;
  };
}
