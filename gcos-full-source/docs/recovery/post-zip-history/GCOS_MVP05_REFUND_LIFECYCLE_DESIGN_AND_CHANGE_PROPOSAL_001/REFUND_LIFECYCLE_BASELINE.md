# Refund Lifecycle Baseline — GCOS-MVP05-REFUND-LIFECYCLE-DESIGN-AND-CHANGE-PROPOSAL-001

生成时间：2026-12-03
任务性质：**只读基线核对 + 设计提案**。本文件不执行任何 SQL/Migration，不修改数据库、角色、权限或冻结源码。
基线来源：当前工作区源码与文档的一手核对；不重开已通过的 Buyer Checkout / PAY-SM / PAY-EI / Financial Ledger / MVP-05 Commerce E2E 验收。

## 0. 状态定义（严格区分，禁止混用）

| 状态 | 含义 | 判定依据 |
|------|------|----------|
| S1 源码存在 | 代码/DDL 文件存在且可读 | 文件路径 + 内容摘录 |
| S2 Migration 文件存在 | `infrastructure/db/*.sql` 中有对应 Up/Down 文件 | 文件路径 |
| S3 隔离测试库已执行 | 有隔离 PG16 运行态证据声明成功执行 | 运行验收报告 + lifecycle JSON |
| S4 权威 V2 台账已注册 | 冻结控制 SQL 的 registry seed 或正式 extension 在台账中登记 | 控制 SQL / extension 内容 |
| S5 生产环境已执行 | 生产库执行证据 | **本任务范围内无任何证据** |

任何"退款已实现"的表述都必须落到具体 S1–S5 状态，不得笼统宣称。

## 1. 退款相关源码盘点（S1）

全仓 `refund|Refund|REFUND|reversal` 搜索结果，退款相关生产源码集中在 Financial Ledger 模块：

| 文件 | 角色 | 关键能力 |
|------|------|----------|
| `apps/api/src/financial-ledger/domain/refund-policy.ts` | 纯领域策略 | `computeRefundTargets`（累计上限/费用分摊/取整）、`decideReversalAccount`（账务方向）、`buildReversalJournalDraft` |
| `apps/api/src/financial-ledger/services/refund-reversal.service.ts` | 领域门面 | `computeTargets()` / `decideAccounts()`，仅转发，无持久化 |
| `apps/api/src/financial-ledger/services/financial-ledger-posting.service.ts:137` | 写入口 | `postRefundSucceeded(input)`：锁 reversal state → 算 targets → 记 event → observation 或 reversal journal → upsert state |
| `apps/api/src/financial-ledger/ports/ledger-posting.port.ts:45` | 输入契约 | `PostRefundSucceededInput`（15 字段，含 refundId / cumulativeRefundMinor / providerRefundConfirmed / providerFundSource / providerEvidenceDigest） |
| `apps/api/src/financial-ledger/domain/idempotency.ts` | 幂等 | `refundEventIdempotencyKey({tenantId,refundId,providerRefundReference,status})` |

**缺口（S1 无证据）**：
- 无退款 Controller / HTTP 路由：`apps/api/src/**/*.controller.ts` 无 refund 端点（与上一轮 `REFUND_AND_LEDGER_INTEGRATION_REPORT.md:50` 一致）。
- 无退款单状态表 / Repository / Service（业务层）。
- 无退款申请 DTO、退款查询 DTO。
- 无退款 → entitlement revoke 写入代码。
- 冻结 `packages/contracts/src/payment.ts:15-17` 声明 M1-A.2 不实现退款；`payment-state-machine.ts:8,502-508` 将退款事件标为 UNSUPPORTED/rejected。**这些是冻结语义，本任务不修改。**

**冻结契约中已存在的退款相关定义（S1 设计层，非实现）**：
- `docs/07_OPENAPI_P0.yaml:326-341`：`POST /orders/{orderId}/refund-requests`（`operationId: processPayment_008`，PAY-008，"Create refund request (original currency/channel; idempotent)"，请求体 `RefundRequest`，响应 202/422），参数含 `IdempotencyKey`。`RefundRequest` schema 在 `:581-586`：`required: [reason, amount]`，`amount` 为 `Money`。
- `packages/shared/src/response.ts:23` 与 `packages/contracts/src/response.ts:36`：**`REFUND_NOT_ALLOWED` 已是冻结错误码词表成员**（`error-codes.test.ts:53` 断言）。本设计应复用该码，不自造同类语义码。
- `packages/contracts/src/payment.ts:15-17` 的 M1-A.2 不实现声明与上述 P0 端点定义并存：P0 是冻结 API 契约骨架，M1-A.2 是实现范围声明。二者不矛盾但需在实施时对齐（见 `REFUND_API_CONTRACT.md` §0 与 DR-REF-010）。
- `postRefundSucceeded()` 与 `RefundReversalService` 均无生产调用方：仅 `posting-services.test.ts:144` 等单测直接驱动；上一轮 E18/E19 由 E2E harness 直接调用服务验证。这是"服务层实现 + 运行态验证"与"生产入口缺失"的精确区分。

