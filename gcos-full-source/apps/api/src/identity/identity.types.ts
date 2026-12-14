import { createHash } from 'node:crypto';

/**
 * Phase 3.1 A-D source models.
 *
 * These types describe an in-process, non-persistent source implementation.
 * They deliberately do NOT create or imply database tables, migrations, RLS
 * policies, Provider capabilities, or production identity-document storage.
 */

export const KYB_REVIEW_STATES = [
  'NOT_SUBMITTED',
  'PENDING',
  'APPROVED',
  'REJECTED',
  'NEEDS_INFO',
] as const;
export type KybReviewState = (typeof KYB_REVIEW_STATES)[number];

/**
 * Business-facing labels are derived from the five-value Migration 0026 enum
 * plus submission_count. The enum itself is intentionally unchanged.
 */
export const KYB_DISPLAY_STATES = [
  'NOT_SUBMITTED',
  'SUBMITTED',
  'NEEDS_INFO',
  'RESUBMITTED',
  'APPROVED',
  'REJECTED',
] as const;
export type KybDisplayState = (typeof KYB_DISPLAY_STATES)[number];

/**
 * Work package C: source-level internal review markers. These values are
 * deliberately explicit in every summary so no caller can mistake an
 * in-process platform simulation for a real third-party KYC/KYB verification.
 * storage_mode semantics are unchanged; provider verification is NOT performed.
 */
export const VERIFICATION_MODE = 'INTERNAL_SIMULATION' as const;
export const PROVIDER_VERIFICATION = 'NOT_PERFORMED' as const;
export const REVIEW_AUTHORITY_LABEL = 'PLATFORM_INTERNAL_SIMULATION' as const;

export interface InternalSimulationMarkers {
  verification_mode: typeof VERIFICATION_MODE;
  provider_verification: typeof PROVIDER_VERIFICATION;
  review_authority_label: typeof REVIEW_AUTHORITY_LABEL;
}

export const INTERNAL_SIMULATION_MARKERS: InternalSimulationMarkers = {
  verification_mode: VERIFICATION_MODE,
  provider_verification: PROVIDER_VERIFICATION,
  review_authority_label: REVIEW_AUTHORITY_LABEL,
};

export const KYC_STATES = [
  'NOT_REQUIRED',
  'NOT_SUBMITTED',
  'PENDING',
  'NEEDS_INFO',
  'VERIFIED',
  'REJECTED',
  'EXPIRED',
  'SUSPENDED',
  'WITHDRAWN',
] as const;
export type KycState = (typeof KYC_STATES)[number];

export type IdentityCaseType = 'KYB' | 'KYC';
export type IdentitySubjectType = 'ENTITY' | 'PERSON';

/** Merchant-side subject profiles. No payment or payout capability is implied. */
export const MERCHANT_SUBJECT_TYPES = ['ENTITY', 'SOLE_PROPRIETOR', 'INDIVIDUAL_CREATOR'] as const;
export type MerchantSubjectType = (typeof MERCHANT_SUBJECT_TYPES)[number];
export type PersonRelationshipRole =
  | 'UBO'
  | 'DIRECTOR'
  | 'LEGAL_REPRESENTATIVE'
  | 'AUTHORIZED_REPRESENTATIVE'
  | 'CONTROL_PERSON'
  | 'OTHER';
export type PersonRelationshipStatus = 'ACTIVE' | 'INACTIVE' | 'EXPIRED';

export type VerificationDecisionOutcome =
  'APPROVED' | 'REJECTED' | 'NEEDS_INFO' | 'VERIFIED' | 'WITHDRAWN';

export type ReviewAction =
  | 'MERCHANT_SUBMITTED'
  | 'MERCHANT_SUPPLEMENTED'
  | 'MERCHANT_APPEALED'
  | 'PLATFORM_NEEDS_INFO'
  | 'PLATFORM_APPROVED'
  | 'PLATFORM_REJECTED'
  | 'KYC_OPENED'
  | 'KYC_SUBMITTED'
  | 'KYC_SUPPLEMENTED'
  | 'KYC_APPEALED'
  | 'KYC_NEEDS_INFO'
  | 'KYC_VERIFIED'
  | 'KYC_REJECTED'
  | 'KYC_EXPIRED'
  | 'KYC_SUSPENDED'
  | 'KYC_WITHDRAWN';

