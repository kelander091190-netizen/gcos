# SECURITY_TEST_REPORT — 安全测试计划与已执行结果

- TASK: `GCOS-AFTERSALES-OPERATIONS-AND-TENANT-SECURITY-CLOSURE-001` · Task #78 · 项 (3)(4)(5) 支持文档
- 作者: security-lead
- 日期: 2026-12-16
- 范围: internal engineering evidence；`COMMERCIAL_RELEASE: NOT_READY`
- 说明: 本文件给出测试计划 + 我方已能核实的结果；最终独立结论由 qa-lead 汇总引用。SKIP/BLOCKED 不计 PASS。

## 1. 已执行安全相关测试（真实结果，注明来源与时点）

| 测试 | 命令/来源 | 结果 | 环境/口径 |
|---|---|---|---|
| 依赖审计 | `pnpm audit --json`（本轮 #78 重跑） | critical 3 / high 18 / moderate 30 / low 6；advisories 56；705 deps；exit 1 | 原始 JSON `evidence/AFTERSALES_pnpm_audit.json` |
| API 默认门控全量 | `final_api_default.log`（qa 独立目录） | **1286 passed / 215 skipped / 0 failed**（198 files:178 pass/20 skip）；API_DEFAULT_EXIT=0 | `/e/tmp/core_commerce_qa/final_api_default.log` |
| 独立 QA 检查（round-1） | `node independent_checks.cjs` | **9 PASS / 0 FAIL**（X01-X04 XHR/rewrite、F01/F02 无 token 不泄事实、MB00-MB02 移动端） | `ev_independent_checks.log` |
| 独立浏览器 E2E（round-1/2 已存在日志） | qa/team-lead 运行 | 见 §3 实际日志计数（不改写、不臆造） | `/e/tmp/core_commerce_qa/ev_browser_e2e*.log` |
| 过滤器字段级 details 单测 | `vitest run all-exceptions.filter.test.ts` | 3/3 PASS（证据 `.../core-commerce-transaction/evidence/ev_core_filter_test.log`） | 隔离本地 |
| XHR/rewrite 客户端验证 | `node scripts/core-commerce-xhr-verify.mjs` | 8 PASS / 0 FAIL；XHR-4 **SKIP**（无第二 Web origin，NOT a PASS） | `.../evidence/ev_core_xhr_verify.json` |

> 测试数字口径：我方早前快照 API 1283/214、Web 181/181；backend 报 1284/215；frontend 最终 Web 198/198；本轮独立目录 API 1286/215。这些是不同时点/入口的快照，最终以 qa-lead 全代码落地后的统一全量回归为准。本组不改写他人证据。

## 2. 静态假数据复核清单（页面 → 符号 → 真实 API 是否存在）

来源文件: `apps/web/src/lib/{console-pages.ts,admin-pages.ts,mock-data.ts}` 与 `apps/web/src/lib/w3/demo.ts`。