**账务层三项关键缺口（一手核对，见 DR-REF-011…013）**：
1. `cumulativeRefundMinor` / `providerRefundConfirmed` / `providerFundSource` / `arOutstandingMinor` / `rBPrev` / `rMPrev` 全部是 `PostRefundSucceededInput` 调用方传入字段（ports/ledger-posting.port.ts:45-60）；`postRefundSucceeded()` 内部**无 SUM、无退款明细表查询**，只校验 digest 格式。累计额可信来源无证据。
2. v1 posting policy 闸门 `resolveV1PostingPolicy()` 仅覆盖支付路径 `postPaymentCaptured`；退款路径不调用，带费用 quote + confirmed 可直接 post REAL reversal journal，绕开 v1 observation-only 政策。
3. 退款 observation 金额记累计值（posting.service.ts:213 `amountMinor: input.cumulativeRefundMinor`）而非本次增量；幂等键不含 digest（同键不同证据→DUPLICATE_NOOP）；`withReversalEvidence()` 空实现（`_source` 未使用），Provider 资金源证据未进 journal payload。

## 2. Financial Ledger 退款冲回接口与幂等约束（S1 + S3）

### 2.1 入口契约
`postRefundSucceeded(input: PostRefundSucceededInput): Promise<PostingResult>`，返回 kind 包括：
`POSTED` / `OBSERVED_ONLY` / `DUPLICATE_NOOP` / `REVERSAL_LIMIT_EXCEEDED` / `FINANCIAL_IDEMPOTENCY_CONFLICT` / `POSTING_REJECTED` / `NEEDS_REVIEW`。

### 2.2 幂等与并发控制
1. `lockReversalState(tenantId, originalJournalId, currency, 'BUYER_FEE')` 锁定权威累计状态；**caller 传入的 `rBPrev/rMPrev` 不被信任用于 fencing**（posting.service.ts:141-149）。
2. `nextGeneration = previous.generation + 1`；`upsertReversalState` 带 generation fencing（0024 中 `WHERE generation < EXCLUDED.generation`）。
3. 平台级幂等键 `(scope, COALESCE(tenant_id,''), idempotency_key)`，`scope='refund-succeeded'`；重复调用返回 `DUPLICATE_NOOP` 且带首次 journalId。
4. 事件摘要首次不可变（immutable guard，0024）。

### 2.3 累计退款与 REVERSAL_LIMIT_EXCEEDED（refund-policy.ts:13-62）
- 输入：`P0` 原始商品金额、`B0` 买家平台费、`M0` 商户佣金、`Rcum` 累计退款、`rBPrev/rMPrev` 已冲回费用部分。
- 校验：`Rcum<0|B0<0|M0<0|rBPrev<0|rMPrev<0` → `NEGATIVE_REFUND_BASIS`；
  `Rcum>P0 | rBPrev>B0 | rMPrev>M0` → **`REVERSAL_LIMIT_EXCEEDED`**；
  `deltaB<0 | deltaM<0` → `REFUND_CUMULATIVE_STATE_REGRESSION`。
- 分摊：`rBTarget = min(B0, roundHalfUp(B0*Rcum/P0))`，`rMTarget` 同理；费用按累计比例分摊并夹到上限。
- 保留 `roundingDeltaScaledB/M` 供对账。

### 2.4 observation-only 语义（posting.service.ts:208-219）
`!providerRefundConfirmed || (deltaB===0 && deltaM===0)` 时只写 1 条 `OBSERVATION_MERCHANT`，**不构建 reversal draft、不写 journal**（v1 零费用 observation-only）。账务方向 unresolved（`providerFundSource=UNKNOWN` / AR 未决 / 商户自付费用需政策）→ `NEEDS_REVIEW`，markNeedsReview 并拒绝 posting。

## 3. Entitlement / Delivery Bridge / 下载授权（S1 + S2 + S3）

