import { BadRequestException, Injectable } from '@nestjs/common';
import { apiError } from '../../common/api-error';

/**
 * GEO-002 / GEO-006 — internal regional rules and localization display.
 *
 * Hard boundary: no real FX rate is invented and no real compliance conclusion
 * is produced. FX is always `null` with basis INTERNAL_NO_RATE; region plans
 * and policies are PENDING_BUSINESS_DECISION / NOT_ASSESSED.
 */
export const SUPPORTED_LOCALES = ['zh-CN', 'en-US', 'ja-JP'] as const;
export const SUPPORTED_CURRENCIES = ['CNY', 'USD', 'JPY', 'EUR'] as const;
export const SUPPORTED_TIMEZONES = ['Asia/Shanghai', 'UTC', 'America/Los_Angeles'] as const;

export interface FxView {
  readonly from: string;
  readonly to: string;
  readonly rate: null;
  readonly basis: 'INTERNAL_NO_RATE';
  readonly note: string;
}

export interface LocalizedMoney {
  readonly amountMinor: number;
  readonly currency: string;
  readonly locale: string;
  readonly display: string;
  readonly converted: false;
}

export interface RegionRule {
  readonly country: string;
  readonly timezone: string;
  readonly locale: string;
  readonly complianceConclusion: 'NOT_ASSESSED';
  readonly decisionStatus: 'PENDING_BUSINESS_DECISION';
}

const REGION_RULES: Readonly<Record<string, Omit<RegionRule, 'country'>>> = Object.freeze({
  CN: { timezone: 'Asia/Shanghai', locale: 'zh-CN', complianceConclusion: 'NOT_ASSESSED', decisionStatus: 'PENDING_BUSINESS_DECISION' },
  SG: { timezone: 'Asia/Singapore', locale: 'en-US', complianceConclusion: 'NOT_ASSESSED', decisionStatus: 'PENDING_BUSINESS_DECISION' },
  JP: { timezone: 'Asia/Tokyo', locale: 'ja-JP', complianceConclusion: 'NOT_ASSESSED', decisionStatus: 'PENDING_BUSINESS_DECISION' },
  US: { timezone: 'America/Los_Angeles', locale: 'en-US', complianceConclusion: 'NOT_ASSESSED', decisionStatus: 'PENDING_BUSINESS_DECISION' },
});

function bad(message: string): never {
  throw new BadRequestException(JSON.stringify(apiError('VALIDATION_ERROR', message, 'geo')));
}

@Injectable()
export class GeoLocalizationService {
  locales(): readonly string[] {
    return [...SUPPORTED_LOCALES];
  }

  currencies(): readonly string[] {
    return [...SUPPORTED_CURRENCIES];
  }

  timezones(): readonly string[] {
    return [...SUPPORTED_TIMEZONES];
  }

  region(country: string): RegionRule {
    const code = country.trim().toUpperCase();
    const rule = REGION_RULES[code];
    if (!rule) bad('国家/地区不支持');
    return { country: code, ...rule };
  }

  /** GEO-006: display only; the amount is never converted across currencies. */
  formatMoney(input: { amountMinor: number; currency: string; locale: string }): LocalizedMoney {
    if (!Number.isSafeInteger(input.amountMinor)) bad('金额最小单位非法');
    if (!(SUPPORTED_CURRENCIES as readonly string[]).includes(input.currency)) bad('币种不支持');
    if (!(SUPPORTED_LOCALES as readonly string[]).includes(input.locale)) bad('语言不支持');
    const digits = input.currency === 'JPY' ? 0 : 2;
    const display = new Intl.NumberFormat(input.locale, {
      style: 'currency',
      currency: input.currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(input.amountMinor / 100 ** (input.currency === 'JPY' ? 0 : 1));
    return {
      amountMinor: input.amountMinor,
      currency: input.currency,
      locale: input.locale,
      display,
      converted: false,
    };
  }

  /** GEO-006: no fabricated exchange rate. */
  fx(from: string, to: string): FxView {
    if (!(SUPPORTED_CURRENCIES as readonly string[]).includes(from) || !(SUPPORTED_CURRENCIES as readonly string[]).includes(to)) {
      bad('币种不支持');
    }
    return {
      from,
      to,
      rate: null,
      basis: 'INTERNAL_NO_RATE',
      note: '内部展示模型不提供真实汇率；未发生任何换算。',
    };
  }

  formatTime(input: { iso: string; locale: string; timezone: string }): string {
    if (!(SUPPORTED_LOCALES as readonly string[]).includes(input.locale)) bad('语言不支持');
    if (!(SUPPORTED_TIMEZONES as readonly string[]).includes(input.timezone)) bad('时区不支持');
    const date = new Date(input.iso);
    if (Number.isNaN(date.getTime())) bad('时间非法');
    return new Intl.DateTimeFormat(input.locale, {
      timeZone: input.timezone,
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date);
  }

  /** GEO-002: internal expansion plan only; no business decision is claimed. */
  expansionPlan(): readonly { stage: string; region: string; decisionStatus: string; evidence: string }[] {
    return [
      { stage: 'RESEARCH', region: 'APAC', decisionStatus: 'PENDING_BUSINESS_DECISION', evidence: 'INTERNAL_RULES_ONLY' },
      { stage: 'PILOT', region: 'APAC', decisionStatus: 'PENDING_BUSINESS_DECISION', evidence: 'NO_REAL_COMPLIANCE_ASSESSMENT' },
    ];
  }
}
