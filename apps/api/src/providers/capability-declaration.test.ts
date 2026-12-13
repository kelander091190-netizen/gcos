import { describe, expect, it } from 'vitest';
import {
  FAIL_CLOSED_DIMENSIONS,
  isFailClosed,
  materialiseDimensions,
  queryCapabilityDeclarations,
} from './capability-declaration';
import { MockSandboxAdapter } from './adapters/mock-sandbox.adapter';
import type { CapabilityDescriptor, ProviderCapability } from './provider.types';
import { CAPABILITY_DIMENSIONS, PROVIDER_CAPABILITIES } from './provider.types';

describe('Phase33 §5.2 capability declaration completeness', () => {
  it('declares all §5.2 dimensions and none is ENABLED', () => {
    expect([...CAPABILITY_DIMENSIONS]).toEqual([
      'SUPPORTED_COUNTRIES',
      'MERCHANT_ENTITY_TYPES',
      'PLATFORM_MODE',
      'CONNECTED_ACCOUNT',
      'PROFIT_SHARING',
      'REFUND',
      'PARTIAL_REFUND',
      'DISPUTE_NOTIFICATION',
      'RECONCILIATION_FILE',
      'AUTO_SETTLEMENT',
      'ENVIRONMENT',
      'ENABLEMENT_STATUS',
    ]);
    for (const value of Object.values(FAIL_CLOSED_DIMENSIONS)) {
      expect([
        'PENDING_PROVIDER_CONFIRMATION',
        'DISABLED',
        'UNSUPPORTED_BY_PROVIDER',
        'SANDBOX_ONLY',
        'NOT_LIVE',
      ]).toContain(value);
    }
  });

  it('pure query materialises a complete fail-closed view for every capability', () => {
    const base = Object.fromEntries(
      PROVIDER_CAPABILITIES.map((capability) => [
        capability,
        {
          status: 'PENDING_PROVIDER_CONFIRMATION',
          contractVersion: 'T',
          supportedCorridors: [],
          supportedCurrencies: [],
          supportedPaymentMethods: [],
        } satisfies CapabilityDescriptor,
      ]),
    ) as Partial<Record<ProviderCapability, CapabilityDescriptor>>;
    const declarations = queryCapabilityDeclarations({
      providerId: 'mock_sandbox',
      mode: 'MOCK',
      capabilities: base,
    });
    expect(Object.keys(declarations).sort()).toEqual([...PROVIDER_CAPABILITIES].sort());
    for (const capability of PROVIDER_CAPABILITIES) {
      const declaration = declarations[capability]!;
      expect(declaration.failClosed).toBe(true);
      expect(declaration.mode).toBe('MOCK');
      expect(declaration.dimensions).toEqual(FAIL_CLOSED_DIMENSIONS);
    }
    expect(isFailClosed(declarations)).toBe(true);
  });

  it('coerces a forged ENABLED status/dimension back to fail-closed', () => {
    const forged = {
      status: 'ENABLED',
      contractVersion: 'T',
      supportedCorridors: ['CN>HK'],
      supportedCurrencies: ['CNY'],
      supportedPaymentMethods: ['CARD'],
      dimensions: {
        ...FAIL_CLOSED_DIMENSIONS,
        profitSharing: 'ENABLED' as never,
        environment: 'LIVE' as never,
      },
    } satisfies CapabilityDescriptor;
    const declarations = queryCapabilityDeclarations({
      providerId: 'mock_sandbox',
      mode: 'MOCK',
      capabilities: { PAYMENT: forged },
    });
    expect(declarations.PAYMENT?.status).toBe('PENDING_PROVIDER_CONFIRMATION');
    expect(declarations.PAYMENT?.dimensions?.profitSharing).toBe('PENDING_PROVIDER_CONFIRMATION');
    expect(declarations.PAYMENT?.dimensions?.environment).toBe('NOT_LIVE');
    expect(isFailClosed(declarations)).toBe(true);
    expect(materialiseDimensions({}).enablementStatus).toBe('PENDING_PROVIDER_CONFIRMATION');
  });

  it('mock adapter getCapabilityDeclarations is complete and never ENABLED', () => {
    const declarations = new MockSandboxAdapter().getCapabilityDeclarations();
    expect(Object.keys(declarations).sort()).toEqual([...PROVIDER_CAPABILITIES].sort());
    expect(isFailClosed(declarations)).toBe(true);
  });
});
