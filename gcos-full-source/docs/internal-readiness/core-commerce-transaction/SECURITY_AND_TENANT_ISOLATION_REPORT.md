# SECURITY AND TENANT ISOLATION REPORT — 安全与租户隔离报告

工作包：`GCOS-CORE-COMMERCE-TRANSACTION-SYSTEM-COMPLETION` ｜ 环境：隔离 PG16 + 本地真实 API/Web ｜ `COMMERCIAL_RELEASE = NOT_READY`
本报告只陈述本轮（2026-12-15/16）实测与源码事实；未进行渗透测试，未授权生产、MFA enforce 或真实资金。

---

## 1. 冻结安全边界（复核 MATCH，未改）

| 对象 | SHA-256（前缀…后缀） | 本轮复核 |
|---|---|---|
| `apps/api/src/auth/session.guard.ts` | `ae4ce7cd…034d7de` | MATCH |
| `apps/api/src/platform/platform.guard.ts` | `1f2cf6c2…1bcaa2b81` | MATCH |
| `packages/contracts/src/payment-state-machine.ts` | `b2eb4b06…b09b5d9` | MATCH |
| `infrastructure/db/*.sql` 聚合（119 文件） | `e288d18a…e754f16` | MATCH |
| Ledger 控制源 | `a1ee16ca…09c62c2` | MATCH |

- `MFA_ENFORCEMENT_MODE=off|shadow|enforce`：当前保持 shadow（或 off），**enforce 未授权**。
- 客户端提交的 `tenantId` 不可信：租户由会话/守卫解析（`bind store to session-resolved tenant`，`store.service.test.ts`：「binds the store to the session-resolved tenant, never a client value」）。
- 未修改 SessionGuard / PlatformGuard / 支付状态机；未新增 Migration；未在生产库执行任何语句。

---

## 2. 认证、会话与请求完整性（浏览器实测 + 单测）

| 控制 | 实现 / 事实 | 证据 |
|---|---|---|
| 买家会话 | `POST /buyer/session` 200 签发 `gcos_buyer_session` + `gcos_buyer_csrf`（HttpOnly 会话 + 可读 csrf） | E2E `E01/E02` |
| CSRF 双提交 | prepare 携带 `x-csrf-token`（来自 `gcos_buyer_csrf`）；checkout 另带 `Authorization: Bearer <quote accessToken>` + `Idempotency-Key` + 与 prepare 分离的 CSRF | E2E `B03/B04`（`xhr_log.json`：`authorization=true idempotencyKey=true csrf=true`） |
| 商户端点 | Session + `gcos_csrf` 双提交 | E2E `M02–M05`、F03 |
| 订单凭据 fail-closed | `/public/orders/:orderNo/*` 必须 `{accessToken}`：空 → 400 `VALIDATION_ERROR`（不进入业务逻辑）；错误 → 403 `ORDER_INVALID_ACCESS` | E2E `O04a/O04b` |
| 无凭据页面不泄事实 | 新上下文打开 `/pay/:orderNo`、`/order/:orderNo`：不显示商品名/金额，提示需订单查询凭据 | E2E `F01/F02`（截图 `screenshots/ev_no_token_*.png`） |
| 凭据存储与清理 | 仅 `sessionStorage`（同标签页会话）；下载授权成功后立即清除（`token_after=cleared`） | E2E `O02/O03d` |
| 限流 fail-closed | `public-order-pay`、`public-order-download-url`、`public-order-query`、`buyer-cart-prepare`、`buyer-checkout`、`auth-register` 等 `RateLimitGuard` + `@RateLimit(..., failClosed:true)`；超限返回 `429 AUTH_RATE_LIMITED` | 实测 429 原始日志：`evidence/ev_round2_ratelimit429_download-url.log`（10/5min 用尽后第 11 次）、`evidence/ev_round2_ratelimit429_order-query.log`；Redis 计数键 `rl:<name>:<dimension>:<hash>`（隔离 Redis 16381） |
| 错误响应不泄内部 | `all-exceptions.filter.ts` 仅输出白名单字段级 `details`（400 + ValidationPipe message 数组、严格语法、最多 20 条、不回显值/DB/堆栈/请求头）；`all-exceptions.filter.test.ts` 3/3；本轮实测 400 响应只含 `field/message` 约束文本 | `evidence/ev_core_filter_test.log`、E2E O04a 响应原文 |
| 无 simulator 越权 | `AUTH_TOKEN_SIMULATION_DELIVERY=true` 仅用于隔离环境 token 模拟投递；不改变守卫判定 | 隔离 API env |

---

## 3. 租户 / 买家隔离（实测汇总）

