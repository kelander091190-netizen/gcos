import type { Incident, IncidentSeverity } from './incident';

export interface SlaPolicy {
  readonly severity: IncidentSeverity;
  readonly responseMinutes: number;
  readonly resolutionMinutes: number;
}

export const DEFAULT_SLA_POLICIES: readonly SlaPolicy[] = [
  { severity: 'SEV1', responseMinutes: 15, resolutionMinutes: 240 },
  { severity: 'SEV2', responseMinutes: 60, resolutionMinutes: 480 },
  { severity: 'SEV3', responseMinutes: 240, resolutionMinutes: 1_440 },
  { severity: 'SEV4', responseMinutes: 480, resolutionMinutes: 2_880 },
];

export type SlaState = 'WITHIN_TARGET' | 'RESPONSE_BREACHED' | 'RESOLUTION_BREACHED' | 'CLOSED';

export interface SlaStatus {
  readonly responseDueAt: string;
  readonly resolutionDueAt: string;
  readonly state: SlaState;
  readonly breached: boolean;
}

export function findSlaPolicy(severity: IncidentSeverity): SlaPolicy {
  return (
    DEFAULT_SLA_POLICIES.find((policy) => policy.severity === severity) ?? DEFAULT_SLA_POLICIES[3]
  );
}

export function computeSlaStatus(
  incident: Incident,
  now: string,
  policy: SlaPolicy = findSlaPolicy(incident.severity),
): SlaStatus | null {
  const created = Date.parse(incident.createdAt);
  const current = Date.parse(now);
  if (!Number.isFinite(created) || !Number.isFinite(current)) {
    return null;
  }

  const responseDue = created + policy.responseMinutes * 60_000;
  const resolutionDue = created + policy.resolutionMinutes * 60_000;
  const acknowledged = incident.events.find((event) => event.to === 'ACKNOWLEDGED');
  const respondedAt = acknowledged ? Date.parse(acknowledged.at) : null;
  const closed = incident.state === 'CLOSED';

  // A response SLA can only be breached by a late acknowledgement or by the
  // clock passing the response target. An incident that is simply still
  // unacknowledged but inside its window is WITHIN_TARGET, not breached.
  const resolutionBreached = current > resolutionDue;
  const responseBreached = respondedAt !== null ? respondedAt > responseDue : current > responseDue;

  // A breach is never hidden by a later close: the historical fact wins.
  const state: SlaState = resolutionBreached
    ? 'RESOLUTION_BREACHED'
    : responseBreached
      ? 'RESPONSE_BREACHED'
      : closed
        ? 'CLOSED'
        : 'WITHIN_TARGET';

  return {
    responseDueAt: new Date(responseDue).toISOString(),
    resolutionDueAt: new Date(resolutionDue).toISOString(),
    state,
    breached: state === 'RESPONSE_BREACHED' || state === 'RESOLUTION_BREACHED',
  };
}

export function planSlaEscalation(status: SlaStatus): 'NONE' | 'L1_RESPONSE' | 'L2_RESOLUTION' {
  if (status.state === 'RESOLUTION_BREACHED') return 'L2_RESOLUTION';
  if (status.state === 'RESPONSE_BREACHED') return 'L1_RESPONSE';
  return 'NONE';
}
