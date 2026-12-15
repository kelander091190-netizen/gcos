# END-TO-END TEST REPORT — 端到端测试与异常矩阵实测报告

工作包：`GCOS-CORE-COMMERCE-TRANSACTION-SYSTEM-COMPLETION` ｜ 执行：2026-12-15/16（UTC）｜ 结论口径：隔离环境 / MOCK_ONLY ｜ `COMMERCIAL_RELEASE = NOT_READY`
原始证据目录：`evidence/`（日志、截图、DB 快照、工具脚本、SHA256 清单见 `EVIDENCE_INDEX.md` / `SHA256SUMS.txt`）。
**SKIP 不计 PASS；BLOCKED 不计 PASS；单测覆盖不写成浏览器实测。**

---

## 1. 执行摘要（全部为真实运行结果）

| 层级 / 套件 | 命令口径 | 结果 | 证据 |
|---|---|---|---|
| ① Shared Contract 单测 | `pnpm --filter @gcos/shared test` | 5 文件 81 passed | `ev_web_shared_contracts_suite_final.log` |
| ① Contracts 单测 | `pnpm --filter @gcos/contracts test` | 6 文件 76 passed（含 `payment-state-machine.test.ts` 25、`amount.test.ts` 11） | 同上 |
| ①②③④ Domain/Service/API 默认套件 | `apps/api` `vitest run`（无门控变量，memory/桩） | **198 文件：178 passed / 20 skipped；1286 passed / 215 skipped（1501）；0 failed；exit 0；duration 108.95s** | `ev_api_default_suite_final.log` |
| Web 单测 | `apps/web` `vitest run` | 16 文件 202 passed | `ev_web_shared_contracts_suite_final.log` |
| ⑤ PostgreSQL Integration（`RUN_DB_TESTS=1`，`gcos_test`） | 13 文件 gated 套件 | **108 passed / 2 skipped（110）**；exit 0 | `evidence/db/ev_run_db_tests_gcos_test.log` |
| ⑤ Unified PG gated | `UNIFIED_PG_RUNTIME=1`（`gcos_phase8_e2e_pg16_rt_001`） | 8/8 passed | `evidence/db/ev_unified_pg.log` |
| ⑤ FeeSnapshot RLS gated | `FEE_SNAPSHOT_PERSISTENCE_MODE=postgres FEE_SNAPSHOT_PG_RUNTIME=1`（`gcos_fee_snapshot_rls_verify_002`） | 12/12 passed | `evidence/db/ev_fee_snapshot_rls_pg.log` |
| ⑤ Buyer 下单运行时 gated | `GCOS_RT_INTEGRATION=1 GCOS_BUYER_SESSION_SCHEMA=1` | 8/8 passed（`buyer-checkout.runtime.integration.test.ts` 4 + `DIAGNOSTIC_ONLY_def003_body` 4） | `ev_buyer_runtime_gated_final.log` |
| ⑥ RLS 负向（独立探针） | `neg_rls_probes.sh`（actor=`gcos_app`，隔离 `gcos_chain_verify_003`） | NEG-01…08 全部符合预期；**NEG-07 发现 DB-ISO-01** | `evidence/db/ev_neg_rls_probes.log` |
| ⑨ 浏览器 E2E（真实 Edge + 真实 API/Web + 隔离 PG16） | `node tl_round2_verify.cjs`（脚本归档 `evidence/tools/tl_round2_verify.cjs`） | **FINAL pass=36 fail=0，EXIT_CODE=0**；EXEC_UTC 16:59:46Z→END 17:00:08Z；订单 `GC-20261215-C22D7498` | `ev_browser_e2e_round2_final.log` + `evidence/screenshots/*.png` + `ev_round2_xhr_log.json` + `evidence/db/ev_round2_db_state_final.txt` |
| 构建 | `nest build` exit 0；`API_UPSTREAM=http://127.0.0.1:3103 next build` 成功（BUILD_ID `57tuAo1u3nHu8o9H4uAJr`） | PASS | `ev_api_build2.log`（空输出即成功）、`ev_web_build_round3.log` |
| XHR 独立脚本（安全负责人） | `scripts/core-commerce-xhr-verify.mjs` | 8 PASS / 0 FAIL；XHR-4 SKIPPED（需第二 origin，不计 PASS） | `ev_core_xhr_verify.json` |
| 依赖审计 | `pnpm audit --json` | critical 3 / high 18 / moderate 30 / low 6（修复后） | `ev_core_audit_after.json`；见 `DEPENDENCY_SECURITY_REVIEW.md` |

