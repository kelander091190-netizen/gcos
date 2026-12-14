import { Injectable } from '@nestjs/common';
import type { Incident, IncidentEvent, IncidentSeverity, IncidentState } from './incident';

export const INCIDENT_REPOSITORY = Symbol('GCOS_INCIDENT_REPOSITORY');

/** Persisted incident transition record (platform-scoped, no tenant column). */
export interface IncidentTransitionRecord {
  readonly id: string;
  readonly fromState: IncidentState | null;
  readonly toState: IncidentState;
  readonly actorRef: string;
  readonly reason: string;
  readonly occurredAt: string;
}

export interface IncidentRepositoryPort {
  create(incident: Incident, record: IncidentTransitionRecord): Promise<Incident>;
  get(incidentId: string): Promise<Incident | null>;
  list(limit: number): Promise<Incident[]>;
  transition(
    expectedFromState: IncidentState,
    next: Incident,
    record: IncidentTransitionRecord,
  ): Promise<Incident>;
  listEvents(incidentId: string): Promise<IncidentTransitionRecord[]>;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

@Injectable()
export class InMemoryIncidentRepository implements IncidentRepositoryPort {
  private readonly incidents = new Map<string, Incident>();
  private readonly events = new Map<string, IncidentTransitionRecord[]>();

  async create(incident: Incident, record: IncidentTransitionRecord): Promise<Incident> {
    if (this.incidents.has(incident.id)) {
      throw new Error('INCIDENT_ID_CONFLICT');
    }
    this.incidents.set(incident.id, clone(incident));
    this.events.set(incident.id, [clone(record)]);
    return clone(incident);
  }

  async get(incidentId: string): Promise<Incident | null> {
    const found = this.incidents.get(incidentId);
    return found ? clone(found) : null;
  }

  async list(limit: number): Promise<Incident[]> {
    return [...this.incidents.values()]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map(clone);
  }

  async transition(
    expectedFromState: IncidentState,
    next: Incident,
    record: IncidentTransitionRecord,
  ): Promise<Incident> {
    const stored = this.incidents.get(next.id);
    if (!stored || stored.state !== expectedFromState) {
      throw new Error('INCIDENT_STATE_CONFLICT');
    }
    const merged: Incident = { ...next, state: record.toState };
    this.incidents.set(next.id, clone(merged));
    const bucket = this.events.get(next.id) ?? [];
    bucket.push(clone(record));
    this.events.set(next.id, bucket);
    return clone(merged);
  }

  async listEvents(incidentId: string): Promise<IncidentTransitionRecord[]> {
    return (this.events.get(incidentId) ?? []).map(clone);
  }
}

/** Narrow helper used by the service to rebuild an incident's event log. */
export function toIncidentEvent(record: IncidentTransitionRecord): IncidentEvent {
  return {
    at: record.occurredAt,
    actor: record.actorRef,
    from: record.fromState,
    to: record.toState,
    reason: record.reason,
  };
}

export type { Incident, IncidentSeverity, IncidentState };
