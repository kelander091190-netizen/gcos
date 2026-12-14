/**
 * GCOS 错误目录 —— 依据 06_ERROR_CATALOG/error-catalog.json（去重 90 码）人工整理中文说明。
 * 前端必须按此分类呈现错误，并始终展示 request_id（11_ERROR_AND_EXCEPTION_CATALOG.md）。
 * 未知错误码不得猜测，统一走 UNKNOWN_ERROR 并以原码显示。
 */

export type ErrorCategory =
  | "auth"
  | "mfa"
  | "cart"
  | "csrf"
  | "file"
  | "lifecycle"
  | "merchant"
  | "order"
  | "payment"
  | "platform"
  | "policy"
  | "price"
  | "product"
  | "quote"
  | "refund"
  | "store"
  | "tenant"
  | "validation"
  | "website"
  | "system";

export interface ErrorMeta {
  category: ErrorCategory;
  /** 面向商户/运营的中文说明，不含内部实现细节 */
  message: string;
  /** 用户可采取的行动建议；无则为空 */
  action?: string;
}

export const ERROR_CATALOG: Record<string, ErrorMeta> = {
  // ---- 认证 ----
  AUTH_ACCOUNT_LOCKED: { category: "auth", message: "账户已被锁定。", action: "请稍后重试或联系平台支持解锁。" },
  AUTH_EMAIL_CONFLICT: { category: "auth", message: "该邮箱已被注册。", action: "请直接登录或使用其他邮箱。" },
  AUTH_INVALID_CREDENTIALS: { category: "auth", message: "邮箱或密码不正确。" },
  AUTH_RATE_LIMITED: { category: "auth", message: "尝试过于频繁，已被限流。", action: "请等待一段时间后再试。" },
  AUTH_SESSION_EXPIRED: { category: "auth", message: "登录会话已过期。", action: "请重新登录。" },
  AUTH_TOKEN_EMAIL_MISMATCH: { category: "auth", message: "令牌与邮箱不匹配。", action: "请使用收到邮件的邮箱完成验证。" },
  AUTH_TOKEN_EXPIRED: { category: "auth", message: "验证令牌已过期。", action: "请重新申请验证邮件。" },
  AUTH_TOKEN_INVALID: { category: "auth", message: "验证令牌无效。" },
  AUTH_UNAUTHENTICATED: { category: "auth", message: "尚未登录或凭据缺失。", action: "请先登录。" },
  // ---- MFA ----
  MFA_CODE_INVALID: { category: "mfa", message: "验证码不正确。" },
  MFA_ENROLLMENT_REQUIRED: { category: "mfa", message: "该操作要求先完成 MFA 绑定。", action: "请前往账户安全完成绑定。" },
  MFA_NOT_ENABLED: { category: "mfa", message: "当前账户未启用 MFA。" },
  MFA_RECOVERY_DECISION_INVALID: { category: "mfa", message: "恢复申请审批结论无效。" },
  MFA_RECOVERY_EMAIL_TOKEN_MISMATCH: { category: "mfa", message: "恢复邮件令牌与申请不匹配。" },
  MFA_RECOVERY_NOT_APPROVED: { category: "mfa", message: "恢复申请尚未获批准。" },
  MFA_RECOVERY_REASON_REQUIRED: { category: "mfa", message: "必须填写恢复原因。", action: "请补充说明后重新提交。" },
  MFA_RECOVERY_REQUEST_EXPIRED: { category: "mfa", message: "恢复申请已过期。" },
  MFA_RECOVERY_REQUEST_INVALID: { category: "mfa", message: "恢复申请无效。" },
  MFA_RECOVERY_REQUEST_NOT_REVIEWABLE: { category: "mfa", message: "该恢复申请当前不可审批。" },
  MFA_RECOVERY_SELF_APPROVAL: { category: "mfa", message: "不允许自我审批恢复申请。", action: "需由其他有权限的成员审批。" },
  MFA_STEP_UP_CONTEXT_MISMATCH: { category: "mfa", message: "二次验证上下文不匹配。" },
  MFA_STEP_UP_EXPIRED: { category: "mfa", message: "二次验证已过期。", action: "请重新完成二次验证。" },
  MFA_STEP_UP_FAILED: { category: "mfa", message: "二次验证失败。" },
  MFA_STEP_UP_INVALID: { category: "mfa", message: "二次验证凭据无效。" },
  MFA_STEP_UP_REPLAY: { category: "mfa", message: "二次验证凭据已被使用。" },
  MFA_STEP_UP_REQUIRED: { category: "mfa", message: "该操作需要二次验证。", action: "请完成 step-up 验证后重试。" },
  MFA_STEP_UP_UNAUTHENTICATED: { category: "mfa", message: "二次验证要求登录态。" },
  MFA_STEP_UP_UNAVAILABLE: { category: "mfa", message: "二次验证服务当前不可用。", action: "请稍后再试或联系支持。" },
  // ---- 购物车 ----
  CART_MERCHANT_MISMATCH: { category: "cart", message: "购物车与店铺不匹配。", action: "请重新从店铺页加入商品。" },
  CART_VERSION_CONFLICT: { category: "cart", message: "购物车已被其他操作修改。", action: "请刷新后重新提交。" },
  // ---- CSRF ----
  CSRF_INVALID: { category: "csrf", message: "请求安全校验失败。", action: "请刷新页面后重试。" },
  // ---- 文件 ----
  FILE_ACCESS_DENIED: { category: "file", message: "无权访问该文件。" },
  FILE_INVALID_TYPE: { category: "file", message: "文件类型不被允许。" },
  FILE_NOT_DOWNLOADABLE: { category: "file", message: "文件当前不可下载。" },
  FILE_NOT_FOUND: { category: "file", message: "文件不存在。" },
  FILE_NOT_READY: { category: "file", message: "文件尚未处理完成。", action: "请等待扫描与确认完成。" },
  FILE_NO_VERSION: { category: "file", message: "文件没有可用版本。" },
  FILE_QUARANTINED: { category: "file", message: "文件已被隔离，禁止下载。", action: "请重新上传合规文件。" },
  FILE_TOO_LARGE: { category: "file", message: "文件超出大小限制。" },
  // ---- 生命周期 ----
  LIFECYCLE_FORBIDDEN: { category: "lifecycle", message: "当前账户状态不允许该操作。" },
  LIFECYCLE_LEGAL_HOLD: { category: "lifecycle", message: "账户处于法律保留状态，操作被阻止。", action: "需先解除法律保留。" },
  LIFECYCLE_RETENTION_BASIS_REQUIRED: { category: "lifecycle", message: "必须提供数据保留依据。", action: "请补充保留依据后重试。" },
  LIFECYCLE_STATE_CONFLICT: { category: "lifecycle", message: "账户状态已变更，操作冲突。", action: "请刷新后重试。" },
  // ---- 商户 ----
  MERCHANT_SUSPENDED: { category: "merchant", message: "商户已被暂停，操作不可用。", action: "请通过工单联系平台处理。" },
  // ---- 订单 ----
  ORDER_ENTITLEMENT_MISSING: { category: "order", message: "订单权益记录缺失，无法交付。" },
  ORDER_FILE_UNSAFE: { category: "order", message: "订单关联文件未通过安全检查。" },
  ORDER_INVALID_ACCESS: { category: "order", message: "订单访问凭据无效。" },
  ORDER_NOT_FOUND: { category: "order", message: "订单不存在。" },
  ORDER_NOT_PAID: { category: "order", message: "订单尚未支付。" },
  ORDER_NO_DELIVERABLE_FILE: { category: "order", message: "该订单没有可交付文件。" },
  ORDER_PAYMENT_DISABLED: { category: "order", message: "该店铺当前未开放支付。", action: "请稍后再试或联系商户。" },
  ORDER_PRODUCT_MISMATCH: { category: "order", message: "订单与商品不匹配。" },
  ORDER_PRODUCT_NOT_FOUND: { category: "order", message: "订单对应商品不存在。" },
  ORDER_PRODUCT_NOT_PUBLISHED: { category: "order", message: "商品尚未发布，无法下单。" },
  ORDER_STATE_CONFLICT: { category: "order", message: "订单状态已变化，操作冲突。", action: "请刷新查看最新状态。" },
  ORDER_STORE_NOT_FOUND: { category: "order", message: "店铺不存在。" },
  ORDER_STORE_NOT_PUBLIC: { category: "order", message: "店铺当前未公开。" },
  // ---- 支付 ----
  PAYMENT_STATE_CONFLICT: { category: "payment", message: "支付状态冲突，无法继续。", action: "请刷新后查看最新支付结果。" },
  // ---- 平台 ----
  PLATFORM_FORBIDDEN: { category: "platform", message: "无平台操作权限。" },
  PLATFORM_INVALID_STATUS: { category: "platform", message: "目标状态不合法。" },
  PLATFORM_REASON_REQUIRED: { category: "platform", message: "必须填写操作理由。", action: "请补充理由后重试。" },
  PLATFORM_TENANT_NOT_FOUND: { category: "platform", message: "目标商户不存在。" },
  PLATFORM_UNAUTHENTICATED: { category: "platform", message: "平台后台登录态缺失。", action: "请重新登录。" },
  // ---- 策略 / 价格 ----
  POLICY_NOT_ALLOWED: { category: "policy", message: "当前政策不允许该操作。" },
  PRICE_CHANGED: { category: "price", message: "商品价格已变更。", action: "请刷新确认最新价格后再下单。" },
  // ---- 商品 ----
  PRODUCT_INVALID_MONEY: { category: "product", message: "金额格式或币种无效。" },
  PRODUCT_INVALID_STATE: { category: "product", message: "商品状态不允许该操作。" },
  PRODUCT_NOT_FOUND: { category: "product", message: "商品不存在。" },
  // ---- 报价 ----
  QUOTE_ALREADY_CONSUMED: { category: "quote", message: "报价已被使用。" },
  QUOTE_AMOUNT_MISMATCH: { category: "quote", message: "报价金额不一致。" },
  QUOTE_EXPIRED: { category: "quote", message: "报价已过期。", action: "请重新获取报价。" },
  QUOTE_IDEMPOTENCY_CONFLICT: { category: "quote", message: "幂等键冲突，报价重复提交。" },
  // ---- 退款 ----
  REFUND_NOT_ALLOWED: { category: "refund", message: "当前订单不满足退款条件。", action: "请查看冻结语义与证据要求。" },
  // ---- 店铺 ----
  STORE_LIMIT_REACHED: { category: "store", message: "已达套餐店铺数量上限。", action: "请升级套餐或关闭闲置店铺。" },
  STORE_SLUG_CONFLICT: { category: "store", message: "店铺标识已被占用。", action: "请更换标识。" },
  // ---- 租户 ----
  TENANT_ACCESS_DENIED: { category: "tenant", message: "无权访问该租户资源。" },
  // ---- 校验 ----
  VALIDATION_ERROR: { category: "validation", message: "提交内容未通过校验。", action: "请按提示修正字段。" },
  // ---- 建站 ----
  WEBSITE_BLOCK_INVALID: { category: "website", message: "区块配置不合法。" },
  WEBSITE_LIMIT_REACHED: { category: "website", message: "已达套餐站点数量上限。" },
  WEBSITE_NOT_FOUND: { category: "website", message: "站点不存在。" },
  WEBSITE_NO_PUBLISH: { category: "website", message: "站点尚未发布。" },
  WEBSITE_PAGE_NOT_FOUND: { category: "website", message: "页面不存在。" },
  WEBSITE_PRODUCT_INVALID: { category: "website", message: "站点关联商品无效。" },
  WEBSITE_PUBLISH_FAILED: { category: "website", message: "发布失败。", action: "请检查页面配置后重试。" },
  WEBSITE_RELEASE_NOT_FOUND: { category: "website", message: "发布版本不存在。" },
  WEBSITE_SLUG_CONFLICT: { category: "website", message: "站点标识已被占用。" },
  WEBSITE_THEME_INVALID: { category: "website", message: "主题配置不合法。" },
  // ---- 系统 ----
  INTERNAL_ERROR: { category: "system", message: "服务内部错误。", action: "请凭 request_id 联系支持。" },
  NOT_FOUND: { category: "system", message: "请求的资源不存在。" },
  NOT_SUPPORTED: { category: "system", message: "该能力当前不受支持。" },
};

