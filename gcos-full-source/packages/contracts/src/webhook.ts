/**
 * Webhook DTOs for GCOS M1-A.2 — contract types only (no signature verification,
 * no persistence, no ACK/handler flow implementation).
 *
 * Traceability (see docs/M1A2_TA101_DTO_TRACEABILITY.md):
 *  - PRD v2.2 PAY-006 (webhook verify + replay protection, provider_event_id
 *    uniqueness, persist-then-ACK, dedupe, out-of-order handling)
 *  - docs/04_DATA_MODEL_ERD.md §2.4 (ProviderEvent: external_event_id unique,
 *    raw_payload_hash, signature_result)
 *  - docs/14_DATA_AND_EVENT_FLOW.md §3.9 (Consumer Receipt: event_id +
 *    consumer_name), §4.1 (E-04/E-05 external_event_id scope, schema_version)
 *  - docs/07_OPENAPI_P0.yaml PAY-006 /provider/webhooks/{provider}
 *  - docs/M1A2_ENGINEERING_PLAN.md §7.1–§7.3 (provider_event / inbox /
 *    consumer_receipt responsibility boundary, mock_ prefix)
 *
 * Boundary: M1-A.2 does NOT implement the webhook processing flow; these are
 * data shapes only. Refund event types (E-06/E-07) are NOT declared.
 */

/** event_type values for the M1-A.2 payment subset (docs/14 §4.1). */
export const WEBHOOK_EVENT_TYPES = ['E-03', 'E-04', 'E-05'] as const;
export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];

/**
 * CANDIDATE values (OPEN-M1A2-02) — NOT frozen. docs/04 §2.4 only names the
 * field `signature_result`; PRD PAY-006 describes verify/invalid semantics but
 * does not freeze the literal enum VALID/INVALID/UNVERIFIED. These values are
 * retained as provisional contract shapes and MUST NOT be treated as approved.
 * Enum values are intentionally unchanged this round; final selection awaits
 * founder approval (see docs/M1A2_OPEN_DECISIONS.md).
 */
export const SIGNATURE_RESULTS = ['VALID', 'INVALID', 'UNVERIFIED'] as const;
export type SignatureResult = (typeof SIGNATURE_RESULTS)[number];

/**
 * CANDIDATE / NOT frozen (OPEN-M1A2-02). The prior trace to docs/14 §3.9 was
 * INCORRECT: §3.9 defines the `consumer_receipt` status (4 values:
 * RECEIVED/PROCESSING/PROCESSED/FAILED), which is a DIFFERENT object from
 * provider_event. DEAD_LETTER derives only from the DLQ mechanism (docs/14
 * §3.7, PRD PAY-006), a pending isolation/handling state, not an approved enum.
 * This provider_event.process_state set is an OPEN_DECISION, not a frozen
 * contract; values intentionally unchanged pending founder approval. Do NOT
 * copy the consumer_receipt enum into provider_event.
 */
export const WEBHOOK_PROCESS_STATES = [
  'RECEIVED',
  'PROCESSING',
  'PROCESSED',
  'FAILED',
  'DEAD_LETTER',
] as const;
export type WebhookProcessState = (typeof WEBHOOK_PROCESS_STATES)[number];

/**
 * Canonical webhook event payload after parseWebhookEvent (PRD PAY-006,
 * docs/14 §4.1 schema_version). external_event_id uses the mock_ namespace
 * prefix in M1-A.2 (plan §7.3); B path stays DISABLED.
 */
export interface WebhookEventDto {
  external_event_id: string;
  event_type: WebhookEventType;
  schema_version: string;
  occurred_at: string;
  received_at: string;
  signature_result: SignatureResult;
  provider_mode: 'mock';
  is_test: true;
  payload: Record<string, unknown>;
}

/**
 * Persisted external webhook record (docs/04 §2.4 ProviderEvent, plan §7.2).
 * This is the external-webhook evidence table's DTO — distinct from the
 * internal inbox (event_id dedupe) and consumer_receipt (per-consumer result).
 */
export interface ProviderEventRecordDto {
  id: string;
  tenant_id: string;
  external_event_id: string;
  event_type: WebhookEventType;
  signature_result: SignatureResult;
  process_state: WebhookProcessState;
  raw_payload_hash: string;
  occurred_at: string;
  received_at: string;
  is_test: true;
}

/**
 * Inbound webhook acknowledgement shape (PRD PAY-006: persist then fast ACK).
 * Conveys only that the raw event was verified and persisted — not that the
 * business side effect completed (docs/14 §3.8 publish vs consume confirm).
 */
export interface WebhookAckDto {
  ok: true;
  external_event_id: string;
  request_id: string;
  accepted_for_async_processing: true;
}