运行环境：隔离 PG16 `gcos-phaseE-remediation-pg16`（`127.0.0.1:55435`）、Redis `gcos-phaseE-remediation-redis`（`16381`）；API `NODE_ENV=development API_PORT=3103 MOCK_PAYMENT_ENABLED=true AUTH_TOKEN_SIMULATION_DELIVERY=true POSTGRES_DB=gcos_chain_verify_003`；Web `next start -p 3104`（`API_UPSTREAM=3103` 构建期固化）。浏览器：Microsoft Edge（Chromium）`159.0.4402.55` headless。

---

## 2. 测试层级 10 项（§16.1）落位

| # | 层级 | 落位与结果 |
|---|---|---|
| 1 | Shared Contract 单元 | shared 81 + contracts 76 passed（`ok/err` 信封、金额、支付状态机） |
| 2 | Domain 单元 | refund 68、ops ≥90、fulfillment、payment-core-phase33、quote-error 等，含于 API 1286 |
| 3 | Service 单元 | API 默认套件 178 文件通过部分 |
| 4 | API Integration | 默认套件 + `RUN_DB_TESTS` gated 108 + gated runtime 8；`all-exceptions.filter.test.ts` 3/3 |
| 5 | PostgreSQL Integration | `gcos_test` 108 passed；`gcos_phase8_e2e_pg16_rt_001` 8/8；`gcos_fee_snapshot_rls_verify_002` 12/12；`gcos_chain_verify_003` 浏览器 E2E 真实写读 |
| 6 | RLS 负向 | NEG-01…08 实测（§5 场景 E）；gated 内 auth/product/store/merchant/website RLS 用例 |
| 7 | 幂等与并发 | 支付重放 P04 实测 + `order-idempotency.unit.test.ts`(5) + `mock-payment-bridge.service.test.ts`(12) + `phase10-ops-idempotency.test.ts`(6) |
| 8 | Worker 恢复 | `payment-intake/runtime/recovery-runtime.test.ts`(7)、`financial-ledger/observation/ledger-recovery.test.ts`(4)、`alert-outbox-worker.test.ts`(5) 默认套件通过；**真实停服/重启恢复未在本轮注入**（见场景 D） |
| 9 | 浏览器 E2E | 36/36 PASS（桌面 + 移动 390px + 无凭据上下文 + 跨租户） |
| 10 | 完整业务链路 | 场景 A 核心闭环实测 PASS（含 `BLOCKED_EXTERNAL`/未点击面，见 §3）；B/C 为 PARTIAL |

---

## 3. 场景 A — 数字商品成功购买（18 步）

实测订单 `GC-20261215-C22D7498`（slug `commerce-e2e-mxoy5nox`，商品 `Commerce E2E digital mxoy5nox`，USD 29900）。

