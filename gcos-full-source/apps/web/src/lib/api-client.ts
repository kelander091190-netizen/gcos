/**
 * GCOS API 传输层。
 *
 * 依据 Frontend Handoff Package：
 *  - 09_ARCHITECTURE/01_ARCHITECTURE.md  ：同源 /api/v1/**，credentials: include，cache: no-store
 *  - 03_API_CONTRACT/api-result.ts        ：统一 ApiResult，绝不把传输失败当成空业务结果
 *  - 06_ERROR_CATALOG/11_...CATALOG.md    ：错误按目录分类并展示 request_id
 *
 * 本文件只做传输归一化，不含任何业务规则、不计算金额、不推导权限。
 */
import { API_PATHS, fillPath, type ApiOperation } from './api-endpoints';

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

/** 演示模式：必须显式设置 NEXT_PUBLIC_DEMO_MODE=true 才会启用；生产/默认环境一律走真实 API。 */
export const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? '/api/v1';
export const DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === 'true';

/** 5xx / 网络错误的重试上限（4xx 与业务错误永不重试）。 */
export const MAX_API_RETRIES = 3;

/**
 * P27-FIX-02: resolve the API base for the current runtime.
 * - Browser: keep the relative base so the same-origin Next rewrite
 *   (/api/:path* -> API_UPSTREAM) applies and httpOnly cookies are forwarded.
 * - Server (RSC / getPublicWebsite): a relative fetch has no origin in Node and
 *   throws, so use an absolute URL built from the server-side API_UPSTREAM.
 *   When no upstream is configured we keep the relative base (fail-closed:
 *   surfaces NETWORK_ERROR rather than fabricating data).
 */
