# 16A — MVP-05 S2 Cart 幂等修正与 Quote 凭证边界（Q-A）决策补充

- 文档编号：`16A_MVP05_S2_QUOTE_BOUNDARY_Q_A_DECISION`
- 日期：2026-11-28
- 授权来源：创始人正式批准 `GCOS-MVP05-S2-CART-IDEMPOTENCY-AND-QUOTE-BOUNDARY-CORRECTION-001`
- 类型：决策补充（DECISION SUPPLEMENT），**DESIGN / BOUNDARY ONLY**
- 基线：`15_MVP05_S2_PERSISTENCE_AND_QUOTE_INTEGRITY_REPORT.md`、`15A_MVP05_S2_CART_MIGRATION_FINAL_DESIGN.md`、`15B_MVP05_S2_POSTGRES_REPOSITORY_PLAN.md`

## 0. 证据与保留原则

- 原始 `15`、`15A`、`15B` 文档**保持原样，不覆盖、不静默改写**；本文件是新增的独立决策补充记录。
- 本文件记录创始人对 15 号主报告未解决问题 **Q-01 / Q-02 / Q-03** 的正式裁决，以及由此产生的与 15A/15B 原设计的差异。
- 本文件不授权、不执行、不描述任何已完成的数据库变更；数据库运行态结论仍为 **未完成**。

## 1. 创始人裁决

| 编号 | 议题（15 号报告） | 裁决 | 执行含义 |
|---|---|---|---|
| Q-01 | `POST /carts` 是否必须校验 Quote Access token | **Q-A** | 不强制。Cart 创建不要求 token |
| Q-02 | Quote ID 是否等同于访问凭证 | **Q-A** | 否。Quote ID 只是引用，不是凭证 |
| Q-03 | 同 tenant/store/buyer 命中不同 Quote 的 active Cart | **15A §8 方案 A** | `existing.quoteId === dto.quoteId` 时幂等返回；不同时 HTTP 409 `CART_QUOTE_CONFLICT` |

授权明确禁止：修改冻结的 0013 Quote Access intent 白名单或 SQL 门面、新增凭证旁路、修改支付状态机/FeeCalculator、连库、执行 Migration 0014、切换 CartModule 到 PostgreSQL 适配器。

## 2. Q-A 凭证边界（必须遵守的产品语义）

1. **Cart 创建不验证 Quote Access token。** `POST /carts` 只接收 `buyerEmail` 与 `quoteId`；`quoteId` 用于定位服务端 Quote 快照并锚定 Cart，不构成访问授权。
2. **Quote ID 不是访问凭证。** 同租户内知道一个 active Quote 的 ULID 可以创建 Cart，但**不能**因此获得最终消费授权，也不能绕过凭证门禁。
3. **Cart 不是 Quote 消费授权。** 创建 Cart、向 Cart 加购、读取 Cart 或生成 Checkout 输入，均不代表凭证已通过安全验证；任何 UI/API 文档/日志不得把 Cart 状态描述为“已通过凭证安全验证”。
4. **Checkout / 最终消费必须由既有 `gcos_quote_order_finalize` 完成 Fail-Closed 门禁。** 该函数继续负责 Token 有效性、撤销状态（`revoked_at`）、凭证期限、租户边界、Quote 消费状态与首订单重放语义的校验。
5. **不得放行以下最终消费情形**：凭证已撤销、凭证已过期、租户不匹配、Quote 已消费或状态非 active、金额/快照不匹配。任何一项失败都必须拒绝，不得降级为成功。
6. **不得新增旁路逻辑或改动冻结门面。** 不修改 0013，不修改 `gcos_quote_access_lookup` / `gcos_quote_order_finalize` 的签名或 intent 白名单，不在 Cart 侧实现替代凭证校验。

