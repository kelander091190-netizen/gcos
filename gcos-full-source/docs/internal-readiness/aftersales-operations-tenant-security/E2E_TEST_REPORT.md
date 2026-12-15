# E2E_TEST_REPORT — GCOS-AFTERSALES-OPERATIONS-AND-TENANT-SECURITY-CLOSURE-001（Task #80）

- 负责人：qa-lead（独立 QA，不参与功能实现）；状态：**执行中（场景 A–G 等待 #76/#77/#79 实现完成后实测）**
- 基线：远端 `delivery/full-source-20261214` HEAD `1ca62e7aebbdae7261c71a1fb2af68eb08621251`；唯一权威源 `E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`（无 `.git`，本地不能 `git rev-parse`，以文件哈希/日志绑定）
- 原始证据：本目录 `evidence/`；**仅写本目录**，不写 `docs/internal-readiness/core-commerce-transaction/` 历史目录。
- 判定规则：`SKIP`、`BLOCKED_AUTH`、`BLOCKED_EXTERNAL`、`NOT_IMPLEMENTED`、`PENDING_IMPLEMENTATION` **一律不计 PASS**；测试夹具（admin 注入）不得冒充真实业务数据；历史 PASS 不作为当前证明。

## 1. 历史基线说明（重要口径，勿覆盖）

上一工作包 `GCOS-CORE-COMMERCE-TRANSACTION-SYSTEM-COMPLETION` 有两支**不同脚本**的浏览器证据，二者互不替代，均不把 MinIO 字节校验算 PASS：

| 脚本/来源 | 结果 | 证据 | 说明 |
|---|---|---|---|
| QA 独立 harness `scripts/remediation_browser_verify.mjs`→本地副本 `core_commerce_browser_e2e.cjs` | 35 PASS / 0 FAIL，EXIT 0，日志 SHA-256 `b4d2daa39b796b409b60fb6fa4d331dd770a1f1dcd97bc192f0d02e6e9cf5c0a` | `/e/tmp/core_commerce_qa/ev_browser_e2e.log`（归档时复制到本项目 `evidence/`） | QA 自建夹具（admin 注入 file_object final_*、approved_currency=USD、category policy）；模拟支付；`MINIO_UNAVAILABLE` 明确 BLOCKED_EXTERNAL |
| team-lead 的 `tl_round2_verify.cjs` | 36/36 | `docs/internal-readiness/core-commerce-transaction/evidence/ev_browser_e2e_round2_final.log` | 独立脚本、独立证据，**不得被本报告覆盖或替代**；同样不把 MinIO 算 PASS |

两份历史结果只作回归基线引用，不是本工作包 A–G 场景的完成证明。已记录的契约事实（沿用，不再争议）：`download-url` 因源码无 `@HttpCode` 实测 **201**；缺 `accessToken` 实测 **400 VALIDATION_ERROR**；`approved_currency` 未批准现为 **422 POLICY_NOT_ALLOWED**（原 500 已修）。

## 2. 服务启动/停止记录（本任务期间）

- 当前 API/Web 由 QA 于 **2026-12-15 21:26–21:28 UTC** 重启（发现 lead 所述进程当时无监听）；使用已构建产物，未重新构建：
  - API：`cd apps/api && NODE_ENV=development API_PORT=3103 API_PREFIX=api/v1 RATE_LIMIT_KEY_SECRET=<本地临时值，已脱敏> GCOS_DB_PROFILE=development APP_DB_USER=gcos_app APP_DB_PASSWORD=<redacted> POSTGRES_HOST=127.0.0.1 POSTGRES_PORT=55435 POSTGRES_DB=gcos_chain_verify_003 REDIS_HOST=127.0.0.1 REDIS_PORT=16381 APP_DB_SSLMODE=disable MOCK_PAYMENT_ENABLED=true AUTH_TOKEN_SIMULATION_DELIVERY=true node dist/main.js`（日志 `/e/tmp/core_commerce_qa/api_3103_round2_qa2.log`，EADDRINUSE 记录来自一次重复启动尝试；实际监听 PID 31048）
  - Web：`cd apps/web && API_UPSTREAM=http://127.0.0.1:3103 ./node_modules/.bin/next start -p 3104`（日志 `/e/tmp/core_commerce_qa/web_3104_round2_qa.log`；BUILD_ID `57tuAo1u3nHu8o9H4uAJr`，routes-manifest 只含 3103）
