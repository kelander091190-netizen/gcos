/**
 * Identity / KYB Web API client (INTERNAL_SIMULATION).
 *
 * Transport only: tenant and actor come from the httpOnly session cookie or
 * the dedicated platform cookie. No document bytes, document numbers or
 * real provider calls are possible from this client.
 */
import { opsCall, OpsApiError } from './ops-api';

export interface InternalSimulationMarkers {
  verification_mode: 'INTERNAL_SIMULATION';
  provider_verification: 'NOT_PERFORMED';
  review_authority_label: 'PLATFORM_INTERNAL_SIMULATION';
}

export interface MerchantKybStatus extends InternalSimulationMarkers {
  tenant_id: string;
  review_state: 'NOT_SUBMITTED' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'NEEDS_INFO';
  display_state:
    'NOT_SUBMITTED' | 'SUBMITTED' | 'NEEDS_INFO' | 'RESUBMITTED' | 'APPROVED' | 'REJECTED';
  submission_count: number;
  last_submitted_at: string | null;
  last_submission_note: string | null;
  last_rejection_reason: string | null;
  review_case_id: string | null;
  storage_mode: 'NON_PERSISTENT_MOCK';
  platform_decision_authority: 'PLATFORM_ONLY';
  note: string;
}

export interface MerchantKybHistoryEntry {
  id: string;
  action: string;
  from_state: string | null;
  to_state: string | null;
  reason_code: string | null;
  actor_ref: string;
  created_at: string;
}

export interface IdentityRelationshipView {
  id: string;
  entity_id: string;
  person_id: string;
  role:
    | 'UBO'
    | 'DIRECTOR'
    | 'LEGAL_REPRESENTATIVE'
    | 'AUTHORIZED_REPRESENTATIVE'
    | 'CONTROL_PERSON'
    | 'OTHER';
  scope: string | null;
  valid_from: string | null;
  valid_to: string | null;
  status: 'ACTIVE' | 'INACTIVE' | 'EXPIRED';
}

export interface IdentityCaseView extends InternalSimulationMarkers {
  id: string;
  type: 'KYB' | 'KYC';
  subject_type: 'ENTITY' | 'PERSON';
  subject_id: string;
  state: string;
  evidence_count: number;
  policy_version: number;
  created_at: string;
  updated_at: string;
}

export interface PlatformIdentityCaseSummary extends IdentityCaseView {
  tenant_id: string;
  note: string;
}

export interface MerchantEntityBindingView extends InternalSimulationMarkers {
  binding_id: string;
  tenant_id: string;
  entity_id: string;
  status: 'ACTIVE' | 'INACTIVE';
  storage_mode: 'NON_PERSISTENT_MOCK';
  note: string;
}

export interface IdentityAccessAuditView {
  id: string;
  actor_ref: string;
  action: 'VIEW' | 'DOWNLOAD' | 'EXPORT' | 'VERIFY' | 'DELETE_REQUEST';
  object_id: string | null;
  case_id: string | null;
  purpose: 'KYB_VERIFICATION' | 'KYC_VERIFICATION' | 'RISK_REVIEW' | null;
  result: string;
  policy_version: number;
  created_at: string;
}

export interface MerchantKybInput {
  legalName: string;
  registrationNumber?: string | null;
  countryCode: string;
  registeredAddress: string;
  contactEmail?: string | null;
  note?: string | null;
  supplement?: boolean;
}

export interface NaturalPersonInput {
  displayName: string;
  nationality?: string | null;
  maskedBirthDate?: string | null;
  externalSubjectRef?: string | null;
}

export interface RelationshipInput {
  entityId: string;
  personId: string;
  role: IdentityRelationshipView['role'];
  scope?: string | null;
  validFrom?: string | null;
  validTo?: string | null;
}

const post = (body: unknown): RequestInit => ({
  method: 'POST',
  body: JSON.stringify(body ?? {}),
});