> 上述边界是对 15 号报告中“Cart 链路无凭证门禁”缺口的**产品裁决**：缺口被明确限定为“Cart 阶段设计上不校验”，而非“Checkout 阶段不校验”。最终消费安全性仍由 0013 门面承担，且必须在后续 Checkout 实现/验收中验证。

## 3. Q-03 幂等修正（与 15A §8 的差异）

### 3.1 原设计

15A §8 记录：`findActiveByBuyer(tenant, store, buyer)` 命中条件不含 `quote_id`；建议方案 A 在命中时校验 `existing.quoteId === dto.quoteId`，冲突时返回 `QUOTE_IDEMPOTENCY_CONFLICT`（409）或 `VALIDATION_ERROR`，并标注“需创始人裁决”。

### 3.2 本次裁决后的最终语义

- 命中已有 active Cart 时：
  - `existing.quoteId === dto.quoteId`：按既有幂等语义返回原 Cart，不创建新 Cart，不改变版本、金额、商品快照。
  - `existing.quoteId !== dto.quoteId`：返回 **HTTP 409 + `CART_QUOTE_CONFLICT`**。
- **不静默替换**已有 Cart 的 Quote，不用新 Quote 的金额、商品、有效期或状态计算旧 Cart 的 `checkoutReady`，不返回旧 Cart 与新 Quote 混合的视图。
- 错误码与 15A 原文的差异：创始人明确指定 `CART_QUOTE_CONFLICT`，**取代**15A 中枚举的 `QUOTE_IDEMPOTENCY_CONFLICT` / `VALIDATION_ERROR` 建议。该码为 HTTP 409，与 `QUOTE_IDEMPOTENCY_CONFLICT`（Quote 创建幂等冲突）语义独立，不得混用。

### 3.3 错误码实现方式（不破坏冻结契约）

- `CART_QUOTE_CONFLICT` 采用项目既有的 **API-local 扩展模式**，加入 `apps/api/src/common/api-error.ts` 的 `ApiErrorCode`；`@gcos/shared` 的 `ERROR_CODES` 与 `@gcos/contracts` 的 `ERROR_CODES` 保持不变。
- 理由：共享/契约错误码集合被 `packages/shared/src/error-codes.test.ts` 与 `packages/contracts/src/open3-contract-sync.test.ts` 作为冻结集合校验；`api-error.ts` 头部已明确授权“API 侧加法扩展，不改冻结契约源”。
- CartService 的 HTTP 状态映射新增 `CART_QUOTE_CONFLICT → 409`；原有错误码状态保持不变。

## 4. 未改变的部分

- 单商户 Cart 边界、商品可售校验、服务端金额与商品快照来源、乐观并发 CAS、租户隔离、状态机、Checkout 只读输入。
- `POST /carts` 的 DTO 字段：`buyerEmail`、`quoteId`；**未新增** token 字段，也未把 `quoteId` 改名为凭证。
- 冻结 SQL/Migration 0001–0013（含 patch/down）、Payment、FeeCalculator、支付状态机、`/public/orders`。
- `CartModule` 仍绑定 `InMemoryCartRepository`；内存适配器**不是**生产持久化实现。

## 5. 本裁决不解决的问题

- 0014 Cart Migration 未获授权、未创建、未执行；数据库运行态未完成。
- PostgreSQL Repository 未实现，`CartModule` 未切换适配器。
- Checkout / `gcos_quote_order_finalize` 的最终消费门禁尚未由本轮代码实现或端到端验证；需在独立 Checkout 授权与数据库测试中验收。
- 已撤销凭证、凭证期限在 Cart 层不可见的问题按 Q-A **被接受为设计边界**，但必须在最终消费门禁处 Fail-Closed。

## 6. 结论

Q-A 与 15A §8 方案 A 已作为 2026-11-28 创始人冻结决定记录。Cart 阶段只做引用与幂等约束，不做凭证授权；凭证门禁唯一保留在既有 `gcos_quote_order_finalize`。本补充文档与 16 号实施报告共同构成本轮交付证据。
