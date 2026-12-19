import { describe, expect, it } from 'vitest';
import { CapabilityRegistryService } from './capability-registry.service';

describe('ADM-003 country policy / capability registry', () => {
  it('exposes honest boundaries for every country: no compliance verdict, no FX rate', () => {
    const registry = new CapabilityRegistryService();
    const countries = registry.listCountries();
    expect(countries.length).toBeGreaterThan(0);
    for (const policy of countries) {
      expect(policy).toMatchObject({
        decisionStatus: 'PENDING_BUSINESS_DECISION',
        complianceConclusion: 'NOT_ASSESSED',
        fxRate: null,
      });
      expect(policy.capabilities.length).toBeGreaterThan(0);
      expect(policy.capabilities.every((c) => c.decision === 'INTERNAL_DISABLED')).toBe(true);
    }
  });

  it('records internal capability decisions per country without enabling real channels', () => {
    const registry = new CapabilityRegistryService();
    const updated = registry.setCapability({
      country: 'sg',
      capability: 'fx_quote',
      decision: 'INTERNAL_ENABLED',
    });
    expect(updated).toMatchObject({ code: 'FX_QUOTE', decision: 'INTERNAL_ENABLED' });
    expect(registry.country('SG')?.capabilities.find((c) => c.code === 'FX_QUOTE')?.decision).toBe(
      'INTERNAL_ENABLED',
    );
    // Other countries and other capabilities are unaffected.
    expect(registry.country('CN')?.capabilities.find((c) => c.code === 'FX_QUOTE')?.decision).toBe(
      'INTERNAL_DISABLED',
    );
    expect(registry.country('SG')?.fxRate).toBeNull();
    expect(registry.country('SG')?.complianceConclusion).toBe('NOT_ASSESSED');

    registry.setCapability({
      country: 'SG',
      capability: 'FX_QUOTE',
      decision: 'INTERNAL_DISABLED',
    });
    expect(registry.country('SG')?.capabilities.find((c) => c.code === 'FX_QUOTE')?.decision).toBe(
      'INTERNAL_DISABLED',
    );
  });

  it('fails closed on unknown country, unknown capability, invalid decision and malformed input', () => {
    const registry = new CapabilityRegistryService();
    const rejects = (input: {
      country: string;
      capability: string;
      decision: 'PENDING_BUSINESS_DECISION' | 'INTERNAL_ENABLED' | 'INTERNAL_DISABLED';
    }) => {
      try {
        registry.setCapability(input);
        throw new Error('expected OpsDomainError');
      } catch (error) {
        expect((error as { code: string }).code).toBe('OPS_NOT_FOUND');
      }
    };
    rejects({ country: 'XX', capability: 'FX_QUOTE', decision: 'INTERNAL_ENABLED' });
    rejects({ country: 'CN', capability: 'NOT_REAL', decision: 'INTERNAL_ENABLED' });
    expect(registry.country('XX')).toBeNull();
    try {
      registry.setCapability({
        country: 'CN',
        capability: 'FX_QUOTE',
        decision: 'REAL_RATE_ENABLED' as never,
      });
      throw new Error('expected OpsDomainError');
    } catch (error) {
      expect((error as { code: string }).code).toBe('OPS_INVALID_INPUT');
    }
  });
});