| 对象 | 状态 | 证据 |
|------|------|------|
| `delivery_entitlement` 表 | S2 + S3 | `0006_orders_delivery.sql:166-196`：`status CHECK IN ('active','revoked')`，RLS ENABLE+FORCE，`entitlement_isolation` 策略，`UNIQUE(order_id)`，`(id,tenant_id)`/`(order_id,tenant_id)`/`(order_item_id,tenant_id)`/`(file_id,tenant_id)` 复合 FK |
| entitlement 实际写入（履约） | S3 | `order-settlement-ledger.adapter.ts:293` `ensureEntitlement` / `:316` `advanceBridge`，同事务 CAS（上一轮 E09/E20） |
| entitlement **revoke 写入** | 无证据 | 全仓 `revoke` 命中仅 session revoke / claim_token revoke；无 entitlement revoke 代码 |
| Delivery Bridge | S2 + S3 | DDL 在 `0021_order_fulfillment_bridge.sql:16-71`（非 0006；`status IN ('pending','ready','fulfilled')`，**无 revoked 态**）；生产主路径 `order-settlement-ledger.adapter.ts:316` `advanceBridge` 严格 CAS，支付成功同事务推进 |
| 下载授权 | S3 | `order.service.ts:511` `getBuyerDownload`，`resolveAccess(orderNo, accessToken)`；`PRESIGN_TTL=900s`（`order.service.ts:20`、`file.service.ts:22`）；上一轮 E12/E13 真实 GET 200 / 46 字节 / SHA256 一致 |
| 下载校验与 entitlement 关联 | S1 | `getBuyerDownload` SQL 已 JOIN `delivery_entitlement` 并显式校验 `status='active'`（order≠paid 或 entitlement≠active → `ORDER_NOT_PAID`）；但 **`order_access` 无 RLS / 无过期 / 无撤销字段，`resolveAccess` 仅 token_hash 等值查询**，access token 本身不可撤销 |
| 已签发 presigned URL 撤回 | 无证据 | AWS SigV4 presigned URL 无服务端状态，代码中无撤销入口/黑名单/key 轮换触发点；**仅靠 900s TTL 收敛**。「撤销后旧链接立即失效」无证据。仓库中亦无「已下载文件无法自动收回」的显式说明（本设计将明确声明该限制） |

关系链：`customer_order(status=paid)` → `order_item(order_id)` → `delivery_entitlement(order_id, status=active)` → 下载 access token → presigned URL。退款撤销应落在 `delivery_entitlement.status='revoked'`，但写入路径缺失；bridge 无 revoked 态、order_access 无撤销字段，均属设计需处理对象。

可复用的幂等骨架（供 revoke 设计参考）：Quote 凭证 `QuoteService.revokeAccess()`（`quote.service.ts:465`，HTTP `POST /quotes/:id/access/revoke`，`SET revoked_at WHERE revoked_at IS NULL`，0 行视为成功）、`BuyerSessionService.revokeSession()`（写 `BUYER_SESSION_REVOKED` 审计）、`SettlementTransaction` 同事务契约与 `checkAlreadyPaidConsistency` 三方一致性校验、`financial_audit_log` 不可变触发器（0024）。**注意 quote_access 凭证是下单前 Quote 凭证，非订单下载授权，不可直接复用其表。**

## 4. Migration 0023 / 0024 五态核对（关键）

| 对象 | S1 源码 | S2 文件 | S3 隔离库执行 | S4 权威 V2 台账注册 | S5 生产执行 |
|------|--------|--------|--------------|-------------------|------------|
| 0023 PAY-EI | 有 | `0023_payment_event_intake.sql` + `.down.sql` 存在 | 有：`GCOS_MVP05_PAYMENT_EVENT_PERSISTENCE_PG16_RUNTIME_VALIDATION_001` 验收 PASS（duplicate→DUPLICATE_NOOP / conflict→EVENT_ID_CONFLICT） | **间接**：冻结控制 SQL 未含；由 `0023_REGISTRY_EXTENSION_V2.sql` 在隔离库经 V2 正式函数追加注册（registry 52） | 无证据 |
| 0024 Financial Ledger | 有 | `0024_financial_ledger.sql` + `.down.sql` 存在 | 有：`GCOS_MVP05_FINANCIAL_LEDGER_PG16_RUNTIME_VALIDATION_001/PG16_RUNTIME_ACCEPTANCE_REPORT.md` PASS（Up→Down fail-closed→Up，current=26） | **间接**：冻结控制 SQL 未含；由 `0024_REGISTRY_EXTENSION_V2.sql` 追加注册 | 无证据 |

