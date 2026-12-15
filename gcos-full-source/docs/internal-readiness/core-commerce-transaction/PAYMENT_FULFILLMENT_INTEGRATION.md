# PAYMENT FULFILLMENT INTEGRATION — 支付与履约集成

工作包：`GCOS-CORE-COMMERCE-TRANSACTION-SYSTEM-COMPLETION` ｜ 模式：**MOCK_ONLY / INTERNAL_SIMULATION / NOT_LIVE** ｜ `COMMERCIAL_RELEASE = NOT_READY`
本文只描述内部模拟支付链路的真实接线与隔离库实测；**不声称任何真实收款、清算、托管或提现能力**。

---

## 1. 组件与接线

| 组件 | 位置 | 本轮状态 |
|---|---|---|
| Mock 支付桥 | `apps/api/src/payment-intake/mock-payment-bridge.service.ts`（本轮新增，222 行）+ `mock-payment-bridge.service.test.ts`（12 用例）、`mock-payment-bridge.integration.test.ts`（1 用例，gated） | 新接线，本轮实测通过 |
| 模块装配 | `apps/api/src/payment-intake/payment-intake.module.ts`、`apps/api/src/order/order.module.ts` | 导出/注入桥服务 |
| 订单入口 | `apps/api/src/order/order.service.ts` `mockPay()`：路由到桥；已付订单异路径 → `ORDER_PAYMENT_PATH_CONFLICT`(409)（`order.service.ts:629`） | 真实可达 |
| 支付入场/状态机 | `PostgresPaymentIntakeStore.commitIntake`（inbox/state/audit 单事务）+ 冻结 reducer `packages/contracts/src/payment-state-machine.ts` | 未改冻结文件（SHA `b2eb4b06…b09b5d9` MATCH） |
| 结算适配器 | `order-settlement-ledger.adapter.ts`（单 `withTenant`：`casOrderToPaid` → `ensureEntitlement` → `advanceBridge` → `recordFinancialEvent` → `recordOrderBinding` → `transitionEvent` → `audit`） | 未改 |
| 对象存储下载 | `MinioService` 本地预签名（默认 `MINIO_ENDPOINT=127.0.0.1 MINIO_PORT=9000 MINIO_BUCKET=gcos-private`） | 预签名逻辑可达；**对象存储不可用 → 取字节 `BLOCKED_EXTERNAL`** |

模拟支付开关（fail-closed）：`mockPaymentAllowed()` 要求 `NODE_ENV=development` 且 `MOCK_PAYMENT_ENABLED=true`；否则不进入模拟链路（默认 `MOCK_PAYMENT_ENABLED` 未开启）。隔离运行环境为 `NODE_ENV=development API_PORT=3103 API_PREFIX=api/v1 MOCK_PAYMENT_ENABLED=true AUTH_TOKEN_SIMULATION_DELIVERY=true … POSTGRES_DB=gcos_chain_verify_003`。

---

## 2. 端到端时序（浏览器实测，订单 `GC-20261215-C22D7498`，金额 USD 29900 = `$299.00`）

```
Buyer(/pay/:orderNo, sessionStorage 持 order access token)
  │  POST /api/v1/public/orders/:orderNo/pay  { accessToken }        （经 Web:3104 rewrite → API:3103）
  ▼
order.service.mockPay()
  ▼
MockPaymentBridge（provider = MOCK_ONLY，NOT_LIVE）
  ├─ 生成权威模拟事件 INTENT_CREATED   ─┐
  └─ 生成权威模拟事件 PROVIDER_SUCCEEDED ─┤ 依序写入 payment intake
  ▼                                       ▼
PostgresPaymentIntakeStore.commitIntake（单事务）
  ├─ provider_event_inbox  2 行（l1_key PK 去重）
  ├─ payment_state          requires_payment → processing → succeeded（seen_event_ids 2 项）
  ├─ payment_state_transition_audit 2 行
  └─ payment_operation      每事件 1 操作行（仅首次产生 side effect）
  ▼ fact.to = succeeded（冻结 reducer 唯一履约事实出口）
OrderSettlementLedgerAdapter（同一 withTenant 事务）
  ├─ customer_order.status: pending_payment → paid，paid_at 写入
  ├─ delivery_entitlement  status=active（file_id=夹具文件）
  ├─ order_fulfillment_bridge  status → fulfilled
  ├─ financial_event  PAYMENT_CAPTURED / amount 29900 USD / recorded_state=OBSERVED / payload_sha256
  ├─ quote_order_binding / order_fulfillment_bridge 同事务落库
  └─ transition audit
  ▼
响应 201 { ok:true, data:{ … status:'paid' … } }
浏览器显示回执：「已提交模拟支付请求」+「不是真实收款成功」+ MOCK_ONLY 标注
```

