# 05 独立测试基线与 E8/E9 可执行方案（GCOS-CORE-COMMERCE-TRANSACTION-SYSTEM-COMPLETION）

- 负责人：qa-lead（独立 QA，Task #70）；阶段：**只读取证与方案设计，未改业务源码/测试/配置/Migration**
- 编制时间：2026-12-15（UTC+8 23:45 之后）
- 权威工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`（无 `.git`，本地无法 `git rev-parse`）
- 本工作包基线：`delivery/full-source-20261214` HEAD `cb31952c24cb1d11064865a30fb5cb539fafd9d5`（GitHub API 实测，见 `00_BASELINE_AND_BOUNDARIES.md:14`）；`main` HEAD `aeeb3afde795c2aa420bf9b8df99c031f2bffa6c` 不动。
- **性质声明**：本文是基线与执行方案。上一工作包（`phase-e-audit-remediation` 37 份 QA 证据 + 05/07 报告）采集时的工作区声明基线为 `44cbb566…`，**历史 PASS 只说明当时当时的实测，不是本工作包当前代码的完成证明**；所有场景必须在新基线/当前工作区重新执行、重新绑定证据哈希后才可判定。
- 三条硬规则：**SKIP 不计 PASS；Mock/INTERNAL_SIMULATION 不等于真实 Provider/资金；外部服务未就绪或授权未给出的项一律保持 BLOCKED/BLOCKED_AUTH，不得以静态推断替代实测。**

---

## 1. 当前测试基线与 214 SKIP 分类（第 16 部分基线输入）

### 1.1 上一工作包实测基线（证据可复现命令参考，非当前证明）

| 层次 | 命令摘要 | 上次实测 | 证据文件（`docs/internal-readiness/phase-e-audit-remediation/evidence/`） | 本工作包需要做什么 |
|---|---|---|---|---|
| API typecheck | `pnpm --filter @gcos/api exec tsc -p tsconfig.json --noEmit` | exit 0，无输出 | `ev_api_typecheck.log` | 在当前工作区重跑，绑定新 SHA |
| API lint | `apps/api/node_modules/.bin/eslint <7 改动文件>` | exit 0，7 文件 clean（`packages/shared` 无 ESLint 配置，prettier 告警属既有基线） | `ev_api_lint.log` | 重跑；本工作包若改交易文件需扩展文件清单 |
| API unit/full（默认门控全关） | `apps/api/node_modules/.bin/vitest run --reporter=default --reporter=json` | **195 files = 176 passed / 19 skipped；1483 = 1269 passed + 0 failed + 214 skipped + 0 todo**（`numTotalTestSuites=501`，success=true） | `ev_api_test_full.log`、`/e/tmp/remediation_qa/final_api_full.json`、`05_TEST_AND_BUILD_EVIDENCE.md §1` | 当前基线重跑；默认全量**不得**当作交易能力证明 |
| shared unit | `pnpm --filter @gcos/shared test` | 5 files / **81 passed**（money 31） | `ev_shared_test.log` | 重跑；本包若改 Money 合同须新增用例后再跑 |
| Web unit | `apps/web` 下 `pnpm exec vitest run` | 14 files / **181 passed** / 0 skipped | `ev_web_test.log` | 重跑；交易 UI 新增用例后指标会变 |
| Web typecheck / lint | `tsc --noEmit -p tsconfig.json` / `eslint "src/**/*.{ts,tsx}"` | exit 0 / exit 0 | `ev_web_typecheck.log`、`ev_web_lint.log` | 重跑 |
| Web build | `pnpm exec next build` | exit 0，BUILD_ID `YjtybxmTOFcJH_anbx-R7`；attempt1 exit 127（`safe-delete` 阈值，环境/工具链问题，日志保留） | `ev_web_build.log`、`ev_web_build_attempt1_failed.log` | **重建时必须显式 `API_UPSTREAM=http://127.0.0.1:<API_PORT>`**（见 §4.1） |
| API build | `pnpm --filter @gcos/api build` | exit 0，`apps/api/dist/main.js` 2,884 B | `ev_api_build.log` | 重跑，记录产物哈希/mtime |
| PG16 门控服务/RLS | `RUN_DB_TESTS=1` / `GCOS_MFA_RUNTIME=1` / `GCOS_RT_INTEGRATION=1&GCOS_BUYER_SESSION_SCHEMA=1` / `FEE_SNAPSHOT_*` / `UNIFIED_PG_RUNTIME=1` | 门控恢复 **132 条全 PASS**：C1 97、MFA 7、买家运行时 8（含 4 条 DIAGNOSTIC_ONLY）、FeeSnapshot 12（FORCE RLS）、Unified 8；0 failed | `ev_api_gated_db.log`、`ev_pg16_rls.log`、`ev_api_unified_pg16.log` | 当前基线需对**新隔离库**重跑，并补交易专项 DB 断言 |
| PG16 catalog | `pg16_catalog_check` 适配脚本 | `fee_snapshot` `relrowsecurity=t relforcerowsecurity=t`；策略 `fee_snapshot_scope_isolation`；`gcos_app` 仅 SELECT/INSERT；无 GUC 可见 0 行；UPDATE/DELETE 42501；PG 16.6 | `ev_pg16_catalog.log` | 扩展至 order/refund/dispute/entitlement/service_order 的 RLS 探针（§2 E） |
| 静态回归 | `bash /e/tmp/phaseE_regression_check.sh` + 四项附加 | 31 PASS / 0 FAIL；非测试禁词 0、`koto` 2、`/100` 5 处均非金额、buyer tickets 有 NOT_IMPLEMENTED 无假单 | `ev_regression_static.log` | 交易改造后重跑；新增页面另加检查 |
| HTTP 真实链路（旧包） | `node scripts/phaseE_chain_verify.mjs api/web/down` | A 13/13、B 15/15、C 10/10、D 4/4（共 42/42）；币种负向 18/18；FeeSnapshot 探针 5×404 | `ev_chain_A/B/C/D.log`、`ev_chains_result.json`、`ev_http_currency_negative.log`、`ev_http_fee_snapshot_surface.log` | 仅覆盖商品/公开页/币种/租户隔离，**未覆盖购买→支付→履约→退款→争议全链** |
| 浏览器（旧包） | `node scripts/remediation_browser_verify.mjs`（playwright-core + Edge headless） | 18/18 PASS，仅 4 个公开页 SSR 可见文本；attempt1 16P/2F 因脚本否定句剥离过宽（已修，日志保留） | `ev_browser_verify.log`、`ev_browser_verify_attempt1_failed.log`、4 张 PNG | **未覆盖登录态、客户端 XHR、三端交易、移动端、其他内核**（见 §4） |
| 依赖扫描 | `timeout 60 pnpm audit --json` | exit 1：low 7 / moderate 30 / high 20 / critical 4；705 deps；未修复；未做渗透/DAST | `ev_pnpm_audit.log`；`04_SECURITY_E_LEGACY_MAP.md` | 不重复旧扫描；依赖修复需单独授权 |

