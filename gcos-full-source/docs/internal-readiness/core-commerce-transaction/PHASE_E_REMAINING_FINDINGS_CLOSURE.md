# PHASE E REMAINING FINDINGS CLOSURE — 阶段 E 遗留项与 E8/E9 闭合

工作包：`GCOS-CORE-COMMERCE-TRANSACTION-SYSTEM-COMPLETION` ｜ 依据：`04_SECURITY_E_LEGACY_MAP.md`、`05_TEST_AND_E2E_PLAN.md`、`evidence/*`
编号说明：既有阶段 E 遗留清单为 **E1–E5、E9**；**E2** 为 `05_TEST_AND_E2E_PLAN.md §2.5` 场景 E 的跨凭据断言；**E8** 为 `05_TEST_AND_E2E_PLAN.md §4` 的浏览器覆盖缺口（本轮补齐）。**E6/E7 在全部既有文档中无定义（grep 0 命中），本文件不虚构其内容**；若审计方另有所指，需提供出处后另行处置。

---

## 1. E1 — PRD 136 项矩阵数字矛盾

| 项 | 事实 |
|---|---|
| 权威矩阵文件 | `docs/prd-audit/GCOS-PRD-FULL-COMPLETION-MATRIX.md`，SHA-256 `996e63540681c1ba8777d0f32ef88b19b1e688cf4f16afc7c2b579a0343ecd15` — **未改** |
| 权威口径 | `docs/internal-readiness/unified-internal-closure/EVIDENCE_INDEX.md:11,48,54`、`UNIFIED_136_BASELINE.md:11-20`：`IMPLEMENTED_AND_VERIFIED 52 / IMPLEMENTED_NOT_VERIFIED 8 / PARTIAL 56 / NOT_IMPLEMENTED 1 / BLOCKED_EXTERNAL 10 / BLOCKED_AUTH 9`（合计 136） |
| 旧口径 | `docs/internal-readiness/post-delivery-audit-remediation/14_FINAL_DELIVERY_REPORT.md:66` 记录 `52/12/52/1/10/9` |
| 根因 | 第 2、3 位互补（8+56 = 12+52 = 64）：6 项（SUB-001~004、FIN-005、OPS-006）源码实为「已实现、缺产品级验证」；旧组分类边界不同，属**口径版本差异**，非源码能力变化；两组均合计 136、无 ID 增减 |
| 处置 | `14_FINAL_DELIVERY_REPORT.md:66` 已改为权威口径 `52/8/56/1/10/9` 并保留历史注记；矩阵原始文件与 ID 未动；不因本任务自动升级矩阵 |
| 状态 | **CLOSED（文档口径已对齐）** |

---

## 2. E2 — 跨凭据 / 跨租户访问（场景 E 断言）

| 断言 | 结果 | 证据 |
|---|---|---|
| 商户 B 读取商户 A 订单 `GET /orders/:orderNo` | 404 `ORDER_NOT_FOUND`，响应不含订单事实 | 浏览器 E2E `F03` |
| 空订单凭据访问 `download-url` | 400 `VALIDATION_ERROR`，无 URL | E2E `O04a` |
| 错误订单凭据访问 `download-url` | 403 `ORDER_INVALID_ACCESS`，无 URL | E2E `O04b` |
| 独立上下文无凭据打开 `/pay/:orderNo`、`/order/:orderNo` | 不显示商品名/金额 | E2E `F01/F02` |
| B 使用 A 的 quote token | 由守卫/凭据绑定拒绝（`QUOTE_ACCESS_INVALID` 单测；运行时未单独重放） | `quote-error.test.ts`、`quote.service.test.ts` |
| DB 层 RLS 负向 | 9 张 RLS 表跨租户可见 0、UPDATE 0、INSERT 被 WITH CHECK 拒绝；`refund_request`/`financial_event`/`quote_order_binding` 无直连权限 | `evidence/db/ev_neg_rls_probes.log` NEG-01…08 |
| 例外 | `order_access`/`ops_dispute`/`ops_dispute_evidence` 无 RLS → FINDING DB-ISO-01（DR-ISO-01） | 同上 NEG-07 |

状态：**CLOSED_ENGINEERING（应用层 + RLS 表层）；DB-ISO-01 为 OPEN 缺口**。

---

## 3. E3 — 依赖安全审计

