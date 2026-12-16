/**
 * 匿名公开追踪页 `/t/[slug]` 的纯函数。
 *
 * 安全口径（GCOS-NEXT-PLATFORM-SECURITY-COMMERCE-AND-MEDIA-CLOSURE-001）：
 * - 只允许输出「跳转目标 + 一个按钮」，不得输出内部主键、租户、Lead、订单等敏感信息。
 * - 跳转目标与后端 `apps/api/src/media/media.dto.ts` 的 DESTINATION_PATH_RE 完全一致：
 *   仅站点相对路径（拒绝任何 scheme，包括 http/https；拒绝 `//` 开头与 `..`），
 *   不匹配一律 fail-closed（不渲染跳转按钮），杜绝开放重定向。
 * - slug 格式与后端 TRACKING_SLUG_RE 一致（10 位小写 base36）。
 * - 不存在 / 停用 / 过期统一为友好文案，不区分内部原因（避免枚举探测）。
 */

/** 与后端 `TRACKING_SLUG_RE = /^[0-9a-z]{10}$/` 一致。 */
export const PUBLIC_TRACKING_SLUG_PATTERN = /^[0-9a-z]{10}$/;

export function isValidTrackingSlug(slug: unknown): slug is string {
  return typeof slug === "string" && PUBLIC_TRACKING_SLUG_PATTERN.test(slug);
}

/**
 * 与后端 `DESTINATION_PATH_RE` 逐字符一致（不允许 trim 后再校验：
 * 带首尾空白的值后端不会产出，前端也必须拒绝）。
 */
export const SAFE_DESTINATION_PATTERN = /^\/(?!\/)(?!.*\.\.)[A-Za-z0-9\-._~/%]*$/;

/** 与后端 `SAFE_DESTINATION_MAX_LENGTH` 一致（media.logic.ts）。 */
export const SAFE_DESTINATION_MAX_LENGTH = 300;

const DESTINATION_KEYS = ["destination_path", "destinationPath", "destination", "target_path"] as const;

/** 只从服务端响应中提取跳转目标；未返回时返回 null（页面进入 fail-closed 态）。 */
export function pickDestination(payload: unknown): string | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const row = payload as Record<string, unknown>;
  for (const key of DESTINATION_KEYS) {
    const value = row[key];
    if (typeof value === "string" && value !== "") return value;
  }
  return null;
}

/**
 * 仅站点相对路径：拒绝任何 scheme（含 http/https）、`//host` 协议相对、`..` 穿越、
 * 控制字符、空白、查询串与反斜杠。这是开放重定向的最后一道闸。
 */
export function isSafeDestination(value: unknown): value is string {
  if (typeof value !== "string" || value === "") return false;
  if (value.length > SAFE_DESTINATION_MAX_LENGTH) return false;
  if (value.startsWith("//")) return false;
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(value)) return false;
  if (value.includes("..") || value.includes("\\")) return false;
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) return false;
  }
  return SAFE_DESTINATION_PATTERN.test(value);
}

/** 按钮上展示的短标签：只展示相对路径（不含查询串/片段），过长截断。 */
export function destinationLabel(value: string): string {
  if (!isSafeDestination(value)) return "";
  const path = value.split("?")[0].split("#")[0];
  return path.length > 80 ? `${path.slice(0, 77)}…` : path;
}

export type TrackingStateKind = "ready" | "not_found" | "unavailable" | "invalid";

export interface TrackingView {
  readonly kind: TrackingStateKind;
  readonly destination: string | null;
  readonly label: string | null;
  readonly message: string;
}

export const TRACKING_MESSAGES = Object.freeze({
  not_found: "该链接不存在或已停用。",
  unavailable: "暂时无法解析该链接，请稍后再试。",
  invalid: "该链接格式不正确。",
  missing_destination: "该链接暂不可用（服务端未返回有效跳转目标）。",
});

/**
 * 统一状态映射：
 * - 200 + 仅站点相对路径的安全目标 → ready
 * - 404 / 410 / 任何 4xx 业务码 → not_found（不区分「不存在/停用/过期」）
 * - 其余失败 → unavailable
 * - 200 但目标缺失或不安全（含任何 scheme / `//` / `..`）→ not_found + missing_destination 文案（fail-closed）
 */
export function buildTrackingView(input: {
  ok: boolean;
  status?: number;
  payload?: unknown;
}): TrackingView {
  if (!input.ok) {
    const status = input.status ?? 0;
    // 429 限流不是「链接不存在」：归为暂时不可用。
    if (status === 429) {
      return { kind: "unavailable", destination: null, label: null, message: TRACKING_MESSAGES.unavailable };
    }
    if (status === 404 || status === 410 || (status >= 400 && status < 500)) {
      return { kind: "not_found", destination: null, label: null, message: TRACKING_MESSAGES.not_found };
    }
    return { kind: "unavailable", destination: null, label: null, message: TRACKING_MESSAGES.unavailable };
  }
  const destination = pickDestination(input.payload);
  if (!destination || !isSafeDestination(destination)) {
    return {
      kind: "not_found",
      destination: null,
      label: null,
      message: TRACKING_MESSAGES.missing_destination,
    };
  }
  return {
    kind: "ready",
    destination,
    label: destinationLabel(destination),
    message: "即将前往以下页面。",
  };
}