### 1.2 214 SKIP 精确分类（reporter 口径，算术已核对：1269 + 0 + 214 = 1483）

| 分类 | 条数 | 文件/组 | 性质 | 当前状态 |
|---|---:|---|---|---|
| **① 设计不适用（永久 `it.skip`）** | **2** | `cart.postgres.integration.test.ts` 的 CART-T8/T9（frozen 0014 无 cancelled→active guard trigger / 无 updated_at trigger） | 设计不适用 | 不计 PASS、不计失败；本包不改冻结 Migration，保持 SKIP 并披露 |
| **② 门控可跑且已跑（隔离 PG16+Redis）** | **132** | RUN_DB_TESTS 12 文件 97 条（cart 10、auth 7、merchant 8、category-policy 2、owner-bootstrap 11、product 7、store 5、website×5 共 47、phase29 11 等）；MFA 7；买家运行时 8（**其中 4 条 DIAGNOSTIC_ONLY，不计产品覆盖**）；FeeSnapshot 12；Unified 8 | 可跑且上次已实测 PASS | 当前基线需重跑；本包交易场景必须 beyond 这些用例 |
| **③ MinIO/ClamAV 外部阻塞** | **80** | `file.service.test.ts` 15、`order.service.test.ts` 32、`platform.service.test.ts` 31、`clamav-timeout.test.ts` 2；门控 `RUN_DB_TESTS=1 && RUN_S3_TESTS=1 && RUN_SCAN_TESTS=1` | 外部服务依赖；本机无 MinIO 容器/镜像/9000 端口/二进制、无 clamd；Redis 16381 可用但不足以运行 | **BLOCKED_EXTERNAL**，保持 SKIP，不冒充 PASS。若本包交易链需要真实上传/扫描，须先提供隔离 MinIO+ClamAV 或提交 Decision Request |
| **④ 其他/未知** | **0** | — | — | 214 = 2 + 132 + 80 ✔ |

- 口径提示：PREP 阶段曾记录 213（194 files/1471 total），因 `describe.skip` 下 `product.service.test.ts` 一条 `it` 未被枚举；上一工作包默认全量已完整枚举 7 条，故以 **214** 为准。
- 门控 env 速查（非生产隔离值，仅示例）：`TEST_DATABASE_URL=postgresql://migadmin:<redacted>@127.0.0.1:55435/<白名单库>` + `APP_DB_PASSWORD=<gcos_app 口令>`；`UNIFIED_PG_PORT/FEE_SNAPSHOT_PG_PORT=55435`；白名单见 `apps/api/src/db/test-db.config.ts`。口令不得写入日志/文档。
- 结论：**默认全量 1269 passed 与 214 SKIP 均不构成交易能力证明**；本包验收证据必须来自 §2/§3 的端到端实测。

---

## 2. 任务书第 16 部分场景 A–E：逐步断言与证据点（设计，未执行）

### 2.0 统一执行前提与证据规范

- 环境：隔离 PG16（新库或现有 scratch，库名必须在 `ALLOWED_TEST_DB_NAMES` 或经 Decision Request 新增）、本地 Redis、Mock/内部支付事件（**禁真实 Provider/真实资金/真实邮件短信**）、API 生产构建 + Web 生产构建、`next build` 时显式 `API_UPSTREAM=http://127.0.0.1:<API_PORT>`。
- 夹具：数字商品需 `file_object`(available/clean/digital_delivery) 与 `product_category_policy`(allowed/restricted)；若由 admin SQL 注入，必须在证据中标注 `TEST FIXTURE via admin`，不得称真实上传/扫描/审核。
- 证据目录（建议）：`docs/internal-readiness/core-commerce-transaction/evidence/<场景>/`，每个 HTTP 步骤记录 `method/path/request_summary/response_status/error.code/request_id/response_body_hash`，每状态转换附 DB 快照（表名+主键+状态+updated_at）、执行身份（`current_user/current_database`）、`START_UTC/END_UTC/GIT_HEAD(当前基线)/WORKDIR/COMMAND/EXIT_CODE/SUMMARY/ARTIFACT`，口令 `<redacted>`。
- 失败证据必须原样保留（响应体、stderr、退出码），如重跑确认偶发，要同时保留两次记录。

