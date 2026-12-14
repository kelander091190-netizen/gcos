# 11 错误码与异常处理目录

## 1. 响应信封

成功：`{ ok: true, data: T, request_id: string }`
失败：`{ ok: false, error: { code, message, request_id, retryable, details? } }`

JSON Schema：`schemas/ok-envelope.schema.json`、`schemas/error-envelope.schema.json`。

## 2. 错误码总量

从当前源码提取：

- `@gcos/shared` 冻结错误码：18 个（`packages/shared/src/response.ts`）。
- API 侧扩展错误码：81 个（`apps/api/src/common/api-error.ts`）。
- 合并去重：90 个，机器清单见 `evidence/error_codes_raw.json`。

## 3. 全局 HTTP 映射

`AllExceptionsFilter` 当前行为：

| 触发 | HTTP | code | retryable | 前端处理 |
| --- | --- | --- | --- | --- |
| `HttpException` 400 | 400 | `VALIDATION_ERROR`（除非结构化 envelope 保留原 code） | false | 表单字段级提示，不重试原样请求 |
| 未认证 / 无效会话 | 401 | 保留 guard/service envelope，如 `AUTH_UNAUTHENTICATED`、`PLATFORM_UNAUTHENTICATED`、`BUYER_SESSION_INVALID` | false | 清视图态，跳对应登录 |
| 无权限 | 403 | `PLATFORM_FORBIDDEN`、`TENANT_ACCESS_DENIED`、`OPS_FORBIDDEN` | false | 显示权限不足 |
| 未找到 / 反枚举 | 404 | `NOT_FOUND`、`ORDER_NOT_FOUND`、`PRODUCT_NOT_FOUND` | false | 不提示资源是否存在 |
| 冲突 | 409 | `QUOTE_IDEMPOTENCY_CONFLICT`、`CART_VERSION_CONFLICT`、`ORDER_STATE_CONFLICT` 等 | false | 刷新后按指引重试 |
| 业务规则拒绝 | 422 | `QUOTE_AMOUNT_MISMATCH`、`REFUND_AUTHORITATIVE_EVIDENCE_MISSING`、`VALIDATION_ERROR` | false | 显示具体业务前置条件 |
| 限流 | 429 | `AUTH_RATE_LIMITED`/`BUYER_CLAIM_RATE_LIMITED`/`HTTP_429` | true | 退避后重试 |
| 未处理异常 | 500 | `INTERNAL_ERROR` | false | 显示 request_id，允许有限重试 |
| 网络/解析失败 | 无 HTTP | `NETWORK_ERROR` / `MALFORMED_RESPONSE` / `HTTP_<status>` | true | 检查连接，有限重试 |

## 4. 分类目录

### 参数与验证

`VALIDATION_ERROR`、`PRODUCT_INVALID_MONEY`、`WEBSITE_THEME_INVALID`、`WEBSITE_BLOCK_INVALID`、`IDENTITY_EVIDENCE_INVALID`、`OPS_INVALID_INPUT`。

前端：展示字段级错误；不要自行“修正”金额/币种后重试。

### 认证与会话

`AUTH_INVALID_CREDENTIALS`、`AUTH_UNAUTHENTICATED`、`AUTH_SESSION_EXPIRED`、`AUTH_TOKEN_INVALID/EXPIRED`、`PLATFORM_UNAUTHENTICATED`、`BUYER_SESSION_*`。

前端：跳对应登录；platform 401 会清 cookie；不要静默沿用旧身份。

### 权限与租户

`PLATFORM_FORBIDDEN`、`TENANT_ACCESS_DENIED`、`ORDER_INVALID_ACCESS`、`FILE_ACCESS_DENIED`、`IDENTITY_ACCESS_DENIED`、`TEAM_OWNER_PROTECTED`。

前端：隐藏操作入口但不作为安全边界；收到错误后停止本轮操作。

### 业务状态冲突

`PAYMENT_STATE_CONFLICT`、`QUOTE_EXPIRED`、`QUOTE_ALREADY_CONSUMED`、`CART_VERSION_CONFLICT`、`CART_QUOTE_CONFLICT`、`ORDER_STATE_CONFLICT`、`REFUND_STATE_CONFLICT`、`OPS_STATE_CONFLICT`、`LIFECYCLE_STATE_CONFLICT`、`TEAM_INVITATION_CONFLICT`。

前端：重新拉取权威状态；不得本地推进状态。

### 持久化与依赖

`REFUND_AUTHORITATIVE_EVIDENCE_MISSING`、`ORDER_ENTITLEMENT_MISSING`、`FILE_NOT_READY`、`PROVIDER_NOT_CONFIGURED`、`PROVIDER_CAPABILITY_PENDING`、`IDENTITY_STORAGE_UNAVAILABLE`。

前端：显示 BLOCKED 与解除条件；不要显示“已完成”。

### Provider 与 Webhook

`PROVIDER_WEBHOOK_INVALID`、`PROVIDER_EVENT_DUPLICATE`、`PROVIDER_BINDING_REQUIRED`、`PROVIDER_TENANT_UNRESOLVED`。

前端：通常由服务端 webhook 处理；用户侧只展示观察态。

### 超时与网络

`NETWORK_ERROR`、`MALFORMED_RESPONSE`、`HTTP_429`、`HTTP_5xx`。

前端：依据 `retryable` 决定重试；最多有限次数并保留 request_id。

## 5. request_id 要求

前端所有错误态应展示/可复制 `request_id`。它来自 `RequestIdMiddleware`，是排障唯一关联键；不得生成本地伪 request_id 覆盖。
