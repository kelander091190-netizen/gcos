import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * BUY-010: every buyer transaction page must use the SAME localization entry.
 * Static source assertions are appropriate here: server/client pages cannot be
 * rendered cheaply in this node-only Vitest environment.
 */
const page = (relative: string) =>
  readFileSync(resolve(process.cwd(), 'src/app/(buyer)', relative), 'utf8');

describe('BUY-010 buyer transaction pages share one localization entry', () => {
  const cases: Array<[string, string[]]> = [
    ['checkout/[slug]/[productId]/page.tsx', ['buyer-localization', 'resolveBuyerLocale', 'buyerCopyFor']],
    ['pay/[orderNo]/page.tsx', ['buyer-localization', 'resolveBuyerLocale', 'buyerCopyFor']],
    ['refunds/page.tsx', ['buyer-localization', 'resolveBuyerLocale', 'formatBuyerTime']],
    ['notifications/page.tsx', ['buyer-localization', 'resolveBuyerLocale', 'formatBuyerTime']],
    ['orders/page.tsx', ['buyer-localization', 'resolveBuyerLocale', 'formatBuyerDate']],
    ['order/[orderNo]/page.tsx', ['buyer-localization', 'resolveBuyerLocale', 'formatBuyerTime']],
    ['support/tickets/page.tsx', ['buyer-localization', 'resolveBuyerLocale', 'formatBuyerTime']],
  ];

  for (const [file, needles] of cases) {
    it(`${file} imports and uses buyer-localization`, () => {
      const source = page(file);
      for (const needle of needles) expect(source).toContain(needle);
    });
  }

  it('fulfillment/orders/return views use the shared status locale mapping', () => {
    const views = [
      'orders/page.tsx',
      'order/[orderNo]/page.tsx',
      'refunds/page.tsx',
      'library/page.tsx',
    ];
    for (const file of views) {
      const source = page(file);
      expect(source).toContain('buyer-status-locale');
      expect(source).toContain('formatBuyerStatus');
    }
  });

  it('server pages derive locale from request headers, not client-only state', () => {
    expect(page('checkout/[slug]/[productId]/page.tsx')).toContain("headers()");
    expect(page('pay/[orderNo]/page.tsx')).toContain("headers()");
  });
});
