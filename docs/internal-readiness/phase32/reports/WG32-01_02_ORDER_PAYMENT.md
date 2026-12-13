# WG32-01 / WG32-02 订单幂等与支付关联评估报告

TASK_ID: GCOS-PHASE32-TRANSACTION-ORDER-FULFILLMENT-PERSISTENCE-001
执行人：impl-order（交易后端专家）。日期：2026-12-13。
范围：A = GAP-LEGACY-01 修复；B = GAP-PAY-01 评估（只评估，不新建表）。
冻结边界：全程未修改 session.guard.ts / platform.guard.ts / payment-state-machine.ts，未改
payment.ts / webhook.ts / amount.ts、0006/0013/0014/finalize 签名、intent 白名单、退款语义、
fact.to 唯一履约出口，未改 buyer/checkout 链路。

---

## A. GAP-LEGACY-01：legacy `POST /public/orders` 幂等修复

### A.1 根因与方案选择
- 事实：legacy 端点 `CreateOrderDto` 原仅 `{storeSlug, productId, buyerEmail}`，无 quote/cart
  上下文，无法复用 `checkout_attempt`/quote 幂等；同请求重试生成新 `order_no` → 重复订单
  （01 报告 §A:167、冻结基线 GAP-LEGACY-01）。
- 采用方案（对既有测试破坏最小）：**可选服务端校验幂等键 + 0051 部分唯一索引 + 应用层
  `INSERT ... ON CONFLICT DO NOTHING RETURNING` 原子重放**。
  - 不复用 quote/checkout 机制（无上下文），不建第二套幂等权威表（遵循复用优先矩阵）。
  - 不使用 `x-request-id`（Phase31 决策：trace 不作幂等键）；键由客户端传、服务端校验格式。
  - 无键路径完全保留历史行为（不多发一条 SQL、INSERT 参数不变），既有 32 个 order
    集成测试与所有 unit 测试不受影响。

### A.2 改动清单（真实行号）
- `infrastructure/db/0051_phase32_order_idempotency.sql`（新增）：`customer_order` 增加
  `idempotency_key TEXT`（nullable），新增部分唯一索引
  `UNIQUE(tenant_id, buyer_email, product_id, idempotency_key) WHERE idempotency_key IS NOT NULL`。
  纯增量，不改 0006；NULL 键不入索引，legacy 行为字节级不变。
- `infrastructure/db/0051_phase32_order_idempotency.down.sql`（新增）：DROP INDEX + DROP COLUMN。
  编号用 0051（0050 预留给 impl-ops 的 feature flag 迁移）。
- `apps/api/src/order/order.dto.ts:14-16, 42-49, 97-105`：DTO/端点 `@deprecated` 标注并引导
  `/buyer/checkout`；`CreateOrderDto` 新增可选 `idempotencyKey`（`@Matches(/^[A-Za-z0-9._:-]+$/)`，
  8..128）；`CreatedOrderView` 新增 `idempotent?` / `access_token_returned?` 字段。
- `apps/api/src/order/order.service.ts:38, 300-306, 402-410, 436-464, 504-505, 516-556`：
  服务端校验键格式；键存在时同一 `withTenant` 事务内先查既有逻辑订单；INSERT 带
  `ON CONFLICT ... DO NOTHING RETURNING`，0 行表示并发请求已提交 → 读回赢家订单重放；
  重放返回 `access_token:''`（明文只存 hash，不可重发）+ `access_token_returned:false`。
  金额仍取 `product.amount_minor` DB 快照，商品/店铺/文件校验与单事务边界不变。
- `apps/api/src/order/public-order.controller.ts:57-60`：端点 `@deprecated` 注释。
- `apps/api/src/order/order-idempotency.unit.test.ts`（新增，5 例）：新键建单、重复键重放不
  重复 INSERT/不发 token、并发冲突回退重放、非法键 400、无键路径无额外 SQL。

### A.3 幂等测试与隔离验证（真实结果）
- `npx vitest run src/order/order-idempotency.unit.test.ts`：**5 passed**（见上方 5 例）。
- 隔离 PG16（`gcos-migverify-pg16` / `gcos_full_mig_verify_008`，全程事务内 ROLLBACK，
  未连生产、未写权威账本）：
  - 0051 Up → Down → Re-Up：列与部分唯一索引均正确创建/移除/再创建。
  - 真实 `customer_order` 上跑服务同款 SQL：同键首次 `RETURNING` 1 行、重放 0 行、新键 1 行、
    无键（legacy 路径）1 行；最终同键订单仅 1 条。RLS 策略 `customer_order_isolation` 未变，
    `gcos_app` NOBYPASSRLS 不变。

### A.4 语义说明与残余限制（如实）
- 幂等作用域 `(tenant, normalized_buyer_email, product_id, key)`：同一买家同一商品同键 = 一个
  逻辑订单。键为**永久**逻辑身份（强于 30min Quote 窗口，杜绝窗口过后重新开单）；客户端须为
  每次新购买意图生成新键。
- **未传 `idempotencyKey` 时仍无强幂等**（保持 legacy 兼容），已 `@deprecated` 并引导
  `/buyer/checkout`。不虚报该路径闭合。
