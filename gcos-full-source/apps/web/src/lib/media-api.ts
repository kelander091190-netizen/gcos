import { apiGetWithRetry, apiRequest, csrfHeaders, type ApiResult } from "./api-client";

export interface MediaEnvelope<T> { data: T; request_id: string }
export type MediaResult<T> = { ok: true; data: T; request_id: string } | { ok: false; error: { code: string; message: string; request_id: string; retryable: boolean } };

/** Media/Ops API only. Reuses cookie session, no-store, CSRF and error envelope transport. */
export async function mediaGet<T>(path: string): Promise<MediaResult<T>> {
  return apiGetWithRetry<T>(path.startsWith("/media/") ? path : `/media${path}`) as Promise<MediaResult<T>>;
}
export async function platformGet<T>(path: string): Promise<MediaResult<T>> {
  return apiGetWithRetry<T>(path.startsWith("/platform/") ? path : `/platform/ops${path}`) as Promise<MediaResult<T>>;
}
export async function mediaRequest<T>(path: string, method: "POST" | "PATCH" | "DELETE", body?: unknown, headers?: Record<string, string>): Promise<MediaResult<T>> {
  return apiRequest<T>(path.startsWith("/media/") ? path : `/media${path}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { ...csrfHeaders(), ...headers },
  }) as Promise<MediaResult<T>>;
}
export async function platformRequest<T>(path: string, method: "POST" | "PATCH" | "DELETE", body?: unknown): Promise<MediaResult<T>> {
  return apiRequest<T>(path.startsWith("/platform/") ? path : `/platform/ops${path}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: csrfHeaders(),
  }) as Promise<MediaResult<T>>;
}

export function errorMessage(result: Extract<MediaResult<unknown>, { ok: false }>): string {
  return `${result.error.code}: ${result.error.message}（request_id: ${result.error.request_id}）`;
}

/** Generated on demand, stable for the lifetime of a create form. */
export function idempotencyKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `media-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function queryString(values: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(values)) if (v !== undefined && v !== "") params.set(k, String(v));
  const s = params.toString();
  return s ? `?${s}` : "";
}

export type { ApiResult };
