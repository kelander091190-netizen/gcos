import { Inject, Injectable, Optional } from '@nestjs/common';
import { NotificationCenterService } from '../ops.notification';
import { readPlatformSupportPrincipal } from '../ops.platform-recipient';
import type { NotificationEnqueueInput, OpsActor } from '../ops.types';
import { TicketService } from '../ops.ticket.service';
import { opsInvalidInput } from '../ops.errors';

/**
 * OPS-002 / SUP-002 — SLA breach and escalation are converted into INTERNAL
 * outbox intents. The sink remains NOOP: no email/SMS/webhook is performed.
 * Dedupe keys are stable per (event, instance) so a worker re-run is idempotent.
 */
export const SLA_ALERT_TYPES = ['SLA_BREACH', 'SLA_ESCALATED'] as const;
export type SlaAlertType = (typeof SLA_ALERT_TYPES)[number];

export function buildSlaAlertInput(input: {
  kind: SlaAlertType;
  instanceId: string;
  escalationRole?: string | null;
  businessRef?: string | null;
}): NotificationEnqueueInput {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(input.instanceId)) throw opsInvalidInput('SLA 实例 ID 非法');
  const role = input.escalationRole?.trim() || readPlatformSupportPrincipal();
  return {
    dedupeKey: `sla:${input.kind.toLowerCase()}:${input.instanceId}`,
    scope: 'PLATFORM',
    principalId: role,
    type: input.kind,
    title: input.kind === 'SLA_BREACH' ? 'SLA 超时告警' : 'SLA 升级告警',
    body: `实例 ${input.instanceId}${input.businessRef ? ` / 业务 ${input.businessRef}` : ''} 触发${input.kind === 'SLA_BREACH' ? '超时' : '升级'}；仅内部通知，无外部投递。`,
    sourceId: input.instanceId,
  };
}

export interface SlaAlertTarget {
  readonly instanceId: string;
  readonly escalationRole?: string | null;
  readonly businessRef?: string | null;
}

@Injectable()
export class SlaAlertService {
  constructor(
    @Optional() @Inject(NotificationCenterService) private readonly notifications?: NotificationCenterService,
    @Optional() @Inject(TicketService) private readonly tickets?: TicketService,
  ) {}

  /** Enqueue into the durable internal outbox; never delivers directly. */
  async enqueueAlerts(kind: SlaAlertType, targets: readonly SlaAlertTarget[]): Promise<number> {
    if (!this.notifications) return 0;
    let enqueued = 0;
    for (const target of targets) {
      await this.notifications.enqueueAsync(buildSlaAlertInput({ kind, ...target }));
      enqueued += 1;
    }
    return enqueued;
  }

  /**
   * SUP-002: an escalated ticket SLA assigns the ticket to the escalation
   * role through the existing controlled-access TicketService path. It never
   * broadens ownership: the actor is server-generated PLATFORM, never client.
   */
  escalateTicket(input: {
    ticketId: string;
    instanceId: string;
    escalationRole: string;
    reason?: string;
  }) {
    if (!this.tickets) return null;
    const actor: OpsActor = { scope: 'PLATFORM', id: 'system:sla-worker', role: 'PLATFORM_ADMIN' };
    return this.tickets.assign({
      id: input.ticketId,
      actor,
      assigneeId: input.escalationRole,
      requestId: `sla:${input.instanceId}`,
    });
  }
}