| 步 | 要求 | 结果 | 证据 |
|---|---|---|---|
| 1 | 商户创建商品 | **PASS** | M03：`POST /products` 201 `display_amount="$299.00"` `exponent=2` |
| 2 | 商户关联文件 | **PASS（夹具）** | `digitalFileId=01JY55SX9BKVDN9GCP2SX9CHZT` 经管理员夹具插入 `file_object`（`purpose=digital_delivery,status=available,scan_status=clean,final_*` 完整）——隔离库 TEST FIXTURE，已在日志标注；无 UI 上传（MinIO/ClamAV 不可用） |
| 3 | 分类策略通过 | **PASS（夹具）** | `product_category_policy('digital-goods','allowed')` 夹具；商品创建经策略校验；平台只读 API 与审计写入 fail-closed 为 Phase26 既有 |
| 4 | 商户发布商品 | **PASS** | M04 `PATCH /products/:id/status {active}` 200（发布闸门 `assertPublishable`）；M05 店铺 publish → `is_public=true` |
| 5 | 买家访问公开商品 | **PASS** | B01 店铺页 200 显示商品名与 `$299.00`；X01 `/public/stores/:slug/products` 200 JSON |
| 6 | 买家创建购物车 | **PASS（经 D-7 prepare）** | B03 prepare 创建 cart（响应信封 `data.cartId/cartVersion`）；独立购物车 UI 增删改未在本脚本点击 |
| 7 | 服务端生成 Quote | **PASS** | B03 prepare 200（`quoteId/amounts/pricingCurrency/expiresAt`） |
| 8 | 买家确认 Checkout | **PASS** | B04 `POST /buyer/checkout` 200（`Authorization Bearer` + `Idempotency-Key` + 独立 CSRF） |
| 9 | 创建唯一订单 | **PASS** | B05 `GC-20261215-C22D7498`；DB：该租户 `customer_order` 仅 1 行；`quote_order_binding` 1 行 |
| 10 | 买家发起 MOCK_ONLY 支付 | **PASS** | P02 MOCK_ONLY 标注；P03 回执「已提交模拟支付请求」「不是真实收款成功」 |
| 11 | 支付事件被持久化 | **PASS** | DB：`provider_event_inbox` 2 行（`INTENT_CREATED` 16:59:57.94Z、`PROVIDER_SUCCEEDED` 16:59:57.967Z，`provider=MOCK_ONLY`） |
| 12 | 验证支付事实 | **PASS** | `payment_state.state=succeeded`（`seen_event_ids` 2 项）、`payment_state_transition_audit` 2 行、`financial_event PAYMENT_CAPTURED` 1 行（`OBSERVED`） |
| 13 | 订单状态更新 | **PASS** | DB `status=paid`，`paid_at=2026-12-15 16:59:57.980671+00`，`is_mock_payment=t`；O01 订单页「已支付」+ 权威金额 |
| 14 | 生成数字商品授权 | **PASS** | DB `delivery_entitlement` 1 行 `status=active`，`file_id`=夹具；`order_fulfillment_bridge.status=fulfilled` |
| 15 | 买家下载商品 | **PARTIAL / BLOCKED_EXTERNAL** | O03a `download-url` 201 `ok:true`；O03b 预签名 URL（`X-Amz-Algorithm/X-Amz-Signature/X-Amz-Expires/versionId`）；O03c `filename=e2e.txt size=16 sha256=aaa…`；O03d 点击下载后凭据清除（`cleared`）；**真实对象字节 GET 未执行**：无 MinIO（镜像/二进制缺失、`:9000` 无监听）→ `BLOCKED_EXTERNAL (MINIO_UNAVAILABLE)`，E2E 以拦截 204 仅阻止主框架跳转，**不计 PASS** |
| 16 | 商户后台查看订单 | **PARTIAL** | M06 商户后台 `/dashboard/products` 可见新商品（截图 `ev_merchant_products.png`）；`GET /orders/:orderNo` 端点存在且租户隔离（F03 B→404）；**商户后台订单详情页未在脚本中点击验证** |
| 17 | 平台后台查询同一订单 | **BLOCKED_AUTH / 未执行** | 平台管理员账号需真实身份资料/生产级 MFA（未授权，`BLOCKED_AUTH`）；本轮未以平台角色查询同一订单（只读平台端点存在，Phase33 对账差异只读端点等为既有） |
| 18 | 完整审计链可追溯 | **PARTIAL** | DB 侧可追溯：`payment_state_transition_audit` 2 行 + `financial_event` + `order_fulfillment_bridge` + `delivery_entitlement` + `payment_operation` 4 行；平台审计 UI 未查询（同上 17） |

**场景 A 判定：`PASS_WITH_GAPS`**（步骤 1–14 实测 PASS；15 外部阻断；16/18 部分；17 授权阻断）。

---

## 4. 场景 B / C / D

### 4.1 场景 B — 数字商品退款（11 步）：`PARTIAL`（写链冻结）

