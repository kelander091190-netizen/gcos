export interface BuyerClaimAnchor {
  readonly publicOrderNumber: string;
  readonly emailDigest: string;
  readonly status: 'ACTIVE' | 'INACTIVE';
  readonly tenantId: string;
  readonly internalOrderId: string;
}

export interface BuyerIdentityClaimRequest {
  readonly anonymousBuyerRef: string;
  readonly publicOrderNumber: string;
  readonly emailDigest: string;
  readonly emailVerified: boolean;
  readonly claimChallengeAccepted: boolean;
}

export type BuyerClaimCode =
  | 'ELIGIBLE'
  | 'ORDER_NOT_FOUND'
  | 'ANCHOR_INACTIVE'
  | 'EVIDENCE_MISMATCH'
  | 'CONTACT_NOT_VERIFIED'
  | 'EXPLICIT_CLAIM_REQUIRED'
  | 'CONFLICTING_MASTER_BUYER';

export interface BuyerClaimDecision {
  readonly code: BuyerClaimCode;
  readonly allowed: boolean;
  readonly mode: 'INTERNAL_SIMULATION';
}

export function evaluateBuyerIdentityClaim(
  request: BuyerIdentityClaimRequest,
  anchors: readonly BuyerClaimAnchor[],
  existingMasterBuyerId?: string,
  candidateMasterBuyerId?: string,
): BuyerClaimDecision {
  const anchor = anchors.find((item) => item.publicOrderNumber === request.publicOrderNumber);

  if (!anchor) {
    return { code: 'ORDER_NOT_FOUND', allowed: false, mode: 'INTERNAL_SIMULATION' };
  }

  if (anchor.status !== 'ACTIVE') {
    return { code: 'ANCHOR_INACTIVE', allowed: false, mode: 'INTERNAL_SIMULATION' };
  }

  if (anchor.emailDigest !== request.emailDigest) {
    return { code: 'EVIDENCE_MISMATCH', allowed: false, mode: 'INTERNAL_SIMULATION' };
  }

  if (!request.emailVerified) {
    return { code: 'CONTACT_NOT_VERIFIED', allowed: false, mode: 'INTERNAL_SIMULATION' };
  }

  if (!request.claimChallengeAccepted || request.anonymousBuyerRef.length === 0) {
    return { code: 'EXPLICIT_CLAIM_REQUIRED', allowed: false, mode: 'INTERNAL_SIMULATION' };
  }

  if (
    existingMasterBuyerId &&
    candidateMasterBuyerId &&
    existingMasterBuyerId !== candidateMasterBuyerId
  ) {
    return {
      code: 'CONFLICTING_MASTER_BUYER',
      allowed: false,
      mode: 'INTERNAL_SIMULATION',
    };
  }

  return { code: 'ELIGIBLE', allowed: true, mode: 'INTERNAL_SIMULATION' };
}

export function assertNoEmailOnlyMerge(
  emailDigestMatch: boolean,
  explicitVerifiedClaim: boolean,
): 'ALLOW' | 'REJECT_EMAIL_ONLY_MERGE' {
  if (emailDigestMatch && !explicitVerifiedClaim) {
    return 'REJECT_EMAIL_ONLY_MERGE';
  }
  return 'ALLOW';
}
