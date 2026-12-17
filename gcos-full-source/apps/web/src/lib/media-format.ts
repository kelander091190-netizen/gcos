import { formatMoney } from "./utils";

export type BadgeTone = "slate" | "brand" | "green" | "amber" | "red" | "blue";

/**
 * Authoritative amounts are integer minor units; conversion/presentation is delegated
 * to the project money contract (`formatMoney` -> `@gcos/shared` `presentMoney`),
 * which uses the explicit ISO-4217 exponent table (USD=2 / JPY=0 / KWD=3) and
 * fails closed on invalid amount or currency. Missing minor values keep the
 * Media-specific "—" sentinel; the default currency preserves the original signature.
 * The CNY symbol is normalised from the shared contract's "CN¥" to the established
 * short "¥" used by existing Media screens; digits/exponents are never recomputed here.
 */
export function formatMinorMoney(minor: unknown, currency = "CNY"): string {
  if (minor === null || minor === undefined || minor === "") return "—";
  const amount = typeof minor === "number" ? minor : Number(String(minor));
  if (!Number.isFinite(amount)) return "—";
  const formatted = formatMoney(amount, currency);
  return currency === "CNY" ? formatted.replace(/^CN¥/, "¥") : formatted;
}

export function statusTone(status: string | null | undefined): BadgeTone {
  const s = String(status ?? "").toUpperCase();
  if (["SUCCEEDED", "APPROVED", "CLEAN", "CONNECTED", "ACTIVE", "CONVERTED", "MET", "COMPLETED", "RESOLVED"].includes(s)) return "green";
  // TIMEOUT is a definitive timeout of THIS call (attempt failed); it is not the same uncertainty as UNKNOWN.
  if (["FAILED", "DEAD_LETTER", "REJECTED", "INFECTED", "DISCONNECTED", "BREACHED", "CANCELLED", "DISMISSED", "FENCED", "TIMEOUT"].includes(s)) return "red";
  // UNKNOWN_RESULT is deliberately neutral: an external outcome exists but is not yet proven.
  if (["RETRY_WAIT", "PENDING", "PAUSED", "NEEDS_REVIEW", "DRAFT", "PENDING_BUSINESS_DECISION", "EXPIRING", "UNKNOWN_RESULT", "UNKNOWN"].includes(s)) return "amber";
  if (["QUEUED", "PROCESSING", "PUBLISHING", "NEW", "ACKNOWLEDGED"].includes(s)) return "blue";
  return "slate";
}

/** Final media_distribution.status vocabulary (10 values, existing names are never renamed). */
export const DISTRIBUTION_STATUSES = [
  "DRAFT", "QUEUED", "PROCESSING", "PUBLISHING", "RETRY_WAIT", "SUCCEEDED", "FAILED",
  "CANCELLED", "DEAD_LETTER", "UNKNOWN_RESULT",
] as const;

/** media_distribution_attempt.status vocabulary (6 values; PUBLISHING is never an attempt status). */
export const ATTEMPT_STATUSES = [
  "PROCESSING", "SUCCEEDED", "FAILED", "TIMEOUT", "UNKNOWN", "FENCED",
] as const;

export function statusLabel(status: string | null | undefined): string {
  const s = String(status ?? "").toUpperCase();
  if (s === "UNKNOWN_RESULT") return "结果待核对";
  if (s === "PENDING_BUSINESS_DECISION") return "需业务决策";
  if (s === "PUBLISHING") return "发布中";
  if (s === "FENCED") return "已被新代次隔离";
  // Attempt-level labels: TIMEOUT = this call explicitly timed out; UNKNOWN = outcome not yet proven.
  if (s === "TIMEOUT") return "本次调用超时";
  if (s === "UNKNOWN") return "结果待核对";
  return s || "—";
}

/** C0 control characters and DEL are rejected by the server note validator. */
function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

export type ReconcilePayload =
  | { ok: true; body: { resolution: "SUCCEEDED" | "FAILED"; note: string; external_id?: string } }
  | { ok: false; message: string };