- 已完成：`pnpm.overrides` 修复 `cross-spawn`、`minimatch`，重生成 lockfile；`pnpm audit --json` 复跑并留证 `evidence/ev_core_audit_after.json`。
- 结果：critical 4→3、high 20→18、moderate 30→30、low 7→6（advisories 60→56）。
- 未闭合：残余 3 critical（`vitest`/`tinypool`，dev/test）、运行时 `multer`/`body-parser`/`qs` 等 high/moderate，需 major 升级或专项，未授权。
- 详见 `DEPENDENCY_SECURITY_REVIEW.md`。状态：**COMPLETED_WITH_OPEN_ACTIONS**。

---

## 4. E4 — `AllExceptionsFilter` 受控 details 字段

| 项 | 事实 | 证据 |
|---|---|---|
| 改动 | `apps/api/src/common/all-exceptions.filter.ts`：400 ValidationPipe 错误输出白名单字段级 `details`（`field`/`message`，严格语法全匹配、最多 20 条、不回显值/DB/堆栈/请求头）；`err()` 支持第 5 参数 `details` | 源码 SHA-256 `bb71b016…591bf1`（`ev_core_security_implementation.txt`） |
| 单测 | `all-exceptions.filter.test.ts` 3/3 PASS | `evidence/ev_core_filter_test.log` |
| 运行时实测 | `download-url` 空 token 响应：`400 {"error":{"code":"VALIDATION_ERROR","message":"Bad Request Exception","request_id":"…","retryable":false,"details":[{"field":"accessToken","message":"accessToken must be …"}]}}` — 仅字段与约束文本 | E2E `O04a` 响应原文（`ev_browser_e2e_round2_final.log`） |
| 默认套件 | `all-exceptions.filter.test.ts` 计入 1286 passed | `ev_api_default_suite_final.log` |
| 状态 | **CLOSED** |

---

## 5. E5 — Next.js rewrite / `API_UPSTREAM` 与客户端 XHR

| 项 | 事实 | 证据 |
|---|---|---|
| 结构性差异 | `API_UPSTREAM` 在 `next build` 时固化进 `routes-manifest.json`（rewrite destination）；仅在 `next start` 时设置不会生效 | `apps/web/next.config.*` rewrite；本轮构建命令 `API_UPSTREAM=http://127.0.0.1:3103 pnpm exec next build` |
| 构建证据 | Web round-3 构建成功，BUILD_ID `57tuAo1u3nHu8o9H4uAJr` | `evidence/ev_web_build_round3.log` |
| 产物断言 | `routes-manifest` 含 `127.0.0.1:3103` 且不含 `3102` | E2E `X04` PASS |
| 独立 XHR 脚本（安全负责人） | `scripts/core-commerce-xhr-verify.mjs`（playwright-core + 本机 Edge headless，无真实凭据）：8 PASS / 0 FAIL / exit 0；**XHR-4（第二 Web origin）显式 SKIPPED，不计 PASS** | `evidence/ev_core_xhr_verify.json`；`ev_core_security_implementation.txt` |
| 最终 E2E 内 XHR | 客户端同源 `/api/v1/public/stores/:slug/products` → 200 JSON（上游响应，非 Next 404 页）；不存在端点 → 404 `NOT_SUPPORTED` 合同信封；D-7 全部 14 个 `/api/v1` 浏览器请求 host 均为 `127.0.0.1:3104`（经 rewrite 到 3103） | E2E `X01/X02/X03` PASS |
| 残余 | 第二 Web origin（跨源 CORS/凭据策略）未验证 | `XHR-4 SKIPPED` → 保留缺口 |
| 状态 | **CLOSED_ENGINEERING（XHR-4 为记录在案的 SKIP）** |

---

## 6. E8 — 浏览器覆盖缺口（从“公开页 SSR”扩到真实交易面）

