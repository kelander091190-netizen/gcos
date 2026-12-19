/**
 * Notification-center Web API client (INTERNAL_SIMULATION / LOCAL_ONLY).
 * Notifications are produced by the internal outbox with a NOOP sink; no real
 * email/SMS/HTTP delivery is triggered by these calls.
 */
import { opsCall, type OpsApiError } from './ops-api';

export interface OpsNotificationView {
  id: string;
  scope: 'BUYER' | 'MERCHANT' | 'PLATFORM';
  principalId: string;
  type: string;
  title: string;
  body: string;
  sourceId: string | null;
  readAt: string | null;
  createdAt: string;
}

export type OpsOutboxStatus = 'PENDING' | 'SENT' | 'DEAD_LETTER';

export interface OpsOutboxView {
  id: string;
  dedupeKey: string;
  scope: OpsNotificationView['scope'];
  principalId: string;
  type: string;
  title: string;
  body: string;
  sourceId: string | null;
  status: OpsOutboxStatus;
  attempts: number;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OpsOutboxRelayResult {
  requestedLimit: number;
  batchSize: number;
  attempted: number;
  sent: number;
  pending: number;
  deadLettered: number;
  entries: OpsOutboxView[];
}

export type OpsNotificationResult =
  | { ok: true; data: OpsNotificationView[]; error?: undefined }
  | { ok: false; data?: undefined; error: OpsApiError };

/** Result-returning wrapper so pages can render retry without try/catch noise. */
async function asResult<T>(
  call: () => Promise<T>,
): Promise<
  { ok: true; data: T; error?: undefined } | { ok: false; data?: undefined; error: OpsApiError }
> {
  try {
    return { ok: true, data: await call() };
  } catch (error) {
    return { ok: false, error: error as OpsApiError };
  }
}

export const notificationApi = {
  buyer: {
    list: (csrfToken: string): Promise<OpsNotificationView[]> =>
      opsCall<OpsNotificationView[]>('/buyer/ops/notifications', undefined, { csrfToken }),
    unread: (csrfToken: string): Promise<OpsNotificationView[]> =>
      opsCall<OpsNotificationView[]>('/buyer/ops/notifications/unread', undefined, { csrfToken }),
    markRead: (csrfToken: string, id: string): Promise<OpsNotificationView> =>
      opsCall<OpsNotificationView>(
        `/buyer/ops/notifications/${encodeURIComponent(id)}/read`,
        {
          method: 'POST',
          body: JSON.stringify({}),
          headers: { 'x-csrf-token': csrfToken },
        },
        { csrfToken },
      ),
  },
  merchant: {
    list: (): Promise<OpsNotificationView[]> =>
      opsCall<OpsNotificationView[]>('/merchant/ops/notifications'),
    unread: (): Promise<OpsNotificationView[]> =>
      opsCall<OpsNotificationView[]>('/merchant/ops/notifications/unread'),
    markRead: (id: string): Promise<OpsNotificationView> =>
      opsCall<OpsNotificationView>(`/merchant/ops/notifications/${encodeURIComponent(id)}/read`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
  },
  platform: {
    list: (): Promise<OpsNotificationView[]> =>
      opsCall<OpsNotificationView[]>('/platform/ops/notifications'),
    unread: (): Promise<OpsNotificationView[]> =>
      opsCall<OpsNotificationView[]>('/platform/ops/notifications/unread'),
    markRead: (id: string): Promise<OpsNotificationView> =>
      opsCall<OpsNotificationView>(`/platform/ops/notifications/${encodeURIComponent(id)}/read`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    outbox: (status?: OpsOutboxStatus): Promise<OpsOutboxView[]> =>
      opsCall<OpsOutboxView[]>(
        `/platform/ops/outbox${status ? `?status=${encodeURIComponent(status)}` : ''}`,
      ),
    retryOutbox: (id: string, reason: string): Promise<OpsOutboxView> =>
      opsCall<OpsOutboxView>(`/platform/ops/outbox/${encodeURIComponent(id)}/retry`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }),
    relayOutbox: (limit: number, reason: string): Promise<OpsOutboxRelayResult> =>
      opsCall<OpsOutboxRelayResult>('/platform/ops/outbox/relay', {
        method: 'POST',
        body: JSON.stringify({ limit, reason }),
      }),
  },
};

/** Result-returning aliases used by the pages. */
export const notificationResult = {
  buyer: (csrfToken: string) => asResult(() => notificationApi.buyer.list(csrfToken)),
  merchant: () => asResult(() => notificationApi.merchant.list()),
  platform: () => asResult(() => notificationApi.platform.list()),
  platformOutbox: (status?: OpsOutboxStatus) =>
    asResult(() => notificationApi.platform.outbox(status)),
};
