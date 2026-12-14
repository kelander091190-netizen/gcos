export interface TenantClosureCheck {
  readonly tenantId: string;
  readonly legalHold: boolean;
  readonly openOrders: number;
  readonly pendingRefunds: number;
  readonly unsettledFinancialRecords: number;
  readonly activeEntitlements: number;
  readonly requiredEvidenceComplete: boolean;
}

export type ClosureCode =
  'ELIGIBLE_FOR_REQUEST' | 'LEGAL_HOLD' | 'OPEN_BUSINESS' | 'EVIDENCE_INCOMPLETE';

export interface ClosureDecision {
  readonly code: ClosureCode;
  readonly eligible: boolean;
  readonly deletionPerformed: false;
  readonly reasons: readonly string[];
}

export function evaluateTenantClosure(input: TenantClosureCheck): ClosureDecision {
  const reasons: string[] = [];

  if (input.legalHold) reasons.push('LEGAL_HOLD');
  if (input.openOrders > 0) reasons.push('OPEN_ORDERS');
  if (input.pendingRefunds > 0) reasons.push('PENDING_REFUNDS');
  if (input.unsettledFinancialRecords > 0) reasons.push('UNSETTLED_FINANCIAL_RECORDS');
  if (input.activeEntitlements > 0) reasons.push('ACTIVE_ENTITLEMENTS');
  if (!input.requiredEvidenceComplete) reasons.push('EVIDENCE_INCOMPLETE');

  const code: ClosureCode = reasons.includes('LEGAL_HOLD')
    ? 'LEGAL_HOLD'
    : reasons.length > 0 && !reasons.includes('EVIDENCE_INCOMPLETE')
      ? 'OPEN_BUSINESS'
      : reasons.length > 0
        ? 'EVIDENCE_INCOMPLETE'
        : 'ELIGIBLE_FOR_REQUEST';

  return {
    code,
    eligible: reasons.length === 0,
    deletionPerformed: false,
    reasons,
  };
}

export interface ExportScope {
  readonly tenantId: string;
  readonly scopes: readonly (
    'ORDERS' | 'PRODUCTS' | 'CUSTOMERS' | 'FINANCIAL_OBSERVATION' | 'AUDIT'
  )[];
  readonly expiresAt: string | null;
  readonly redactInternalIds: true;
}

export function buildExportScope(
  tenantId: string,
  requested: readonly string[],
  expiresAt: string | null,
): ExportScope | null {
  if (!tenantId || (expiresAt !== null && !Number.isFinite(Date.parse(expiresAt)))) {
    return null;
  }

  const allowed = new Set(['ORDERS', 'PRODUCTS', 'CUSTOMERS', 'FINANCIAL_OBSERVATION', 'AUDIT']);
  const scopes = requested.filter((scope): scope is ExportScope['scopes'][number] =>
    allowed.has(scope),
  );

  if (scopes.length === 0 || scopes.length !== requested.length) {
    return null;
  }

  return {
    tenantId,
    scopes,
    expiresAt,
    redactInternalIds: true,
  };
}
