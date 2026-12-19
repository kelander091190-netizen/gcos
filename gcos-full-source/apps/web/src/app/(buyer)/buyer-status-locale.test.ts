import { describe, expect, it } from 'vitest';
import { formatBuyerAvailability, formatBuyerStatus } from './buyer-status-locale';

describe('BUY-010 buyer status locale mapping', () => {
  it('maps order/refund/fulfillment/entitlement codes without changing the fact', () => {
    expect(formatBuyerStatus('paid', 'zh-CN', 'order')).toBe('已支付');
    expect(formatBuyerStatus('paid', 'en-US', 'order')).toBe('Paid');
    expect(formatBuyerStatus('paid', 'ja-JP', 'order')).toBe('支払済み');
    expect(formatBuyerStatus('SUCCEEDED', 'en-US', 'refund')).toBe('Succeeded');
    expect(formatBuyerStatus('BLOCKED_MIGRATION_0043', 'zh-CN', 'fulfillment')).toBe('服务订单交付未开放');
    expect(formatBuyerAvailability('active', 'en-US', 'entitlement')).toBe('Downloadable');
  });

  it('returns unknown codes verbatim and never invents a state', () => {
    expect(formatBuyerStatus('UNKNOWN_CODE', 'en-US', 'order')).toBe('UNKNOWN_CODE');
    expect(formatBuyerStatus(null, 'en-US')).toBe('—');
    expect(formatBuyerStatus(undefined, 'en-US')).toBe('—');
  });
});
