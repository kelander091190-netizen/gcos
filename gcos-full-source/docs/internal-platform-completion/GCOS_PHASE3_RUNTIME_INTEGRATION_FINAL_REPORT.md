# GCOS 第三阶段：跨模块业务闭环与运行态集成验收 — 最终报告

任务编号：`GCOS-INTERNAL-PLATFORM-COMPLETION-PHASE-3-RUNTIME-INTEGRATION-001`
工作基线：第二阶段最新代码及当前工作区
前置代码备份：`GCOS_BACKUP_20261206_174918`（CODE_CHANGE，verify PASS，CURRENT 指向，未删历史）
专用隔离运行库：`gcos_phase3_runtime_integration_001`（从 `gcos_commercial_v1_pg16_rt_001` 克隆；容器 `gcos-mvp05-s2-pg16-test`，127.0.0.1:55432；`gcos_app` 应用身份；未连任何生产库）

---

## 0. 最终结论（先说边界）

```text
BASELINE_CHECK:                    COMPLETE_AND_ACCEPTED
CART→QUOTE→CHECKOUT→ORDER→FULFILLMENT (DB+HTTP 运行态): COMPLETE_AND_ACCEPTED
ONB-004 GATE (HTTP+PG16 运行态):   COMPLETE_AND_ACCEPTED
RECONCILIATION TENANT SCOPE (运行态): COMPLETE_AND_ACCEPTED
MIGRATION 0031 UP/DOWN/UP (PG16):  COMPLETE_AND_ACCEPTED
OUTBOX CROSS-PROCESS (真实 PG16):  COMPLETE_AND_ACCEPTED
BROWSER E2E (Edge 真实浏览器):      COMPLETE_AND_ACCEPTED（6 场景）
API CLEAN BUILD:                   COMPLETE_AND_ACCEPTED
FULL TEST/TYPECHECK/LINT/BUILD:    COMPLETE_AND_ACCEPTED
REFUND→ORDER→ENTITLEMENT→LEDGER:   IMPLEMENTED_NOT_FULLY_VERIFIED（历史数据关联验证；新数据端到端未做）
RECONCILIATION PLATFORM SCOPE:     BLOCKED（隔离集群缺可登录平台财务角色）
API→PG OUTBOX ENQUEUE:             PARTIALLY_IMPLEMENTED（Worker 已接 PG；API 入队仍 in-memory）
COMMERCIAL_RELEASE:                NOT READY
REAL PROVIDER/KYC/FUNDS/PRODUCTION: NOT_TOUCHED
```

严格区分：**单元/静态测试 ≠ DB 运行态 ≠ 浏览器 E2E**。本报告逐项标注证据层级。

---

## 1. 基线核对与备份

- 工作区第二阶段产物齐全（category-policy.service.ts / postgres-reconciliation-read.adapter.ts / 0031 migration / PHASE2_FINAL_REPORT.md）。
- CURRENT 备份指向 `GCOS_BACKUP_20261206_165247`（第二阶段建立）；本批代码修改前另建 `GCOS_BACKUP_20261206_174918`（CODE_CHANGE，verify PASS，未删历史，备份数 15）。
- PG16 容器健康；Redis 容器 `gcos-rt-redis` 已启动（127.0.0.1:16379）。
- 未用旧备份覆盖工作区，未执行任何生产库连接。

## 2. 实际代码变更清单（6 个源码/迁移文件）

| 文件 | 变更 | 原因 |
|---|---|---|
| `apps/api/src/common/rate-limit/rate-limit.module.ts` | `lazyConnect: true → false` | **真实 bug 修复**：lazyConnect+enableOfflineQueue:false 组合下 ioredis 从不建立连接，所有带 RateLimit 的端点 503（注册/登录全断）。冷启动缺陷，非冻结语义，fail-closed 保留 |
| `apps/worker/src/worker.ts` | 新增 `OPS_OUTBOX_PERSISTENCE=postgres` 时默认 source 用 `PostgresOutboxSource` | Worker 使用持久化数据源；默认仍 NOOP，PAY-EI 0023 未动 |
| `apps/worker/src/postgres-outbox-source.ts` | `mark()` 改为调用 0031 `gcos_ops_outbox_mark` DEFINER 函数 | **真实 bug 修复**：gcos_app 无直接 UPDATE 权，原直接 UPDATE 在运行态失败；DEFINER 同时做 lease_owner fencing |
| `apps/worker/src/postgres-outbox-source.test.ts` | 断言更新为 DEFINER 函数 | 适配实现，未删断言 |
| `infrastructure/db/0031_ops_outbox_persistence.sql` | 新增 `gcos_ops_outbox_mark` 函数 + GRANT | 同上；UP SHA `aea89889aa0991bf6bfb...` |
| `infrastructure/db/0031_ops_outbox_persistence.down.sql` | 新增对应 DROP | DOWN SHA `3f58a3bf753148c2ecea...` |