| 页面 | 消费的静态符号 | 真实 API 是否存在 | 状态/建议 |
|---|---|---|---|
| `dashboard/files/page.tsx` | `merchantFilesPage`（console-pages） | 有 `GET /files`（file.controller.ts:36） | 静态示例行；建议接真实 API（frontend-lead） |
| `dashboard/tickets/page.tsx` | `merchantTicketsPage` | 有 `POST /buyer/ops/tickets` 等工单端点 | 静态示例；建议接 API 或标 NOT_IMPLEMENTED |
| `platform/(console)/ledger/page.tsx` | `platformLedgerPage` | 有账本/对账端点（reconciliation） | 静态示例；标 OBSERVATION_ONLY |
| `platform/(console)/reports/page.tsx` | `platformReportsPage` | reporting 端点存在 | 静态示例；接 API |
| `platform/(console)/roles/page.tsx` | `platformRolesPage` | 角色/权限端点存在 | 静态示例 |
| `platform/(console)/tickets/page.tsx` | `platformTicketsPage` | 工单端点存在 | 静态示例 |
| `platform/(console)/{audit,identity/cases,notifications,orders,products,risk,stores,users}/page.tsx` | `admin-pages.ts` 各静态表（auditPage/compliancePage/notificationsPage/transactionsPage/modProductsPage/riskPage/storesPage/usersPage） | 各对应平台端点多数存在 | 静态示例行含"示例商户/Mock/txn_…"字样；须标注为示例或接 API，不得当真实交易 |
| `admin-pages.ts` financePage（:130） | `UNUSED_STATIC_EXAMPLE`，无金额 | — | **已清理**：无页面消费，历史示例金额已删（:128/:132/:137） |
| `console-pages.ts` merchantTransactionsPage（:92-99） | `UNUSED_STATIC_EXAMPLE`，无金额 | 真实 `GET /merchant/transactions` + TransactionLedgerView | **已清理**：无页面消费，不展示金额 |
| `dashboard/orders/page.tsx` | `orders` from `mock-data.ts` | 有 `GET /buyer/orders` / merchant orders API | **仍在消费静态数据** → 建议 frontend-lead 接 API |
| `dashboard/page.tsx` | `merchantStats, orders`（mock-data） | 有 dashboard/统计端点 | 静态金额/订单 → 不得当真实交易 |
| `dashboard/products/page.tsx` | `products`（mock-data） | 有 `GET /merchant/products` | 静态商品 → 接 API |
| `dashboard/fulfillment/page.tsx` | `serviceStates`（mock-data） | 有 fulfillment 端点 | 静态履约态 |
| `platform/(console)/merchants/page.tsx` | `platformMerchants`（mock-data） | 有 `GET /platform/merchants` | 静态商户 |
| `(buyer)/w/[slug]/page.tsx`、`[pageSlug]/page.tsx`、`components/w3/{EditorApp,LeftPanels,PublicSite}.tsx` | `DEMO_SITE/DEMO_FILES/DEMO_PRODUCT_MAP/…`（lib/w3/demo.ts） | W3 编辑器/公开站点为演示构型 | W3 演示数据，须保留明确 DEMO 标识；不接真实交易 |

边界: 前端代码的实际修改由 **frontend-lead** 执行，本组仅出清单与建议，不改 apps/web 源码（避免写冲突）。`phase36-frontend-wiring.test.ts:102` 断言正式页面 `not.toContain('from "@/lib/mock-data"')` —— 说明"正式页面不得消费 mock-data"是已立的项目门槛，但上述 dashboard/platform 页面仍命中，需 frontend-lead 核实是否属豁免或待整改。

## 3. 浏览器 E2E round-2 实际日志（最终口径 36/0，权威工作区归档）

**最终口径（team-lead 独立复核，权威归档）**: `docs/internal-readiness/core-commerce-transaction/evidence/ev_browser_e2e_round2_final.log`
- `EXEC_UTC: 2026-12-15T16:59:46.353Z`、`END_UTC: 2026-12-15T17:00:08.471Z`、`EXIT_CODE=0`、`SUMMARY: pass=36 fail=0`，orderNo=`GC-20261215-C22D7498`，Edge 159.0.4402.55 headless，API :3103 / Web :3104 / 隔离 PG16 `gcos_chain_verify_003`。
- 覆盖: E01/E02 买家会话与双 cookie；M01-M06 注册/店铺/商品/发布（USD 29900→$299.00）；B01-B05 店铺/结算/prepare/checkout/auth+idem+CSRF/订单号与跳转；P01-P04 支付页权威金额、MOCK_ONLY、幂等重放（journal 0→0、provider_inbox 0→2→2、payment_captured 0→1→1）；O01-O04 订单页与凭据校验，其中 **F03 跨租户商户 B 读商户 A 订单 → 404 `ORDER_NOT_FOUND`（无订单事实）**、O04a 空 token → 400 `VALIDATION_ERROR`、O04b 错 token → 403 `ORDER_INVALID_ACCESS`；X01-X04 同源 XHR 200 JSON / 404 信封 / host=3104 经 rewrite 到 3103 / routes-manifest 含 3103 不含默认 3102；MB01-MB04 移动端无溢出且金额来自服务端。
- 该最终日志随主提交 `064c17b1…` 提交并通过 `SHA256SUMS` 58/58 复验；本段结论以该权威归档为准。