| 步 | 要求 | 结果 |
|---|---|---|
| 1 | 买家提交退款申请 | 运行态：MOCK_ONLY 下写链以 **422 冻结**（权威支付/清算证据缺失，`REFUND_AUTHORITATIVE_EVIDENCE_MISSING` 语义）；本轮浏览器脚本未发起退款写请求；隔离库 `refund_request` 0 行（E2E 前后均 0） |
| 2 | 校验订单与支付事实 | 领域校验存在且单测通过（`refund-flow.test.ts` 19、`refund-evidence.test.ts` 4）；运行态因无权威证据 fail-closed |
| 3 | 校验累计退款金额 | 单测覆盖（超额 → `REFUND_AMOUNT_INVALID`）；`0025` 唯一/检查约束 + `withOrderItemLock` |
| 4 | 商户/平台审批 | 默认套件 `refund-controller.test.ts`(4)、`refund-policy-b.test.ts`(7) 通过；运行态未执行 |
| 5 | Mock Refund 执行 | 未执行（冻结） |
| 6 | 退款结果持久化 | 未执行（`refund_request` 0 行） |
| 7 | Ledger Reversal | `OBSERVED_ONLY`、`journalId=null`、缺原始 journal 拒绝（`refund-ledger-integration.test.ts` 6）；`journal` 0 行 |
| 8 | Entitlement 按政策处理 | 领域适配器 `PostgresEntitlementRevocationAdapter` 存在（`refund.module.ts:49-51`）；运行态未执行 |
| 9–11 | 买家/商户/平台看到退款状态 | 买家只读列表端点 + `buyer-refund-list.contract.test.ts`(3)；运行态无数据可显示 |

判定：`PARTIAL (WRITE_PATH_FROZEN_422)`；不计 E2E PASS。详见 `REFUND_DISPUTE_INTEGRATION.md`。

### 4.2 场景 C — 争议处理（10 步）：`PARTIAL`

| 步 | 要求 | 结果 |
|---|---|---|
| 1–10 | 创建→证据→商户回应→平台补证→审核→裁决→三端一致→审计 | 领域状态机单测通过（`dispute-state-machine.test.ts` 4、`dispute-order-binding.test.ts` 6、`platform-admin.test.ts` 5、`notification-outbox.test.ts` 4）；PG 原子路径单测/隔离证据存在（`phase14-ops-atomic-mutation.test.ts` 12、`ops-atomic.service.test.ts` 6）；**默认 `OPS_PERSISTENCE_MODE=memory`**（重启丢失，切 PG 需 DR-DB-03）；**SLA 未实现**；`/platform/ops/tasks` 端点不存在；`ops_dispute`/`ops_dispute_evidence` 无 RLS（DB-ISO-01）；本轮浏览器未执行争议全链 |

判定：`PARTIAL`（领域真、运行态默认内存、SLA/任务端点缺失、未做浏览器全链）。

### 4.3 场景 D — 失败恢复（10 步）

| 步 | 要求 | 结果 | 证据 |
|---|---|---|---|
| 1 | Checkout 提交后模拟网络中断 | **未注入**（本轮未做断网故障注入） | — |
| 2–3 | 重试 / 不产生重复订单 | **PASS（等价实测 + 单测）**：重放支付不产生第二笔；checkout 幂等键同键同单（`order-idempotency.unit.test.ts` 5；gated runtime `idempotent` 用例） | `ev_api_default_suite_final.log`、`ev_buyer_runtime_gated_final.log` |
| 4–5 | 支付事件重复提交 / 不产生重复支付结果 | **PASS（实测）**：P04 `provider_inbox 0→2→2`、`PAYMENT_CAPTURED 0→1→1`、`payment_state` 不变；`payment_operation` 追加 2 条 `NONE`（OBS-1） | `ev_browser_e2e_round2_final.log`、`ev_round2_db_state_final.txt` |
| 6–8 | Worker 中途停止 / 重启恢复 / 不重复授权 | **单测通过，未真实注入**：`recovery-runtime.test.ts`(7)、`ledger-recovery.test.ts`(4)、`alert-outbox-worker.test.ts`(5)；Fulfillment worker 默认未调度（memory/DR-DB-02） | `ev_api_default_suite_final.log` |
| 9 | 退款任务不重复执行 | 单测：`refund-unknown-containment.test.ts`(15)、`phase10-ops-idempotency.test.ts`(6)；运行态冻结 | 同上 |
| 10 | 最终状态与审计一致 | **PASS（实测）**：paid + entitlement active + bridge fulfilled + inbox 2 + audit 2 一致 | DB 快照 |
| 附 | 失败/冲突响应可判定 | **PASS（实测）**：429 `AUTH_RATE_LIMITED`（限流 fail-closed，`ev_round2_ratelimit429_*.log`）；400 `VALIDATION_ERROR`/`ORDER_FILE_UNSAFE`；403 `ORDER_INVALID_ACCESS`；404 `ORDER_NOT_FOUND`/`NOT_SUPPORTED`；409 `ORDER_PAYMENT_PATH_CONFLICT`/`CART_VERSION_CONFLICT`（单测/前端信封单测） | 各日志 |

