/**
 * 平台控制台权限位（前端只读镜像）。
 *
 * 权威来源永远是服务端：`GET /platform/auth/me` 返回的 permissions 来自
 * `gcos_platform_resolve_session`（DB 角色绑定），前端不做任何权限推导。
 * 这里的常量只用于「提前禁用入口 + 如实说明缺少哪个权限位」，
 * 真正的拒绝由 PlatformGuard 裁决并以 403 返回。
 */
import { useCallback, useEffect, useState } from "react";
import { apiGet, type ApiFail } from "./api-client";
import { API_PATHS } from "./api-endpoints";

/**
 * 新权限位（GCOS-NEXT-PLATFORM-SECURITY-COMMERCE-AND-MEDIA-CLOSURE-001）。
 * 注意：这些位由后端/DB 落地；前端不得假设当前会话一定拥有它们。
 */
export const PLATFORM_PERMISSION_BITS = Object.freeze({
  OUTBOX_READ: "platform:ops:outbox:read",
  OUTBOX_MANAGE: "platform:ops:outbox:manage",
  SLA_READ: "platform:ops:sla:read",
  SLA_MANAGE: "platform:ops:sla:manage",
  MEDIA_READ: "platform:ops:media:read",
});

export type PlatformPermissionBit =
  (typeof PLATFORM_PERMISSION_BITS)[keyof typeof PLATFORM_PERMISSION_BITS];

export interface PlatformIdentity {
  readonly user_id: string;
  readonly role: string;
  readonly email: string | null;
  readonly display_name: string | null;
  readonly permissions: readonly string[];
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

/** 只接受服务端返回的字符串数组；缺失/类型不符一律 fail-closed（返回 null）。 */
export function normalizePlatformIdentity(raw: unknown): PlatformIdentity | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const permissions = row.permissions;
  if (!Array.isArray(permissions) || permissions.some((p) => typeof p !== "string")) return null;
  return {
    user_id: asString(row.user_id) ?? "",
    role: asString(row.role) ?? "",
    email: asString(row.email),
    display_name: asString(row.display_name),
    permissions: permissions as readonly string[],
  };
}

/** 身份不可用时一律返回 false：不得因为「没读到权限」而放行。 */
export function hasPermission(
  identity: PlatformIdentity | null | undefined,
  bit: string,
): boolean {
  return Boolean(identity && identity.permissions.includes(bit));
}

const DENIED_CODES = new Set([
  "HTTP_401",
  "HTTP_403",
  "PLATFORM_UNAUTHENTICATED",
  "PLATFORM_FORBIDDEN",
  "MEDIA_FORBIDDEN",
]);

/** 403/401 与平台守卫语义码统一识别为「拒绝态」，绝不降级成空数据或普通错误。 */
export function isPermissionDenied(failure: Pick<ApiFail, "error"> | null | undefined): boolean {
  const code = failure?.error?.code;
  if (!code) return false;
  if (DENIED_CODES.has(code)) return true;
  return /FORBIDDEN|UNAUTHENTICATED|PERMISSION_DENIED|NOT_AUTHORIZED/.test(code);
}

export type PlatformIdentityStatus = "loading" | "ready" | "denied" | "error";

export interface PlatformPermissionsState {
  readonly status: PlatformIdentityStatus;
  readonly identity: PlatformIdentity | null;
  readonly error: string | null;
  readonly requestId: string | null;
  readonly can: (bit: string) => boolean;
  readonly reload: () => void;
}

/**
 * 读取当前平台身份与权限位。
 * - denied：会话缺失/无平台身份（商户或匿名访问平台页）→ 页面渲染拒绝态。
 * - error：网络或响应异常 → 不得当成「有权限」，manage 入口保持禁用。
 */
export function usePlatformPermissions(): PlatformPermissionsState {
  const [status, setStatus] = useState<PlatformIdentityStatus>("loading");
  const [identity, setIdentity] = useState<PlatformIdentity | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    setError(null);
    void apiGet<unknown>(API_PATHS.platform.platform_auth_me_get).then((result) => {
      if (cancelled) return;
      if (!result.ok) {
        setIdentity(null);
        setRequestId(result.error.request_id ?? null);
        if (isPermissionDenied(result)) {
          setStatus("denied");
          setError(`${result.error.code}: ${result.error.message}`);
        } else {
          setStatus("error");
          setError(`${result.error.code}: ${result.error.message}`);
        }
        return;
      }
      const normalized = normalizePlatformIdentity(result.data);
      if (!normalized) {
        setIdentity(null);
        setRequestId(result.request_id ?? null);
        setStatus("error");
        setError("平台身份响应缺少 permissions 数组（fail-closed，不推导权限）");
        return;
      }
      setIdentity(normalized);
      setRequestId(result.request_id ?? null);
      setStatus("ready");
    });
    return () => {
      cancelled = true;
    };
  }, [nonce]);

  const can = useCallback((bit: string) => hasPermission(identity, bit), [identity]);
  const reload = useCallback(() => setNonce((n) => n + 1), []);

  return { status, identity, error, requestId, can, reload };
}

/** 权限位缺失时的统一说明文案（不伪造「无权限」以外的业务结论）。 */
export function missingPermissionHint(bits: readonly string[]): string {
  return `当前平台会话缺少权限位：${bits.join("、")}。服务端 PlatformGuard 为最终裁决方。`;
}