未改任何冻结语义（PAY-SM/PAY-EI/Ledger v1/Refund R2/Buyer Checkout/D-7/FeeLine 零费用/restricted 政策）。

## 3. Cart→Quote→FeeLine→Checkout→Order→Fulfillment 运行态（COMPLETE_AND_ACCEPTED）

**证据层级：真实 API HTTP（独立 node dist/main.js 进程，port 3011，连专用库）+ PG16 结构查询。**

| 步骤 | 结果 | 证据 |
|---|---|---|
| 商户注册 | HTTP 201；tenant/user 建立 | `auth/register`，修复 rate-limit 后可用 |
| Store 创建/发布 | HTTP 201，is_public true | `POST /store`、`POST /store/:id/publish` |
| Quote 创建 | HTTP 201；amount 1000/0/1000（零费用冻结语义）；accessToken 交付 | `POST /quotes` |
| Cart 创建 | HTTP 201；tenantId 正确、checkoutReady=true、version=1 | `POST /carts` |
| Checkout（D-7 冻结路径） | HTTP 200；orderNo `GC-20261206-00A807B2`、paymentIntent、status pending_payment、requestHashV2/resultDigest | `POST /buyer/checkout`（CSRF+Origin+Bearer quoteToken+Idempotency-Key） |
| 订单→履约桥接 | `order_fulfillment_bridge` 1 行（status pending），订单 1 行 | PG16 直查 |
| quote_order_binding | 1 行 | PG16 直查 |
| 幂等重放 | 同 idempotency-key → 同 orderNo、idempotent=true、同 resultDigest、订单数仍 1 | HTTP |
| 错误 cartVersion 重放 | 返回已绑定订单（D-7 quote 唯一约束优先，防重复建单），订单数仍 1 | HTTP |
| 跨租户访问 | 商户 B 读商户 A 商品 → `PRODUCT_NOT_FOUND`（防枚举） | HTTP |
| 事务一致性 | 历史 97 订单：权益 97/97 完整、履约桥接孤立 0 | PG16 直查 |
| FeeLine | `feeLinesHash=ZERO_HASH`、fee 全 0——**冻结语义保持，未启用真实费用** | Quote 响应 + 静态 |

## 4. Refund→Order→Entitlement→Ledger（IMPLEMENTED_NOT_FULLY_VERIFIED）

| 项 | 结果 | 层级 |
|---|---|---|
| 历史退款关联订单 | 14/14 有 order_id | PG16 运行态 |
| 幂等键唯一 | 无重复 | PG16 运行态 |
| generation fencing 痕迹 | 分布含 5（重试生效） | PG16 运行态 |
| SUCCEEDED 退款有 ledger_journal_id | **0/3**（历史 mock 数据早于 R2） | PG16 运行态 |
| financial_event 类型 | 仅 PAYMENT_CAPTURED（无 R2 新事件） | PG16 运行态 |

**未做**：新数据端到端退款审批（需完整 mock payment event→PAY-SM→paid 序列，PAY-EI 冻结需精确 payload，且需平台财务登录角色）。第二阶段 R2 已有 PG16 102/102 验证，本阶段不冒充新运行态证据。真实资金/Provider 严格未触及。

## 5. ONB-004 类别闸门运行态（COMPLETE_AND_ACCEPTED）

**证据层级：真实 HTTP + PG16 + 浏览器。**

发布路径（PATCH /products/:id/status，文件夹具就绪后）：
- `allowed`（phase3-allowed）→ **发布成功 active**
- `restricted` / `prohibited` / `review_required` / 缺类别 / 未知类别 → **Forbidden 拒绝**（真实 HTTP 403）

Quote/Checkout 前置路径：
- `allowed` → Quote 201
- `restricted`（模拟存量已 active）→ Quote **201**（既有规则在运行态成立）
- `prohibited` / `review_required` → **Forbidden**（网关映射为 NOT_SUPPORTED/Forbidden Exception）

**策略服务异常 fail-closed**：克隆库原本无 `product_category_policy` 表（0030 未执行），发布全部被拒（ServiceUnavailable），执行 0030 并注入策略后恢复正常——证明"表缺失/异常不默认放行"。

**restricted 规则追溯结论（只核查未改）**：
- PRD v2.2 ONB-004 仅定义四种状态 + 验收"禁止类别不能发布/结账"，**未定义 restricted 的具体行为**。
- 第二阶段实现的"restricted 拒新发布、许存量结账"是保守解释，**无明确原始决策依据**。
- 需创始人确认是否允许存量继续成交及额外状态限制；本阶段未改变该规则。

## 6. Reconciliation 运行态（Tenant COMPLETE / Platform BLOCKED）