判定：`PARTIAL`（幂等/重放/冲突 实测 PASS；网络中断注入、真实停服重启、Worker 恢复为单测覆盖，未做运行态故障注入）。

---

## 5. 场景 E — 租户隔离

| 断言 | 结果 | 证据 |
|---|---|---|
| Tenant A / B 两商户建立 | PASS（E2E 每次运行新建独立商户 A；B 由 F03 新建） | M01、F03 |
| B 读 A 订单（应用层） | **404 `ORDER_NOT_FOUND`**，响应无订单事实 | F03 |
| B 尝试支付/下载 A 订单（无/错凭据） | 400 `VALIDATION_ERROR` / 403 `ORDER_INVALID_ACCESS`，无 URL | O04a/O04b |
| 无凭据上下文读取支付页/订单页 | 不显示商品名/金额 | F01/F02 |
| DB 层：无 GUC / 未知租户 | 0 行 | NEG-01/NEG-08 |
| DB 层：9 张 RLS 表跨租户 SELECT | `tenant_b_visible=0` 全部 | NEG-02/03 |
| DB 层：跨租户 UPDATE | 0 行，B 行未变 | NEG-04 |
| DB 层：跨租户 INSERT（tenant_id=B，GUC=A） | RLS WITH CHECK 拒绝，0 行 | NEG-05 |
| DB 层：`refund_request`/`financial_event`/`quote_order_binding` 直读 | permission denied | NEG-03b/NEG-06 |
| **例外**：`order_access`/`ops_dispute`/`ops_dispute_evidence` 无 RLS | `order_access` 跨租户可见 7 行（含 B 1 行） | NEG-07 → **FINDING DB-ISO-01（DR-ISO-01）** |

判定：`TENANT_ISOLATION_GATE: PASS_WITH_GAPS`（应用层 + RLS 表全部通过；三张无 RLS 表为已披露缺口）。

---

## 6. §15 异常注入矩阵 — 43 条逐项结果

> 结果类：成功 / 拒绝 / 冲突 / 重试 / 隔离 / 人工。证据类型：`E2E`=本轮真实浏览器+隔离 PG16 实测；`GATED`=本轮隔离 PG16 门控套件；`单测`=默认自动化套件通过（非运行态注入）；`未注入`=本轮未执行该异常注入，仅设计/静态存在。

### 6.1 商品 / 报价（GQ-01…09）

| ID | 异常 | 结果类 | 证据与说明 |
|---|---|---|---|
| GQ-01 | 合法商品创建+发布（USD/JPY/KWD exponent） | 成功 | `E2E` M03/M04/B01（USD 29900→`$299.00`，exponent 2）；多币种 exponent 由 `product.service.test.ts`（`currency_exponent/display_amount`）与 `money.test.ts`(31) `单测` |
| GQ-02 | 非 ISO 币种 | 拒绝 | `单测`：`product.service.test.ts`「rejects non-ISO currencies on create/update」；未批准币种报价 `quote-error.test.ts` → 422 `POLICY_NOT_ALLOWED`（本轮新增） |
| GQ-03 | 浮点/负数/超 MAX_SAFE_INTEGER | 拒绝 | `单测`：`product.service.test.ts`「rejects float amount and lowercase currency」；金额域 `amount.test.ts`/`money.test.ts` |
| GQ-04 | 旧字段 `priceAmount/currency/summary` | 拒绝 | `单测`（DTO 白名单，`VALIDATION_ERROR` 400）；本轮未逐字段重放 |
| GQ-05 | 同幂等键不同报价内容 | 冲突 | `单测`：`quote.service.test.ts`、`quote-error.test.ts` → 409 `QUOTE_IDEMPOTENCY_CONFLICT` |
| GQ-06 | 订单金额与报价快照不一致 | 拒绝 | `单测`：`quote-error.test.ts` → 422 `QUOTE_AMOUNT_MISMATCH`（`gcos_quote_order_finalize` 快照校验） |
| GQ-07 | quote token 过期/已撤销 | 拒绝 | `单测`：`quote-error.test.ts`/`quote.service.test.ts` → `QUOTE_ACCESS_INVALID`；运行态未注入过期 token |
| GQ-08 | 无交付文件 / 文件不安全 / 分类不允许 | 拒绝 | `E2E`（实际观测）：QA round-2 首跑夹具缺 `final_*` → `checkout` 400 `ORDER_FILE_UNSAFE`（`buyer-checkout.service.ts:710-720`）；无文件 → `ORDER_NO_DELIVERABLE_FILE`（`:708`、`order.service.ts:378`）`单测/源码` |
| GQ-09 | 并发改价与下单 | 冲突 | `未注入`：双会话并发改价+下单未在本轮运行；订单按 Quote 快照成交由 `quote_order_binding`+不可变快照设计保证（`单测` 快照绑定）；无 `ORDER_STATE_CONFLICT` 并发实测 |

