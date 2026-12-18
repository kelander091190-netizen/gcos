# 07_API_CHANGES — API 契约与错误码变更

## 1. 向后兼容的附加字段

| 端点/DTO | 变化 | 兼容性 |
|---|---|---|
| `StepUpChallengeDto`（商户侧 Step-up challenge） | 新增可选 `requestBody?: Record<string, unknown>` | 省略时按旧 unbound Ticket 处理，既有前端无需改动 |
| `PlatformStepUpChallengeDto`（平台侧 Step-up challenge） | 新增可选 `requestBody?: Record<string, unknown>` | 同上 |
| `mfa-enforcement.interceptor.ts` | `stepUp.consume()` 传入 `req.body` 以校验已绑定票据 | 未绑定票据不受影响 |

请求体绑定使用稳定序列化 + SHA-256 指纹，排除 `stepUpToken` / `mfaCode` / `code` / `confirmPassword` / `requestBody` / `requestBinding` 等控制字段。

## 2. 新增错误码语义

| 错误码 | 触发条件 | 安全语义 |
|---|---|---|
| `MFA_STEP_UP_BINDING_MISMATCH` | 已绑定 Ticket 的实际 `req.body` 与签发时指纹不一致 | fail-closed，403，不消费票据 |
| `ACCOUNT_CLOSURE_SCOPE_INVALID` | 关闭校验时 tenantId/userId 为空 | fail-closed，避免空 GUC 导致 RLS 计数为 0 |
| `ACCOUNT_CLOSURE_SELLER_OPEN_ORDERS` | 商户作为卖家仍有未完成订单 | 结构化错误码，不被 AllExceptionsFilter 降级 |
| `ACCOUNT_CLOSURE_SELLER_OPEN_REFUNDS` | 商户作为卖家仍有未结退款 | 同上 |
| `ACCOUNT_CLOSURE_SELLER_OPEN_DISPUTES` | 租户内存在未结争议 | 同上 |
| `ACCOUNT_CLOSURE_SELLER_OPEN_FULFILLMENT` | 履约未完成 | 同上 |
| `ACCOUNT_CLOSURE_SELLER_OPEN_SETTLEMENTS` | 结算申请未结 | 同上 |
| `ACCOUNT_CLOSURE_LEGAL_HOLD` | 账户存在 legal hold 或 retention basis | 同上；不执行 purge |

原有 `ACCOUNT_CLOSURE_OPEN_ORDERS`（买家侧）语义保持不变。

## 3. 审计字段

- 新增 `MFA_STEP_UP_TICKET_ISSUED` / `MFA_STEP_UP_TICKET_CONSUMED` 事件，写入真实 `auth_security_event`，含 `result`（SUCCESS/DENIED）、`reason`、`binding`（BOUND/UNBOUND）、`operation`、`scope`、`role`、`tenantId`、`expiresAt` 等 metadata。
- 审计 sink 可选：单元测试使用 fake 时不影响安全判定；Nest 运行时注入真实 `AccountSecurityService`。

## 4. 未改的契约

- 支付状态机、intent 白名单、退款语义、`fact.to` 唯一履约出口未改。
- OpenAPI 基础路径、82 页面 / 276 operations 等前端交接基线未重建；新增字段为可选附加，不影响既有 operations。
- 未新增真实 Provider 端点，未把 Mock 端点标为真实能力。

## 5. 契约一致性验证

- `merchant_review_decision` operation 在 `mfa-policy.ts:40`、`high-risk-operation.registry.ts:278`、`platform-operations.controller.ts:105` 三处一致；专项测试通过。
- API 全量测试与 Web 全量测试通过（见 `08_TEST_REPORT.md`）。
