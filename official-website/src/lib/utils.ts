import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * 金额格式化：只接收服务端返回的字符串/数值，仅做展示格式化，不参与任何计算。
 * README §5 规则 4：前端不计算金额/手续费/佣金/结算金额。
 */
export function formatMoney(
  amount: string | number,
  currency = "USD",
  locale = "en-US"
): string {
  const n = typeof amount === "string" ? Number(amount) : amount;
  if (!isFinite(n)) return `— ${currency}`;
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(n);
  } catch {
    return `${n.toFixed(2)} ${currency}`;
  }
}

export function formatDate(iso: string, locale = "zh-CN"): string {
  try {
    return new Intl.DateTimeFormat(locale, {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}