### 2.1 场景 A — 数字商品成功购买（buyer + merchant + platform 观察）

| 步 | 动作（真实路由） | 断言点（预期） | 证据点 |
|---:|---|---|---|
| A0 | `POST /api/v1/auth/register`（buyer A、merchant A）、`POST /auth/login`；merchant `POST /store` + `POST /store/:id/publish` | 201 + session cookie；store `is_public=true`、合法 slug；租户/角色与返回一致；无会话访问 merchant 路由 → 401 | HTTP 状态+响应 JSON、session cookie 名（不打印值）、DB `app_user/tenant/store` 行 |
| A1 | merchant `POST /products`（USD，amountMinor 整数）、`PATCH /products/:id`（JPY/KWD）、`PATCH /products/:id/status active` | 201/200；`display_amount` 与 `ISO_4217_EXPONENTS`（USD `$299.00`/JPY `¥299`/KWD `KWD 1.234`）、`currency_exponent`、`amount_status=OK`；旧字段 400 | 响应 JSON hash；DB `product.amount_minor/pricing_currency/status`；shared Money 合同版本 |
| A2 | guest `GET /public/stores/:slug/products`、`.../:id` | 200；仅 active+digital+allowed/restricted category+is_public 的商品；金额与 merchant 侧一致；无示例/未验证信任文案 | 公开响应、页面截图（后续 E8）、`public_store_index` 行、RLS 身份探针 |
| A3 | buyer `POST /quotes`（含 A1 的 productId/amountMinor/currency），`GET /quotes/:id/history`（持 quote token），`POST /quotes/:id/access/revoke` | 201 quote token；金额/币种快照、TTL 30 分钟；history 用 token 可读、revoke 后失效；同 key 不同内容 → 409 `QUOTE_IDEMPOTENCY_CONFLICT` | quote 表行/事件、token hash（不打印原文）、历史响应；负向见 §3 |
| A4 | buyer `POST /carts` → `POST /carts/:cartId/items` → `GET /carts/:cartId/checkout-input` → `POST /buyer/orders` 或 `POST /public/orders` | 订单号匹配 `^GC-\d{8}-[A-Z0-9]{8}$`；`status=pending_payment`；金额/币种/quote 快照一致；同幂等键重放返回**同一订单**（`ORDER_IDEMPOTENCY_REPLAY`） | `customer_order` 行快照、`order_item`、`quote_snapshot_jsonb`、幂等键与重放对照 |
| A5 | `POST /public/orders/:orderNo/pay`（Mock/内部事件：`POST /internal/payment-events`、`POST /internal/payment-events/worker/tick`） | 支付状态按冻结 PAY-SM 从 created/processing → succeeded（证据须 `is_authoritative`）；订单 `status=paid`；重复事件幂等去重，冲突事件 → `needs_review` | `payment`/`payment_event` 行与 event_id digest、worker tick 输出、订单状态迁移前后行 |
| A6 | `GET /buyer/orders/:orderNo/fulfillment`、`GET /public/orders/:orderNo/download-url`（或 `POST .../download-url`） | 履约 `service_order` 从 NOT_STARTED→IN_PROGRESS→DELIVERED→COMPLETED，且只经 `fact.to` 唯一出口；下载 URL 需授权，不含裸对象路径；entitlement 存在且租户正确 | `service_order` 状态序列、`entitlement` 行、URL 响应（脱敏 query）、审计事件 |
| A7 | merchant `GET /orders/:orderNo`、`GET /merchant/transactions`；platform `GET /platform/orders/:orderNo/detail` | 三端读到同一订单事实（状态/金额/币种/时间戳），无客户端计算金额；平台侧需 platform scope | 三端响应对比表、平台身份/GUC 探针、页面截图（E8） |

### 2.2 场景 B — 退款（buyer 申请 / merchant 响应 / platform 裁决）