**中间失败运行（非最终口径，保留供审计追踪）**:
- `ev_browser_e2e_round2.log`（在 `/e/tmp/core_commerce_qa/`，00:45）: `FINAL pass=11 fail=5` — checkout `ORDER_FILE_UNSAFE`（当时测试 fixture 文件未通过安全检查）导致 B04/P01/P02 连带失败；**这是中间态，不是最终交付口径**。最终运行修正了 replay sampling 与 file fixture（见最终日志 COMMAND 行），checkout 与支付页均通过。
- 各 `e2e_run2..8_stdout.log`: pass=10~12 / fail=4~6，同属中间态。
- `ev_round2_ratelimit429_download-url.log`（EXEC_UTC 2026-12-15T16:57:57.264Z，SUMMARY pass=32 fail=4）与 `ev_round2_ratelimit429_order-query.log`（EXEC_UTC 2026-12-15T16:58:36.799Z，SUMMARY pass=21 fail=2）: 两次中间运行因测试密集触发 `/api/v1/public/orders/.../download-url` 与 `/query` 的 **429 `AUTH_RATE_LIMITED`**，导致 O03a-O03d/O01 等断言失败；这**证明限流守卫在生产同源路径上真实生效**（429 + 统一错误信封 + request_id），非安全缺陷。最终运行在采样节奏修正后通过 36/0。
- `ev_independent_checks.log` / `indep_stdout.log`: `pass=9 fail=0`（XHR/rewrite/F01/F02/移动端）。

**始终为 BLOCKED_EXTERNAL / 不计 PASS**: MinIO 对象下载字节传输（环境无 MinIO，最终运行以 object-storage intercept 声明不可用）；其他浏览器引擎（Firefox/WebKit，仅 Edge 本机可用）。

## 4. OBS-1 重复支付 `side_effect_status=NONE` 语义

- 类型定义: `payment-intake/types.ts:120` `side_effect_status: 'NONE'|'FULFILLED'|'ALREADY_FULFILLED'|'REJECTED'|'DEFERRED'`。
- 建初始记录 `payment-intake.service.ts:280-293`: 每条 external_event 追加一条 `operation`，初始 `status='IN_PROGRESS'`、`side_effect_status='NONE'`。
- `applySettlementIfAuthorized`（:298-321）: 仅当 `kind==='APPLIED' && fulfillment_signal==='CANDIDATE' && fact.to==='succeeded'` 才调用 `markPaidOnce`，否则 `side_effect_status='NONE'` 并返回 `NOT_ATTEMPTED`。
- `applySettlementFromAudit`（:323-350）: 重复投递时按审计重放，非 succeeded/CANDIDATE 保持 NONE；succeeded+CANDIDATE 调 `markPaidOnce`，结果映射为 FULFILLED/ALREADY_FULFILLED/REJECTED。
- 语义分层: `NONE` = **操作尝试/仅记录**（权威副作用未发生，或条件不满足未尝试）；`FULFILLED/ALREADY_FULFILLED` = **权威副作用**（结算 markPaidOnce 结果）；`REJECTED` = 被拒；append-only 审计事实保留。
- 唯一键/投影收敛: `external_event_id + l1_key + expected_generation` 构成去重维度（`store.ts` 与 types 中体现）；`markPaidOnce` 提供幂等。收敛只能做**投影视图**（按 payment_intent 聚合最新权威状态），**不得删除/改写 append-only `payment_operation` 审计行**。本工作包只读，不改 schema/源码；建议交 backend-lead 评估投影视图方案。

## 5. 本测试报告不证明什么

- 不证明 fake-data 清单已整改（前端改动属 frontend-lead）；不证明 OBS-1 投影已实现（仅语义分析）；round-2 最终 36/0 的权威日志已归档于 `docs/internal-readiness/core-commerce-transaction/evidence/ev_browser_e2e_round2_final.log`（EXEC_UTC 2026-12-15T16:59:46.353Z，随主提交 064c17b1… 与 SHA256SUMS 58/58 复验），本文件不再称"未见原始日志"；本文件未独立复跑该浏览器 E2E，仅引用权威归档；不证明渗透测试通过（未做）；SKIP/BLOCKED（XHR-4、MinIO 下载字节传输、ClamAV、其他浏览器、MFA enforce）均不计 PASS。

---

## 6. qa-lead 独立验证结论（Task #80；与上文 security-lead 文档并列，不互相替代）

- 本文 §1–§5 为 security-lead 的审计与计划；以下为 **qa-lead 自己的独立执行记录与结论**，不得把对方的 PASS 计作本 QA 的验证。
- 基线：`delivery/full-source-20261214` HEAD `1ca62e7aebbdae7261c71a1fb2af68eb08621251`；工作区无 `.git`，以日志中的 `GIT_HEAD` 声明与原始输出绑定。
- 历史口径（按 team-lead 2026-12-16 确认）：QA harness `ev_browser_e2e.log`（35 PASS/0 FAIL，SHA `b4d2daa39b796b409b60fb6fa4d331dd770a1f1dcd97bc192f0d02e6e9cf5c0a`）与 team-lead `tl_round2_verify.cjs` 的 36/36（`docs/internal-readiness/core-commerce-transaction/evidence/ev_browser_e2e_round2_final.log`）是**两支不同脚本**，互不替代；两者均不把 MinIO 字节校验算 PASS。QA 不覆盖旧证据。
- 已记录且沿用的契约事实：`download-url` 源码无 `@HttpCode`，实测 **201**；缺 `accessToken` 实测 **400 VALIDATION_ERROR**；`approved_currency` 未批准现为 **422 POLICY_NOT_ALLOWED**。这些不作为缺陷重试，除非实现再次变更。

