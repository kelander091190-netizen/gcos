export interface UsageEvent {
  readonly eventId: string;
  readonly tenantId: string;
  readonly metric: string;
  readonly quantity: number;
  readonly occurredAt: string;
}

export interface UsageRepository {
  insertOnce(event: UsageEvent): Promise<boolean>;
  list(tenantId: string, metric: string, from: string, to: string): Promise<readonly UsageEvent[]>;
}

export class InMemoryUsageRepository implements UsageRepository {
  private readonly events: UsageEvent[] = [];

  public async insertOnce(event: UsageEvent): Promise<boolean> {
    // Idempotency is scoped to the tenant, matching the production adapter's
    // UNIQUE (tenant_id, event_id) constraint + ON CONFLICT DO NOTHING in
    // PostgresUsageRepository. The eventId is client-supplied while tenantId is
    // session-derived, so a global eventId-only key would let one tenant silently
    // suppress another tenant's usage record with the same eventId.
    if (
      this.events.some(
        (candidate) => candidate.tenantId === event.tenantId && candidate.eventId === event.eventId,
      )
    ) {
      return false;
    }
    this.events.push(event);
    return true;
  }

  public async list(
    tenantId: string,
    metric: string,
    from: string,
    to: string,
  ): Promise<readonly UsageEvent[]> {
    return this.events.filter(
      (event) =>
        event.tenantId === tenantId &&
        event.metric === metric &&
        event.occurredAt >= from &&
        event.occurredAt < to,
    );
  }
}

export type RecordResult =
  | { readonly status: 'RECORDED'; readonly mode: 'INTERNAL_SIMULATION' }
  | { readonly status: 'DUPLICATE_IGNORED'; readonly mode: 'INTERNAL_SIMULATION' }
  | {
      readonly status: 'REJECTED';
      readonly code: 'INVALID_EVENT' | 'INVALID_QUANTITY' | 'INVALID_TIME';
      readonly mode: 'INTERNAL_SIMULATION';
    };

export type QuotaState = 'OK' | 'WARNING' | 'EXCEEDED';

export interface QuotaDecision {
  readonly state: QuotaState;
  readonly used: number;
  readonly limit: number;
  readonly threshold: number;
}

export interface UsageBill {
  readonly tenantId: string;
  readonly from: string;
  readonly to: string;
  readonly unitsByMetric: Readonly<Record<string, number>>;
  readonly chargeStatus: 'NOT_PRICED';
  readonly monetaryEffect: 'NONE';
  readonly mode: 'INTERNAL_SIMULATION';
}

export function createUsageMeteringService(repository: UsageRepository) {
  return {
    list(
      tenantId: string,
      metric: string,
      from: string,
      to: string,
    ): Promise<readonly UsageEvent[]> {
      return repository.list(tenantId, metric, from, to);
    },

    async record(event: UsageEvent): Promise<RecordResult> {
      if (event.eventId.length === 0 || event.tenantId.length === 0 || event.metric.length === 0) {
        return {
          status: 'REJECTED',
          code: 'INVALID_EVENT',
          mode: 'INTERNAL_SIMULATION',
        };
      }

      if (!Number.isInteger(event.quantity) || event.quantity <= 0) {
        return {
          status: 'REJECTED',
          code: 'INVALID_QUANTITY',
          mode: 'INTERNAL_SIMULATION',
        };
      }

      if (!Number.isFinite(Date.parse(event.occurredAt))) {
        return {
          status: 'REJECTED',
          code: 'INVALID_TIME',
          mode: 'INTERNAL_SIMULATION',
        };
      }

      const inserted = await repository.insertOnce(event);
      return inserted
        ? { status: 'RECORDED', mode: 'INTERNAL_SIMULATION' }
        : { status: 'DUPLICATE_IGNORED', mode: 'INTERNAL_SIMULATION' };
    },

    async quota(
      tenantId: string,
      metric: string,
      from: string,
      to: string,
      limit: number,
      warningThreshold = 0.8,
    ): Promise<QuotaDecision> {
      if (!Number.isFinite(limit) || limit < 0 || warningThreshold < 0 || warningThreshold > 1) {
        throw new Error('INVALID_QUOTA_POLICY');
      }

      const events = await repository.list(tenantId, metric, from, to);
      const used = events.reduce((sum, event) => sum + event.quantity, 0);
      const state: QuotaState =
        used >= limit ? 'EXCEEDED' : used >= limit * warningThreshold ? 'WARNING' : 'OK';

      return { state, used, limit, threshold: warningThreshold };
    },

    async buildBill(
      tenantId: string,
      from: string,
      to: string,
      metrics: readonly string[],
    ): Promise<UsageBill> {
      const unitsByMetric: Record<string, number> = {};
      for (const metric of metrics) {
        const events = await repository.list(tenantId, metric, from, to);
        unitsByMetric[metric] = events.reduce((sum, event) => sum + event.quantity, 0);
      }

      return {
        tenantId,
        from,
        to,
        unitsByMetric,
        chargeStatus: 'NOT_PRICED',
        monetaryEffect: 'NONE',
        mode: 'INTERNAL_SIMULATION',
      };
    },
  };
}
