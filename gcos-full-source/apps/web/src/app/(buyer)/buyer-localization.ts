import { formatMoney } from '@/lib/utils';

/**
 * BUY-010 — buyer transaction-chain localization.
 *
 * Pure helpers only. Money is formatted from the server-provided minor unit
 * and currency; NO cross-currency conversion or FX rate is ever applied.
 * Time is rendered in the buyer's selected locale/timezone, never fabricated.
 */
export const BUYER_LOCALES = ['zh-CN', 'en-US', 'ja-JP'] as const;
export type BuyerLocale = (typeof BUYER_LOCALES)[number];

export const BUYER_TIMEZONES = ['Asia/Shanghai', 'UTC', 'America/Los_Angeles'] as const;
export type BuyerTimezone = (typeof BUYER_TIMEZONES)[number];

export function resolveBuyerLocale(input?: string | null): BuyerLocale {
  const raw = (input ?? '').trim().toLowerCase();
  if (raw.startsWith('ja')) return 'ja-JP';
  if (raw.startsWith('en')) return 'en-US';
  if (raw.startsWith('zh')) return 'zh-CN';
  return 'zh-CN';
}

/** Shared page copy: every buyer transaction page uses this one dictionary. */
export const BUYER_COPY: Readonly<Record<BuyerLocale, { checkout: string; payment: string; refund: string }>> = {
  'zh-CN': {
    checkout: '结算金额由服务端返回，本页不自行换算币种。',
    payment: '当前为模拟支付通道，不接入真实资金。',
    refund: '退款金额与状态来自服务端，币种不做换算。',
  },
  'en-US': {
    checkout: 'Amounts are returned by the server; this page never converts currencies.',
    payment: 'Mock payment channel only; no real funds are involved.',
    refund: 'Refund amounts and status come from the server, with no currency conversion.',
  },
  'ja-JP': {
    checkout: '金額はサーバーから返され、通貨換算は行いません。',
    payment: 'これは模擬決済であり、実際の資金は扱いません。',
    refund: '返金金額と状態はサーバー由来で、通貨換算は行いません。',
  },
};

export function buyerCopyFor(locale: BuyerLocale) {
  return BUYER_COPY[locale];
}

export function resolveBuyerTimezone(locale: BuyerLocale): BuyerTimezone {
  if (locale === 'en-US') return 'America/Los_Angeles';
  if (locale === 'ja-JP') return 'Asia/Shanghai';
  return 'Asia/Shanghai';
}

export function formatBuyerTime(
  iso: string | null | undefined,
  locale: BuyerLocale = 'zh-CN',
  timezone: BuyerTimezone = resolveBuyerTimezone(locale),
): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(locale, {
    timeZone: timezone,
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export function formatBuyerDate(
  iso: string | null | undefined,
  locale: BuyerLocale = 'zh-CN',
  timezone: BuyerTimezone = resolveBuyerTimezone(locale),
): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(locale, {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/** No conversion: same minor amount and same currency, localized display only. */
export function formatBuyerMoney(
  amountMinor: unknown,
  currency: unknown,
  locale: BuyerLocale = 'zh-CN',
): string {
  const code = typeof currency === 'string' ? currency.toUpperCase() : '';
  const display = formatMoney(amountMinor, currency);
  return `${display} ${code} · ${locale}`;
}