### 6.2 订单 / 支付（OP-01…11）

| ID | 异常 | 结果类 | 证据与说明 |
|---|---|---|---|
| OP-01 | 正常购买支付成功 | 成功 | `E2E`：P03 + DB `paid`/`succeeded`/`PAYMENT_CAPTURED`/entitlement |
| OP-02 | 未认证下单 | 拒绝 | `单测`（守卫）：`AUTH_UNAUTHENTICATED` 401；未在浏览器以未登录商户重放 |
| OP-03 | 店铺未公开/商品未发布/租户停用 | 拒绝 | `单测`：`public-website.service.test.ts`（仅 published/active 可见）、`product.service.test.ts`（状态机）；E2E 为正向发布后才公开（顺序保证） |
| OP-04 | 同幂等键重复下单 | 重试 | `单测` `order-idempotency.unit.test.ts`(5) + `GATED` runtime（`idempotent:true`、同 orderNo）；E2E 未重复提交同键 |
| OP-05 | 重复支付事件（同 event_id） | 重试 | `E2E` **P04 实测**：重放 201，inbox 0 增量、captured 0 增量；`GATED` `mock-payment-bridge.integration.test.ts` 1/1 |
| OP-06 | 同 event_id 内容冲突 | 人工 | `单测`：冻结 reducer `EVENT_ID_CONTENT_CONFLICT` → `needs_review`（`payment-state-machine.test.ts`、`payment-core-phase33.test.ts`） |
| OP-07 | 支付权威失败 | 拒绝 | `单测`：`PROVIDER_AUTHORITATIVE_FAILED` → `failed`；无 entitlement |
| OP-08 | 支付超时无权威结果 → 补拉 | 重试 | `单测`：`unknown_review`/`processing` → `RETRIEVE_AUTHORITATIVE_RESULT`；`recovery-runtime.test.ts`(7) |
| OP-09 | 伪造/不一致成功证据 | 拒绝 | `单测`：`EVIDENCE_INCONSISTENT` / quarantine（`payment-core-phase33.test.ts`、`payment-state-machine.test.ts`） |
| OP-10 | 非 paid 再支付 / 已付取消 | 冲突 | `E2E` 同路径重放 → 201 幂等（P04）；异路径 → 409 `ORDER_PAYMENT_PATH_CONFLICT`（`mock-payment-bridge.service.test.ts` 12 例 `单测`）；取消 `order-cancel.unit.test.ts` `单测` |
| OP-11 | 跨租户访问订单 | 隔离 | `E2E` **F03**：`404 ORDER_NOT_FOUND`；`GATED` auth/product/store/merchant RLS 负向；独立探针 NEG-01…08 |

### 6.3 履约（FL-01…07）