| 步 | 动作 | 断言点（预期） | 证据点 |
|---:|---|---|---|
| B0 | 用 A 的已支付订单，先做一笔正常 buyer 侧退款资格检查 | 有权威 quote/settlement 证据才允许申请；缺失 → 422 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING`（不得伪造） | quote snapshot / settlement journal 行或缺失探针 |
| B1 | `POST /buyer/orders/:orderNo/refund-requests`（或 `POST /orders/:orderId/refund-requests`） | 201，refund `status=REQUESTED`；重复申请 → 409/422 `REFUND_DUPLICATE`；金额不得超可退额（`REFUND_AMOUNT_INVALID`）；跨租户 → 404/403 | `refund` 行、响应 code、租户身份 |
| B2 | merchant `GET /merchant/refunds`、`GET /merchant/refunds/:refundId` | 只读自己的租户；状态与实际一致；无SESSION → 401；他人租户 → 404 | 两侧列表对比、RLS 身份 |
| B3 | platform `POST /platform/refunds/:refundId/review` → `.../decision` → `.../submit` | 状态按 `refund.state-machine.ts`：`REQUESTED→UNDER_REVIEW→APPROVED→PROCESSING→SUCCEEDED`；拒绝/取消分支到 `REJECTED/CANCELLED`；非法跨步 → 409 `REFUND_STATE_CONFLICT` | 每步前后状态+事件表、决策人/角色、审计行、Provider mock fact（明确 INTERNAL_SIMULATION） |
| B4 | `GET /platform/refunds/:refundId/result`、`GET /buyer/refunds/:refundId` | 平台与买家读到一致终态；账本 posting fact 状态与退款业务状态分离展示（`POSTED/NEEDS_REVIEW/…`），不把 observation 当资金事实 | 两端响应、财务账本行、状态对照说明 |
| B5 | 失败/未知分支：`POST /platform/refunds/:refundId/resolve-unknown` | `PROCESSING→UNKNOWN` 后仅平台可从 UNKNOWN 转 PROCESSING/SUCCEEDED/FAILED（`REFUND_FORBIDDEN` 对 buyer/merchant）；终态拒绝一切转移 | 人工处置审计、拒绝响应原文 |

### 2.3 场景 C — 争议（trust anchor → 证据 → 平台裁决）

| 步 | 动作 | 断言点（预期） | 证据点 |
|---:|---|---|---|
| C0 | buyer `POST /buyer/ops/disputes`（绑定 A 的真实订单号/访问凭证） | 201，`status=OPEN`；订单绑定失败必须 fail-closed（`OPS_NOT_FOUND`/`OPS_INVALID_INPUT`），不得挂到任意订单 | dispute 行与 order binding/trust anchor 探针 |
| C1 | buyer `GET /buyer/ops/disputes/:id`、`POST /buyer/ops/disputes/:id/evidence` | 仅 OPEN/EVIDENCE_REQUESTED 可追加证据；非法阶段 → `OPS_DISPUTE_STATE_CONFLICT`；证据文件仅本租户可见 | dispute_event 行、证据对象键（脱敏）、文件权限探针 |
| C2 | merchant `GET /merchant/ops/disputes/:id`、`POST /merchant/ops/disputes/:id/respond` | 仅 `EVIDENCE_REQUESTED→RESPONDED`；跨租户 404；非商户 scope 403 `OPS_FORBIDDEN` | 双端视图、状态迁移、拒绝原文 |
| C3 | platform `POST /platform/ops/disputes/:id/link-tenant`、`.../request-evidence`、`.../under-review`、`.../resolve`、`.../close` | 状态序列 `OPEN→EVIDENCE_REQUESTED→RESPONDED→UNDER_REVIEW→RESOLVED_BUYER\|RESOLVED_MERCHANT→CLOSED`，与 `ops.constants.ts:47-63` 白名单一致；终态再迁移 → `OPS_TERMINAL_STATE` | 每步状态/审计/通知行；平台 scope 身份；无假工单号 |
| C4 | 三端列表 `GET /{buyer,merchant,platform}/ops/disputes` | 各端只见自身范围；平台可见全量带租户；无跨租户内容泄漏 | 列表 diff、计数、RLS 探针 |
| C5 | `POST /buyer/ops/disputes/:id/cancel` | 仅 OPEN/EVIDENCE_REQUESTED 可取消 → CANCELLED；RESOLVED/CLOSED 不可再动 | 拒绝响应原文、状态未变证明 |

### 2.4 场景 D — 失败恢复（幂等、冲突、超时、重试、停服）

| 步 | 注入/动作 | 断言点（预期） | 证据点 |
|---:|---|---|---|
| D0 | 订单创建同幂等键重复提交 2 次（并发/串行各一轮） | 只产生 1 个订单；重放返回同一 orderNo（`ORDER_IDEMPOTENCY_REPLAY`）；无重复扣减/重复 entitlement | DB 行数前后、响应对照、幂等键 hash |
| D1 | 支付事件 timeout 无权威结果 → worker `tick`/`treap` 重试 → `RETRIEVE_RESULT` | 未按“超时即成功”发货；状态进入 `needs_review/unknown_review`（依冻结 PAY-SM），重试取回权威结果后才可推进；每一步有审计 | `payment_event` 序列、worker 输出、订单仍 pending_payment 的证明 |
| D2 | 同一 `external_event_id` 重复投递 / 同 id 不同内容 | 重复被去重；内容冲突 → `needs_review` + `EVENT_ID_CONTENT_CONFLICT` 审计，不得自动发货 | event_id digest、状态、审计行 |
| D3 | 金额/币种/订单引用与 quote 不一致的事件 | `EVIDENCE_INCONSISTENT`，拒绝推进；订单/履约状态不变 | 响应原文、状态快照、事件载荷摘要 |
| D4 | API 进程停止、Web 仍在线（复用 `phaseE_chain_verify.mjs down` 口径，扩展到交易页） | Web 交易页显示真实错误态 + `request_id`，不回退示例订单/金额；恢复 API 后可重新读取真实状态 | HTTP 状态/正文、截图、停服/恢复时间窗、错误码 |
| D5 | 退款 UNKNOWN 人工处置（见 B5） | 仅平台可处置； buyer 重试 → `REFUND_FORBIDDEN`；处置后账本一致 | 人工动作审计、拒绝原文 |
| D6 | Worker 积压/队列不可用（如本地 Redis 停止后重启） | 入队/消费失败必须可重试且不丢单；不出现“假成功”履约；恢复后按幂等键补齐 | 队列消息数、重试日志、最终状态一致性 |

### 2.5 场景 E — 租户隔离（跨商户 + 跨买家 + 平台 scope）

| 步 | 动作 | 断言点（预期） | 证据点 |
|---:|---|---|---|
| E0 | 建 merchant A/B、buyer A/B，各有独立 tenant；用 `gcos_app` 非 super 连接隔离 PG16 | `current_user=gcos_app`、`rolsuper=f`、`rolbypassrls=f`；库名在白名单 | psql 身份探针、连接信息（口令脱敏） |
| E1 | B 读/改 A 的 product、order、refund、dispute（三端 API） | 全部 404 `PRODUCT_NOT_FOUND`/`ORDER_NOT_FOUND`/`OPS_NOT_FOUND` 或 403 `OPS_FORBIDDEN`；列表不含 A 的记录、count 不泄漏；状态未被改写 | 双租户响应对照、DB 行前后、审计 |
| E2 | B 使用 A 的 quote token / access token / download URL | 401 `QUOTE_ACCESS_INVALID`/`ORDER_INVALID_ACCESS` 或 404；不得读到金额或文件 | token hash、响应原文 |
| E3 | 平台侧订单/退款/争议视图 | 仅带 platform scope 的治理端点可见全量；普通 merchant/buyer 会话调用 → 403；平台查询不改变业务状态 | scope 探针、响应差异 |
| E4 | RLS 物理探针（order/refund/entitlement/service_order/dispute/fee_snapshot） | 设置/不设置 `app.tenant_id` 的行数差异符合策略；`WITH CHECK` 拒绝跨租户写；`gcos_app` 无越权 UPDATE/DELETE（42501） | SQL 原文（不含口令）、行数、SQLSTATE、策略名 |
| E5 | 浏览器双会话（两个浏览器 context 分别登录 A/B） | A 会话看不到 B 的订单/退款/争议；切换会话后 URL 直接访问仍 fail-closed | 两张截图、session 隔离说明、网络请求日志 |

---

## 3. 第 15 部分异常注入矩阵（商品/报价、订单/支付、履约、退款、争议）

### 3.0 结果类定义（每条异常至少落一类，并给出可判定证据）

- **成功**：按正常路径达成预期状态，且只有一条权威事实链。
- **拒绝**：请求被 4xx 拒绝，业务状态未改变（前后快照一致）。
- **冲突**：409/422 明确 code，保留双方版本；不得静默覆盖。
- **重试**：可安全重放/补拉，最终只有一份权威结果。
- **隔离**：跨租户/跨角色访问失败，数据未泄漏、未修改。
- **人工**：进入 `needs_review`/`UNKNOWN`/`EVIDENCE_REQUESTED` 等人工态，仅授权角色可推进。

### 3.1 商品 / 报价

| 编号 | 异常 | 注入方式 | 结果类 | 预期 code/状态 | 证据点 |
|---|---|---|---|---|---|
| GQ-01 | 正常创建+发布数字商品 | 合法 USD/JPY/KWD 金额 | 成功 | 201/200；`display_amount` 与 exponent 一致 | API 响应 hash + DB 行 + 页面显示 |
| GQ-02 | 非 ISO 币种 ABC/XXX/BTC/XTS/小写 usd | 已登录 POST/PATCH `pricingCurrency` | 拒绝 | 400 `VALIDATION_ERROR`（旧包已实测 18/18） | 响应原文、DB 未变；**需在当前基线重跑** |
| GQ-03 | 金额浮点/负数/超过 MAX_SAFE_INTEGER | `amountMinor: 1.5 / -1 / 9007199254740992` | 拒绝 | 400 `VALIDATION_ERROR` | 响应原文 + 无新行 |
| GQ-04 | 旧字段 `priceAmount/currency/summary` | PATCH/POST 带旧键 | 拒绝 | 400 `VALIDATION_ERROR` | 响应原文 |
| GQ-05 | 同 idempotency key 不同报价内容 | `POST /quotes` 两次不同 amountMinor | 冲突 | 409 `QUOTE_IDEMPOTENCY_CONFLICT` | 两次请求摘要 + 错误码 + 无第二报价 |
| GQ-06 | 订单金额与报价快照不一致 | 用 quote token 提交不同 amountMinor | 拒绝 | 422 `QUOTE_AMOUNT_MISMATCH` | quote snapshot 对比、订单未创建 |
| GQ-07 | quote token 过期（TTL 30min）/已撤销 | revoke 后 `GET /quotes/:id/history` 或消费 | 拒绝 | 401/422 `QUOTE_ACCESS_INVALID` | 时间差、响应原文 |
| GQ-08 | 无 deliverable file / category policy 未允许 | 发布前移除 `file_object` 或置 policy `prohibited` | 拒绝 | 订单创建 `ORDER_NO_DELIVERABLE_FILE` / 公开列表不展示 | DB 夹具前后、公开列表响应 |
| GQ-09 | 并发改价与下单 | 两个会话同时 PATCH 商品与创建订单 | 冲突 | `ORDER_STATE_CONFLICT`（价格已变）或订单按快照价成交且审计可解释 | 时间戳排序、双方响应、最终订单金额 |

### 3.2 订单 / 支付

| 编号 | 异常 | 注入方式 | 结果类 | 预期 code/状态 | 证据点 |
|---|---|---|---|---|---|
| OP-01 | 正常购买支付成功 | 场景 A 成功路径 | 成功 | order `paid`，payment `succeeded` | 状态序列、entitlement |
| OP-02 | 未认证下单 | 无 session `POST /products`/`/buyer/orders` | 拒绝 | 401 `AUTH_UNAUTHENTICATED` | 响应原文 |
| OP-03 | 店铺未公开 / 租户停用 / 商品未发布 | 置 `is_public=false` 或 tenant inactive | 拒绝 | 404/422 `ORDER_STORE_NOT_PUBLIC`、`ORDER_PRODUCT_NOT_PUBLISHED` | 店铺/商品/租户状态行 |
| OP-04 | 同幂等键重复下单 | 见 D0 | 重试 | 同一 orderNo、只有 1 行 | DB count + 响应对照 |
| OP-05 | 重复支付事件（同 event_id） | `POST /internal/payment-events` 两次 | 重试 | 去重、无重复履约 | event 表 digest、entitlement 行数 |
| OP-06 | 同 event_id 内容冲突 | 改 amount/currency 再投 | 人工 | `needs_review` + `EVENT_ID_CONTENT_CONFLICT` | 审计行、订单未发货 |
| OP-07 | 支付权威失败 | `PROVIDER_FAILED` 带权威证据 | 拒绝 | payment `failed`，order `payment_failed`/未支付 | 状态快照、无 entitlement |
| OP-08 | 支付超时无权威结果 | `TIMEOUT` + worker tick，`RETRIEVE_RESULT` 补拉 | 重试 | 超时不发货；补拉成功才 paid | 事件时间线、订单状态时间序列 |
| OP-09 | 伪造成功证据（金额/币种/tenant 不匹配） | 构造 `is_authoritative` 事件但字段错误 | 拒绝 | `EVIDENCE_INCONSISTENT`，状态不变 | 载荷摘要、审计 |
| OP-10 | 非 paid 订单再次支付 / 已支付订单取消 | 状态机外调用 pay/cancel | 冲突 | 409 `ORDER_STATE_CONFLICT` | 响应 + 状态未变 |
| OP-11 | 跨租户访问订单 | 租户 B 用 B 会话访问 A 的 orderNo | 隔离 | 404 `ORDER_NOT_FOUND`/401 `ORDER_INVALID_ACCESS` | 双会话对照、响应 |

### 3.3 履约

| 编号 | 异常 | 注入方式 | 结果类 | 预期 code/状态 | 证据点 |
|---|---|---|---|---|---|
| FL-01 | 正常交付 | 支付成功后 worker 处理 | 成功 | NOT_STARTED→IN_PROGRESS→DELIVERED→COMPLETED，且经 `fact.to` | service_order 事件序列、唯一出口审计 |
| FL-02 | 未支付请求履约/下载 | pending_payment 状态调用 fulfillment/download-url | 拒绝 | 403/404 `ORDER_ENTITLEMENT_MISSING` 或状态冲突 | 响应 + entitlement 行数 0 |
| FL-03 | 重复履约事件 | 同事件多次投递 | 重试 | 幂等，只 1 条 delivery/entitlement | DB count、事件 digest |
| FL-04 | 非法状态跳跃（NOT_STARTED→DELIVERED） | 直接调用内部事件 | 拒绝 | `fulfillment.state-machine.ts` 拒绝，状态不变 | 拒绝原文、状态快照 |
| FL-05 | 文件扫描不可用/文件不安全 | 无 ClamAV（BLOCKED_EXTERNAL）或置 `scan_status=infected` | 拒绝 / 外部阻塞 | `ORDER_FILE_UNSAFE`；若服务未起则 **BLOCKED_EXTERNAL**，不得 Mock 通过 | 扫描状态行、环境说明、SKIP 证据 |
| FL-06 | API 停服期间履约页 | D4 注入 | 重试 | 真实错误态 + request_id，恢复后可读真实状态；不显示假交付 | 停服/恢复两段日志与截图 |
| FL-07 | 跨租户下载 URL | B 用 A 的 URL/token | 隔离 | 401/404，文件不返回 | 下载响应、文件访问审计 |

### 3.4 退款

| 编号 | 异常 | 注入方式 | 结果类 | 预期 code/状态 | 证据点 |
|---|---|---|---|---|---|
| RF-01 | 正常退款全链 | 场景 B 成功路径 | 成功 | REQUESTED→…→SUCCEEDED，账本/支付状态一致 | 状态序列、ledger 行 |
| RF-02 | 重复退款申请 | 同订单二次 POST | 冲突 | 409/422 `REFUND_DUPLICATE` | 两响应 + refund count |
| RF-03 | 金额超过可退额/无权威证据 | 改 amount、删 quote snapshot | 拒绝 | `REFUND_AMOUNT_INVALID` / `REFUND_AUTHORITATIVE_EVIDENCE_MISSING` | 请求摘要、DB 快照 |
| RF-04 | 非法跨步（REQUESTED→SUCCEEDED） | 直接调用 decision/submit | 拒绝 | 409 `REFUND_STATE_CONFLICT` | 拒绝原文，状态未变 |
| RF-05 | buyer/merchant 尝试 UNKNOWN 恢复 | UNKNOWN 态下非平台角色提交 | 隔离/拒绝 | 403 `REFUND_FORBIDDEN`（MANUAL_ONLY_TRANSITIONS） | 角色/GUC 探针、响应原文 |
| RF-06 | Provider 返回 UNKNOWN | Mock 事件置 UNKNOWN | 人工 | `UNKNOWN`，仅平台 `resolve-unknown` 推进 | 人工审计、前后状态 |
| RF-07 | 终态再操作 | SUCCEEDED/REJECTED 后重试 review/decision | 拒绝 | `REFUND_STATE_CONFLICT`/终态提示 | 响应 + 状态未变 |
| RF-08 | 跨租户查退款 | B 访问 A 的 refundId | 隔离 | 404 `REFUND_NOT_FOUND` | 双会话对照、响应 |

### 3.5 争议

| 编号 | 异常 | 注入方式 | 结果类 | 预期 code/状态 | 证据点 |
|---|---|---|---|---|---|
| DP-01 | 正常争议全链 | 场景 C 成功路径 | 成功 | OPEN→…→RESOLVED_*→CLOSED | 状态序列、审计/通知 |
| DP-02 | 订单绑定不存在/跨租户 | 伪造 orderNo 或用 B 的订单 | 拒绝/隔离 | `OPS_NOT_FOUND`/`OPS_FORBIDDEN`，dispute 未创建 | 请求摘要、DB count |
| DP-03 | 非 OPEN/EVIDENCE_REQUESTED 追加证据 | RESPONDED/UNDER_REVIEW 后 POST evidence | 拒绝 | `OPS_DISPUTE_STATE_CONFLICT` | 响应原文、证据对象未变 |
| DP-04 | 商户在非 EVIDENCE_REQUESTED 态 respond | OPEN 或 RESOLVED 后 respond | 拒绝 | `OPS_DISPUTE_STATE_CONFLICT` | 状态快照 |
| DP-05 | 终态再裁决/关闭 | RESOLVED/CLOSED 后 resolve/close | 拒绝 | `OPS_TERMINAL_STATE` | 响应原文，状态未变 |
| DP-06 | 缺少证据即请求裁决 | UNDER_REVIEW 但无 evidence 事件 | 人工 | `EVIDENCE_REQUESTED` 或拒绝，需人工补证 | 缺证探针、审计 |
| DP-07 | 非平台角色调用 platform resolve | buyer/merchant 会话直接 POST | 隔离 | 403 `OPS_FORBIDDEN`（`ops.dispute.service.ts:49`） | 角色/scope 探针、响应 |
| DP-08 | 争议事件重复投递 | 同事件两次 | 重试 | 幂等，审计只有一条权威记录 | dispute_event count、digest |

### 3.6 结果类覆盖自检

| 结果类 | 覆盖编号（至少） | 判定要求 |
|---|---|---|
| 成功 | GQ-01、OP-01、FL-01、RF-01、DP-01 | 每域至少 1 条成功对照组 |
| 拒绝 | GQ-02/03/04、OP-02/09、FL-02/04、RF-03/04、DP-03/04 | 4xx + 状态未变双证明 |
| 冲突 | GQ-05/09、OP-10、RF-02、DP-08（幂等冲突语义） | 409/422 code 明确 |
| 重试 | OP-04/05/08、FL-03/06、DP-08 | 重放后仅 1 份权威结果 |
| 隔离 | OP-11、FL-07、RF-08、DP-02/07、E1–E5 | 跨租户/角色 fail-closed |
| 人工 | OP-06、RF-06、DP-06 | 进入 needs_review/UNKNOWN/EVIDENCE_REQUESTED，仅授权角色推进 |

---

## 4. E8 浏览器扩展方案（从“公开页 SSR 18/18”扩到真实交易浏览器面）

### 4.1 已证能力 / 已知缺口

- 已证：root `package.json:23` `playwright-core@^1.65.2` + 本机 Edge `C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe`（v159.0.4402.55）headless 驱动成功；脚本 `scripts/remediation_browser_verify.mjs` 已落盘；旧包 18/18（4 页 SSR 可见文本 + 4 PNG）。
- 缺口：① 无 `@playwright/test` runner/bundled 浏览器，需自写 Node 脚本（不安装，除非授权）；② 只 Chromium 内核——Chrome 两处路径不存在，`~/AppData/Local/ms-playwright` 不存在，WebKit/Firefox 不可用；③ 旧脚本只做 SSR 文本断言，未监听 `page.on('request'/'response')`，未覆盖客户端 XHR；④ 上次 `next build` 未显式设 `API_UPSTREAM`，`.next/routes-manifest.json` rewrite 固化为 `http://127.0.0.1:3102/api/:path*`（安全组 `04_SECURITY_E_LEGACY_MAP.md E5` 已记录风险）——**E8 必须在 build 时显式注入正确 upstream，并用浏览器网络面板实测，不能凭配置推断**。