/** 传输层自造码（服务端未返回错误信封时） */
export const TRANSPORT_ERRORS: Record<string, ErrorMeta> = {
  NETWORK_ERROR: { category: "system", message: "网络请求失败，服务可能不可达。", action: "请检查连接后重试。" },
  MALFORMED_RESPONSE: { category: "system", message: "服务返回内容无法解析。", action: "请重试或联系支持。" },
  UNKNOWN_ERROR: { category: "system", message: "发生未知错误。", action: "请凭 request_id 联系支持。" },
};

/**
 * 权限态识别：useApiList/useApiDetail 把错误格式化为 `CODE: ...`。
 * 页面据此把「无会话 / 无权限」从普通错误中分离，单独呈现权限态，
 * 而不是把它伪装成空列表或示例数据。
 */
const PERMISSION_CODES = new Set<string>([
  "BUYER_SESSION_INVALID", "BUYER_CSRF_INVALID",
  "AUTH_UNAUTHENTICATED", "AUTH_SESSION_EXPIRED",
  "PLATFORM_UNAUTHENTICATED", "PLATFORM_FORBIDDEN",
  "TENANT_ACCESS_DENIED", "LIFECYCLE_FORBIDDEN",
  "ORDER_INVALID_ACCESS", "FILE_ACCESS_DENIED",
  "HTTP_401", "HTTP_403",
]);

export function isPermissionDenied(error: string | null | undefined): boolean {
  if (!error) return false;
  const code = error.split(":")[0]?.trim() ?? "";
  return PERMISSION_CODES.has(code);
}

export function describeError(code: string, fallback?: string): ErrorMeta & { known: boolean } {
  const meta = ERROR_CATALOG[code] ?? TRANSPORT_ERRORS[code];
  if (meta) return { ...meta, known: true };
  if (code.startsWith("HTTP_")) {
    return { category: "system", message: fallback ?? `请求失败（${code}）`, known: false };
  }
  return { category: "system", message: fallback ?? `错误码 ${code}`, action: "请凭 request_id 联系支持。", known: false };
}

export const CATEGORY_LABEL: Record<ErrorCategory, string> = {
  auth: "认证",
  mfa: "二次验证",
  cart: "购物车",
  csrf: "安全校验",
  file: "文件",
  lifecycle: "账户生命周期",
  merchant: "商户状态",
  order: "订单",
  payment: "支付",
  platform: "平台权限",
  policy: "政策",
  price: "价格",
  product: "商品",
  quote: "报价",
  refund: "退款",
  store: "店铺",
  tenant: "租户边界",
  validation: "表单校验",
  website: "建站",
  system: "系统",
};
