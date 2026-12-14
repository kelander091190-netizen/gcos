export const INCIDENT_STATES = [
  'DETECTED',
  'ACKNOWLEDGED',
  'INVESTIGATING',
  'MITIGATING',
  'RESOLVED',
  'POSTMORTEM',
  'CLOSED',
] as const;

export type IncidentState = (typeof INCIDENT_STATES)[number];

export type IncidentSeverity = 'SEV1' | 'SEV2' | 'SEV3' | 'SEV4';

export interface IncidentEvent {
  readonly at: string;
  readonly actor: string;
  readonly from: IncidentState | null;
  readonly to: IncidentState;
  readonly reason: string;
}

export interface Incident {
  readonly id: string;
  readonly title: string;
  readonly severity: IncidentSeverity;
  readonly ownerId: string | null;
  readonly createdAt: string;
  readonly state: IncidentState;
  readonly events: readonly IncidentEvent[];
}

const ALLOWED: Readonly<Record<IncidentState, readonly IncidentState[]>> = {
  DETECTED: ['ACKNOWLEDGED'],
  ACKNOWLEDGED: ['INVESTIGATING'],
  INVESTIGATING: ['MITIGATING'],
  MITIGATING: ['RESOLVED'],
  RESOLVED: ['POSTMORTEM'],
  POSTMORTEM: ['CLOSED'],
  CLOSED: [],
};

export function createIncident(input: {
  readonly id: string;
  readonly title: string;
  readonly severity: IncidentSeverity;
  readonly at: string;
  readonly actor: string;
}): Incident | null {
  if (!input.id || !input.title || !Number.isFinite(Date.parse(input.at)) || !input.actor) {
    return null;
  }

  return {
    id: input.id,
    title: input.title,
    severity: input.severity,
    ownerId: null,
    createdAt: input.at,
    state: 'DETECTED',
    events: [
      {
        at: input.at,
        actor: input.actor,
        from: null,
        to: 'DETECTED',
        reason: 'INCIDENT_DETECTED',
      },
    ],
  };
}

export function transitionIncident(
  incident: Incident,
  to: IncidentState,
  actor: string,
  at: string,
  reason: string,
): Incident | null {
  if (
    !actor ||
    !reason ||
    !Number.isFinite(Date.parse(at)) ||
    !ALLOWED[incident.state].includes(to)
  ) {
    return null;
  }

  return {
    ...incident,
    ownerId: incident.ownerId ?? (to === 'ACKNOWLEDGED' ? actor : null),
    state: to,
    events: [...incident.events, { at, actor, from: incident.state, to, reason }],
  };
}
