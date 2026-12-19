import { describe, expect, it } from 'vitest';
import {
  buyerCopyFor,
  formatBuyerDate,
  formatBuyerMoney,
  formatBuyerTime,
  resolveBuyerLocale,
  resolveBuyerTimezone,
} from './buyer-localization';

describe('BUY-010 buyer transaction localization', () => {
  it('resolves browser language to a supported locale', () => {
    expect(resolveBuyerLocale('zh-TW')).toBe('zh-CN');
    expect(resolveBuyerLocale('en-GB')).toBe('en-US');
    expect(resolveBuyerLocale('ja-JP')).toBe('ja-JP');
    expect(resolveBuyerLocale(null)).toBe('zh-CN');
    expect(resolveBuyerTimezone('en-US')).toBe('America/Los_Angeles');
  });

  it('formats times/dates in the buyer locale and fails closed on bad input', () => {
    const iso = '2026-01-01T00:00:00.000Z';
    expect(formatBuyerTime(iso, 'zh-CN')).toContain('2026');
    expect(formatBuyerDate(iso, 'en-US')).toMatch(/\d{2}\/\d{2}\/\d{4}/);
    expect(formatBuyerTime(null)).toBe('—');
    expect(formatBuyerTime('not-a-date')).toBe('—');
  });

  it('provides one shared copy dictionary for all buyer pages', () => {
    expect(buyerCopyFor('zh-CN').checkout).toContain('不自行换算');
    expect(buyerCopyFor('en-US').payment).toContain('Mock payment');
    expect(buyerCopyFor('ja-JP').refund).toContain('返金');
  });

  it('never converts currency', () => {
    const display = formatBuyerMoney(12345, 'USD', 'en-US');
    expect(display).toContain('USD');
    expect(display).toContain('123.45');
    expect(formatBuyerMoney(-1, 'USD', 'en-US')).toContain('金额未提供');
  });
});