- 二者保持运行至本工作包 A–G 执行完毕，之后由 QA 停止并确认 3103/3104 无监听；停止记录写入 `evidence/ev_service_stop.log`。

## 3. 13 层测试矩阵（状态随执行更新）

| # | 层级 | 本轮状态 | 命令/方式 | 原始日志 |
|---:|---|---|---|---|
| 1 | Shared | **BASELINE PASS（非当前证明）** | `pnpm --filter @gcos/shared test` | `evidence/ev_baseline_shared_test.log`（5 files / 81 tests，exit 0） |
| 2 | Contracts | **BASELINE PASS（非当前证明）** | `pnpm --filter @gcos/contracts test` | `evidence/ev_baseline_contracts_test.log`（6 files / 76 tests，exit 0） |
| 3 | API unit（默认门控） | **BASELINE PASS（非当前证明）** | `apps/api/node_modules/.bin/vitest run` | `evidence/ev_baseline_api_unit.log`（179 passed files / 20 skipped files；1290 passed / 215 skipped / 1505 total，exit 0） |
| 4 | API integration（门控全开） | PENDING_IMPLEMENTATION | `RUN_DB_TESTS=1` + `GCOS_MFA_RUNTIME`/买家运行时/Fee/Unified 门控 | 待写 |
| 5 | PG16 integration | PENDING | 隔离 55435；不得写生产 | 待写 |
| 6 | RLS 负向 | PENDING | 必用 `gcos_app`（非 superuser），跨租户读/写/计数与 42501 探针 | 待写（详见 `SECURITY_TEST_REPORT.md`） |
| 7 | 事务原子性 | PENDING | 退款/争议/Outbox 状态与账本前后快照 | 待写 |
| 8 | 并发 | PENDING | 5 类并发注入（见 §5） | 待写 |
| 9 | 幂等重放 | PENDING | 同键退款/审核/推进/Worker 事件 | 待写 |
| 10 | Worker 故障恢复 | PENDING | 中断/重启/无重复副作用 | 待写 |
| 11 | Web unit | **BASELINE PASS（非当前证明）** | `pnpm exec vitest run` in apps/web | `evidence/ev_baseline_web_unit.log`（16 files / 203 tests，exit 0） |
| 12 | Web build | PENDING | 显式 `API_UPSTREAM`，记录 BUILD_ID/routes-manifest | 待写 |
| 13 | 真实浏览器 E2E + 三端一致性 | PENDING_IMPLEMENTATION | playwright-core + Edge headless，场景 A–G | 待写 |

> 基线测试是在 #76/#77/#79 仍 in_progress 时采集的**快照**；实现完成后必须重跑并覆盖为最终证据，旧日志保留为 `*_baseline*.log`。

## 4. 场景 A–G（任务书 §16）逐步断言与状态

