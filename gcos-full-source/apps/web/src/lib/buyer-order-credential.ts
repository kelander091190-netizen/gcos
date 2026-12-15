/**
 * 买家订单访问凭据（accessToken）的浏览器内短期传递。
 *
 * 契约：`POST /buyer/checkout` 成功时服务端**只返回一次**订单 accessToken；
 * 后续 `POST /public/orders/:orderNo/query` 与 `/download-url` 才能在 body 中携带它。
 *
 * 安全边界：
 *  - 只写入 sessionStorage（关闭标签页即失效），键名包含 orderNo；
 *  - 绝不写入 URL、localStorage、console、日志、埋点或任何持久化数据表；
 *  - 读取失败/存储不可用时返回 null，由调用方走 fail-closed 中性态；
 *  - 支付成功后立即清理该订单的凭据。
 */

const KEY_PREFIX = "gcos:buyer-order-access:";

export function orderAccessTokenKey(orderNo: string): string {
  // orderNo 来自服务端，编码后仅作为键名片段，不作为凭据值。
  return `${KEY_PREFIX}${encodeURIComponent(orderNo)}`;
}

export function readOrderAccessToken(orderNo: string): string | null {
  if (!orderNo) return null;
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return null;
    const value = window.sessionStorage.getItem(orderAccessTokenKey(orderNo));
    return value && value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

/**
 * 写入订单凭据。token 必须是非空字符串；缺失（例如幂等重放）时不写空值、不伪造。
 * @returns 是否成功写入
 */
export function writeOrderAccessToken(orderNo: string, token: unknown): boolean {
  if (!orderNo || typeof token !== "string" || token.length === 0) return false;
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return false;
    window.sessionStorage.setItem(orderAccessTokenKey(orderNo), token);
    return true;
  } catch {
    return false;
  }
}

export function clearOrderAccessToken(orderNo: string): void {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return;
    window.sessionStorage.removeItem(orderAccessTokenKey(orderNo));
  } catch {
    // 存储不可用时无需额外动作：凭据本来就不存在。
  }
}