| 编号 | 场景 | 结果 | 证据 |
|---|---|---|---|
| ISO-B01 | 商户 B 会话读取商户 A 的订单 `GET /orders/:orderNo` | **404 `ORDER_NOT_FOUND`**（响应无订单事实） | E2E `F03` |
| ISO-B02 | 商户 B 尝试在浏览器/API 中使用 A 的订单号支付、下载 | 订单凭据 fail-closed（B 无 A 的 accessToken；错误/空凭据 403/400） | E2E `O04a/O04b` |
| ISO-D01 | `gcos_app` 无 `app.tenant_id` 读取 | 0 行 | NEG-01 |
| ISO-D02 | `gcos_app` GUC=A 读取各 RLS 表跨租户行 | 全部 `tenant_b_visible=0`（`customer_order`/`order_item`/`delivery_entitlement`/`order_fulfillment_bridge`/`fee_snapshot`/`provider_event_inbox`/`payment_state`/`product`/`store`） | NEG-02/03 |
| ISO-D03 | GUC=A 更新 B 的订单 | 0 行；管理员复核 B 订单未变 | NEG-04 |
| ISO-D04 | GUC=A 插入 `tenant_id=B` 的履约桥行 | `new row violates row-level security policy for table "order_fulfillment_bridge"`，0 行落库 | NEG-05 |
| ISO-D05 | `gcos_app` 直读 `refund_request` / `financial_event` / `quote_order_binding` | `permission denied`（grant 层 + definer 设计） | NEG-03b/NEG-06 |
| ISO-D06 | GUC=未知租户 | 0 行 | NEG-08 |
| **ISO-F01** | `gcos_app` 在 GUC=A 下读取**无 RLS** 的 `order_access` | **可见 7 行（含租户 B 1 行）** + 其 `token_hash`；`ops_dispute`/`ops_dispute_evidence` 无 RLS（0 行） | NEG-07 → **FINDING DB-ISO-01** |
| ISO-U01 | 履约桥 `order_fulfillment_bridge` 跨租户/跨单 FK（三元组约束 `order_fulfillment_bridge_order_triple_fk`）+ FORCE RLS | 隔离库实测 | 02 号报告 §3；NEG-05 |
| ISO-W01 | W3 店铺公开身份边界：`Website.slug ≠ Store.slug`，公开站点读取仅 published release | 默认套件 + `06_W3_STORE_IDENTITY_BOUNDARY.md` | 未在本轮改动 |

### FINDING DB-ISO-01（中/低，纵深防御缺口，已披露未擅改）

`order_access`、`ops_dispute`、`ops_dispute_evidence` 三表未启用 RLS（`relrowsecurity=false`、0 策略）；`gcos_app` 对 `order_access` 有 SELECT/INSERT/UPDATE/DELETE，对 `ops_dispute` 有 SELECT/INSERT/UPDATE。实测租户 A 上下文下 `gcos_app` 可读取全部 7 条 `order_access`（含租户 B 1 条）与 `token_hash`。

- 影响评估：`token_hash` 为订单访问凭据的哈希（非明文）；正常业务按 `token_hash` 等值查询命中后才返回订单，持有凭据者才能取数。风险在于：若 API 进程被攻破或出现未带 `tenant_id` 过滤的查询，这三张表没有 RLS 第二道防线；`ops_dispute` 当前 0 行，实际暴露面待争议数据产生后放大。
- 处置：按冻结边界本轮**不新增 Migration**；已登记为 Decision Request **DR-ISO-01**（为三表启用 RLS FORCE + 租户/平台策略，或收紧 `gcos_app` 授权；需新迁移编号授权后实施）。状态：`OPEN / AWAITING_AUTHORIZATION`。

---

## 4. 支付与文件安全

| 控制 | 事实 | 证据 |
|---|---|---|
| 模拟支付不可冒充真实 | `mockPaymentAllowed()` 需 `NODE_ENV=development` + `MOCK_PAYMENT_ENABLED=true`；provider=`MOCK_ONLY`；`is_mock_payment=t`；`recorded_state=OBSERVED`；UI 三处显式「模拟/非真实收款」 | `PAYMENT_FULFILLMENT_INTEGRATION.md §4`；E2E P02/P03 |
| 支付事件权威校验 | 冻结 reducer：金额/币种/租户/事件键不一致 → 隔离；`EVENT_ID_CONTENT_CONFLICT` → `needs_review`；`fact.to` 唯一履约信号出口 | `payment-state-machine.test.ts`（25）、`payment-core-phase33.test.ts` |
| 重复事件 | 重放 0 增量（inbox 2→2、captured 1→1）；操作投影 OBS-1（append-only NONE） | E2E P04 + DB 快照 |
| 文件安全 fail-closed | 下单：`digital_file_id` 非空且 `purpose='digital_delivery' AND status='available' AND scan_status='clean'` 且 `final_object_key/final_version_id/final_sha256/final_size_bytes` 全非空，否则 400 `ORDER_FILE_UNSAFE`（`buyer-checkout.service.ts:707-720`）；下载：`order.service.ts:912` 再次校验 | QA round-2 首跑真实 400（夹具缺 `final_*`）；`ev_round2_db_state_final.txt` |
| `fileId` ≠ 下载授权 | 下载需订单凭据 + 权益（`delivery_entitlement` active）；直传 `fileId` 不构成授权；无/错 token 403/400 | E2E O03/O04；`order.service.ts` 下载授权逻辑 |
| 预签名 URL | 仅返回签名 URL（`X-Amz-Algorithm/X-Amz-Signature/X-Amz-Expires/versionId`），不直接代理对象；下载成功即清除本地凭据 | E2E O03b/O03d |
| 对外 Endpoint 分离 | 下载签名对外 Endpoint 与内部 Endpoint 分离、生产 fail-closed（Phase26 既有） | 源码事实（本轮未改） |
| 真实对象字节 | `BLOCKED_EXTERNAL (MINIO_UNAVAILABLE)`，未验证 | 见 E2E 日志 |