| 场景 | 内容 | 状态 | 关键断言（待实测） |
|---|---|---|---|
| A | 退款申请 | PENDING_IMPLEMENTATION（#76 in_progress） | 买家凭订单/访问凭据申请；状态 `REQUESTED`；金额与 quote/settlement 权威证据一致；重复申请冲突；无权威证据拒绝 |
| B | 退款审核（证据缺失保持冻结，禁止伪造成功） | PENDING_IMPLEMENTATION | `REQUESTED→UNDER_REVIEW→APPROVED/REJECTED→PROCESSING→SUCCEEDED/FAILED/UNKNOWN`；缺证据不得推进；UNKNOWN 仅平台人工处置；三端读同一状态 |
| C | 争议三角色处理 | PENDING_IMPLEMENTATION（#77） | buyer 提交/补证、merchant respond、platform link/request/under-review/resolve/close；`ops.constants.ts` 转移白名单；终态拒绝后续操作 |
| D | SLA 与运营任务 | PENDING_IMPLEMENTATION（#77） | SLA 超时生成运营任务；重复触发幂等；任务状态与争议/退款状态一致；可审计 |
| E | 两租户隔离（订单/退款/争议/证据/运营任务/访问凭据） | PENDING_IMPLEMENTATION | 租户 B 对 A 的所有对象 404/403；列表/count 不泄漏；RLS 物理探针；跨租户 access token 失效 |
| F | Worker 中断重启恢复且无重复副作用 | PENDING_IMPLEMENTATION | 中断时任务未完成；重启后按幂等键补齐；provider inbox/journal/entitlement 无重复增长 |
| G | 同一订单/退款/争议三端一致 | PENDING_IMPLEMENTATION（#79） | buyer/merchant/platform 页面与 API 读到同一状态与金额；无本地计算/示例数据；页面截图留证 |

## 5. 并发注入矩阵（计划，待执行）

| 注入 | 期望 | 证据 |
|---|---|---|
| 同一订单重复退款申请 | 仅 1 条退款；第二次冲突/幂等；无重复金额占用 | DB 行数 + 两响应 |
| 同一案件并发审核 | 仅 1 个裁决生效；另一冲突 | 状态审计 + 响应 |
| 同一争议并发推进 | 状态机白名单拦截非法并发；终态不变 | dispute_event + 响应 |
| 同一 Outbox 事件多 Worker 竞争 | 仅 1 个 Worker 取得任务；无重复副作用 | worker_task/operation_attempt + inbox/journal 计数 |
| SLA 超时任务重复触发 | 幂等，只生成 1 个运营任务 | task 表计数 + 日志 |

## 6. 证据文件格式

每条日志头部：`EXEC_UTC / END_UTC / GIT_HEAD(1ca62e7… + 工作区改动未提交) / WORKDIR / COMMAND / EXIT_CODE / SUMMARY / ARTIFACT / ===== OUTPUT =====`；口令 `<redacted>`；失败原始响应体/stderr/截图保留，不覆盖。


## 7. 最终执行汇总（Task #80，2026-12-15/16，独立 QA）

性质：只陈述实测事实；`SKIP/BLOCKED_AUTH/BLOCKED_EXTERNAL/NOT_TESTED` 不计 PASS；历史 PASS 不替代本轮。

### 7.1 13 层本轮结果

