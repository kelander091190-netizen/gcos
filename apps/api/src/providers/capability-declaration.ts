import type {
  CapabilityDeclarationView,
  CapabilityDimensionSet,
  CapabilityStatus,
  ProviderCapability,
  ProviderId,
  ProviderMode,
  CapabilityDescriptor,
} from './provider.types';
import { PROVIDER_CAPABILITIES } from './provider.types';

/**
 * Phase33 §5.2 fail-closed dimension defaults. NO dimension is ever ENABLED by
 * declaration. Upgrading a value requires written Provider confirmation plus a
 * separate authorization; this file deliberately contains no such path.
 */
export const FAIL_CLOSED_DIMENSIONS: CapabilityDimensionSet = {
  supportedCountries: 'PENDING_PROVIDER_CONFIRMATION',
  merchantEntityTypes: 'PENDING_PROVIDER_CONFIRMATION',
  platformMode: 'PENDING_PROVIDER_CONFIRMATION',
  connectedAccount: 'PENDING_PROVIDER_CONFIRMATION',
  profitSharing: 'PENDING_PROVIDER_CONFIRMATION',
  refund: 'PENDING_PROVIDER_CONFIRMATION',
  partialRefund: 'PENDING_PROVIDER_CONFIRMATION',
  disputeNotification: 'PENDING_PROVIDER_CONFIRMATION',
  reconciliationFile: 'PENDING_PROVIDER_CONFIRMATION',
  autoSettlement: 'PENDING_PROVIDER_CONFIRMATION',
  environment: 'SANDBOX_ONLY',
  enablementStatus: 'PENDING_PROVIDER_CONFIRMATION',
};

const NON_FAIL_CLOSED_STATUSES: ReadonlySet<CapabilityStatus> = new Set<CapabilityStatus>([
  'ENABLED',
]);

/**
 * Merge a raw descriptor with the fail-closed defaults. A descriptor may omit
 * dimensions (Phase11 descriptors do); it may never weaken one to ENABLED. Any
 * dimension that claims a non-fail-closed value is coerced back to pending.
 */
export function materialiseDimensions(
  descriptor?: Pick<CapabilityDescriptor, 'dimensions'>,
): CapabilityDimensionSet {
  const source = descriptor?.dimensions;
  if (!source) return FAIL_CLOSED_DIMENSIONS;
  return {
    supportedCountries: safeDimension(source.supportedCountries),
    merchantEntityTypes: safeDimension(source.merchantEntityTypes),
    platformMode: safeDimension(source.platformMode),
    connectedAccount: safeDimension(source.connectedAccount),
    profitSharing: safeDimension(source.profitSharing),
    refund: safeDimension(source.refund),
    partialRefund: safeDimension(source.partialRefund),
    disputeNotification: safeDimension(source.disputeNotification),
    reconciliationFile: safeDimension(source.reconciliationFile),
    autoSettlement: safeDimension(source.autoSettlement),
    environment: source.environment === 'SANDBOX_ONLY' ? 'SANDBOX_ONLY' : 'NOT_LIVE',
    enablementStatus:
      source.enablementStatus === 'PENDING_PROVIDER_CONFIRMATION' ||
      source.enablementStatus === 'DISABLED' ||
      source.enablementStatus === 'UNSUPPORTED_BY_PROVIDER'
        ? source.enablementStatus
        : 'PENDING_PROVIDER_CONFIRMATION',
  };
}

function safeDimension(
  value: 'PENDING_PROVIDER_CONFIRMATION' | 'DISABLED' | 'UNSUPPORTED_BY_PROVIDER' | undefined,
): 'PENDING_PROVIDER_CONFIRMATION' | 'DISABLED' | 'UNSUPPORTED_BY_PROVIDER' {
  return value === 'DISABLED' || value === 'UNSUPPORTED_BY_PROVIDER'
    ? value
    : 'PENDING_PROVIDER_CONFIRMATION';
}

/**
 * Pure capability query. Returns one complete, fail-closed declaration per
 * capability so callers never see a partially-populated or ENABLED claim.
 */
export function queryCapabilityDeclarations(input: {
  readonly providerId: ProviderId;
  readonly mode: ProviderMode;
  readonly capabilities: Readonly<Partial<Record<ProviderCapability, CapabilityDescriptor>>>;
}): Readonly<Partial<Record<ProviderCapability, CapabilityDeclarationView>>> {
  const result: Partial<Record<ProviderCapability, CapabilityDeclarationView>> = {};
  for (const capability of PROVIDER_CAPABILITIES) {
    const descriptor = input.capabilities[capability];
    if (!descriptor) continue;
    const status: CapabilityStatus = NON_FAIL_CLOSED_STATUSES.has(descriptor.status)
      ? 'PENDING_PROVIDER_CONFIRMATION'
      : descriptor.status;
    result[capability] = {
      ...descriptor,
      capability,
      status,
      dimensions: materialiseDimensions(descriptor),
      failClosed: true,
      mode: input.mode,
    };
  }
  return result;
}

/** True only when a declaration set contains no ENABLED status or dimension. */
export function isFailClosed(
  declarations: Readonly<Partial<Record<ProviderCapability, CapabilityDeclarationView>>>,
): boolean {
  return Object.values(declarations).every(
    (d) => d !== undefined && d.failClosed && d.status !== 'ENABLED',
  );
}