---

## 5. 依赖与供应链（摘要；详情见 `DEPENDENCY_SECURITY_REVIEW.md`）

- `package.json` `pnpm.overrides`：`cross-spawn@7.0.6→7.1.2`、`minimatch@11.0.9→11.0.13`（`pnpm-lock.yaml` 已重生成，`3.1.5/9.0.9` 未动）。
- `pnpm audit --json`（705 依赖，`evidence/ev_core_audit_after.json`）：修复前 `critical=4 high=20 moderate=30 low=7`（60 advisories）；修复后 **`critical=3 high=18 moderate=30 low=6`（56 advisories；metadata：info 0 / low 6 / moderate 30 / high 18 / critical 3）**，cross-spawn  advisories 归零。
- 剩余 critical：`tinypool`/`vitest`（需 major 升级，未授权）；其余 high 集中在构建/开发链（`multer`、`webpack`、`postcss`、`js-yaml`、`glob`、`tmp`、`picomatch`、`lodash`、`body-parser` 等，多为 dev/传递依赖）。未做全量 major 升级，残余风险 `OPEN`。

---

## 6. 测试与门禁证据（安全相关）

| 项 | 结果 |
|---|---|
| 默认 API 套件 | 198 文件：178 passed / 20 skipped；1286 passed / 215 skipped（含 `all-exceptions.filter.test.ts`、`outbox-security-static.test.ts` 4、`phase9-api-fault-hook.static.test.ts` 3、`payment-core-phase33.test.ts`、`phase17-p1-security.test.ts`） |
| Web 套件 | 16 文件 202 passed（含 `phaseF-api-envelope.test.ts` 4） |
| `RUN_DB_TESTS` gated（gcos_test） | 13 文件 108 passed / 2 skipped：含 `auth.service.test.ts`（"enforces tenant isolation via RLS"、"fails closed: no tenant context"）、`product`/`store`/`merchant`/`website` 的 RLS 跨租户用例 |
| Unified PG gated | 8/8 passed |
| FeeSnapshot RLS gated | 12/12 passed |
| 浏览器独立 E2E | 36/36 PASS（含 F01/F02/F03/O04a/O04b/限流 429 另证） |
| 冻结哈希 | MATCH（见 §1） |

---

## 7. 残余风险与未闭合（诚实披露）

| 风险 | 状态 |
|---|---|
| DB-ISO-01 三表无 RLS | OPEN，DR-ISO-01 待授权 |
| 退款写链 422 冻结 | 运行态未验证（见 `REFUND_DISPUTE_INTEGRATION.md`） |
| 争议默认 memory + SLA 缺失 | PARTIAL |
| 真实字节下载未验证（MinIO 不可用） | BLOCKED_EXTERNAL |
| 依赖 critical/high 未清零（vitest/tinypool 等需 major） | OPEN（未授权） |
| 无第三方渗透测试 / 无生产环境验证 | NOT_DONE（未授权） |
| MFA 仅 shadow、商业 enforce 未授权 | 未授权 |
| XHR 第二 Web origin 验证 | 上一阶段脚本 `XHR-4` 显式 SKIP（需第二 origin），不计 PASS |
| 全量敏感信息扫描 | 本轮未重跑（上一工作包历史扫描结论不作为本轮新证据）；本轮改动仅源码/测试/文档，无凭据写入 |

**结论**：`SECURITY_GATE: PASS_WITH_GAPS`（新增 DB-ISO-01 一项纵深防御缺口 + 依赖残余 + 外部阻断），`TENANT_ISOLATION_GATE: PASS_WITH_GAPS`（应用层与 RLS 表全部通过负向实测；三张无 RLS 表为缺口），`COMMERCIAL_RELEASE: NOT_READY`。
