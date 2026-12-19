import { describe, expect, it } from 'vitest';
import { GeoLocalizationService } from './geo-localization.service';

describe('GEO-002/006 internal rules and localization', () => {
  const geo = new GeoLocalizationService();

  it('never invents an FX rate or a compliance conclusion', () => {
    expect(geo.fx('CNY', 'USD')).toMatchObject({ rate: null, basis: 'INTERNAL_NO_RATE' });
    expect(geo.region('cn')).toMatchObject({
      complianceConclusion: 'NOT_ASSESSED',
      decisionStatus: 'PENDING_BUSINESS_DECISION',
    });
    expect(geo.expansionPlan().every((s) => s.decisionStatus === 'PENDING_BUSINESS_DECISION')).toBe(
      true,
    );
  });

  it('formats money and time without cross-currency conversion', () => {
    const money = geo.formatMoney({ amountMinor: 12345, currency: 'USD', locale: 'en-US' });
    expect(money.display).toContain('$');
    expect(money.converted).toBe(false);
    expect(money.amountMinor).toBe(12345);
    const yen = geo.formatMoney({ amountMinor: 100, currency: 'JPY', locale: 'ja-JP' });
    expect(yen.display).toContain('￥');
    expect(geo.formatTime({ iso: '2026-01-01T00:00:00.000Z', locale: 'zh-CN', timezone: 'Asia/Shanghai' })).toContain('2026');
  });

  it('fails closed on unsupported values', () => {
    expect(() => geo.region('XX')).toThrow();
    expect(() => geo.fx('BTC', 'USD')).toThrow();
    expect(() => geo.formatMoney({ amountMinor: 1.5, currency: 'USD', locale: 'en-US' })).toThrow();
  });
});