| 项 | 本轮结果 | 证据 |
|---|---|---|
| 真实浏览器 | Microsoft Edge（Chromium）`159.0.4402.55`，headless，playwright-core（工作区既有依赖，无新安装） | `ev_browser_e2e_round2_final.log` 头 |
| 被测栈 | 隔离 PG16 `gcos_chain_verify_003` + 真实 NestJS API `:3103` + 真实 Next.js Web `:3104`（`API_UPSTREAM=3103`） | 同上 |
| 脚本 | `evidence/tools/tl_round2_verify.cjs`（team-lead 独立验证脚本：QA 脚本副本 + 完整 `final_*` 夹具 + 修正的重放采样/2xx 断言 + 对象存储导航拦截） | 文件归档 |
| 最终结果 | **FINAL pass=36 fail=0，EXIT_CODE=0**（EXEC_UTC 2026-12-15T16:59:46Z → END 17:00:08Z；orderNo `GC-20261215-C22D7498`） | 同上 |
| 覆盖 | 买家会话（E01/E02）、商户注册→店铺→数字商品→发布闸门→后台可见（M01–M06）、店铺页/结算页（B01/B02）、D-7 prepare/checkout（B03–B05）、支付页权威金额+MOCK_ONLY 标注+模拟支付回执（P01–P03）、重放幂等（P04）、订单页/凭据/下载授权/token 清除/负向（O01–O04b）、无 token fail-closed（F01/F02）、跨租户 404（F03）、同源 XHR/404 信封/rewrite（X01–X04）、移动端 390px 溢出检查（MB01–MB04） | 同上 |
| 截图 | 桌面 6 张 + 移动端 3 张 + 无凭据 2 张 + QA 独立 4 张（`evidence/screenshots/`） | — |
| 未覆盖/外部阻断 | 真实对象字节下载 `BLOCKED_EXTERNAL (MINIO_UNAVAILABLE)`；退款/争议全链未在浏览器执行（见 `REFUND_DISPUTE_INTEGRATION.md`）；仅 Chromium 内核（WebKit/Firefox 未测） | 如实记录 |
| 过程留痕 | 重复运行触发守卫限流（`download-url` 10/5min、`public-order-query`）→ 429 `AUTH_RATE_LIMITED`，原始日志归档为 `evidence/ev_round2_ratelimit429_download-url.log`、`…order-query.log`（属守卫按设计生效，非缺陷） | — |
| 状态 | **CLOSED_ENGINEERING（有外部阻断与未覆盖面，已披露）** |

---

## 7. E9 — SKIP 门控口径复核（SKIP 不计 PASS）

- 最终默认 API 套件：`198 files: 178 passed | 20 skipped`；`1286 passed | 215 skipped（1501）`。215 条 SKIP 的来源为 gated 套件（需 `RUN_DB_TESTS=1`、`RUN_S3_TESTS=1`、`RUN_SCAN_TESTS=1`、`GCOS_RT_INTEGRATION=1`、`GCOS_BUYER_SESSION_SCHEMA=1`、`UNIFIED_PG_RUNTIME=1`、`FEE_SNAPSHOT_PG_RUNTIME=1`、`GCOS_MFA_RUNTIME=1` 等门控）与外部依赖（MinIO/ClamAV/Redis 等）不可用，**默认套件内不计 PASS**。
- 本轮已实际开启并单独留证的门控：

| 门控 | 结果 | 日志 |
|---|---|---|
| `GCOS_RT_INTEGRATION=1 GCOS_BUYER_SESSION_SCHEMA=1`（buyer 下单运行时，2 文件） | 8/8 passed | `evidence/ev_buyer_runtime_gated_final.log` |
| `RUN_DB_TESTS=1`（`gcos_test`，13 文件） | 108 passed / 2 skipped（110） | `evidence/db/ev_run_db_tests_gcos_test.log` |
| `UNIFIED_PG_RUNTIME=1` | 8/8 passed | `evidence/db/ev_unified_pg.log` |
| `FEE_SNAPSHOT_PERSISTENCE_MODE=postgres FEE_SNAPSHOT_PG_RUNTIME=1` | 12/12 passed | `evidence/db/ev_fee_snapshot_rls_pg.log` |

- 仍未开启/仍 SKIP 的门控：`RUN_S3_TESTS`/`RUN_SCAN_TESTS`（MinIO/ClamAV 不可用 → `BLOCKED_EXTERNAL`）；`GCOS_MFA_RUNTIME=1`（MFA 实因子运行时，未授权/未执行）；其余 `describe.skip` 文件（含 `mock-payment-bridge.integration.test.ts` 默认套件内 skip，本轮已由 `RUN_DB_TESTS=1` 套件实际运行 1/1 passed）。
- **口径确认**：SKIP 永不写成 PASS；默认套件数字（1286/215）与门控实测数字分列，互不替代。
- 状态：**CLOSED（口径已核对并执行）**。

---

## 8. 汇总

| 项 | 状态 |
|---|---|
| E1 矩阵口径 | CLOSED（文档） |
| E2 跨凭据/跨租户 | CLOSED_ENGINEERING（DB-ISO-01 另列 OPEN） |
| E3 依赖审计 | COMPLETED_WITH_OPEN_ACTIONS |
| E4 异常过滤器 details | CLOSED |
| E5 rewrite/API_UPSTREAM/XHR | CLOSED_ENGINEERING（XHR-4 SKIP 保留） |
| E8 浏览器覆盖 | CLOSED_ENGINEERING（36/36；外部阻断与未覆盖面已披露） |
| E9 SKIP 口径 | CLOSED |
