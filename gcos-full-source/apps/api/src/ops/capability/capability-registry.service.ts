import { Injectable } from '@nestjs/common';
import { opsInvalidInput, opsNotFound } from '../ops.errors';

/**
 * ADM-003 / GEO-002 — internal country policy + capability registry.
 *
 * All entries are INTERNAL_SIMULATION: no real compliance conclusion, no real
 * FX rate, and no production capability is claimed. Enabling a capability is
 * an internal decision record only; it never activates a provider or channel.
 */
export const CAPABILITY_DECISIONS = ['PENDING_BUSINESS_DECISION', 'INTERNAL_ENABLED', 'INTERNAL_DISABLED'] as const;
export type CapabilityDecision = (typeof CAPABILITY_DECISIONS)[number];

export interface CapabilityEntry {
  readonly code: string;
  readonly label: string;
  readonly decision: CapabilityDecision;
  readonly updatedAt: string;
}

export interface CountryPolicy {
  readonly country: string;
  readonly region: string;
  readonly decisionStatus: 'PENDING_BUSINESS_DECISION';
  readonly complianceConclusion: 'NOT_ASSESSED';
  readonly fxRate: null;
  readonly capabilities: readonly CapabilityEntry[];
}

const BASE_CAPABILITIES: readonly CapabilityEntry[] = Object.freeze([
  { code: 'LOCAL_PAYMENT', label: '本地支付', decision: 'INTERNAL_DISABLED', updatedAt: '2026-01-01T00:00:00.000Z' },
  { code: 'FX_QUOTE', label: '内部汇率展示', decision: 'INTERNAL_DISABLED', updatedAt: '2026-01-01T00:00:00.000Z' },
  { code: 'TAX_INVOICE', label: '本地发票', decision: 'INTERNAL_DISABLED', updatedAt: '2026-01-01T00:00:00.000Z' },
]);

const COUNTRY_META: Readonly<Record<string, string>> = Object.freeze({
  CN: 'APAC',
  HK: 'APAC',
  TW: 'APAC',
  SG: 'APAC',
  JP: 'APAC',
  KR: 'APAC',
  US: 'AMER',
  DE: 'EMEA',
  GB: 'EMEA',
});

@Injectable()
export class CapabilityRegistryService {
  private readonly overrides = new Map<string, CapabilityDecision>();

  listCountries(): readonly CountryPolicy[] {
    return Object.keys(COUNTRY_META)
      .sort()
      .map((country) => this.country(country)!);
  }

  country(country: string): CountryPolicy | null {
    const code = country.trim().toUpperCase();
    const region = COUNTRY_META[code];
    if (!region) return null;
    return {
      country: code,
      region,
      decisionStatus: 'PENDING_BUSINESS_DECISION',
      complianceConclusion: 'NOT_ASSESSED',
      fxRate: null,
      capabilities: BASE_CAPABILITIES.map((c) => ({
        ...c,
        decision: this.overrides.get(`${code}:${c.code}`) ?? c.decision,
      })),
    };
  }

  /**
   * Internal-only decision record. The API requires a platform mutation bit;
   * this method itself validates the code and never enables real channels.
   */
  setCapability(input: {
    country: string;
    capability: string;
    decision: CapabilityDecision;
  }): CapabilityEntry {
    const country = input.country.trim().toUpperCase();
    if (!COUNTRY_META[country]) throw opsNotFound('国家政策');
    const base = BASE_CAPABILITIES.find((c) => c.code === input.capability.trim().toUpperCase());
    if (!base) throw opsNotFound('能力项');
    if (!(CAPABILITY_DECISIONS as readonly string[]).includes(input.decision)) {
      throw opsInvalidInput('能力决策非法');
    }
    this.overrides.set(`${country}:${base.code}`, input.decision);
    return {
      ...base,
      decision: input.decision,
      updatedAt: new Date().toISOString(),
    };
  }
}