| 层 | 状态 | 证据 |
|---|---|---|
| Shared | BASELINE PASS（非当前证明） | `evidence/ev_baseline_shared_test.log` 5 files/81 passed exit0 |
| Contracts | BASELINE PASS | `evidence/ev_baseline_contracts_test.log` 6 files/76 passed exit0 |
| API unit（默认全量） | BASELINE PASS（#76/#77 完成前快照） | `evidence/ev_baseline_api_unit.log` 1290 passed/215 skipped/1505 total exit0 |
| API 售后领域单元 | PASS（单元层，非 E2E） | `evidence/ev_aftersales_unit_ops_refund.log` 33 files/210 tests exit0 |
| API integration（任务中心） | **24 PASS / 0 FAIL / 7 BLOCKED_AUTH** | `evidence/ev_ops_task_integration.log`、`ev_ops_task_stdout.log`；API 重建 `ev_api_build_aftersales.log` exit0 |
| PG16 integration / 目录 | PASS | `evidence/ev_ops_task_pg16_catalog.log`：gcos_test + gcos_chain_verify_003 两库 ops_task/ops_task_event 均存在、RLS+FORCE、策略正确、gcos_app 非 super |
| RLS 负向 | PASS | `ev_ops_task_integration.log` S02/S03：无 GUC 0 行、双 GUC 后 9 行；gcos_app UPDATE/DELETE event → SQLSTATE 42501 |
| 事务原子性（SQL 层直连，非 API 授权路径） | PASS | `evidence/ev_ops_task_sql_atomicity.log`：UPDATE+event INSERT 同事务提交；invalid actor_ref 23503 回滚后状态/事件数不变 |
| 并发 | **BLOCKED_AUTH** | 任务动作需要 `platform:refund:resolve`，当前任何平台角色都没有该位；403 原始证据在 integration log M04/M05 |
| 幂等重放 | **BLOCKED_AUTH**（任务动作）；历史支付重放仅作回归基线 | 同上 M03；Round-2 支付 P04 历史证据不替代本轮 |
| Worker 故障恢复 | NOT_TESTED / BLOCKED_EXTERNAL | 本机无 MinIO/ClamAV；未执行 Worker 中断重启矩阵；不得计 PASS |
| Web unit | PASS（前端 #79 后） | `evidence/ev_web_unit_after79.log` 17 files/220 tests exit0（Tests 行见日志） |
| Web build | PASS | `evidence/ev_web_build_aftersales.log` exit0，BUILD_ID `jYhpLPUI4k_9whggcOUVy`；attempt1 safe-delete 阈值日志保留 `ev_web_build_aftersales_attempt1_failed.log` |
| 真实浏览器 E2E（任务中心只读/权限态） | **14 PASS / 0 FAIL**（首次 9P/1F + B08 修复后定向复跑 5P/0F） | `evidence/ev_browser_task_center_b08_fail_historical.log`（历史 FAIL）、`ev_browser_b08_rerun.log` + PNG；详见 §8 |
| 三端一致性 | PARTIAL | 平台任务列表/详情浏览器与 API 一致（B02–B06）；buyer/merchant 售后页面未跑，标 NOT_TESTED |

### 7.2 场景 A–G

| 场景 | 本轮结果 | 说明/证据 |
|---|---|---|
| A 退款申请 | NOT_TESTED（端到端） | 仅领域单测 210 passed；未从真实订单发起退款申请端到端，不计 PASS |
| B 退款审核 | BLOCKED_AUTH | 审核/裁决位 `platform:refund:resolve` 被 0050 迁移回退；平台动作 403 原始证据在 `ev_ops_task_integration.log` |
| C 争议三角色 | PARTIAL / NOT_TESTED | ops/refund 单测通过；三角色真实 HTTP 流程未执行 |
| D SLA 与运营任务 | PARTIAL | 只读面与 `slaOverdue` 派生 PASS（API + 浏览器）；动作/并发 BLOCKED_AUTH |
| E 两租户隔离 | PARTIAL | 任务中心非平台/商户会话 401、无 GUC 0 行、跨租户 GUC 探针 PASS；订单/退款/争议/证据/访问凭据全矩阵未执行 |
| F Worker 中断重启恢复 | NOT_TESTED / BLOCKED_EXTERNAL | 无 MinIO/ClamAV；未做中断重启，无重复副作用不可宣称 |
| G 三端一致性 | PARTIAL | 平台任务页/详情与服务端 API 一致；买家/商户售后页未测 |

### 7.3 缺陷与异常（均保留原始证据）