### 2.1 隔离库实测快照（`evidence/db/ev_round2_db_state_final.txt`，2026-12-15T17:00:25Z）

| 表 | 实测行 / 值 |
|---|---|
| `customer_order` | `GC-20261215-C22D7498` `status=paid` `amount_minor=29900` `USD` `is_mock_payment=t` `paid_at=2026-12-15 16:59:57.980671+00` |
| `order_item` | 1 行 `amount_minor=29900` `digital_file_id=01JY55SX9BKVDN9GCP2SX9CHZT` |
| `quote_order_binding` | 1 行（quote_id → order_id） |
| `order_fulfillment_bridge` | `status=fulfilled`，`quote_id`/`checkout_attempt_id` 非空 |
| `delivery_entitlement` | 1 行 `status=active` |
| `provider_event_inbox` | 2 行：`INTENT_CREATED`（digest `36453930d51a28a2…`，16:59:57.94+00）、`PROVIDER_SUCCEEDED`（digest `6541475c5f3262a2…`，16:59:57.967+00），`provider=MOCK_ONLY`，同 `payment_intent_id=01M9XAARFB2RF5EE7JRJDDBN26` |
| `payment_state` | `state=succeeded`，`seen_event_ids=[124fe855…, c3ad6359…]` |
| `payment_state_transition_audit` | 2 行 |
| `payment_operation` | 4 行（首次 `op-000021/000022`，`op-000022 side_effect_status=FULFILLED`；重放追加 `op-000023/000024`，`side_effect_status=NONE`）— **观察项 OBS-1** |
| `financial_event` | 1 行 `PAYMENT_CAPTURED` `external_reference=c3ad6359…` 29900 USD `recorded_state=OBSERVED` |
| `journal` | 0 行（无复式记账分录；OBSERVED_ONLY，未真实入账） |

---

## 3. 幂等、重放与冲突（实测）

1. **重复支付（同订单第二次点击模拟支付）**：浏览器 `reload` 后再次点击 → 请求被接受（HTTP 201），权威表零增量：`provider_inbox 0→2→2`、`PAYMENT_CAPTURED 0→1→1`、`payment_state`/`seen_event_ids` 不变。见 E2E `P04`。
2. **操作投影 OBS-1**：重放会给 `payment_operation` 追加 2 条 `side_effect_status=NONE` 的操作记录（append-only 尝试日志），**无第二次履约、无第二笔 `financial_event`、无第二份 entitlement**。该行为记录为观察项，供后续决定是否对操作日志做进一步收敛（不阻塞内部验收；商业发布前需评审）。
3. **异路径冲突**：已支付订单走另一支付路径 → `409 ORDER_PAYMENT_PATH_CONFLICT`（单测 `mock-payment-bridge.service.test.ts`）。
4. **事件冲突/证据不一致**：由冻结 reducer 处理（`EVENT_ID_CONTENT_CONFLICT` → `needs_review`；字段不一致 → 隔离，`fact.to` 才可触发履约信号）——`payment-core-phase33.test.ts`、`payment-state-machine.test.ts`（25 用例）覆盖。
5. **限流**：`/public/orders/:orderNo/pay` 10 次/5 分钟（`failClosed:true`）；超限 → `429 AUTH_RATE_LIMITED`（`ev_round2_ratelimit429_order-query.log` 记录同守卫在 query 端点的 429 实况）。

---

## 4. MOCK_ONLY 真实标注（防误标为真实成功）

