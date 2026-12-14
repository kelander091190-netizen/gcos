> **UPDATED VERSION — 2026-12-03 — GCOS-MVP05-REFUND-FOUNDER-DECISION-ARCHIVE-001**
> Supersedes: `GCOS_MVP05_REFUND_LIFECYCLE_DESIGN_AND_CHANGE_PROPOSAL_001/REFUND_API_CONTRACT.md` (SHA-256 `0b1a09ac421d38ba6f839fc86003d639a0a8e19c4228e3fe2f071d170998876d`).
> 原始版本保留于原目录，未覆盖、未删除。本版依据创始人已批准 DR-REF-001…013 更新；批准 ≠ 实施授权。
> 实施授权 PENDING；不授权 SQL/Migration/数据库/Provider/真实资金/生产变更。

# Refund HTTP API Contract — GCOS-MVP05-REFUND-LIFECYCLE-DESIGN-AND-CHANGE-PROPOSAL-001

生成时间：2026-12-03
性质：**设计完成，未实现**。所有端点为提案；无一个端点当前存在于源码。遵循现有 Guard 模式：`SessionGuard`（商户 tenant 从 session 派生）、`BuyerSessionGuard + BuyerCsrfGuard + RateLimitGuard`、`PlatformGuard + RequirePlatform`。响应统一 `ok(data, requestId)` 包装。

## 0. 通用约定

- 路径前缀：买家申请 `POST /orders/{orderId}/refund-requests`（PAY-008，已批准 DR-REF-010=A）、商户只读 `/refunds`（SessionGuard，无审批）、平台 `/platform/refunds`。
- 幂等请求头：`Idempotency-Key`（买家申请必填，格式校验沿用 `assertIdempotencyKey`）。
- tenant 边界：商户端点 tenant 只从 `req.auth.tenantId` 派生，**禁止从 query/body 接受 tenantId**；平台端点跨租户只读/处置均重新校验权限位并写平台审计。
- 错误码：
  - **必须复用冻结词表已有成员**：`REFUND_NOT_ALLOWED`（`packages/shared/src/response.ts:23`、`packages/contracts/src/response.ts:36`、`error-codes.test.ts:53`），对应"订单不可退/申请不被允许"场景。不得另造同义码（原拟 `REFUND_ORDER_NOT_REFUNDABLE` 撤销，改用此码）。
  - 账务层既有：`REVERSAL_LIMIT_EXCEEDED`（复用，不改）。
  - 新增（需单独在词表登记，不改冻结语义）：`REFUND_AMOUNT_INVALID`、`REFUND_DUPLICATE`、`REFUND_STATE_CONFLICT`、`REFUND_LEDGER_STATE_MISMATCH`、`REFUND_FORBIDDEN`、`REFUND_NOT_FOUND`、`REFUND_EVIDENCE_INVALID`、`REFUND_PROVIDER_UNAVAILABLE`（Mock 通道不适用）。
- **冻结 P0 契约对齐**：`docs/07_OPENAPI_P0.yaml:326-341` 已定义 `POST /orders/{orderId}/refund-requests`（`processPayment_008` / PAY-008，`RefundRequest={reason, amount}`，响应 202，带 `IdempotencyKey` 参数）。本设计 §1 的买家申请端点必须与之一致：
  - 优先采用冻结 P0 路径与 operationId `processPayment_008`，请求体字段名 `reason`/`amount`（而非本设计初稿的 `amountMinor`/`reasonCode`），以 `Money` 结构表达金额与币种；
  - 成功响应采用 202（Accepted，对应 REQUESTED 异步受理），而非 201；
  - 不可退场景返回 422 + `REFUND_NOT_ALLOWED`（冻结 P0 已定义 422 响应）；
  - **【已批准 DR-REF-010=A】采用方案 A（复用 PAY-008）**；契约冲突由 `ADR_REF_010_PAY008_M1A2_CONFLICT.md` 以契约分层解释正式解决（M0 骨架启用，M1-A.2 冻结子集不变，PAY-SM 仍冻结）。方案 B（`POST /buyer/refunds`）不采用，仅作历史记录保留。批准 ≠ 实施授权。
- 所有写操作写 append-only 审计（actor/tenant/refundId/from→to/reason/evidence/requestId）。
- Mock 标识：响应含 `is_mock_refund`；真实 Provider 未授权前所有退款为 Mock，UI/API 必须显示 `MOCK_REFUND`，不得宣称真实资金。

## 1. 买家提交退款申请

**✅ 已批准方案 A（复用 PAY-008，DR-REF-010=A）**：
- `POST /orders/{orderId}/refund-requests`（`operationId: processPayment_008`，PAY-008）— Guards: `BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard`；Header `Idempotency-Key`。
- 请求：`RefundRequest = { reason, amount: Money }`（M0 骨架 schema，`docs/07_OPENAPI_P0.yaml:581-586`）；orderItemId 由服务端从 order 派生，不放入 body。
- 认证/授权：买家凭证 + token→订单绑定；服务端派生 tenant/orderId/orderItemId（DR-REF-011：只传 refundId，累计额服务端算）。
- 响应 **202**：`{ refundId, status:'REQUESTED', amount, orderId, orderItemId, isMockRefund, createdAt }`。PAY-008 **仅受理进入 REQUESTED**，后续由独立退款状态机驱动（ADR-REF-010 §5）。
- 错误：422 + `REFUND_NOT_ALLOWED`（不可退）；`REFUND_AMOUNT_INVALID` / `REVERSAL_LIMIT_EXCEEDED`。
- 幂等：同 `(tenantId, orderItemId, idempotencyKey)` 返回首次 refundId；审计 `BUYER_REFUND_REQUESTED`。

