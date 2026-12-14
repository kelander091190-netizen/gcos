/**
 * Work package C service fulfillment source model.
 *
 * This is an INTERNAL_ONLY capability built on independent service_profile /
 * service_order concepts. It never touches product publishing, payment,
 * refund, ledger or settlement paths. No public purchase/listing is exposed.
 */
export const SERVICE_ORDER_STATES = [
  'NOT_STARTED',
  'IN_PROGRESS',
  'DELIVERED',
  'COMPLETED',
  'BLOCKED',
  'EXCEPTION',
  'CANCELLED',
] as const;
export type ServiceOrderState = (typeof SERVICE_ORDER_STATES)[number];

export const TERMINAL_SERVICE_ORDER_STATES = [
  'COMPLETED',
  'BLOCKED',
  'EXCEPTION',
  'CANCELLED',
] as const;
export type TerminalServiceOrderState = (typeof TERMINAL_SERVICE_ORDER_STATES)[number];

export type ServiceOrderEventType =
  'CREATED' | 'START' | 'MARK_DELIVERED' | 'COMPLETE' | 'BLOCK' | 'RAISE_EXCEPTION' | 'CANCEL';

export const EVENT_TARGET_STATE: Readonly<Record<ServiceOrderEventType, ServiceOrderState>> = {
  CREATED: 'NOT_STARTED',
  START: 'IN_PROGRESS',
  MARK_DELIVERED: 'DELIVERED',
  COMPLETE: 'COMPLETED',
  BLOCK: 'BLOCKED',
  RAISE_EXCEPTION: 'EXCEPTION',
  CANCEL: 'CANCELLED',
};

export interface FulfillmentMarkers {
  fulfillment_mode: 'INTERNAL_ONLY';
  verification_mode: 'INTERNAL_SIMULATION';
  fact_mode: 'MOCK_ONLY';
  payment_calls: 'NO_PAYMENT_CALLS';
}

export const FULFILLMENT_MARKERS: FulfillmentMarkers = {
  fulfillment_mode: 'INTERNAL_ONLY',
  verification_mode: 'INTERNAL_SIMULATION',
  fact_mode: 'MOCK_ONLY',
  payment_calls: 'NO_PAYMENT_CALLS',
};

/** Explicit trusted order status. It is seeded in-process; never a real payment. */
export interface TrustedOrderStatus {
  readonly orderNo: string;
  readonly tenantId: string;
  readonly status: 'PAID';
  readonly bindingMode: 'MOCK_ONLY';
  readonly evidenceRef: string;
  readonly createdAt: string;
}

export interface ServiceProfile {
  id: string;
  tenantId: string;
  name: string;
  description: string | null;
  internalOnly: true;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceOrder {
  id: string;
  tenantId: string;
  orderNo: string;
  serviceProfileId: string;
  title: string;
  state: ServiceOrderState;
  createdAt: string;
  updatedAt: string;
}

/** Append-only. No update/delete operation exists in the repository port. */
export interface ServiceOrderEvent {
  id: string;
  tenantId: string;
  orderNo: string;
  type: ServiceOrderEventType;
  fromState: ServiceOrderState;
  toState: ServiceOrderState;
  actorRef: string;
  note: string | null;
  createdAt: string;
}

export interface ServiceProfileView extends FulfillmentMarkers {
  id: string;
  name: string;
  description: string | null;
  internal_only: true;
  created_at: string;
  updated_at: string;
  note: string;
}

export interface ServiceOrderView extends FulfillmentMarkers {
  id: string;
  order_no: string;
  service_profile_id: string;
  title: string;
  state: ServiceOrderState;
  terminal: boolean;
  created_at: string;
  updated_at: string;
  note: string;
}

export interface ServiceOrderEventView extends FulfillmentMarkers {
  id: string;
  type: ServiceOrderEventType;
  from_state: ServiceOrderState;
  to_state: ServiceOrderState;
  actor_ref: string;
  note: string | null;
  created_at: string;
}

export function isTerminalServiceOrderState(state: ServiceOrderState): boolean {
  return (TERMINAL_SERVICE_ORDER_STATES as readonly string[]).includes(state);
}