1. **BLOCKED_AUTH / 迁移回归（高）**：`infrastructure/db/0050_phase32_feature_flag.sql:49-66` 用 0007 角色列表覆盖了 0026 的扩展权限，导致 `platform:refund:resolve` 对所有平台角色缺失；任务中心 assign/start/complete/cancel 全部 403 `PLATFORM_FORBIDDEN`。**动作成功路径、并发、重放、事务 API 端到端均不可验证**，已按 lead 指示标 BLOCKED_AUTH，不用合成角色绕过。证据 `ev_ops_task_integration.log` M01–M07。
2. **浏览器 B08 曾 FAIL，修复后复跑 PASS**：首次未登录访问 `/platform/ops/tasks` 触发 `ERR_TOO_MANY_REDIRECTS`（middleware matcher 覆盖登录页导致自我重定向）；frontend-lead 在 `apps/web/src/middleware.ts:19-26` 增加 `/platform/login`、`/login` 入口豁免并补 6 条单测，定向复跑 5/5 PASS（见 §8）。历史 FAIL 证据保留不覆盖。
3. **OpsAudit 持久化口径**：`ops.module.ts:95` 将 `OPS_AUDIT_REPOSITORY` 绑定到 `InMemoryOpsAuditRepository`；任务 transition 后 `public.ops_audit_entry` 行数不增长（integration log `# OPS_AUDIT_ENTRY_COUNT`）。不能宣称“OpsAudit 同事务落库”；同事务已实证的是 `UPDATE ops_task + INSERT ops_task_event`（SQL 层日志）。
4. **Web build attempt1**：旧 `.next` 触发 sandbox safe-delete 批量阈值（50/50）exit 1，日志保留；清空 `.next` 后重建成功。工具链/环境问题，非代码缺陷。
5. **平台登录限流**：多轮集成测试触发 `rl:platform-login:*` 429；仅清理测试限流键后重跑，429 本身证明限流守卫生效，不当作产品 FAIL。
6. **MinIO / 其他内核**：`BLOCKED_EXTERNAL`，未做下载字节校验、WebKit/Firefox/Chrome 覆盖。

### 7.4 服务启停

- API/Web 由 QA 在本轮多次重启：API 先后指向 `gcos_chain_verify_003`（allowed profile；`gcos_test` 被 development profile 禁止，启动报错已记录于 `/e/tmp/core_commerce_qa/api_3103_aftersales_gcos_test.log`），最终构建 `ev_api_build_aftersales.log` exit0；Web 构建 `ev_web_build_aftersales.log` exit0。
- **停止记录** `evidence/ev_service_stop.log`：API pid 30100、Web pid 25808 已 taskkill；`netstat` 无 3103/3104 监听，`curl` rc=7。PG16/Redis 容器保持 Up，未删除。


## 8. B08 定向复跑（middleware 登录入口豁免，2026-12-16）

- 历史失败证据保留：`evidence/ev_browser_task_center_b08_fail_historical.log`、`ev_browser_task_center_attempt1_redirectloop.log`（首次 9 PASS / 1 FAIL）。
- 修复依据：`apps/web/src/middleware.ts:19-26` 登录入口豁免；Web 使用修复构建 `.next-79-login-fix`（BUILD_ID `9xzoYhYzrKRLDSsYX04LE`），`API_UPSTREAM=http://127.0.0.1:3103`，`next start -p 3104`；API 生产构建仍为 `ev_api_build_aftersales.log` exit0，指向 `gcos_chain_verify_003`。
- 命令：`node scripts/aftersales_b08_rerun.cjs`（Edge 159 headless；管理员夹具通过 admin SQL 注入并披露）——日志 `evidence/ev_browser_b08_rerun.log`，截图 `ev_b08_rerun_login.png` / `ev_b08_rerun_redirect.png` / `ev_b08_rerun_tasks.png`。
- 结果：**5 PASS / 0 FAIL / EXIT 0**：
  - R01 未登录 `/platform/login` HTTP 200、URL 不跳走、无 `ERR_TOO_MANY_REDIRECTS`；
  - R02 未登录 `/platform/ops/tasks` → `/platform/login?next=%2Fplatform%2Fops%2Ftasks`，无死循环；
  - R03/R04 平台候选人注册与登录（session cookie）成功；
  - R05 已登录平台会话可进入任务中心并读到服务端任务事实（页面含「任务中心」与 `0048 ops_task`）。
- Web unit 回归：`evidence/ev_web_unit_b08_rerun.log`，18 files / 226 tests，exit 0（含新增 `phaseH-middleware-login.test.ts` 6 条）。
- 结论：B08 由 FAIL **改为 PASS**；其余 BLOCKED_AUTH（0050 权限回归、退款证据冻结）、BLOCKED_EXTERNAL（MinIO/ClamAV/其他内核）保持不变。