**方案 B（历史保留，不采用）**：`POST /buyer/refunds` 独立通道备选；DR-REF-010=A 已确定采用 PAY-008，方案 B 不实施，原文保留于 `GCOS_MVP05_REFUND_LIFECYCLE_DESIGN_AND_CHANGE_PROPOSAL_001/REFUND_API_CONTRACT.md`。

## 2. 买家查询退款状态

- `GET /buyer/refunds/:refundId` — Guards: `BuyerSessionGuard, BuyerCsrfGuard`。
- 参数：`refundId`（路径）、`orderNo + accessToken`（Query，用于二次确认本人订单）。
- 响应 200：`{ refundId, status, amountMinor, currency, refundableRemainingMinor, statusHistory:[{from,to,at,reason}], isMockRefund, providerRefundReference?(脱敏), createdAt, updatedAt }`。
- 授权：refundId 必须属于 token 解析的订单，否则 `REFUND_FORBIDDEN`（不泄露存在性用 `REFUND_NOT_FOUND`）。
- 审计：读操作不写业务审计（可选安全日志）。

## 3. 商户查询关联订单退款

- `GET /refunds` — Guards: `SessionGuard`（tenant 从 session 派生）。
- Query：`orderNo?`、`status?`、`from?`、`to?`、`page/pageSize?`。
- 响应 200：分页 `{ items:[{refundId, orderNo, status, amountMinor, currency, createdAt}], page, pageSize, total }`，**仅本 tenant 订单**。
- 幂等：只读无需；错误 `REFUND_NOT_FOUND`（越权统一，不暴露跨租户存在）。
- 审计：平台/商户敏感查询写 `REFUND_QUERY_AUDIT`（可配置）。

## 4. 商户处理退款申请（需授权）

- **【已批准 DR-REF-001=A：仅平台审批】商户退款决策端点不开放**。`POST /refunds/:refundId/decision` 与权限位 `refund:decide` **不实施、不提供**；任何商户审批请求返回 403（`REFUND_FORBIDDEN`）。所有批准/拒绝统一走 §5 平台端点。
- 商户仍保留**只读**能力：`GET /refunds` 查询关联订单退款（§3），便于客服对账，但无审批权限。
- （历史保留：原草案 API 形态见原始版本，本版按 DR-REF-001=A 删除商户审批端点。）

## 5. 平台处理退款

- `POST /platform/refunds/:refundId/decision` — Guards: `PlatformGuard + RequirePlatform('platform:refund:decide')`。
- 请求/响应/幂等/审计同 §4，actor 为平台 session tokenHash；跨租户操作必须写平台审计。

## 6. 退款确认（进入执行）

- `POST /platform/refunds/:refundId/submit` — Guards: `PlatformGuard + RequirePlatform('platform:refund:submit')`（或授权 Worker 内部 token）。
- 请求：`{ expectedGeneration, providerRefundReference?, channel:'MOCK' }`；**【DR-REF-004=A】v1 仅 Mock 退款**，REAL 通道未授权、一律拒绝。
- 授权：仅 `APPROVED` 状态；额度已预留；渠道校验。
- 响应 200：`{ refundId, status:'PROCESSING', providerRefundReference, isMockRefund }`。
- 幂等：同 refundId 重复 submit 返回首此 PROCESSING 结果（不重复向 Provider 提交）。
- 审计：`PLATFORM_REFUND_SUBMITTED`。

## 7. 退款拒绝

- `POST /platform/refunds/:refundId/reject`（平台，权限位 `platform:refund:decide`）。**【DR-REF-001=A】商户拒绝端点不开放**（见 §4）。
- 请求：`{ reasonCode, expectedGeneration }`；`reasonCode` 必填。
- 响应 200：`{ refundId, status:'REJECTED' }`；释放预留额度。
- 幂等 CAS；审计 `REFUND_REJECTED`。

## 8. 退款执行结果查询 / 确认

- `GET /platform/refunds/:refundId/result` — Guards: `PlatformGuard + RequirePlatform('platform:refund:read')`。
- 响应：`{ refundId, status, providerStatus, evidenceDigest, ledgerPostingKind, entitlementRevoked, isMockRefund, updatedAt }`；`ledgerPostingKind` 取自 `postRefundSucceeded` 的 PostingResult，便于对账。
- 内部 Webhook/Worker 回调端点（Provider 未来接入）：不属于本阶段公开 API，需 PAY-EI 冻结语义评估后另案设计；v1 仅 Mock 通道，无此端点。

## 9. 取消与 UNKNOWN 恢复

- `POST /buyer/refunds/:refundId/cancel` — 仅 `REQUESTED/APPROVED`（未提交 Provider）；幂等 CAS；释放预留。
- `POST /platform/refunds/:refundId/resolve-unknown` — Guards: `PlatformGuard + RequirePlatform('platform:refund:resolve')`，**仅平台专属人员（DR-REF-006）**；请求 `{ resolution:'SUCCEEDED'|'FAILED', evidenceSha256, reasonCode, expectedGeneration }`；强制权威证据 + SHA-256 校验；拒绝无证据恢复；**24h 为处理目标，不因超时自动改变状态**；审计 `REFUND_UNKNOWN_RESOLVED`。

## 10. 契约落地边界

- 本契约**不创建**任何无权限校验的管理接口：每个平台端点均有 `RequirePlatform` 权限位，每个商户端点有 SessionGuard + 租户派生，每个买家端点有 BuyerSessionGuard + CSRF + token 订单绑定。
- 现有 Controller 无 refund 端点（基线 §1）；上述均为提案，需实施授权后新建 `refund.controller.ts` / `buyer-refund.controller.ts` / `platform-refund.controller.ts`。
- 不得复用 PAY-SM 冻结退款事件；退款业务状态独立存储（Migration 0025）。
