/**
 * Internal-ops Web API client (INTERNAL_SIMULATION / LOCAL_ONLY).
 *
 * Transport only: no business rules, no DB, no tenant computed here. Buyer
 * identity/CSRF comes from the buyer session endpoint; merchant tenant comes
 * from the httpOnly session cookie; platform identity from the dedicated
 * platform cookie. All calls go to the same-origin /api/v1 proxy.
 */

const API_BASE = '/api/v1';

export interface OpsOk<T> {
  ok: true;
  data: T;
  request_id: string;
}

interface ErrorEnvelope {
  error?: { code?: string; message?: string; request_id?: string; retryable?: boolean };
}

export class OpsApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryable: boolean;
  readonly requestId: string;

  constructor(
    message: string,
    options: {
      status: number;
      code: string;
      retryable: boolean;
      requestId?: string;
    },
  ) {
    super(message);
    this.name = 'OpsApiError';
    this.status = options.status;
    this.code = options.code;
    this.retryable = options.retryable;
    this.requestId = options.requestId ?? '';
  }
}

export function isOpsRetryable(error: unknown): boolean {
  return error instanceof OpsApiError && error.retryable;
}

function fromEnvelope(body: unknown, status: number): OpsApiError {
  const envelope = (body ?? {}) as ErrorEnvelope;
  return new OpsApiError(envelope.error?.message ?? '请求失败，请重试', {
    status,
    code: envelope.error?.code ?? 'INTERNAL_ERROR',
    retryable: status === 429 || status >= 500 || envelope.error?.retryable === true,
    requestId: envelope.error?.request_id,
  });
}

async function request<T>(
  path: string,
  init?: RequestInit,
  options?: { csrfToken?: string; envelope?: boolean },
): Promise<T> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    ...((init?.headers as Record<string, string> | undefined) ?? {}),
  };
  if (options?.csrfToken) headers['x-csrf-token'] = options.csrfToken;

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      credentials: 'include',
      headers,
      cache: 'no-store',
    });
  } catch {
    throw new OpsApiError('网络连接失败，请检查网络后重试', {
      status: 0,
      code: 'NETWORK',
      retryable: true,
    });
  }

  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new OpsApiError('服务响应格式异常，请重试', {
      status: res.status,
      code: 'INVALID_RESPONSE',
      retryable: true,
    });
  }
  if (!res.ok) throw fromEnvelope(body, res.status);
  if (options?.envelope !== false) {
    if ((body as { ok?: unknown })?.ok !== true) throw fromEnvelope(body, res.status);
    return (body as OpsOk<T>).data;
  }
  return body as T;
}

/** Standard call for endpoints returning the unified { ok, data } envelope. */
export function opsCall<T>(
  path: string,
  init?: RequestInit,
  options?: { csrfToken?: string },
): Promise<T> {
  return request<T>(path, init, { ...options, envelope: true });
}

/** Raw call for the frozen POST /buyer/session response (not envelope-wrapped). */
export function opsRawCall<T>(path: string, init?: RequestInit): Promise<T> {
  return request<T>(path, init, { envelope: false });
}

export interface DisputeEvidenceView {
  id: string;
  authorScope: string;
  sha256: string;
  content: string;
  createdAt: string;
}