export const identityApi = {
  merchant: {
    kybStatus: (): Promise<MerchantKybStatus> => opsCall<MerchantKybStatus>('/merchant/kyb/status'),
    submitKyb: (input: MerchantKybInput): Promise<MerchantKybStatus> =>
      opsCall<MerchantKybStatus>('/merchant/kyb/submissions', post(input)),
    supplementKyb: (input: MerchantKybInput & { note: string }): Promise<MerchantKybStatus> =>
      opsCall<MerchantKybStatus>('/merchant/kyb/supplement', post(input)),
    resubmitKyb: (input: MerchantKybInput & { note: string }): Promise<MerchantKybStatus> =>
      opsCall<MerchantKybStatus>('/merchant/kyb/resubmit', post(input)),
    kybHistory: (): Promise<MerchantKybHistoryEntry[]> =>
      opsCall<MerchantKybHistoryEntry[]>('/merchant/kyb/history'),
    binding: (): Promise<MerchantEntityBindingView | null> =>
      opsCall<MerchantEntityBindingView | null>('/merchant/identity/binding'),
    createPerson: (input: NaturalPersonInput): Promise<{ id: string; display_name: string }> =>
      opsCall<{ id: string; display_name: string }>('/merchant/identity/persons', post(input)),
    createRelationship: (input: RelationshipInput): Promise<IdentityRelationshipView> =>
      opsCall<IdentityRelationshipView>('/merchant/identity/relationships', post(input)),
    relationships: (): Promise<IdentityRelationshipView[]> =>
      opsCall<IdentityRelationshipView[]>('/merchant/identity/relationships'),
    openKycCase: (personId: string, reasonCode?: string | null): Promise<IdentityCaseView> =>
      opsCall<IdentityCaseView>('/merchant/identity/cases', post({ personId, reasonCode })),
    cases: (): Promise<IdentityCaseView[]> =>
      opsCall<IdentityCaseView[]>('/merchant/identity/cases'),
    caseHistory: (caseId: string): Promise<MerchantKybHistoryEntry[]> =>
      opsCall<MerchantKybHistoryEntry[]>(
        `/merchant/identity/cases/${encodeURIComponent(caseId)}/history`,
      ),
    accessAudit: (): Promise<IdentityAccessAuditView[]> =>
      opsCall<IdentityAccessAuditView[]>('/merchant/identity/access-audit'),
  },
  platform: {
    cases: (type?: 'KYB' | 'KYC'): Promise<PlatformIdentityCaseSummary[]> =>
      opsCall<PlatformIdentityCaseSummary[]>(
        `/platform/identity/cases${type ? `?type=${type}` : ''}`,
      ),
    caseHistory: (caseId: string): Promise<MerchantKybHistoryEntry[]> =>
      opsCall<MerchantKybHistoryEntry[]>(
        `/platform/identity/cases/${encodeURIComponent(caseId)}/history`,
      ),
    decide: (
      caseId: string,
      input: {
        outcome: 'APPROVED' | 'REJECTED' | 'NEEDS_INFO' | 'VERIFIED' | 'WITHDRAWN';
        reasonCode?: string | null;
        confirmPassword: string;
      },
    ): Promise<PlatformIdentityCaseSummary> =>
      opsCall<PlatformIdentityCaseSummary>(
        `/platform/identity/cases/${encodeURIComponent(caseId)}/decision`,
        post(input),
      ),
  },
};

export type IdentityResult<T> =
  { ok: true; data: T; error?: undefined } | { ok: false; data?: undefined; error: OpsApiError };

async function asResult<T>(call: () => Promise<T>): Promise<IdentityResult<T>> {
  try {
    return { ok: true, data: await call() };
  } catch (error) {
    return { ok: false, error: error as OpsApiError };
  }
}

/** Result-returning aliases for page-level loading/empty/error/retry handling. */
export const identityResult = {
  merchant: {
    kybStatus: () => asResult(() => identityApi.merchant.kybStatus()),
    kybHistory: () => asResult(() => identityApi.merchant.kybHistory()),
    binding: () => asResult(() => identityApi.merchant.binding()),
    relationships: () => asResult(() => identityApi.merchant.relationships()),
    cases: () => asResult(() => identityApi.merchant.cases()),
    caseHistory: (caseId: string) => asResult(() => identityApi.merchant.caseHistory(caseId)),
    accessAudit: () => asResult(() => identityApi.merchant.accessAudit()),
  },
  platform: {
    cases: (type?: 'KYB' | 'KYC') => asResult(() => identityApi.platform.cases(type)),
    caseHistory: (caseId: string) => asResult(() => identityApi.platform.caseHistory(caseId)),
  },
};

export const INTERNAL_SIMULATION_NOTICE =
  '内部模拟审核，非真实第三方核验；数据仅保存在进程内存，重启后不保留。';