| 面 | 标注 | 证据 |
|---|---|---|
| 数据库 | `customer_order.is_mock_payment = t`；`provider_event_inbox.provider = MOCK_ONLY`；`financial_event.recorded_state = OBSERVED` | DB 快照 |
| API 响应 | `payment_intent_id`/provider 均来自模拟桥；无真实 Provider 调用 | 路由与开关 |
| 买家 UI | 支付页/结算页明确「当前为演示构型：支付为模拟状态（MOCK_ONLY），不产生真实扣款」；回执「已提交模拟支付请求」「不是真实收款成功」 | E2E `P02`/`P03` 文本断言 |
| 默认网关 | `MOCK_PAYMENT_ENABLED` 默认未开；`mockPaymentAllowed()` fail-closed；真实 Provider 默认 DISABLED | 配置与单测 |

---

## 5. 履约（Fulfillment）与数字下载

| 环节 | 实现 | 本轮实测 | 限制 |
|---|---|---|---|
| 支付成功 → 权益 | `ensureEntitlement` 与 paid 同事务写入 `delivery_entitlement(active)` | 1 行 active | 自动交付 worker 未调度 |
| 履约约定事实 | `order_fulfillment_bridge.status → fulfilled`（同事务） | 实测 `fulfilled` | 独立 `FulfillmentRepository` 仍 memory 默认；PG 权威需 0043 → `BLOCKED_AUTH`（DR-DB-02） |
| 下载授权 | `POST /public/orders/:orderNo/download-url {accessToken}`：校验订单凭据 + 权益 + 文件安全检查（`order.service.ts:912` `ORDER_FILE_UNSAFE`）→ 返回预签名 URL | 201 + `ok:true`；无 token 400 `VALIDATION_ERROR`；错 token 403 `ORDER_INVALID_ACCESS`；`filename=e2e.txt`、`size_bytes=16`、`sha256=aaa…`；授权成功后前端清除 `sessionStorage` 凭据（`token_after=cleared`） | — |
| 对象字节获取 | 预签名 URL 指向 `http://127.0.0.1:9000/gcos-private/commerce-e2e/<slug>?X-Amz-Algorithm=AWS4-HMAC-SHA256&…&X-Amz-Expires=…&versionId=…` | 预签名与参数 PASS；**真实 GET 字节/摘要校验未执行**：本环境无 MinIO 镜像/二进制、`:9000` 无监听 → `BLOCKED_EXTERNAL (MINIO_UNAVAILABLE)`，**不计 PASS** | 需可用的 S3 兼容对象存储后补验（E2E 中仅以测试拦截 204 阻止主框架跳转，以便观察 token 清除，不构成字节验证） |
| 文件安全扫描 | `file_object.scan_status='clean'` 为下单前置；ClamAV 不可用 | 下单前置校验实测生效（缺 `final_*` → 400 `ORDER_FILE_UNSAFE`） | ClamAV 超时/真实扫描 `BLOCKED_EXTERNAL` |

---

## 6. 未闭合与授权缺口（如实披露）

| 项 | 状态 |
|---|---|
| 真实 Provider（Airwallex 等）/真实资金/真实 Webhook 入站 | **未授权、默认 DISABLED**（DR-DB-05）；不得把 Mock 当作真实支付能力 |
| Webhook 审计 PG 持久化（0054） | FILE_CREATION_ONLY，未注册账本（DR-DB-01） |
| Fulfillment 默认切 PG / 独立 worker / 服务履约 | `BLOCKED_AUTH`（0043 未执行；DR-DB-02） |
| 真实对象存储字节下载验证 | `BLOCKED_EXTERNAL (MINIO_UNAVAILABLE)` |
| Ledger 真实入账/冲正 | OBSERVED_ONLY，`journal` 0 行（DR-DB-04） |
| 生产部署 / MFA enforce / 商业发布 | 未授权 → `COMMERCIAL_RELEASE = NOT_READY` |

**结论**：数字商品 MOCK_ONLY 支付 → 权威事件持久化 → Order Paid → 权益 → 下载授权（预签名）链路在隔离 PG16 + 真实 API + 真实浏览器中闭环成立；真实字节交付与真实资金路径为外部/授权阻断，不计入 PASS。
