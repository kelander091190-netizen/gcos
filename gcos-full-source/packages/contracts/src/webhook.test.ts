import { describe, expect, it } from 'vitest';
import {
  SIGNATURE_RESULTS,
  WEBHOOK_EVENT_TYPES,
  WEBHOOK_PROCESS_STATES,
  type WebhookAckDto,
  type WebhookEventDto,
  type WebhookEventType,
} from './webhook';

describe('WEBHOOK_EVENT_TYPES', () => {
  it('declares only the payment subset E-03/E-04/E-05', () => {
    expect([...WEBHOOK_EVENT_TYPES]).toEqual(['E-03', 'E-04', 'E-05']);
  });

  it('does NOT declare refund events E-06/E-07 (DR-M1A2-002 OPEN)', () => {
    expect(WEBHOOK_EVENT_TYPES).not.toContain('E-06');
    expect(WEBHOOK_EVENT_TYPES).not.toContain('E-07');
  });
});

describe('signature and process state enums', () => {
  it('signature results match frozen vocabulary', () => {
    expect([...SIGNATURE_RESULTS]).toEqual(['VALID', 'INVALID', 'UNVERIFIED']);
  });

  it('process states cover receipt lifecycle', () => {
    expect([...WEBHOOK_PROCESS_STATES]).toEqual([
      'RECEIVED',
      'PROCESSING',
      'PROCESSED',
      'FAILED',
      'DEAD_LETTER',
    ]);
  });
});

describe('WebhookEventDto (type-level shape)', () => {
  it('accepts a fully traced mock webhook event with mock_ prefix', () => {
    const event: WebhookEventDto = {
      external_event_id: 'mock_evt_123',
      event_type: 'E-04' as WebhookEventType,
      schema_version: '1',
      occurred_at: '2026-01-01T00:00:00.000Z',
      received_at: '2026-01-01T00:00:02.000Z',
      signature_result: 'VALID',
      provider_mode: 'mock',
      is_test: true,
      payload: { intent_id: 'mock_pi_123', amount_minor: 1999 },
    };
    expect(event.external_event_id.startsWith('mock_')).toBe(true);
    expect(event.is_test).toBe(true);
    expect(event.signature_result).toBe('VALID');
  });
});

describe('WebhookAckDto', () => {
  it('acknowledges persistence only, not business completion', () => {
    const ack: WebhookAckDto = {
      ok: true,
      external_event_id: 'mock_evt_123',
      request_id: 'req-1',
      accepted_for_async_processing: true,
    };
    expect(ack.ok).toBe(true);
    expect(ack.accepted_for_async_processing).toBe(true);
  });
});
