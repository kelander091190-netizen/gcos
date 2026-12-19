/**
 * PAY-003/PAY-013 merchant payment eligibility — provider capability level.
 *
 * This is a LOCAL mock/sandbox capability model. It never reads a real
 * Provider, a contract, a live credential or a real fund. Real provider
 * capabilities stay PENDING_PROVIDER_CONFIRMATION (PAY-013 is BLOCKED_AUTH);
 * the ONLY capability that can be eligible is the local MOCK_ONLY provider in
 * explicit SANDBOX mode, and only when the deployment environment already
 * allows mock payment. All decisions are fail-closed.
 */

export const MOCK_PROVIDER_ID = 'MOCK_ONLY' as const;
export const SANDBOX_ENVIRONMENT = 'SANDBOX' as const;

export type CapabilityStatus =
  | 'ENABLED'
  | 'PENDING_PROVIDER_CONFIRMATION'
  | 'DISABLED'
  | 'UNSUPPORTED_BY_PROVIDER';

export type PaymentCapability =
  | 'PAYMENT'
  | 'REFUND'
  | 'PAYOUT'
  | 'RECONCILIATION'
  | 'WEBHOOK';

export type EligibilityCode =
  | 'ELIGIBLE'
  | 'PROVIDER_CAPABILITY_PENDING'
  | 'PROVIDER_CAPABILITY_DISABLED'
  | 'PROVIDER_UNSUPPORTED'
  | 'ENVIRONMENT_DISABLED'
  | 'CAPABILITY_AUTHORIZATION_REQUIRED';

export interface CapabilityDeclaration {
  readonly providerId: string;
  readonly environment: 'SANDBOX' | 'LIVE';
  readonly capability: PaymentCapability;
  readonly status: CapabilityStatus;
  readonly mode: 'MOCK_SANDBOX';
}

export interface EligibilityDecision {
  readonly eligible: boolean;
  readonly code: EligibilityCode;
  readonly providerId: string;
  readonly capability: PaymentCapability;
  readonly factMode: 'MOCK_ONLY';
  readonly reason: string;
}

/**
 * Static mock/sandbox model. Keyed by provider + capability. Only the local
 * MOCK_ONLY PAYMENT capability is ENABLED; everything else is denied. There is
 * no function in this module that can upgrade a real provider status.
 */
const MODEL: Readonly<Record<string, CapabilityDeclaration>> = {
  [`${MOCK_PROVIDER_ID}:PAYMENT`]: {
    providerId: MOCK_PROVIDER_ID,
    environment: SANDBOX_ENVIRONMENT,
    capability: 'PAYMENT',
    status: 'ENABLED',
    mode: 'MOCK_SANDBOX',
  },
  [`${MOCK_PROVIDER_ID}:REFUND`]: {
    providerId: MOCK_PROVIDER_ID,
    environment: SANDBOX_ENVIRONMENT,
    capability: 'REFUND',
    status: 'DISABLED',
    mode: 'MOCK_SANDBOX',
  },
  [`${MOCK_PROVIDER_ID}:PAYOUT`]: {
    providerId: MOCK_PROVIDER_ID,
    environment: SANDBOX_ENVIRONMENT,
    capability: 'PAYOUT',
    status: 'UNSUPPORTED_BY_PROVIDER',
    mode: 'MOCK_SANDBOX',
  },
  [`${MOCK_PROVIDER_ID}:RECONCILIATION`]: {
    providerId: MOCK_PROVIDER_ID,
    environment: SANDBOX_ENVIRONMENT,
    capability: 'RECONCILIATION',
    status: 'PENDING_PROVIDER_CONFIRMATION',
    mode: 'MOCK_SANDBOX',
  },
  [`${MOCK_PROVIDER_ID}:WEBHOOK`]: {
    providerId: MOCK_PROVIDER_ID,
    environment: SANDBOX_ENVIRONMENT,
    capability: 'WEBHOOK',
    status: 'PENDING_PROVIDER_CONFIRMATION',
    mode: 'MOCK_SANDBOX',
  },
};

const KNOWN_CAPABILITIES: ReadonlySet<string> = new Set<PaymentCapability>([
  'PAYMENT',
  'REFUND',
  'PAYOUT',
  'RECONCILIATION',
  'WEBHOOK',
]);

export function isPaymentCapability(value: unknown): value is PaymentCapability {
  return typeof value === 'string' && KNOWN_CAPABILITIES.has(value);
}

export function getCapabilityDeclaration(
  providerId: string,
  capability: PaymentCapability,
): CapabilityDeclaration | null {
  return MODEL[`${providerId}:${capability}`] ?? null;
}

/**
 * Capability decision ONLY. It does not check the deployment environment —
 * that is a separate, independently fail-closed gate in the service.
 */
export function evaluateCapabilityEligibility(input: {
  readonly providerId: string;
  readonly capability: PaymentCapability;
}): EligibilityDecision {
  const base = {
    providerId: input.providerId,
    capability: input.capability,
    factMode: 'MOCK_ONLY' as const,
  };
  if (!isPaymentCapability(input.capability)) {
    return {
      ...base,
      capability: input.capability,
      eligible: false,
      code: 'PROVIDER_UNSUPPORTED',
      reason: 'Unknown capability is denied by default.',
    };
  }
  const declaration = getCapabilityDeclaration(input.providerId, input.capability);
  if (!declaration) {
    return {
      ...base,
      eligible: false,
      code: 'CAPABILITY_AUTHORIZATION_REQUIRED',
      reason:
        'Provider capability is not declared in the local mock/sandbox model; real Provider authorization is PAY-013 BLOCKED_AUTH.',
    };
  }
  if (declaration.environment === 'LIVE') {
    return {
      ...base,
      eligible: false,
      code: 'ENVIRONMENT_DISABLED',
      reason: 'Live provider environment is never eligible in this build.',
    };
  }
  switch (declaration.status) {
    case 'ENABLED':
      return {
        ...base,
        eligible: true,
        code: 'ELIGIBLE',
        reason: 'Local MOCK_ONLY sandbox capability is eligible.',
      };
    case 'PENDING_PROVIDER_CONFIRMATION':
      return {
        ...base,
        eligible: false,
        code: 'PROVIDER_CAPABILITY_PENDING',
        reason: 'Provider confirmation is pending; capability stays fail-closed.',
      };
    case 'DISABLED':
      return {
        ...base,
        eligible: false,
        code: 'PROVIDER_CAPABILITY_DISABLED',
        reason: 'Capability is disabled in the mock/sandbox model.',
      };
    default:
      return {
        ...base,
        eligible: false,
        code: 'PROVIDER_UNSUPPORTED',
        reason: 'Capability is unsupported by the provider model.',
      };
  }
}
