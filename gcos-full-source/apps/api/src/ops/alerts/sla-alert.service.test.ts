import { describe, expect, it, vi } from 'vitest';
import type { NotificationEnqueueInput } from '../ops.types';
import { buildSlaAlertInput, SlaAlertService } from './sla-alert.service';

describe('OPS-002 / SUP-002 SLA alerts', () => {
  it('builds a stable dedupe key and a NOOP-only body', () => {
    const first = buildSlaAlertInput({ kind: 'SLA_BREACH', instanceId: 'inst1', businessRef: 'tkt1' });
    const second = buildSlaAlertInput({ kind: 'SLA_BREACH', instanceId: 'inst1', businessRef: 'tkt1' });
    expect(first.dedupeKey).toBe(second.dedupeKey);
    expect(first).toMatchObject({
      scope: 'PLATFORM',
      type: 'SLA_BREACH',
      sourceId: 'inst1',
    });
    expect(first.body).toContain('无外部投递');
    try {
      buildSlaAlertInput({ kind: 'SLA_ESCALATED', instanceId: 'bad id!' });
      throw new Error('expected OpsDomainError');
    } catch (error) {
      expect((error as { code: string }).code).toBe('OPS_INVALID_INPUT');
    }
  });

  it('enqueues alerts into the internal outbox without delivering', async () => {
    const seen: NotificationEnqueueInput[] = [];
    const notifications = {
      enqueueAsync: async (input: NotificationEnqueueInput) => {
        seen.push(input);
        return { status: 'PENDING' };
      },
    };
    const service = new SlaAlertService(notifications as never);
    const n = await service.enqueueAlerts('SLA_ESCALATED', [
      { instanceId: 'i1', escalationRole: 'PLATFORM_SUPPORT' },
      { instanceId: 'i2' },
    ]);
    expect(n).toBe(2);
    expect(seen.map((s) => s.dedupeKey)).toEqual([
      'sla:sla_escalated:i1',
      'sla:sla_escalated:i2',
    ]);
  });

  it('escalates a ticket via the controlled TicketService path', () => {
    const assign = vi.fn().mockReturnValue({ id: 't1', status: 'ASSIGNED' });
    const service = new SlaAlertService(undefined, { assign } as never);
    const result = service.escalateTicket({
      ticketId: 't1',
      instanceId: 'i1',
      escalationRole: 'PLATFORM_SUPPORT',
    });
    expect(result).toMatchObject({ id: 't1', status: 'ASSIGNED' });
    expect(assign).toHaveBeenCalledWith(
      expect.objectContaining({ id: 't1', assigneeId: 'PLATFORM_SUPPORT' }),
    );
  });
});
