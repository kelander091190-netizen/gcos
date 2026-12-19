/**
 * Internal service fulfillment Web API client (INTERNAL_ONLY / MOCK_ONLY).
 * Transport only. There are deliberately no payment, refund, settlement or
 * product-publication methods in this client.
 */
import { opsCall, OpsApiError } from './ops-api';

export type ServiceOrderState =
  'NOT_STARTED' | 'IN_PROGRESS' | 'DELIVERED' | 'COMPLETED' | 'BLOCKED' | 'EXCEPTION' | 'CANCELLED';

export type ServiceOrderEventType =
  'CREATED' | 'START' | 'MARK_DELIVERED' | 'COMPLETE' | 'BLOCK' | 'RAISE_EXCEPTION' | 'CANCEL';

export interface FulfillmentMarkers {
  fulfillment_mode: 'INTERNAL_ONLY';
  verification_mode: 'INTERNAL_SIMULATION';
  fact_mode: 'MOCK_ONLY';
  payment_calls: 'NO_PAYMENT_CALLS';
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

const post = (body: unknown): RequestInit => ({
  method: 'POST',
  body: JSON.stringify(body ?? {}),
});

export const fulfillmentApi = {
  listProfiles: (): Promise<ServiceProfileView[]> =>
    opsCall<ServiceProfileView[]>('/merchant/fulfillment/service-profiles'),
  createProfile: (input: {
    name: string;
    description?: string | null;
  }): Promise<ServiceProfileView> =>
    opsCall<ServiceProfileView>('/merchant/fulfillment/service-profiles', post(input)),
  createOrder: (input: {
    orderNo: string;
    serviceProfileId: string;
    title: string;
  }): Promise<ServiceOrderView> =>
    opsCall<ServiceOrderView>('/merchant/fulfillment/orders', post(input)),
  listOrders: (): Promise<ServiceOrderView[]> =>
    opsCall<ServiceOrderView[]>('/merchant/fulfillment/orders'),
  getOrder: (orderNo: string): Promise<ServiceOrderView> =>
    opsCall<ServiceOrderView>(`/merchant/fulfillment/orders/${encodeURIComponent(orderNo)}`),
  listEvents: (orderNo: string): Promise<ServiceOrderEventView[]> =>
    opsCall<ServiceOrderEventView[]>(
      `/merchant/fulfillment/orders/${encodeURIComponent(orderNo)}/events`,
    ),
  recordEvent: (
    orderNo: string,
    input: { type: ServiceOrderEventType; note?: string | null },
  ): Promise<ServiceOrderView> =>
    opsCall<ServiceOrderView>(
      `/merchant/fulfillment/orders/${encodeURIComponent(orderNo)}/events`,
      post(input),
    ),
};

export type FulfillmentResult<T> =
  { ok: true; data: T; error?: undefined } | { ok: false; data?: undefined; error: OpsApiError };

async function asResult<T>(call: () => Promise<T>): Promise<FulfillmentResult<T>> {
  try {
    return { ok: true, data: await call() };
  } catch (error) {
    return { ok: false, error: error as OpsApiError };
  }
}

export const fulfillmentResult = {
  listProfiles: () => asResult(() => fulfillmentApi.listProfiles()),
  listOrders: () => asResult(() => fulfillmentApi.listOrders()),
  getOrder: (orderNo: string) => asResult(() => fulfillmentApi.getOrder(orderNo)),
  listEvents: (orderNo: string) => asResult(() => fulfillmentApi.listEvents(orderNo)),
};

export const INTERNAL_FULFILLMENT_NOTICE =
  '内部履约：仅处理已支付的 MOCK_ONLY 订单；无公开上架、支付、退款或结算入口。';