### 4.2 脚本与用例设计（建议 `scripts/core_commerce_browser_verify.mjs`，本阶段仅方案）

- 技术栈：复用 `playwright-core.createRequire(...)` + Edge headless；`browser.newContext({ storageState, viewport })`；桌面 1440×1000 + 移动 390×844（`isMobile:true, hasTouch:true`）两套；每用例记录 `URL / request.url() / request.method() / response.status() / content-type / 断言 / 截图`。
- 登录态：通过真实 `POST /auth/login` + 表单提交获取 session cookie，`storageState` 在 buyer/merchant/platform 三个独立 context 间隔离；平台登录/权限需授权账号（BLOCKED_AUTH），未授权时只跑 buyer/merchant 并显式标注平台缺口。
- 客户端 XHR 四用例（对齐 E5）：①登录页提交捕获 `POST /api/v1/auth/login` 的 host=Web、被 rewrite 到 API 端口，响应 `application/json`；②`GET /api/v1/health` 返回后端状态 JSON（非 Next 404）；③`/api/v1/not-exist` 返回上游 404 合同信封（含 `error.code/request_id`）；④正确/错误 `API_UPSTREAM` 两次启动同一 build，验证 rewrite 随运行配置变化且前端 bundle 不泄漏 upstream 默认值。
- 三端交易流程（用例，全部基于隔离库夹具）：
  - buyer：注册/登录 → `/s/{slug}` → 商品详情 → 购物车/报价 → 结算下单 → 支付（Mock/内部事件）→ 订单详情/履约 → 退款申请 → 争议创建 + 证据；断言页面显示服务端金额与真实状态，无示例数据，状态随后端变化。
  - merchant：登录 → 商品管理 → 订单详情（读同一订单）→ 退款列表/审核；断言金额/状态与 buyer 一致，无本地计算。
  - platform：登录（授权后）→ 订单详情 → 退款 decision/submit → 争议 resolve/close；断言治理动作后 buyer/merchant 页面刷新可见终态。
