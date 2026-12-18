import { ForbiddenException, Injectable } from '@nestjs/common';
import { apiError } from '../common/api-error';
import { AccountSecurityService } from './account-security.service';

export type MfaScope = 'MERCHANT' | 'PLATFORM';

/**
 * Phase 17 P1 / RISK-03: forced-MFA role sets must match the REAL DB enums:
 *  - membership_role (0001:51): MERCHANT_OWNER | MERCHANT_STAFF | MERCHANT_FINANCE
 *  - platform_role_name (0007:30): PLATFORM_OWNER | PLATFORM_ADMIN | PLATFORM_SUPPORT | PLATFORM_VIEWER
 * The previous sets referenced non-existent MERCHANT_ADMIN / PLATFORM_FINANCE /
 * PLATFORM_POLICY_APPROVER, leaving商业 enforce 后 role 空档. We now force the
 * highest-privilege roles that actually exist. SUPPORT/VIEWER/STAFF stay out of
 * scope by design (D-4 least privilege), documented explicitly.
 */
const MERCHANT_FORCED_ROLES = new Set(['MERCHANT_OWNER']);
const PLATFORM_FORCED_ROLES = new Set(['PLATFORM_OWNER', 'PLATFORM_ADMIN']);

export const HIGH_RISK_OPERATIONS = [
  'fee_policy_publish',
  'corridor_open',
  'provider_live_switch',
  'large_refund',
  'privilege_elevation',
  'bulk_export',
  'permanent_delete',
  'identity_document_access',
  'key_rotation',
  'account_closure',
  'legal_hold_release',
  // Phase31 WS-B Fix #7: platform incident state mutation is high-risk.
  'incident_mutation',
  // Phase31 WS-B ADM-006: feature flag change / kill switch is high-risk.
  'feature_flag_change',
  // Commercial closure: money-movement / payment-account writes require step-up.
  'settlement_request',
  'provider_account_upsert',
  // Platform KYB review decisions are gated by platform:merchant:suspend,
  // not by privilege_elevation / platform:role:manage.
  'merchant_review_decision',
] as const;

export type HighRiskOperation = (typeof HIGH_RISK_OPERATIONS)[number];

/** Phase 6 D-4 role policy. SUPPORT/VIEWER are deliberately not expanded. */
@Injectable()
export class MfaPolicyService {
  constructor(private readonly security: AccountSecurityService) {}

  requiresMfa(scope: MfaScope, role: string): boolean {
    return scope === 'PLATFORM' ? PLATFORM_FORCED_ROLES.has(role) : MERCHANT_FORCED_ROLES.has(role);
  }

  async hasEnabledMfa(userId: string): Promise<boolean> {
    return this.security.hasEnabledMfa(userId);
  }

  async assertEnrollment(
    scope: MfaScope,
    role: string,
    userId: string,
    requestId?: string,
  ): Promise<void> {
    if (!this.requiresMfa(scope, role)) return;
    if (await this.security.hasEnabledMfa(userId)) return;
    throw new ForbiddenException(
      apiError(
        'MFA_ENROLLMENT_REQUIRED',
        'MFA enrollment is required for this role',
        requestId ?? 'mfa',
      ),
    );
  }

  async assertStepUp(
    userId: string,
    code: string | undefined,
    operation: HighRiskOperation,
    requestId?: string,
  ): Promise<void> {
    if (!code) {
      throw new ForbiddenException(
        apiError(
          'MFA_STEP_UP_REQUIRED',
          `MFA step-up required for ${operation}`,
          requestId ?? 'mfa',
        ),
      );
    }
    const ok = await this.security.verifyMfaFactor(userId, code, requestId ?? 'mfa');
    if (!ok) {
      throw new ForbiddenException(
        apiError('MFA_STEP_UP_FAILED', 'MFA step-up verification failed', requestId ?? 'mfa'),
      );
    }
  }
}
