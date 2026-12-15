import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { presentMoney } from "@gcos/shared";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * 金额展示：参数是服务端返回的「最小货币单位整数 + ISO 币种」。
 * 换算与排版完全委托给 `@gcos/shared` 的统一货币合同 presentMoney：
 *   - 小数位取自显式 ISO-4217 表（USD=2 / JPY=0 / KWD=3），不做固定除以 100；
 *   - 只做展示，不参与任何计算（README §5 规则 4：前端不计算金额/手续费/佣金/结算金额）；
 *   - 金额或币种不合法时返回「金额未提供」，绝不输出 0 / NaN / 假价格。
 */
export function formatMoney(amountMinor: unknown, currency: unknown): string {
  const presentation = presentMoney(amountMinor, currency);
  return presentation.valid && presentation.displayAmount ? presentation.displayAmount : "金额未提供";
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
