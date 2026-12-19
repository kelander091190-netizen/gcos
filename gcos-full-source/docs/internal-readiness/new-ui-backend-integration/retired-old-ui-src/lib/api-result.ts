/**
 * Unified frontend API result layer.
 *
 * Every administrative console API call goes through `requestApi` so that
 * network failures, non-JSON responses, and HTTP error envelopes can never be
 * mistaken for an empty business result. This layer contains NO business
 * rules and computes no tenant/permission state — it only normalizes transport.
 */

export interface ApiOk<T> {
  ok: true;
  data: T;
  request_id: string;
}

export interface ApiFail {
  ok: false;
  error: {
    code: string;
    message: string;
    request_id: string;
    retryable: boolean;
  };
}

export type ApiResult<T> = ApiOk<T> | ApiFail;

export function apiOk<T>(data: T, requestId = 'client'): ApiOk<T> {
  return { ok: true, data, request_id: requestId };
}

export function apiFail(
  code: string,
  message: string,
  requestId = 'client',
  retryable = false,
): ApiFail {
  return { ok: false, error: { code, message, request_id: requestId, retryable } };
}

function transportFail(error: unknown): ApiFail {
  const detail = error instanceof Error ? error.message : String(error);
  return apiFail('NETWORK_ERROR', `无法连接服务：${detail}`, 'client', true);
}

/**
 * Perform a same-origin /api/v1 request and ALWAYS resolve to ApiResult<T>.
 * - AbortSignal / TypeError -> NETWORK_ERROR (retryable)
 * - non-JSON body -> MALFORMED_RESPONSE (retryable)
 * - HTTP error with envelope -> preserve server code/message/retryable
 * - HTTP error without envelope -> HTTP_<status> (retryable for 5xx)
 */
export async function requestApi<T>(
  path: string,
  init?: RequestInit,
  base = '/api/v1',
): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(`${base}${path.startsWith('/') ? path : `/${path}`}`, {
      ...init,
      credentials: 'include',
      headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
      cache: 'no-store',
    });
  } catch (error) {
    return transportFail(error);
  }

  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return apiFail(
      'MALFORMED_RESPONSE',
      `服务返回了无法解析的响应（HTTP ${res.status}）`,
      'client',
      res.status >= 500,
    );
  }

  if (res.ok) return body as ApiResult<T>;

  const envelope = body as Partial<ApiFail> | null;
  if (envelope?.ok === false && envelope.error?.code) {
    return {
      ok: false,
      error: {
        code: envelope.error.code,
        message: envelope.error.message || `请求失败（HTTP ${res.status}）`,
        request_id: envelope.error.request_id || 'client',
        retryable: envelope.error.retryable ?? res.status >= 500,
      },
    };
  }

  return apiFail(
    `HTTP_${res.status}`,
    `请求失败（HTTP ${res.status}）`,
    'client',
    res.status >= 500 || res.status === 429,
  );
}

export function isApiOk<T>(result: ApiResult<T>): result is ApiOk<T> {
  return result.ok === true;
}

export function errorMessage(result: ApiFail, fallback = '操作失败'): string {
  return result.error.message || fallback;
}