| QA 独立项 | 状态 | 原始证据 |
|---|---|---|
| shared / contracts / Web unit 基线快照 | 已执行，仅作基线，非当前 A–G 证明 | `evidence/ev_baseline_shared_test.log`（5/81）、`evidence/ev_baseline_contracts_test.log`（6/76）、`evidence/ev_baseline_web_unit.log`（16/203） |
| API unit 默认门控基线 | 已执行，仅作基线 | `evidence/ev_baseline_api_unit.log`（1290 passed / 215 skipped / 1505 total，exit 0） |
| RLS 负向（必须 `gcos_app`，非 superuser） | **PENDING**：待 #76/#77/#79 实现完成后执行 | 待写 `evidence/ev_rls_negative.log` |
| 两租户订单/退款/争议/证据/运营任务/访问凭据隔离 | **PENDING_IMPLEMENTATION** | 待写 `evidence/ev_tenant_isolation.log` |
| 跨租户/错误 token/无 token fail-closed | 历史 Round-2 部分实测，本轮需重验 | 历史 `ev_browser_e2e.log`；本轮待写 |
| 平台 scope 治理端点 | PENDING（平台账号未提供则 BLOCKED_AUTH） | 待写 |
| MinIO 字节传输/其他浏览器内核 | **BLOCKED_EXTERNAL**，不计 PASS | 环境事实：无 MinIO/9000、无 Firefox/WebKit |
| 渗透测试 / DAST | 未做，不宣称完成 | — |

> 本 QA 章节的结论仅在原始命令/日志落盘后更新；`SKIP/BLOCKED/NOT_IMPLEMENTED` 不计 PASS。


### 6.1 qa-lead 最终独立安全验证结论（2026-12-16）

- **RLS 负向 PASS**：`evidence/ev_ops_task_pg16_catalog.log` + `ev_ops_task_integration.log`：两库 `ops_task`/`ops_task_event` FORCE RLS，策略 `ops_task_scope_isolation`/`ops_task_event_scope_isolation`；`gcos_app` rolsuper=f rolbypassrls=f；无 GUC 0 行，设置 `app.platform_ops_scope=1` + `app.platform_actor_id=<真实平台ID>` 后可见 9 行；UPDATE/DELETE event → 42501。
- **actor_ref FK PASS**：SQL 层真实 26 位 app_user ID 插入 `ops_task_event` 成功；伪造 26 位不存在 ID → SQLSTATE 23503（`ev_ops_task_integration.log` S01/S04）。
- **权限矩阵 PASS（负向）**：list/detail 用 DISPUTE_READ；assign/start/complete/cancel 用 PLATFORM_DECIDE（`platform-ops.controller.ts:732/756/797/804/811/818`）。无会话/商户会话 → 401 `PLATFORM_UNAUTHENTICATED`；仅 DISPUTE_READ 的 PLATFORM_SUPPORT 可读但 assign → 403 `PLATFORM_FORBIDDEN`（M00）。
- **BLOCKED_AUTH**：因 0050 回退 `platform:refund:resolve`，任何平台角色均无法执行四个动作；动作成功路径、并发 assign/start 冲突、同事务 event 审计的 API 端到端均不可验证，不以合成角色绕过。事务原子性仅用 SQL 层直连证明并标注非 API 授权路径。
- **浏览器 B08 修复后 PASS**：首次 FAIL（`ERR_TOO_MANY_REDIRECTS`）证据保留；修复后定向复跑 5/5 PASS（`ev_browser_b08_rerun.log`）：`/platform/login` 不自我重定向、未登录 `/platform/ops/tasks` 跳 `login?next=`、平台会话可读真实任务。Web unit 18/226 exit0。
- **未做**：渗透测试/DAST、MinIO 字节校验、其他浏览器内核、buyer/merchant 售后页面三端一致性；均不计 PASS。
- 服务已停止并确认端口无监听（`ev_service_stop.log`）。