| ID | 异常 | 结果类 | 证据与说明 |
|---|---|---|---|
| FL-01 | 正常交付 | 成功 | `E2E`：权益 active + bridge `fulfilled`（与支付同事务）；服务履约状态机 `NOT_STARTED→…→COMPLETED` 经 `fact.to` 为 `单测`（`fulfillment.test.ts`）；独立 worker 未调度 |
| FL-02 | 未支付请求履约/下载 | 拒绝 | `单测`：`fulfillment.test.ts` `ORDER_ENTITLEMENT_MISSING`/状态冲突；运行态 pending 状态下载未单独重放（无凭据/错凭据已实测 400/403） |
| FL-03 | 重复履约事件 | 重试 | `E2E` 间接实测：重放支付后 `delivery_entitlement` 仍 1 行；`单测` 幂等事件 |
| FL-04 | 非法状态跳跃 | 拒绝 | `单测`：`fulfillment.state-machine`（`fulfillment.test.ts`） |
| FL-05 | 文件扫描不可用 / 文件不安全 | 拒绝 + 外部阻塞 | `E2E` 实测 400 `ORDER_FILE_UNSAFE`（不安全/不完整文件 fail-closed）；ClamAV 不可用 → `BLOCKED_EXTERNAL`（超时测试未运行） |
| FL-06 | API 停服期间履约页 | 重试 | `未注入`：本轮未做停服/恢复两段注入（前端错误态 + `request_id` 由 `phaseF-*` 单测与统一错误处理覆盖） |
| FL-07 | 跨租户下载 URL | 隔离 | `E2E` O04a/O04b：无/错凭据 400/403 且无 URL；预签名 URL 含签名+有效期，不暴露裸对象键；B 无 A 凭据 |

### 6.4 退款（RF-01…08）

> 运行态：MOCK_ONLY 退款写链 **422 冻结**（未执行成功路径）；以下均为**领域单测/控制器单测**层面的结果类，不冒充运行态实测。

| ID | 异常 | 结果类 | 证据与说明 |
|---|---|---|---|
| RF-01 | 正常退款全链 | 成功（未达） | `单测`：状态机/流程通过；**运行态冻结 422** → 不计成功 |
| RF-02 | 重复退款申请 | 冲突 | `单测`：`refund-flow.test.ts`（`REFUND_DUPLICATE` 语义；`0025` 唯一约束） |
| RF-03 | 超额 / 无权威证据 | 拒绝 | `单测`：`REFUND_AMOUNT_INVALID`、`REFUND_AUTHORITATIVE_EVIDENCE_MISSING`（`refund-flow.test.ts`、`refund-policy-b.test.ts`）；运行态 422 即此 fail-closed |
| RF-04 | 非法跨步 REQUESTED→SUCCEEDED | 拒绝 | `单测`：`refund-state-machine.test.ts` → `REFUND_STATE_CONFLICT` |
| RF-05 | buyer/merchant 推进 UNKNOWN | 隔离/拒绝 | `单测`：`MANUAL_ONLY_TRANSITIONS` → `REFUND_FORBIDDEN`（`refund-state-machine.test.ts`、`phase17-p1-security.test.ts`） |
| RF-06 | Provider 返回 UNKNOWN | 人工 | `单测`：`refund-unknown-containment.test.ts`(15)，仅平台 `resolve-unknown` |
| RF-07 | 终态再操作 | 拒绝 | `单测`：`REFUND_STATE_CONFLICT` |
| RF-08 | 跨租户查退款 | 隔离 | `单测`：`refund-controller.test.ts`、`buyer-refund-list.contract.test.ts` → `REFUND_NOT_FOUND`；DB：`gcos_app` 无 `refund_request` 直连权限（NEG-06 `GATED` 探针） |

### 6.5 争议（DP-01…08）

> 运行态：默认 `ops=memory`，未做浏览器/持久化运行态争议注入；以下为领域/持久化单测结果类。