| 项 | 结果 | 层级 |
|---|---|---|
| Tenant scope 开案 | `gcos_financial_open_reconciliation` 成功；OPEN/TENANT/difference=100/tenant 正确 | PG16 运行态（gcos_app + app.tenant_id） |
| 负金额 | CHECK 约束拒绝 | PG16 运行态 |
| 平台 scope 无上下文 | `FINANCIAL_PLATFORM_CONTEXT_REQUIRED` fail-closed | PG16 运行态 |
| 平台 scope 开案 | **BLOCKED**：`platform_visible()` 要求 session_user ∈ `gcos_financial_platform_reader`；隔离集群无该角色的可登录成员（`gcos_financial_platform_app` rolcanlogin=false） | PG16 运行态 |
| 读取失败≠无差异 | 代码层 fail-closed（第二阶段 5 tests） | 单元 |
| 不改历史账本消除差异 | write adapter 只调开案 SECURITY DEFINER 函数 | 代码审查 |

平台开案阻断是隔离集群角色配置问题，非代码缺陷；需在生产/授权环境配置正确的平台财务登录角色后复验。

## 7. Migration 0031 PG16 Up/Down/Up（COMPLETE_AND_ACCEPTED）

专用库执行（修复后版本 SHA UP `aea89889...`/DOWN `3f58a3bf...`）：
- Up → 表 1、索引 4（pkey/dedupe/due/scope）、约束 6、2 个 DEFINER 函数、gcos_app 权限 INSERT/SELECT（无 UPDATE）
- Down（空表）→ 成功
- 再次 Up → 成功（可重复）
- 非空 Down → `OPS_0031_DOWN_NONEMPTY_REFUSED: 1 rows would be lost`，事务回滚、数据保留
- **RLS 缺口**：`ops_outbox_entry` relrowsecurity=false/relforcerowsecurity=false。该表无 tenant_id、以 scope 分区、gcos_app 无 UPDATE 权，风险可控，但与安全专项"RLS FORCE"期望不完全一致——列为改进项。

## 8. API 与 Worker 跨进程 Outbox（COMPLETE_AND_ACCEPTED）

**证据层级：真实 PG16 + 独立 Node 进程（编译产物 `apps/worker/dist/postgres-outbox-source.js`），非 Mock。**

| 场景 | 结果 |
|---|---|
| API 侧写入 | 用 SQL 夹具 INSERT 模拟 enqueue（dedupe_key 唯一）；**API 自身入队仍 in-memory（PARTIALLY_IMPLEMENTED）** |
| Worker A 独立进程领取 | pending 3 → claim 3 → NOOP deliver → mark SENT 3；generation 1→2，lease 清空 |
| 并发 Worker A/B | A claim 3/sent 3；B 同时启动 claim 0（SKIP LOCKED）；最终 3 SENT，无重复 |
| fencing | worker-old 持 lease → worker-new mark 被 `OPS_OUTBOX_MARK_FENCED` 拒绝 |
| Lease 过期 | now_ms > lease_until 后重新领取，generation 2→3 |
| 重试/Dead Letter | 3 次 PENDING 重试后 DEAD_LETTER、attempts=3、last_error 记录 |
| 去重 | 重复 dedupe_key → unique violation（不重复入队） |
| 重启恢复 | 新进程 worker-restarted claim 1/sent 1（从 PG 继续） |
| NOOP sink | 全程无 email/SMS/HTTP/webhook |

脚本与原始输出：`docs/internal-platform-completion/phase3-runtime/PG_OUTBOX_CROSS_PROCESS.js`。

## 9. 浏览器端业务 E2E（COMPLETE_AND_ACCEPTED，6 场景）

**证据层级：Microsoft Edge 真实浏览器（playwright-core 1.65.2，临时目录安装）+ 真实 Web 3010 + API 3011 + PG16。**

| 场景 | 结果 |
|---|---|
| 登录页渲染 | 邮箱/密码输入框存在 |
| 商户登录 | API 201 → 跳转 `/dashboard`（业务断言：非 500、未停留 /login） |
| 商品管理页 | `/dashboard/products`，API `/products` 200 |
| 公开店铺浏览 | `/s/phase3-runtime-store` API 200，展示在售商品 |
| 平台对账工作台 | 商户 session 访问 → 跳平台登录，API `/platform/auth/me` 401（身份边界正确） |
| 跨租户/身份边界 | 商户不能访问平台后台 |

**过程发现并修复的环境问题**：Web rewrite 的 `API_UPSTREAM` 默认指向 3001（无服务）导致所有 API 500；首次 E2E 脚本把它误判为 PASS——已强化业务断言并重建 Web（带正确 upstream）后重跑，确认真实成功。原始结果 `BROWSER_E2E_RESULTS.json`。

**过程发现的业务隐患**：通过 SQL 夹具强置 active 的 prohibited/review 商品仍会出现在公开店铺（发布入口闸门有效，但 DB 被直接篡改时无二次过滤）——列为 defense-in-depth 改进建议，未改冻结语义。

