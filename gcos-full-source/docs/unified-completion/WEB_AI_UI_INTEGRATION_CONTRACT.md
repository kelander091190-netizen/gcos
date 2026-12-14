# Web AI UI 集成契约

本契约供网页版 AI 独立开发正式 UI 使用。所有 API、字段、状态、权限只能来自当前源码/PRD/契约附件；不得自行发明。

## 1. 机器契约入口

```text
API_BASE: /api/v1
WEB_PROXY: /api/:path* -> API_UPSTREAM/api/:path*
BUILD_REQUIREMENT: API_UPSTREAM=http://127.0.0.1:3102 (隔离)
OPENAPI_JSON: contracts/openapi.json
OPENAPI_YAML: contracts/openapi.yaml
TS_TYPES: contracts/dto-types.ts (85 interfaces)
ROUTE_MANIFEST: contracts/route-manifest.csv (77 rows)
PAGE_API_MAPPING: contracts/page-api-mapping.csv (201 rows)
RBAC_PAGE: contracts/rbac-page-matrix.csv (77 rows)
RBAC_API: contracts/rbac-api-matrix.csv (276 rows)
ERROR_CATALOG: contracts/error-catalog.json (90 codes)
BLOCK_REGISTRY: contracts/block-registry.json (54 types)
EVIDENCE_HASHES: contracts/evidence_manifest.sha256
```

## 2. 请求封装

```ts
fetch(`${base}${path.startsWith('/') ? path : `/${path}`}`, {
  credentials: 'include',
  headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
  cache: 'no-store',
});
```

成功信封：`{ ok: true, data: T, request_id: string }`；失败信封：`{ ok: false, error: { code, message, request_id, retryable, details? } }`。

## 3. 三端会话与权限

| 端 | 凭据 | 写操作要求 | 前端禁止 |
| --- | --- | --- | --- |
| 商户后台 | `gcos_session` | `credentials: include` | 自报 tenant/role |
| 平台后台 | `gcos_platform_session` | 与商户 cookie 隔离 | 复用商户 cookie |
| 买家/GUEST | buyer session + CSRF cookie | `x-csrf-token` | 本地推进支付/退款状态 |
| 公开站 | 匿名安全投影 | 只 GET 公开 API | 请求 draft/internal ID |

前端权限只做 UI 收敛；最终由后端 Guard、权限位与 RLS 执行。跨租户客户端字段 `tenantId/buyerId/内部 orderId` 一律不得作为授权依据。

## 4. 页面与 API 映射

页面路由全量见 `COMPLETE_FRONTEND_ROUTE_AND_PAGE_INVENTORY.md` 与 `contracts/route-manifest.csv`；201 行页面—API 依赖见 `contracts/page-api-mapping.csv`。UI 开发必须以这两份文件为唯一页面范围。

## 5. 错误码目录（90）

