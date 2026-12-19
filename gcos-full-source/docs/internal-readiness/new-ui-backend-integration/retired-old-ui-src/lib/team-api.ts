/**
 * Merchant team Web API client (Phase 21B+22 Workstream B).
 *
 * Transport only. Tenant/actor come from the httpOnly session cookie; no tenant
 * id is computed here. Invitation tokens are secrets: this client never logs
 * or stores them and displays them only when the server explicitly returns a
 * LOCAL_DELIVERED simulation-mode token.
 */

const API_BASE = '/api/v1';

export interface TeamMember {
  user_id: string;
  email: string;
  role: 'MERCHANT_OWNER' | 'MERCHANT_STAFF' | 'MERCHANT_FINANCE';
  created_at: string;
  permissions: readonly string[];
}

export interface TeamInvitation {
  invitation_id: string;
  email: string;
  role: 'MERCHANT_STAFF' | 'MERCHANT_FINANCE';
  status: 'PENDING' | 'ACCEPTED' | 'CANCELLED' | 'EXPIRED' | 'REVOKED';
  delivery: 'LOCAL_DELIVERED' | 'SUPPRESSED';
  token: string | null;
  note: string;
  expires_at: string;
  created_at: string;
  responded_at: string | null;
}

export interface TeamPermissions {
  tenant_id: string;
  viewer_role: string;
  roles: Readonly<Record<string, readonly string[]>>;
  can_manage_members: boolean;
}

interface Envelope<T> {
  ok: boolean;
  data: T;
  error?: { code?: string; message?: string };
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      credentials: 'include',
      headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
      cache: 'no-store',
    });
  } catch {
    throw new Error('网络连接失败，请重试');
  }
  const body = (await res.json().catch(() => ({}))) as Envelope<T>;
  if (!res.ok || body.ok !== true) {
    throw new Error(body.error?.message ?? '请求失败，请重试');
  }
  return body.data;
}

export function listTeamMembers(): Promise<TeamMember[]> {
  return call('/merchant/team/members');
}

export function listTeamInvitations(): Promise<TeamInvitation[]> {
  return call('/merchant/team/invitations');
}

export function getTeamPermissions(): Promise<TeamPermissions> {
  return call('/merchant/team/permissions');
}

export function inviteTeamMember(email: string, role: 'MERCHANT_STAFF' | 'MERCHANT_FINANCE') {
  return call<TeamInvitation>('/merchant/team/invitations', {
    method: 'POST',
    body: JSON.stringify({ email, role }),
  });
}

export function acceptTeamInvitation(token: string) {
  return call<{ tenant_id: string; role: string }>('/merchant/team/invitations/accept', {
    method: 'POST',
    body: JSON.stringify({ token }),
  });
}

export function resendTeamInvitation(id: string) {
  return call<TeamInvitation>(`/merchant/team/invitations/${encodeURIComponent(id)}/resend`, {
    method: 'POST',
  });
}

export function cancelTeamInvitation(id: string) {
  return call<TeamInvitation>(`/merchant/team/invitations/${encodeURIComponent(id)}/cancel`, {
    method: 'PATCH',
  });
}

export function updateTeamMemberRole(userId: string, role: 'MERCHANT_STAFF' | 'MERCHANT_FINANCE') {
  return call<TeamMember>(`/merchant/team/members/${encodeURIComponent(userId)}/role`, {
    method: 'PATCH',
    body: JSON.stringify({ role }),
  });
}

export function removeTeamMember(userId: string) {
  return call<{ removed: boolean }>(`/merchant/team/members/${encodeURIComponent(userId)}/remove`, {
    method: 'PATCH',
  });
}