## 10. API 干净构建与产物安全（COMPLETE_AND_ACCEPTED）

- 输出目录确认：`apps/api/dist`（tsconfig outDir），历史 `dist_pre_*` 为只读归档未动。
- 将当前 dist 非破坏性归档为 `dist_pre_phase3_20261206_181311`，确认无 dist 后从**空目录**执行官方 `pnpm --filter @gcos/api build`（nest build）→ EXIT 0，新 dist 1464 文件。
- 关键产物：`main.js`、`product/category-policy.service.js`、`quote/quote.service.js`、`postgres-reconciliation-read.adapter.js`、`rate-limit.module.js` 全部存在。
- 残留检查：旧 dist 366 JS → 新 dist 366 JS，**0 残留**。
- `emitDecoratorMetadata: true`；新产物模块图可加载（AppModule + 新模块）；main.js 含 AppModule/NestFactory。
- 未用独立 tsc 替代官方 nest build 验收。

## 11. 全量测试、类型检查、Lint、构建

| 项目 | 结果 |
|---|---|
| `pnpm typecheck`（6 包） | EXIT 0 |
| `pnpm lint` | EXIT 0 |
| `pnpm test` | API 763 PASS/164 skip；Web 220；Worker 15；shared/contracts/scan-core 全 PASS；0 FAIL |
| `pnpm build` | EXIT 0（API nest build + Web + Worker + 3 packages） |

## 12. 安全与数据一致性专项

- **RLS FORCE**：核心业务表 cart/quote/customer_order/order_item/delivery_entitlement/refund_request/reconciliation_case/journal 全部 true/true。
- **含 tenant_id 但未 FORCE 的 7 表**：app_session/order_access（0016 明示设计）、public_store_index/public_website_index（公开索引，0011 明示）、guest_order_trust_anchor（0020 `NO FORCE` 明示）、quote_access（凭据表走 SECURITY DEFINER）、auth_security_event（append-only 安全审计）。均有设计依据，非本批引入。
- **gcos_app**：BYPASSRLS=false。
- **权限边界**：平台后台与商户后台独立 cookie 域，商户访问平台 API 401（运行态）。
- **敏感日志**：本批改动未引入 password/token/secret 日志；rate-limit 冷启动修复保留 fail-closed。
- **事务/幂等**：Checkout 幂等重放不重复建单；退款幂等键唯一；Outbox fencing/dead-letter 运行态验证。
- **改进项**：ops_outbox_entry 无 RLS；公开店铺对 DB 直接篡类别无二次闸门。

## 13. 未完成事项、风险与阻塞

| 项 | 状态 | 说明/建议 |
|---|---|---|
| Refund→Ledger 新数据端到端 | IMPLEMENTED_NOT_FULLY_VERIFIED | 需完整 mock payment event 序列 + 平台财务登录角色；历史数据 0/3 journal 是 R2 前 mock |
| Reconciliation 平台 scope 开案 | BLOCKED | 隔离集群缺可登录平台财务角色；需配置后复验 |
| API→PG Outbox 入队 | PARTIALLY_IMPLEMENTED | Worker 已接 PG；API 同步 port 限制，入队仍 in-memory；需单独授权改 async port |
| 真实 Provider/KYC/资金/生产 | NOT_IMPLEMENTED（禁止） | 未触及 |
| AUTH-004 强制 MFA / AUTH-008 / F-35/F-36/Registry / SUB/USAGE | NOT_IMPLEMENTED（禁止/待决策） | 未触及 |
| restricted 政策确认 | BLOCKED（决策） | PRD 未定义，需创始人决定 |
| Docker socket 残留清理 | 未执行 | 此前获授权但受保护进程无法终止；本阶段 daemon 自行可用，未再尝试 |

## 14. 备份 ID 与完整性

- 前置完整备份：`GCOS_BACKUP_20261206_174918`，CODE_CHANGE 触发，verify PASS，CURRENT 指向，历史备份未删。
- 所有证据/报告仅增量同步 CURRENT，未新建普通备份；PRIMARY WORKSPACE 为唯一权威源。

## 附：证据索引

- `docs/internal-platform-completion/phase3-runtime/PG_OUTBOX_CROSS_PROCESS.js` — 跨进程 Worker 验证脚本
- `docs/internal-platform-completion/phase3-runtime/BROWSER_E2E.js` / `BROWSER_E2E_RESULTS.json` — 浏览器 E2E 脚本与原始结果
- PG16 结构/关联/开案/0031 生命周期证据：本报告第 3/6/7/8 节逐项记录（执行于专用库 `gcos_phase3_runtime_integration_001`）
- 干净构建归档：`apps/api/dist_pre_phase3_20261206_181311`（只读）