- 迁移 0051 只做隔离验证，**尚未连生产/未登记权威迁移账本**（需部署流程 GAP-LEDGER-01 单独处理）。

---

## B. GAP-PAY-01：支付关联显式化评估（只评估，不改状态机/不加表）

### B.1 现有桥接证据（源码引用）
- `buyer-checkout.service.ts:35-47, 472`：`paymentIntentId = checkout_attempt.id`，明确
  "never a Provider id"；重放不重发 token。
- `payment-intake/integration/order-expected-evidence.provider.ts:21-58`：以 `(tenantId,
  paymentIntentId)` 经 `checkout_attempt`（status=succeeded）JOIN `customer_order`/`quote`
  得出 `order_reference=order_no`、`provider_reference=本地 intent id`、金额币种取订单/报价快照，
  `is_authoritative=true`。
- `payment-intake/integration/order-settlement.adapter.ts:21-84`：`checkout_attempt(id,tenant,
  succeeded,order_no)` → `order_id` → `FOR UPDATE` customer_order → CAS paid + entitlement + bridge。
- `financial-ledger/adapters/order-settlement-ledger.adapter.ts:52-209, 235-252`：更强——`JOIN
  provider_event_inbox pe ON pe.payment_intent_id = a.id AND pe.external_event_id = $4`，校验
  quote 快照与 V1 posting policy，写 financial_event/observation/audit，并记录
  `order_settlement_evidence_binding`（MOCK_ONLY / journalId null），摘要含 checkoutAttemptId、
  paymentEventId、financialEventId、quoteHash、金额币种。
- `payment-intake.module.ts:41`：`PAYMENT_SETTLEMENT_PORT` 绑定到 `FINANCIAL_ORDER_SETTLEMENT`
  （即 ledger adapter），生产路径走上述强关联。
- schema 0027：`order_settlement_evidence_binding` 为 RLS FORCE、`UNIQUE(tenant_id,order_id)`、
  append-only 的**显式、摘要绑定、持久化**订单↔支付证据关联记录。

### B.2 结论
**现有 checkout_attempt.id 桥接足以满足 Phase32 授权范围内的"订单与支付意图明确关联"，不建议
新增 `order_payment_link` 表。** 理由：
1. 关联不是单点约定：下单、预期证据、两个 settlement adapter、ledger binding 四处独立按
   `(tenant_id, intent_id, order_no, status=succeeded)` 显式匹配，错配/缺失一律 fail-closed。
2. `order_settlement_evidence_binding` 已经是持久化的显式关联（订单 ↔ quote ↔ checkoutAttempt
   ↔ paymentEvent ↔ financialEvent ↔ 金额币种），只是不叫 `order_payment_link`；冻结基线 §3
   "复用优先矩阵"明确将其列为 Payment Association 的复用对象，§0 禁止因任务书写"应当具备"
   就重复建表。
3. 新建 order_payment_link 会与 0027 的职责重叠，并需改 payment-intake 适配层/相邻 PAY-SM，
   触碰冻结边界 §2，风险大于收益。
4. `payment_status` 单列投影是既有设计决策（`derivePaymentStatus` 直接 `return status`，
   DTO 注释明确单列、不得伪造支付交易），属**架构约束非缺陷**；强行拆分需新列并重写
   `derivePaymentStatus`/`buildOrderWhere`，触碰冻结边界，本任务不改。

### B.3 未闭合/需外部证据
- 授权范围内无 Provider/connected-account/charge id，`provider_reference` 为本地 opaque intent id；
  真实 Provider 关联受资金边界冻结，不在 Phase32。
- 0019 checkout_attempt / 0018 quote_line 迁移在权威库的 APPLIED 状态需运行库账本证据确认
  （本任务未连生产）。
- legacy `/public/orders` 无 checkout_attempt，不走该支付桥接（仅 `is_mock_payment`+mockPay）；
  其幂等由 A 的 0051 方案覆盖，但不产生支付意图。

---

## C. 真实验收结果
- `pnpm --filter @gcos/api typecheck`：**PASS**（`tsc --noEmit -p tsconfig.json`，Exit 0）。
- `pnpm --filter @gcos/api test`：**PASS** — Test Files **151 passed | 17 skipped (168)**，
  Tests **1089 passed | 196 skipped (1285)**，Duration 89.08s，Exit 0。
  （本次运行未观察到 impl-ops 并行改动导致的失败；若后续其改动落地后单独失败，属 WG32-06 范围。）
- 幂等定向测试：5/5 PASS；0051 隔离 PG16 Up/Down/Re-Up + 幂等 SQL 语义验证 PASS。

## D. 未闭合项汇总
1. 0051 仅隔离验证，未连生产/未登记权威迁移账本（部署流程责任）。
2. legacy 端点未带 `idempotencyKey` 时仍无强幂等（已 deprecated 引导 buyer/checkout）。
3. GAP-PAY-01：显式关联以 0027 binding + checkout_attempt 桥接满足授权范围；真实 Provider 关联、
   payment_status 列拆分均受冻结边界限制，记录为架构约束，不虚报。
4. 0019/0018 迁移权威库执行状态待运行库证据确认。