/** Mirrors the server ReconcileDistributionDto validation so the user gets feedback before the request. */
export function reconcilePayload(input: { resolution: string; external_id?: string; note: string }): ReconcilePayload {
  const resolution = String(input.resolution ?? "");
  if (resolution !== "SUCCEEDED" && resolution !== "FAILED") {
    return { ok: false, message: "对账结论只能是 SUCCEEDED 或 FAILED。" };
  }
  const note = String(input.note ?? "").trim();
  if (hasControlChar(note)) return { ok: false, message: "对账说明包含不支持的控制字符。" };
  if (note.length < 3 || note.length > 500) return { ok: false, message: "对账说明必填，长度 3–500 字符。" };
  const body: { resolution: "SUCCEEDED" | "FAILED"; note: string; external_id?: string } = { resolution, note };
  const externalId = String(input.external_id ?? "").trim();
  if (externalId) {
    if (!/^[A-Za-z0-9._:-]{1,120}$/.test(externalId)) return { ok: false, message: "外部标识需为 1–120 位 [A-Za-z0-9._:-]。" };
    body.external_id = externalId;
  }
  return { ok: true, body };
}

/**
 * Server contract: `days` and the explicit `from`/`to` window are mutually exclusive,
 * and `from`/`to` are only valid as a pair. Never emit half a window.
 */
export function analyticsQuery(input: { days?: number; from?: string; to?: string }): string {
  const from = input.from ? String(input.from) : "";
  const to = input.to ? String(input.to) : "";
  if (from || to) {
    if (!from || !to) throw new Error("from 与 to 必须成对提供");
    if (input.days !== undefined && input.days !== null) throw new Error("days 与 from/to 不能同时使用");
    return `?${new URLSearchParams({ from, to }).toString()}`;
  }
  return input.days ? `?days=${Number(input.days)}` : "";
}

/** Converts two `YYYY-MM-DD` date inputs into an inclusive UTC ISO window (both bounds required). */
export function buildIsoWindow(startDate: string, endDate: string): { ok: true; from: string; to: string } | { ok: false; message: string } {
  if (!startDate || !endDate) return { ok: false, message: "请同时选择开始与结束日期。" };
  const from = new Date(`${startDate}T00:00:00.000Z`);
  const to = new Date(`${endDate}T23:59:59.999Z`);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return { ok: false, message: "日期格式无效。" };
  if (from.getTime() >= to.getTime()) return { ok: false, message: "结束日期不能早于开始日期。" };
  return { ok: true, from: from.toISOString(), to: to.toISOString() };
}

/** Default UTC date-input range covering the last `days` calendar days (inclusive of today). */
export function recentWindowDates(days: number, now: Date = new Date()): { startDate: string; endDate: string } {
  const safeDays = Math.max(1, Math.floor(Number.isFinite(days) ? days : 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const start = new Date(end.getTime() - (safeDays - 1) * 86_400_000);
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  return { startDate: fmt(start), endDate: fmt(end) };
}

/** UI guard only; the authoritative state always comes from the API response. */
export function canReconcile(distribution: unknown): boolean {
  return asRecord(distribution).reconciliation_required === true;
}

/**
 * Retention actions that mutate real lead data stay unavailable until the policy is
 * enabled AND a business decision has been recorded. The backend records
 * BUSINESS_DECISION_RECORDED (legacy/alternate wording: APPROVED); PENDING_BUSINESS_DECISION always blocks.
 */
export function retentionActionsAllowed(policy: unknown): boolean {
  const row = asRecord(policy);
  const status = String(row.decision_status ?? "");
  return row.enabled === true && (status === "APPROVED" || status === "BUSINESS_DECISION_RECORDED");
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

export function paginationOf(payload: unknown): { page: number; page_size: number; total: number; has_more: boolean } {
  const row = asRecord(asRecord(payload).pagination);
  return {
    page: Number(row.page ?? 1),
    page_size: Number(row.page_size ?? 20),
    total: Number(row.total ?? 0),
    has_more: row.has_more === true,
  };
}