- 表单校验（浏览器层）：空必填、非法币种（ABC/XXX/usd）、负数/小数金额、错误 quote token、CSRF/session 失效 → 页面展示明确错误态且网络响应 4xx；不得仅靠前端提示而后端仍写入。
- 加载 / 空 / 错误态：接口人为延迟（如本地 mock 延迟或停 API）断言 loading 骨架/空列表说明/`request_id` 错误页；API down 时页面不得回落示例订单/金额（复用链路 D 口径并扩展到交易页）；恢复后刷新回到真实数据。
- 移动端 viewport：390×844 下重跑店铺页/详情/结算/订单/退款/争议关键页，断言无横向溢出（`document.documentElement.scrollWidth <= innerWidth`）、按钮可点击、金额不换行错位、截图留存。
- 其他内核可用性：WebKit/Firefox 未安装 → **BLOCKED_EXTERNAL**（需授权安装才可覆盖）；Chrome 未发现可执行文件；若后续提供 Chrome，可用同一脚本参数化 `executablePath` 增加 Chromium 第二种发行版，但不等于多引擎覆盖。
- 证据文件命名建议：`ev_browser_{buyer,merchant,platform}_{flow}.log`、PNG `ev_browser_{page}_{viewport}.png`、`ev_browser_xhr_harvest.json`（请求/响应摘要）、`ev_browser_console_errors.log`。

