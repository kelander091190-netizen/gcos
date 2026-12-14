import { Inject, Injectable } from '@nestjs/common';
import { newUlid } from '@gcos/shared';
import { createIncident, transitionIncident, type Incident } from './incident';
import { computeSlaStatus, planSlaEscalation, type SlaStatus } from './sla';
import {
  INCIDENT_REPOSITORY,
  toIncidentEvent,
  type IncidentRepositoryPort,
  type IncidentTransitionRecord,
} from './incident.repository';
import { UnifiedDomainError } from './unified.errors';
import type { CreateIncidentDto, TransitionIncidentDto } from './incident.dto';

export interface IncidentView {
  readonly incident: Incident;
  readonly sla: SlaStatus | null;
  readonly escalation: 'NONE' | 'L1_RESPONSE' | 'L2_RESOLUTION';
}

function view(incident: Incident, now: string): IncidentView {
  const sla = computeSlaStatus(incident, now);
  return {
    incident,
    sla,
    escalation: sla ? planSlaEscalation(sla) : 'NONE',
  };
}

@Injectable()
export class IncidentService {
  constructor(@Inject(INCIDENT_REPOSITORY) private readonly repository: IncidentRepositoryPort) {}

  async create(
    actorId: string,
    dto: CreateIncidentDto,
    now: string = new Date().toISOString(),
  ): Promise<IncidentView> {
    const detectedAt = dto.detectedAt ?? now;
    const created = createIncident({
      id: newUlid(),
      title: dto.title,
      severity: dto.severity,
      at: detectedAt,
      actor: actorId,
    });
    if (!created) {
      throw new UnifiedDomainError('INCIDENT_INVALID', 'Incident payload rejected', 422);
    }

    const record: IncidentTransitionRecord = {
      id: newUlid(),
      fromState: null,
      toState: 'DETECTED',
      actorRef: actorId,
      reason: dto.reason ?? 'INCIDENT_DETECTED',
      occurredAt: detectedAt,
    };

    const stored = await this.repository.create(created, record);
    return view(stored, now);
  }

  async list(
    limitRaw: string | undefined,
    now: string = new Date().toISOString(),
  ): Promise<IncidentView[]> {
    const parsed = limitRaw === undefined ? 50 : Number(limitRaw);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 200) {
      throw new UnifiedDomainError(
        'INCIDENT_INVALID',
        'limit must be an integer between 1 and 200',
        422,
      );
    }
    const incidents = await this.repository.list(parsed);
    return incidents.map((incident) => view(incident, now));
  }

  async get(incidentId: string, now: string = new Date().toISOString()): Promise<IncidentView> {
    const incident = await this.repository.get(incidentId);
    if (!incident) {
      throw new UnifiedDomainError('INCIDENT_NOT_FOUND', 'Incident not found', 404);
    }
    return view(incident, now);
  }

  async transition(
    incidentId: string,
    actorId: string,
    dto: TransitionIncidentDto,
    now: string = new Date().toISOString(),
  ): Promise<IncidentView> {
    const current = await this.repository.get(incidentId);
    if (!current) {
      throw new UnifiedDomainError('INCIDENT_NOT_FOUND', 'Incident not found', 404);
    }

    const at = dto.at ?? now;
    const next = transitionIncident(current, dto.to, actorId, at, dto.reason);
    if (!next) {
      throw new UnifiedDomainError(
        'INCIDENT_STATE_CONFLICT',
        `Transition to ${dto.to} is not allowed from ${current.state}`,
        409,
      );
    }

    const record: IncidentTransitionRecord = {
      id: newUlid(),
      fromState: current.state,
      toState: dto.to,
      actorRef: actorId,
      reason: dto.reason,
      occurredAt: at,
    };

    const stored = await this.repository.transition(current.state, next, record);
    const events = await this.repository.listEvents(incidentId);
    return view({ ...stored, events: events.map(toIncidentEvent) }, now);
  }
}