export interface DisputeView {
  id: string;
  orderNo: string;
  tenantId: string | null;
  buyerRef: string;
  status: string;
  reason: string;
  evidence: DisputeEvidenceView[];
  resolutionReason: string | null;
  resolvedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TicketReplyView {
  id: string;
  authorScope: string;
  body: string;
  createdAt: string;
}

export interface TicketView {
  id: string;
  ownerScope: 'BUYER' | 'MERCHANT';
  subject: string;
  body: string;
  status: string;
  assigneeId: string | null;
  replies: TicketReplyView[];
  createdAt: string;
  updatedAt: string;
}

export interface PlatformUserView {
  id: string;
  email: string;
  displayName: string;
  role: string;
  status: 'ACTIVE' | 'SUSPENDED';
  createdAt: string;
}

export interface PlatformRoleView {
  name: string;
  label: string;
  canManage: boolean;
  permissions: string[];
}

export interface SystemSettingView {
  key: string;
  value: string;
  updatedAt: string;
  updatedBy: string;
}

export interface OpsAuditView {
  id: string;
  actorScope: string;
  actorId: string;
  actorRole: string | null;
  action: string;
  target: string;
  reason: string | null;
  result: string;
  requestId: string | null;
  createdAt: string;
}

export interface BuyerOpsSession {
  buyerRef: string;
  sessionId: string;
  expiresAt: string;
  csrfToken: string;
}

const post = (body: unknown, csrfToken?: string): RequestInit => ({
  method: 'POST',
  body: JSON.stringify(body ?? {}),
  ...(csrfToken ? { headers: { 'x-csrf-token': csrfToken } } : {}),
});

/** Buyer endpoints. CSRF token is a header only, never a body/URL field. */
export const buyerOpsApi = {
  ensureSession: (email: string): Promise<BuyerOpsSession> =>
    opsRawCall<BuyerOpsSession>('/buyer/session', post({ email })),

  disputes: (csrfToken: string): Promise<DisputeView[]> =>
    opsCall<DisputeView[]>('/buyer/ops/disputes', undefined, { csrfToken }),

  createDispute: (csrfToken: string, orderNo: string, reason: string): Promise<DisputeView> =>
    opsCall<DisputeView>('/buyer/ops/disputes', post({ orderNo, reason }, csrfToken), {
      csrfToken,
    }),

  disputeEvidence: (csrfToken: string, id: string, content: string): Promise<DisputeView> =>
    opsCall<DisputeView>(
      `/buyer/ops/disputes/${encodeURIComponent(id)}/evidence`,
      post({ content }, csrfToken),
      { csrfToken },
    ),

  cancelDispute: (csrfToken: string, id: string, reason: string): Promise<DisputeView> =>
    opsCall<DisputeView>(
      `/buyer/ops/disputes/${encodeURIComponent(id)}/cancel`,
      post({ reason }, csrfToken),
      { csrfToken },
    ),

  tickets: (csrfToken: string): Promise<TicketView[]> =>
    opsCall<TicketView[]>('/buyer/ops/tickets', undefined, { csrfToken }),

  createTicket: (csrfToken: string, subject: string, body: string): Promise<TicketView> =>
    opsCall<TicketView>('/buyer/ops/tickets', post({ subject, body }, csrfToken), { csrfToken }),

  replyTicket: (csrfToken: string, id: string, body: string): Promise<TicketView> =>
    opsCall<TicketView>(
      `/buyer/ops/tickets/${encodeURIComponent(id)}/reply`,
      post({ body }, csrfToken),
      { csrfToken },
    ),

  reopenTicket: (csrfToken: string, id: string, reason: string): Promise<TicketView> =>
    opsCall<TicketView>(
      `/buyer/ops/tickets/${encodeURIComponent(id)}/reopen`,
      post({ reason }, csrfToken),
      { csrfToken },
    ),
};

/** Merchant endpoints. No tenant id is ever sent: it is cookie-derived. */
export const merchantOpsApi = {
  disputes: (): Promise<DisputeView[]> => opsCall<DisputeView[]>('/merchant/ops/disputes'),

  respondDispute: (id: string, content: string): Promise<DisputeView> =>
    opsCall<DisputeView>(
      `/merchant/ops/disputes/${encodeURIComponent(id)}/respond`,
      post({ content }),
    ),

  tickets: (): Promise<TicketView[]> => opsCall<TicketView[]>('/merchant/ops/tickets'),

  createTicket: (subject: string, body: string): Promise<TicketView> =>
    opsCall<TicketView>('/merchant/ops/tickets', post({ subject, body })),

  replyTicket: (id: string, body: string): Promise<TicketView> =>
    opsCall<TicketView>(`/merchant/ops/tickets/${encodeURIComponent(id)}/reply`, post({ body })),

  reopenTicket: (id: string, reason: string): Promise<TicketView> =>
    opsCall<TicketView>(`/merchant/ops/tickets/${encodeURIComponent(id)}/reopen`, post({ reason })),
};

/** Platform endpoints. All permission checks are server-side. */
export const platformOpsApi = {
  disputes: (): Promise<DisputeView[]> => opsCall<DisputeView[]>('/platform/ops/disputes'),
  dispute: (id: string): Promise<DisputeView> =>
    opsCall<DisputeView>(`/platform/ops/disputes/${encodeURIComponent(id)}`),
  linkTenant: (id: string, tenantId: string, reason: string): Promise<DisputeView> =>
    opsCall<DisputeView>(
      `/platform/ops/disputes/${encodeURIComponent(id)}/link-tenant`,
      post({ tenantId, reason }),
    ),
  requestEvidence: (id: string, reason: string): Promise<DisputeView> =>
    opsCall<DisputeView>(
      `/platform/ops/disputes/${encodeURIComponent(id)}/request-evidence`,
      post({ reason }),
    ),
  underReview: (id: string, reason: string): Promise<DisputeView> =>
    opsCall<DisputeView>(
      `/platform/ops/disputes/${encodeURIComponent(id)}/under-review`,
      post({ reason }),
    ),
  resolve: (
    id: string,
    decision: 'RESOLVED_BUYER' | 'RESOLVED_MERCHANT',
    reason: string,
  ): Promise<DisputeView> =>
    opsCall<DisputeView>(
      `/platform/ops/disputes/${encodeURIComponent(id)}/resolve`,
      post({ decision, reason }),
    ),
  closeDispute: (id: string, reason: string): Promise<DisputeView> =>
    opsCall<DisputeView>(
      `/platform/ops/disputes/${encodeURIComponent(id)}/close`,
      post({ reason }),
    ),

  tickets: (): Promise<TicketView[]> => opsCall<TicketView[]>('/platform/ops/tickets'),
  ticket: (id: string): Promise<TicketView> =>
    opsCall<TicketView>(`/platform/ops/tickets/${encodeURIComponent(id)}`),
  assign: (id: string, assigneeId: string): Promise<TicketView> =>
    opsCall<TicketView>(
      `/platform/ops/tickets/${encodeURIComponent(id)}/assign`,
      post({ assigneeId }),
    ),
  start: (id: string): Promise<TicketView> =>
    opsCall<TicketView>(`/platform/ops/tickets/${encodeURIComponent(id)}/start`, post({})),
  reply: (id: string, body: string): Promise<TicketView> =>
    opsCall<TicketView>(`/platform/ops/tickets/${encodeURIComponent(id)}/reply`, post({ body })),
  resolveTicket: (id: string, reason: string): Promise<TicketView> =>
    opsCall<TicketView>(
      `/platform/ops/tickets/${encodeURIComponent(id)}/resolve`,
      post({ reason }),
    ),
  closeTicket: (id: string, reason: string): Promise<TicketView> =>
    opsCall<TicketView>(`/platform/ops/tickets/${encodeURIComponent(id)}/close`, post({ reason })),
  reopenTicket: (id: string, reason: string): Promise<TicketView> =>
    opsCall<TicketView>(`/platform/ops/tickets/${encodeURIComponent(id)}/reopen`, post({ reason })),

  users: (): Promise<PlatformUserView[]> => opsCall<PlatformUserView[]>('/platform/ops/users'),
  changeUserStatus: (
    id: string,
    status: 'ACTIVE' | 'SUSPENDED',
    reason: string,
  ): Promise<PlatformUserView> =>
    opsCall<PlatformUserView>(
      `/platform/ops/users/${encodeURIComponent(id)}/status`,
      post({ status, reason }),
    ),
  changeUserRole: (id: string, role: string, reason: string): Promise<PlatformUserView> =>
    opsCall<PlatformUserView>(
      `/platform/ops/users/${encodeURIComponent(id)}/role`,
      post({ role, reason }),
    ),
  roles: (): Promise<PlatformRoleView[]> => opsCall<PlatformRoleView[]>('/platform/ops/roles'),
  settings: (): Promise<SystemSettingView[]> =>
    opsCall<SystemSettingView[]>('/platform/ops/settings'),
  setSetting: (key: string, value: string, reason: string): Promise<SystemSettingView> =>
    opsCall<SystemSettingView>(`/platform/ops/settings/${encodeURIComponent(key)}`, {
      method: 'PUT',
      body: JSON.stringify({ value, reason }),
    }),
  audit: (): Promise<OpsAuditView[]> => opsCall<OpsAuditView[]>('/platform/ops/audit'),
};