### 4.3 E9（支付/退款门控口径）在 E8 中的对应要求

- 浏览器展示的支付/退款状态必须来自服务端事实，不得把 `INTERNAL_SIMULATION`/Mock Provider 或 `OBSERVED_ONLY` 账本行显示为“真实资金已到账/已退款”。
- 每次浏览器断言都要有同时间点的 DB/HTTP 事实快照；历史 PASS、Repository PASS、Mock PASS 均不能替代当前端到端证据。

---

## 5. 隔离环境 / 外部服务 / 授权边界

| 需求 | 当前可用性 | 结论 / 需要的决定 |
|---|---|---|
| 隔离 PG16 + Redis + 白名单库 | 已有 `gcos-phaseE-remediation-pg16`(55435)、Redis(16381)；新交易库/额外 seed 需 db-lead 按 Ledger V2 决策 | 新 Migration 执行、库名加入白名单、seed 数据需 team-lead/db-lead 授权；QA 不自行建库改配置 |
| Mock Provider / 内部支付事件 | 代码存在 `/api/v1/internal/payment-events` 与 worker tick/treap；上次在 development + Mock 模式下运行成功 | 仅用于隔离验证；报告中必须标注 `INTERNAL_SIMULATION`/Mock，不得冒充真实 Provider/资金 |
| MinIO / ClamAV | 本机均无（无容器/镜像/端口/二进制） | C2 80 条与本包真实上传/扫描相关用例保持 BLOCKED_EXTERNAL；如需覆盖，须提供隔离 MinIO+ClamAV 或 Decision Request；禁止用 Mock 宣称真实能力 |
| 真实 Provider、真实资金、真实邮件短信、生产 DB/部署 | 明确禁止 | 停止并提 Decision Request |
| 平台管理员账号 / MFA enforce / 身份资料 | 未授权 | 平台三端 E2E 中平台登录部分 BLOCKED_AUTH；可先跑 buyer/merchant，缺口如实标注 |
| Playwright/WebKit/Firefox 安装 | 未安装且本阶段不安装 | 仅 Edge/Chromium；其他内核 BLOCKED_EXTERNAL，需授权安装 |
| 生产构建时 `API_UPSTREAM` 注入 | 可在本工作区设置 | 必须作为 E8 前置门禁；未显式设置时不宣称客户端 XHR 已验证 |
| 依赖漏洞修复（pnpm audit critical/high） | 未修复 | 需 team-lead/security-lead 授权 + 全量回归，不由 QA 自行升级（见 `04_SECURITY_E_LEGACY_MAP.md`） |

