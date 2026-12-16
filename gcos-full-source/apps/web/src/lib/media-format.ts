export type BadgeTone = "slate" | "brand" | "green" | "amber" | "red" | "blue";

/** Authoritative amounts are integer minor units; never infer currency from locale. */
export function formatMinorMoney(minor: unknown, currency = "CNY"): string {
  if (minor === null || minor === undefined || minor === "") return "—";
  const n = typeof minor === "number" ? minor : Number(String(minor));
  if (!Number.isFinite(n)) return "—";
  return new Intl.NumberFormat("zh-CN", { style: "currency", currency }).format(n / 100);
}

export function statusTone(status: string | null | undefined): BadgeTone {
  const s = String(status ?? "").toUpperCase();
  if (["SUCCEEDED", "APPROVED", "CLEAN", "CONNECTED", "ACTIVE", "CONVERTED", "MET", "COMPLETED", "RESOLVED"].includes(s)) return "green";
  if (["FAILED", "DEAD_LETTER", "REJECTED", "INFECTED", "DISCONNECTED", "BREACHED", "CANCELLED", "DISMISSED"].includes(s)) return "red";
  if (["RETRY_WAIT", "PENDING", "PAUSED", "NEEDS_REVIEW", "DRAFT", "PENDING_BUSINESS_DECISION", "EXPIRING"].includes(s)) return "amber";
  if (["QUEUED", "PROCESSING", "NEW", "ACKNOWLEDGED"].includes(s)) return "blue";
  return "slate";
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", dateStyle: "short", timeStyle: "short" }).format(d);
}

export function formatDay(value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "—";
}

export function percent(part: number | null | undefined, total: number | null | undefined): string {
  if (!part || !total) return "0.00%";
  return `${(part / total * 100).toFixed(2)}%`;
}

export function sourceLabel(source: string): string {
  if (source === "MOCK" || source === "MOCK_ADAPTER") return "Mock（内部模拟）";
  if (source === "GCOS_STORE") return "GCOS 店铺";
  if (source === "INTERNAL") return "内部系统";
  return source || "未知";
}

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function itemsOf<T>(payload: unknown, key = "items"): T[] {
  const obj = asRecord(payload);
  return Array.isArray(obj[key]) ? obj[key] as T[] : Array.isArray(payload) ? payload as T[] : [];
}