export type IdentityAccessAction = 'VIEW' | 'DOWNLOAD' | 'EXPORT' | 'VERIFY' | 'DELETE_REQUEST';
export type IdentityAccessResult =
  'ALLOWED_METADATA' | 'DENIED_BY_POLICY' | 'NOT_SUPPORTED_IN_SOURCE_IMPL' | 'REQUESTED';

export type IdentityDocumentPurpose = 'KYB_VERIFICATION' | 'KYC_VERIFICATION' | 'RISK_REVIEW';

export type IdentityObjectStatus = 'METADATA_RECORDED' | 'STORED_ENCRYPTED' | 'DELETE_REQUESTED';

export interface MerchantEntity {
  id: string;
  tenantId: string;
  /** Defaults to ENTITY for legacy source-level records. */
  subjectType?: MerchantSubjectType;
  legalName: string;
  registrationNumber: string | null;
  countryCode: string;
  registeredAddress: string;
  contactEmail: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * KYC subject model. Raw identity-document numbers and raw birth dates are
 * intentionally absent from this source-level implementation.
 */
export interface NaturalPerson {
  id: string;
  tenantId: string;
  displayName: string;
  nationality: string | null;
  maskedBirthDate: string | null;
  externalSubjectRef: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PersonRelationship {
  id: string;
  tenantId: string;
  entityId: string;
  personId: string;
  role: PersonRelationshipRole;
  scope: string | null;
  validFrom: string | null;
  validTo: string | null;
  status: PersonRelationshipStatus;
  createdAt: string;
  updatedAt: string;
}

export interface VerificationCase {
  id: string;
  tenantId: string;
  type: IdentityCaseType;
  subjectType: IdentitySubjectType;
  subjectId: string;
  state: string;
  policyVersion: number;
  evidenceIds: string[];
  createdAt: string;
  updatedAt: string;
}

/** Evidence metadata only. No identity document bytes or raw URL is stored. */
export interface VerificationEvidence {
  id: string;
  tenantId: string;
  caseId: string;
  documentType: string;
  objectId: string;
  objectRef: string;
  sha256: string;
  sizeBytes: number;
  contentType: string;
  version: number;
  policyVersion: number;
  createdAt: string;
}

export interface VerificationDecision {
  id: string;
  tenantId: string;
  caseId: string;
  outcome: VerificationDecisionOutcome;
  reasonCode: string | null;
  actorRef: string;
  policyVersion: number;
  createdAt: string;
}

/** Append-only review history. Existing entries are never overwritten. */
export interface ReviewHistory {
  id: string;
  tenantId: string;
  caseId: string;
  action: ReviewAction;
  fromState: string | null;
  toState: string | null;
  actorRef: string;
  reasonCode: string | null;
  createdAt: string;
}

export interface IdentityObjectMetadata {
  objectId: string;
  tenantId: string;
  caseId: string;
  purpose: IdentityDocumentPurpose;
  objectRef: string;
  sha256: string;
  sizeBytes: number;
  contentType: string;
  version: number;
  policyVersion: number;
  status: IdentityObjectStatus;
  createdAt: string;
  updatedAt: string;
}

export interface IdentityAccessAudit {
  id: string;
  tenantId: string;
  actorRef: string;
  action: IdentityAccessAction;
  objectId: string | null;
  caseId: string | null;
  purpose: IdentityDocumentPurpose | null;
  result: IdentityAccessResult;
  policyVersion: number;
  createdAt: string;
}

export interface MerchantKybSubmissionRecord {
  tenantId: string;
  entityId: string;
  caseId: string;
  reviewState: KybReviewState;
  submissionCount: number;
  lastSubmittedAt: string;
  lastSubmissionNote: string | null;
  lastEvidenceSha256: string;
  createdAt: string;
  updatedAt: string;
}

export interface MerchantKybStatusView extends InternalSimulationMarkers {
  tenant_id: string;
  review_state: KybReviewState;
  display_state: KybDisplayState;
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
  action: ReviewAction;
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
  role: PersonRelationshipRole;
  scope: string | null;
  valid_from: string | null;
  valid_to: string | null;
  status: PersonRelationshipStatus;
}

export interface IdentityCaseView extends InternalSimulationMarkers {
  id: string;
  type: IdentityCaseType;
  subject_type: IdentitySubjectType;
  subject_id: string;
  state: string;
  evidence_count: number;
  policy_version: number;
  created_at: string;
  updated_at: string;
}

/** Platform cross-tenant summary. Always marked as an internal simulation. */
export interface PlatformIdentityCaseSummary extends InternalSimulationMarkers {
  id: string;
  tenant_id: string;
  type: IdentityCaseType;
  subject_type: IdentitySubjectType;
  subject_id: string;
  state: string;
  evidence_count: number;
  policy_version: number;
  created_at: string;
  updated_at: string;
  note: string;
}

export interface IdentityAccessAuditView {
  id: string;
  actor_ref: string;
  action: IdentityAccessAction;
  object_id: string | null;
  case_id: string | null;
  purpose: IdentityDocumentPurpose | null;
  result: IdentityAccessResult;
  policy_version: number;
  created_at: string;
}

/** Merchant subject profile view: identity data only, never a payout capability. */
export interface MerchantSubjectProfileView extends InternalSimulationMarkers {
  id: string;
  tenant_id: string;
  subject_type: MerchantSubjectType;
  legal_name: string;
  country_code: string;
}

/**
 * Explicit separation between a manual identity review outcome and any
 * payment / settlement / payout decision. The latter is never derived here.
 */
export interface IdentityPayoutEligibilityView extends InternalSimulationMarkers {
  tenant_id: string;
  identity_review_state: KybReviewState;
  payout_eligibility: 'NOT_DERIVED_FROM_IDENTITY_REVIEW';
  payment_capability: 'UNCHANGED_BY_IDENTITY_REVIEW';
  decision_authority: 'PLATFORM_INTERNAL_REVIEW_ONLY';
  note: string;
}

/** Encrypted object lifecycle view. Never contains bytes or a download URL. */
export interface IdentityObjectLifecycleView {
  object_id: string;
  case_id: string;
  purpose: IdentityDocumentPurpose;
  object_ref: string;
  sha256: string;
  size_bytes: number;
  content_type: string;
  version: number;
  status: IdentityObjectStatus;
  updated_at: string;
}

export function displayKybState(input: {
  reviewState: KybReviewState;
  submissionCount: number;
  hasSubmission: boolean;
}): KybDisplayState {
  if (!input.hasSubmission || input.submissionCount === 0) return 'NOT_SUBMITTED';
  if (input.reviewState === 'APPROVED') return 'APPROVED';
  if (input.reviewState === 'REJECTED') return 'REJECTED';
  if (input.reviewState === 'NEEDS_INFO') return 'NEEDS_INFO';
  return input.submissionCount > 1 ? 'RESUBMITTED' : 'SUBMITTED';
}

/** Platform decisions remain exactly the five-value 0026 whitelist. */
export function isAllowedPlatformKybTransition(from: KybReviewState, to: KybReviewState): boolean {
  if (from === 'NOT_SUBMITTED') return to === 'PENDING';
  if (from === 'PENDING') return to === 'APPROVED' || to === 'REJECTED' || to === 'NEEDS_INFO';
  if (from === 'NEEDS_INFO') return to === 'PENDING';
  return false;
}

export function isAllowedKycTransition(from: KycState, to: KycState): boolean {
  if (from === 'NOT_REQUIRED') return to === 'NOT_SUBMITTED';
  if (from === 'NOT_SUBMITTED' || from === 'NEEDS_INFO') return to === 'PENDING';
  if (from === 'PENDING') return to === 'VERIFIED' || to === 'REJECTED' || to === 'NEEDS_INFO';
  if (from === 'VERIFIED') return to === 'EXPIRED' || to === 'SUSPENDED' || to === 'WITHDRAWN';
  if (from === 'SUSPENDED' || from === 'EXPIRED' || from === 'WITHDRAWN' || from === 'REJECTED') {
    return false;
  }
  return false;
}

function stableSerialize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(',')}]`;
  const record = value as Record<string, unknown>;
  const body = Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableSerialize(record[key])}`)
    .join(',');
  return `{${body}}`;
}

/** Deterministic metadata digest for mock submissions; never a Provider proof. */
export function sha256Json(value: unknown): string {
  return createHash('sha256').update(stableSerialize(value), 'utf8').digest('hex');
}

export function isSha256(value: string): boolean {
  return /^[a-f0-9]{64}$/i.test(value);
}