---

## 6. 执行顺序与证据约定（待 team-lead 发 GO 后实施）

1. **绑定当前基线**：记录 HEAD `cb31952…`、工作区关键文件 SHA、证据目录 SHA；历史 37 份证据仅作为命令模板，不作为当前证明。
2. 重跑 A 类基线：typecheck/lint/unit/full/build/static；随后隔离库门控全开（C1/MFA/买家/Fee/Unified）与 catalog 探针。
3. 准备交易 E2E 隔离库 + Mock Provider + 夹具披露清单；在 HTTP 层先跑 A–E 场景与 §3 异常矩阵（脚本化、可重放），保留原始响应/DB 快照。
4. `next build` 显式 `API_UPSTREAM` → 起 API/Web → 运行 E8 浏览器脚本（桌面+移动+三端+XHR）→ 停服 D4 → 清理；每步有 Exit/SUMMARY/截图。
5. 汇总为 `docs/internal-readiness/core-commerce-transaction/` 下的验收证据与缺口清单，逐项给出 PASS/FAIL/SKIP/BLOCKED_EXTERNAL/BLOCKED_AUTH，**不写“审计通过”**。

## 7. 本文阶段未完成项

- 本阶段**未执行**任何新场景、异常注入或浏览器扩展；§2–§4 全部为可执行设计，结果未定。
- 未获得：平台管理员授权、MinIO/ClamAV、跨内核浏览器、真实 Provider/资金；相应项明确 BLOCKED。
- 上轮 `pnpm audit` 漏洞、依赖修复、渗透测试/DAST 不在本 QA 任务处置范围。
- 因工作区无 `.git`，HEAD `cb31952…` 只能引用 GitHub API 实测（见 `00_BASELINE_AND_BOUNDARIES.md`），本地无法复核；最终证据需以文件哈希而非 git diff 绑定。