| 来源 | 错误码 |
| --- | --- |
| shared | AUTH_INVALID_CREDENTIALS, AUTH_RATE_LIMITED, CART_MERCHANT_MISMATCH, CART_VERSION_CONFLICT, FILE_QUARANTINED, INTERNAL_ERROR, NOT_FOUND, NOT_SUPPORTED, PAYMENT_STATE_CONFLICT, POLICY_NOT_ALLOWED, PRICE_CHANGED, QUOTE_ALREADY_CONSUMED, QUOTE_AMOUNT_MISMATCH, QUOTE_EXPIRED, QUOTE_IDEMPOTENCY_CONFLICT, REFUND_NOT_ALLOWED, TENANT_ACCESS_DENIED, VALIDATION_ERROR |
| api | AUTH_ACCOUNT_LOCKED, AUTH_EMAIL_CONFLICT, AUTH_INVALID_CREDENTIALS, AUTH_RATE_LIMITED, AUTH_SESSION_EXPIRED, AUTH_TOKEN_EMAIL_MISMATCH, AUTH_TOKEN_EXPIRED, AUTH_TOKEN_INVALID, AUTH_UNAUTHENTICATED, CSRF_INVALID, FILE_ACCESS_DENIED, FILE_INVALID_TYPE, FILE_NOT_DOWNLOADABLE, FILE_NOT_FOUND, FILE_NOT_READY, FILE_NO_VERSION, FILE_TOO_LARGE, INTERNAL_ERROR, LIFECYCLE_FORBIDDEN, LIFECYCLE_LEGAL_HOLD, LIFECYCLE_RETENTION_BASIS_REQUIRED, LIFECYCLE_STATE_CONFLICT, MERCHANT_SUSPENDED, MFA_CODE_INVALID, MFA_ENROLLMENT_REQUIRED, MFA_NOT_ENABLED, MFA_RECOVERY_DECISION_INVALID, MFA_RECOVERY_EMAIL_TOKEN_MISMATCH, MFA_RECOVERY_NOT_APPROVED, MFA_RECOVERY_REASON_REQUIRED, MFA_RECOVERY_REQUEST_EXPIRED, MFA_RECOVERY_REQUEST_INVALID, MFA_RECOVERY_REQUEST_NOT_REVIEWABLE, MFA_RECOVERY_SELF_APPROVAL, MFA_STEP_UP_CONTEXT_MISMATCH, MFA_STEP_UP_EXPIRED, MFA_STEP_UP_FAILED, MFA_STEP_UP_INVALID, MFA_STEP_UP_REPLAY, MFA_STEP_UP_REQUIRED, MFA_STEP_UP_UNAUTHENTICATED, MFA_STEP_UP_UNAVAILABLE, NOT_FOUND, NOT_SUPPORTED, ORDER_ENTITLEMENT_MISSING, ORDER_FILE_UNSAFE, ORDER_INVALID_ACCESS, ORDER_NOT_FOUND, ORDER_NOT_PAID, ORDER_NO_DELIVERABLE_FILE, ORDER_PAYMENT_DISABLED, ORDER_PRODUCT_MISMATCH, ORDER_PRODUCT_NOT_FOUND, ORDER_PRODUCT_NOT_PUBLISHED, ORDER_STATE_CONFLICT, ORDER_STORE_NOT_FOUND, ORDER_STORE_NOT_PUBLIC, PLATFORM_FORBIDDEN, PLATFORM_INVALID_STATUS, PLATFORM_REASON_REQUIRED, PLATFORM_TENANT_NOT_FOUND, PLATFORM_UNAUTHENTICATED, PRODUCT_INVALID_MONEY, PRODUCT_INVALID_STATE, PRODUCT_NOT_FOUND, QUOTE_AMOUNT_MISMATCH, QUOTE_IDEMPOTENCY_CONFLICT, STORE_LIMIT_REACHED, STORE_SLUG_CONFLICT, TENANT_ACCESS_DENIED, VALIDATION_ERROR, WEBSITE_BLOCK_INVALID, WEBSITE_LIMIT_REACHED, WEBSITE_NOT_FOUND, WEBSITE_NO_PUBLISH, WEBSITE_PAGE_NOT_FOUND, WEBSITE_PRODUCT_INVALID, WEBSITE_PUBLISH_FAILED, WEBSITE_RELEASE_NOT_FOUND, WEBSITE_SLUG_CONFLICT, WEBSITE_THEME_INVALID |

错误处理：401 跳对应登录；403 显示权限不足；404 不泄露资源存在性；409/422 重新拉取权威状态；429 退避；500 显示 request_id；Mock/Memory/NOOP/BLOCKED 必须如实标注。

## 6. UI 状态机约束

- 每页必须有 loading、empty、error、permission-denied、success 与 responsive 状态。
- 金额、手续费、佣金、结算金额只展示服务端返回值。
- `fact.to` 是唯一履约出口；点击支付不等于 paid。
- 退款 422、服务履约空数组、ClamAV 无结果、Risk 空评分不得显示为成功/安全/无风险。
- W3 未知 block 类型 fail-closed；发布版本 immutable。
- 敏感 token/digest/身份资料不进 URL、localStorage、sessionStorage 或日志。

## 7. W3 UI 契约

唯一内核：Website/Page/Block/Renderer/Version/Release/Publish；54 个注册 block 类型见 `contracts/block-registry.json`。D2 全矩阵（嵌套拖放、参考线、响应式 Token、键盘顺序）当前 `UNVERIFIED`，不得宣称完成。

## 8. 验收

```text
UI_CONTRACT_SOURCE: CURRENT_SOURCE_EXTRACTED
RUNTIME_E2E_RERUN: NOT_PERFORMED
UNVERIFIED_NOT_UPGRADED: YES
COMMERCIAL_RELEASE: NOT_READY
```