| ID | 异常 | 结果类 | 证据与说明 |
|---|---|---|---|
| DP-01 | 正常争议全链 | 成功（未达运行态） | `单测`：`dispute-state-machine.test.ts`(4)；PG 原子路径 `phase14-ops-atomic-mutation.test.ts`(12)；默认 memory → 运行态 PARTIAL |
| DP-02 | 订单绑定不存在/跨租户 | 拒绝/隔离 | `单测`：`dispute-order-binding.test.ts`(6)；`OPS_NOT_FOUND`/`OPS_DISPUTE_ORDER_BINDING` |
| DP-03 | 非 OPEN/EVIDENCE_REQUESTED 追加证据 | 拒绝 | `单测`：`OPS_STATE_CONFLICT`（`dispute-state-machine.test.ts`） |
| DP-04 | 非 EVIDENCE_REQUESTED 态 respond | 拒绝 | `单测`：`OPS_STATE_CONFLICT` |
| DP-05 | 终态再裁决/关闭 | 拒绝 | `单测`：`OPS_TERMINAL_STATE` |
| DP-06 | 缺证据请求裁决 | 人工 | `单测`：状态机要求先 `EVIDENCE_REQUESTED`（`dispute-state-machine.test.ts`） |
| DP-07 | 非平台角色调用 resolve | 隔离 | `单测`：`OPS_FORBIDDEN`（`dispute-state-machine.test.ts`、`platform-admin.test.ts`） |
| DP-08 | 争议事件重复投递 | 重试 | `单测`：`phase10-ops-idempotency.test.ts`(6)、`ops-atomic.service.test.ts`(6)、`postgres-ops-store.test.ts`(7) 幂等审计 |

**矩阵自检**：43/43 条均给出明确结果类，无「静默失败」项。其中浏览器/PG 运行态直接实测：GQ-01（部分）、GQ-08、OP-01、OP-05、OP-10（幂等侧）、OP-11、FL-01（数字权益侧）、FL-03（间接）、FL-05（文件安全侧）、FL-07；其余为默认自动化单测 / gated 套件覆盖，或明确标注 `未注入`（GQ-09、FL-06）与运行态冻结（RF-01、DP-01）。**未注入与冻结项不计 PASS。**

---

## 7. SKIP / BLOCKED / 未执行 清单（不计 PASS）

| 类 | 内容 | 原因 |
|---|---|---|
| SKIP（默认套件 20 文件 / 215 用例） | 全部 gated 套件（`RUN_DB_TESTS`、`RUN_S3_TESTS`、`RUN_SCAN_TESTS`、`GCOS_RT_INTEGRATION`、`GCOS_BUYER_SESSION_SCHEMA`、`UNIFIED_PG_RUNTIME`、`FEE_SNAPSHOT_PG_RUNTIME`、`GCOS_MFA_RUNTIME` 等） | 门控默认关闭；其中 4 类本轮已单独开启并留证（§1），其余仍 SKIP |
| BLOCKED_EXTERNAL | MinIO 对象字节下载/完整性；ClamAV 真实扫描/超时；真实对象存储端到端 | 本机无镜像/二进制，`:9000` 无监听 |
| BLOCKED_AUTH | 平台管理员账号/平台后台查询（场景 A17）；0043/0044/0046；0052–0055 账本注册；退款真实权威证据；Fulfillment/Ops/Outbox 默认切 PG；真实 Provider/资金；MFA enforce；生产部署 | 未授权 |
| 未注入 | 网络中断（D1）、停服恢复（FL-06）、并发改价下单（GQ-09）、Worker 真实中断重启（D6–D8）、过期 quote token（GQ-07）、第二 Web origin（XHR-4） | 本轮范围/环境限制，如实列出 |
| 未实现 | 争议 SLA、`/platform/ops/tasks` 端点 | 源码缺失 |

---

## 8. 结论（本报告范围）

- 浏览器独立验证 **36/36 PASS**；隔离库状态与日志逐项一致（订单 paid、权益 active、bridge fulfilled、inbox 2、captured 1、audit 2）。
- `TRANSACTION_E2E_GATE: PASS_WITH_GAPS`（场景 A `PASS_WITH_GAPS`；B/C/D `PARTIAL`：退款冻结、争议 memory/SLA、故障注入未做；下载字节 `BLOCKED_EXTERNAL`；平台后台 `BLOCKED_AUTH`）。
- `DATABASE_PERSISTENCE_GATE: PASS_WITH_GAPS`（隔离 PG16 默认/memory 与 gated/postgres 分层实测通过；0043/0044/0046/0052–0055 未授权；默认仍 memory 的模块未 cutover）。
- `ENGINEERING_GATE: PASS` ｜ `TENANT_ISOLATION_GATE: PASS_WITH_GAPS` ｜ `SECURITY_GATE: PASS_WITH_GAPS` ｜ `COMMERCIAL_RELEASE: NOT_READY` ｜ 最终状态：`PARTIAL`（按 §21：核心业务链仍有关键环节未闭合——退款写链冻结、争议运行态、平台后台与对象存储外部阻断）。