export function resolveApiBase(): string {
  if (typeof window !== 'undefined') return API_BASE;
  const upstream = process.env.API_UPSTREAM;
  if (upstream && /^https?:\/\//i.test(upstream)) {
    return `${upstream.replace(/\/+$/, '')}/api/v1`;
  }
  const configured = process.env.NEXT_PUBLIC_API_BASE;
  if (configured && /^https?:\/\//i.test(configured)) return configured;
  return API_BASE;
}

function apiFail(code: string, message: string, requestId = 'client', retryable = false): ApiFail {
  return { ok: false, error: { code, message, request_id: requestId, retryable } };
}

/**
 * 同源请求，永远返回 ApiResult<T>，从不抛出。
 * - 网络/中止 → NETWORK_ERROR（可重试）
 * - 非 JSON → MALFORMED_RESPONSE
 * - HTTP 错误带信封 → 保留服务端 code / message / request_id / retryable
 * - HTTP 错误无信封 → HTTP_<status>
 */
export async function apiRequest<T>(path: string, init?: RequestInit): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(`${resolveApiBase()}${path.startsWith('/') ? path : `/${path}`}`, {
      ...init,
      credentials: 'include',
      cache: 'no-store',
      headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return apiFail('NETWORK_ERROR', `当前离线或无法连接服务：${detail}。请检查网络后重试。`, 'client', true);
  }

  let body: unknown;
  try {
    body = await res.json();
  } catch {
    // 网关/上游不可用时常返回 HTML 错误页，这不是「空业务结果」，要单独区分
    if (res.status >= 500) {
      return apiFail(
        'UPSTREAM_UNAVAILABLE',
        `上游服务未响应（HTTP ${res.status}），请确认 GCOS API 已启动`,
        'client',
        true,
      );
    }
    return apiFail(
      'MALFORMED_RESPONSE',
      `服务返回了无法解析的响应（HTTP ${res.status}）`,
      'client',
      false,
    );
  }

  if (res.ok) {
    // 成功响应统一归一化为 ApiOk<T>：
    //  - 新控制器返回统一信封 {ok:true,data,request_id}（OkResponse），原样返回；
    //  - 历史买家端点（如 /buyer/session 等）只返回裸对象：在此包装成
    //    {ok:true,data:body,request_id}，避免调用方读取 .data 时得到 undefined。
    const raw = body as Record<string, unknown> | null;
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      if (raw.ok === true) return body as ApiResult<T>;
      const rid =
        typeof raw.request_id === 'string'
          ? raw.request_id
          : typeof raw.requestId === 'string'
            ? raw.requestId
            : 'server';
      return { ok: true, data: raw as T, request_id: rid };
    }
    return { ok: true, data: body as T, request_id: 'server' };
  }

  // 失败信封：服务端 @gcos/shared `err()` 形状是 {error:{code,message,request_id,retryable}}
  // （不含 ok:false），而前端 ApiFail 约定 ok:false + error。两种形状都接受，
  // 只要 error.code 存在就保留服务端语义码，绝不退化成 HTTP_<status>。
  const envelope = body as
    | {
        ok?: boolean;
        error?: { code?: string; message?: string; request_id?: string; retryable?: boolean };
      }
    | null;
  if (envelope && typeof envelope === 'object' && envelope.ok !== true && envelope.error?.code) {
    return {
      ok: false,
      error: {
        code: envelope.error.code,
        message: envelope.error.message || `请求失败（HTTP ${res.status}）`,
        request_id: envelope.error.request_id || 'client',
        // 4xx 是确定性客户端/业务失败：即使服务端信信封标注 retryable，也不得重试。
        retryable: res.status < 500 && res.status !== 429 ? false : (envelope.error.retryable ?? true),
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

/** 4xx（除 429）与业务错误为确定性失败，不重试；5xx/429/网络错误最多重试 MAX_API_RETRIES 次。 */
export function shouldRetry(failure: ApiFail): boolean {
  const code = failure.error.code;
  if (code === 'NETWORK_ERROR' || code === 'UPSTREAM_UNAVAILABLE' || code === 'HTTP_429') return true;
  if (/^HTTP_5\d\d$/.test(code)) return true;
  // 未知/业务错误一律不重试，即使信封误标 retryable（fail closed）。
  return false;
}

/** 只读请求的统一重试入口；写操作不得走这里，避免非幂等重复提交。 */
export async function apiGetWithRetry<T>(path: string, retries = MAX_API_RETRIES): Promise<ApiResult<T>> {
  let result = await apiRequest<T>(path, { method: 'GET' });
  for (let attempt = 0; attempt < retries && !result.ok && shouldRetry(result); attempt += 1) {
    result = await apiRequest<T>(path, { method: 'GET' });
  }
  return result;
}

export const apiGet = <T>(path: string) => apiGetWithRetry<T>(path);

export const apiPost = <T>(path: string, body?: unknown, headers?: Record<string, string>) =>
  apiRequest<T>(path, {
    method: 'POST',
    body: body === undefined ? undefined : JSON.stringify(body),
    headers,
  });

export const apiPatch = <T>(path: string, body?: unknown) =>
  apiRequest<T>(path, {
    method: 'PATCH',
    body: body === undefined ? undefined : JSON.stringify(body),
  });

export const apiPut = <T>(path: string, body?: unknown) =>
  apiRequest<T>(path, {
    method: 'PUT',
    body: body === undefined ? undefined : JSON.stringify(body),
  });

export const apiDelete = <T>(path: string, body?: unknown) =>
  apiRequest<T>(path, {
    method: 'DELETE',
    body: body === undefined ? undefined : JSON.stringify(body),
  });

/** 双提交 CSRF：读取可读半 cookie，写请求必须以 x-csrf-token 头回传。 */
export function csrfHeaders(): Record<string, string> {
  if (typeof document === "undefined") return {};
  const match = document.cookie.match(/(?:^|;\s*)gcos_csrf=([^;]+)/);
  return match ? { "x-csrf-token": decodeURIComponent(match[1]) } : {};
}

/**
 * 买家会话 CSRF：BuyerCsrfGuard 要求 x-csrf-token 与可读半 gcos_buyer_csrf cookie
 * 双提交匹配（且同源 Origin/Referer）。买家购物车等写端点用本函数，
 * 不得误用商户的 csrfHeaders()（读取 gcos_csrf）。
 */
export function buyerCsrfHeaders(): Record<string, string> {
  if (typeof document === "undefined") return {};
  const match = document.cookie.match(/(?:^|;\s*)gcos_buyer_csrf=([^;]+)/);
  return match ? { "x-csrf-token": decodeURIComponent(match[1]) } : {};
}

/** 带路径参数的请求构造器，缺失参数会显式抛错而不是拼出错误 URL。 */
export function endpoint(template: string, params?: Record<string, string | number>) {
  return params ? fillPath(template, params) : template;
}

export { API_PATHS, type ApiOperation };

export function isApiOk<T>(r: ApiResult<T>): r is ApiOk<T> {
  return r.ok === true;
}