### 4.1 权威控制源的确切内容
- `infrastructure/db/postgres_migration_ledger_control_v2.sql`：
  - 头部："FILE CREATION ONLY. NOT EXECUTED."，"AUTHORITATIVE CONTROL SOURCE UNDER DR-MLR-ROUNDTRIP-001 OPTION B"。
  - `:28` "Single authoritative registry for 0001-0022"；`:653` "Single authoritative registry seed: 0001-0022, 48 rows"。
  - registry seed 实际最大为 `0022_bridge_quote_optional`（`:688-691`），**全文 `0023`/`0024` 出现次数 = 0**。
- `infrastructure/db/postgres_migration_ledger_control_v2_baseline_extension.sql`：baseline 注释 "all 24 registered migration IDs"，但 `0023`/`0024` 出现次数 = 0；它只定义 baseline 状态模型与恢复函数，不含 0023/0024 注册数据。

### 4.2 独立 registry extension 的作用与边界
- `0023_REGISTRY_EXTENSION_V2.sql` / `0024_REGISTRY_EXTENSION_V2.sql` 位于 docs 证据目录，**不在 `infrastructure/db/` 冻结序列中**；文件头明确："This file does NOT modify the frozen successor control SQL or baseline extension. It only adds the two 00XX registry rows required by the formal V2 ledger functions."
- 执行后隔离库状态：`registry=52, current=26, applied=26, attempts=3, blocking=0`（0024 验收报告 `:210`）。
- 结论措辞必须精确：**0023/0024 已在隔离测试库通过独立 extension 注册并执行 Up；冻结权威控制 SQL 中未注册；生产环境未执行。** 不得简化为"已注册"或"未注册"。
- 针对"权威 V2 台账是否已注册"的直接回答：**否，两者均未注册**。依据：① 权威控制 SQL registry seed 仅 0001–0022（48 行），全文无 0023/0024 字样；② baseline extension 硬校验恰好 24 IDs / 48 rows，结构上排除 0023/0024；③ 权威派生视图 `docs/MIGRATION_EXECUTION_LEDGER_V2.md` 仅 48 行；④ 独立 extension 注册发生在非权威隔离测试库运行态，权威执行器无扩展感知。详见 `MIGRATION_0023_0024_REGISTRATION_STATUS.md`。

### 4.3 与旧报告的时间线澄清
`GCOS_MVP05_FINANCIAL_LEDGER_FOUNDATION_001/FINAL_ACCEPTANCE_REPORT.md:21,166`（"0024 未执行/草案"）与 `GCOS_MVP05_PAYMENT_EVENT_PERSISTENCE_POSTGRES_001/FINAL_ACCEPTANCE_REPORT.md:3,113`（"PG16 未验证/未登记"）是**早期阶段**声明；后续 `GCOS_MVP05_..._PG16_RUNTIME_VALIDATION_001` 阶段在授权隔离库完成执行与 extension 注册。两者不矛盾，反映不同时间点的授权边界。

## 5. 可复用模块清单（本设计不得重建）

| 模块 | 复用点 | 本设计动作 |
|------|--------|-----------|
| PAY-EI（0023） | Provider 事件幂等摄入、`EVENT_ID_CONFLICT` 语义 | 仅引用，不改冻结语义 |
| PAY-SM（冻结 contracts） | 支付状态事实与 `fact.to` 出口 | 不重开；退款事件是否解禁列为 Decision Request |
| Financial Ledger（0024） | `postRefundSucceeded`、累计上限、observation、generation fencing | 直接调用，不改 |
| Order（0006/0019/0020） | 订单 CAS、 Buyer access token | 只读关联 |
| Entitlement（0006） | `status='revoked'` 已支持 | 新增 revoke 写入（待授权） |
| Delivery Bridge（0021） | 同事务履约 | 复用，不重建 |
| Tenant Isolation | RLS ENABLE+FORCE + DEFINDER 函数门禁 | 新表必须沿用 |

## 6. 基线结论

- 退款**账务服务层**已实现且运行态验证（E18/E19）：S1+S3；退款**业务层**（申请/处理/确认 HTTP、退款单持久化、权限撤销联动）缺失：无 S1 证据。
- 0023/0024 隔离库已执行并经独立 extension 注册，但冻结权威控制 SQL 未注册、生产未执行。
- 所有退款业务闭环能力均需以新 Migration 0025 + HTTP API + revoke 联动实现，属下一阶段实施授权范围；本任务仅完成设计与变更提案。
