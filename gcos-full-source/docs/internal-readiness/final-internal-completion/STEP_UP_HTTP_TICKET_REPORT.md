# STEP_UP_HTTP_TICKET_REPORT — 三处高风险操作 Step-up Ticket 真实 HTTP 验证

> ⚠️ **推送后状态（POST-PUSH-003）**：本报告正文 HEAD/推送字段为实施结束快照（`bc1244df…`，未推送）的历史口径。REMEDIATION-002 成果其后已由用户授权推送，当前权威 HEAD=`a66bd830…`（本地=远端 delivery、clean；main=`aeeb3afd…` 未动）；详见 `GCOS_POST_PUSH_STATE_003.md`。

- 任务：`GCOS-PHASE-EVIDENCE-CLOSURE-AND-FINAL-VERIFICATION-001`
- 作者：security-lead｜ 测试时 HEAD（测试前/后均）**`86b9750189a289ece6a569eb26e77f22946ae837`**，分支 `delivery/full-source-20261214`。
- **版本覆盖关系（REMEDIATION-002 补记）**：本 HTTP Ticket 证据取得区间为 `86b97501…`–`340f253b…`（08 号交接文件 §1）；本统一任务最终交付 HEAD 为 **`bc1244df1530bd5678760e16444b4780bc5cd2fc`**（=任务基线，本轮未生成新提交）。`bc1244df` 仅追加台账 / 备份证据 / SHA256SUMS，未改动 Step-up 相关源码，故本报告结论仍适用于最终 HEAD；**未声称在 `bc1244df` 上重跑 HTTP**。冻结三哈希在最终 HEAD 复算 MATCH；旧版原文见 `history/20261218_before_REMEDIATION_002/`。
【推送后更新 POST-PUSH-003】本段为实施结束快照历史口径；其后已由用户授权推送，当前权威 HEAD=`a66bd83024bcc2dec5a9e9608062dec4178f548a`（本地=远端 delivery、clean），详见 `GCOS_POST_PUSH_STATE_003.md`。
- 性质：真实 HTTP 进入 Controller → Guards → `MfaEnforcementInterceptor` → `StepUpService` → Service；**未直接调用 Service 代替 HTTP**。
- 单 runner：`scripts/next_step_up_http_ticket_verify.sh`（同一 Bash 调用内启动 API + 全部 curl + DB 断言 + `trap` 清理），TOTP 辅助 `scripts/next_step_up_totp.mjs`（测试专用，不改源码）。
- 终版原始日志：`evidence/http_ticket/run_20261217T234016Z.log`（START `2026-12-17T23:40:16Z` / END `23:43:02Z`）；此前 6 次运行日志（`run_20261217T231852Z.log` 等）**全部保留**，不作废、不删失败记录。
- 终版汇总：**PASS=22 / FAIL=0 / BLOCKED=6 / SKIP=0**，`RUNNER_EXIT=0`。

## 1. 端点与操作类型（按最终源码修正 team-lead 口径）

| 目标 | task 书给的端点 | **最终源码实际端点/操作类型** | 证据 |
| --- | --- | --- | --- |
| 结算申请 | `POST /api/v1/settlement/applications` | **`POST /api/v1/merchant/settlement/applications`**，操作 `settlement_request` | `apps/api/src/settlement/settlement-center.controller.ts:6,43-47` |
| 支付账户 upsert | `POST /api/v1/merchant/provider-account` | 端点一致，操作 `provider_account_upsert` | `apps/api/src/providers/merchant-provider-account.controller.ts:12,17-22` |
| KYB 审核 | `POST /api/v1/platform/merchant-reviews/:tenantId/decide`；操作疑为 `privilege_elevation` | **实际操作 `merchant_review_decision`**（非 `privilege_elevation`） | `apps/api/src/platform/platform-operations.controller.ts:104-107`；`apps/api/src/auth/mfa-policy.ts:38-41` |

Ticket 签发（读源码后确定，未猜）：
- 商户：`POST /api/v1/auth/mfa/step-up/challenge`，body `{operation, code}`，`SessionGuard`，`apps/api/src/auth/account-security.controller.ts:192-219`；DTO `:39-42`。
- 平台：`POST /api/v1/platform/auth/mfa/step-up/challenge`，body `{operation, code}`，`PlatformGuard`，`apps/api/src/platform/platform-auth.controller.ts:101-120`；DTO `:23-26`。
- 消费：`x-step-up-token` header（或 body `stepUpToken`），`apps/api/src/auth/mfa-enforcement.interceptor.ts:152-160`；`StepUpService.consume()` 绑定 `user/role/scope/tenant/sessionKey/operation`，`apps/api/src/auth/step-up.service.ts:121-186`。
- 签发前必须真实 MFA factor 验证（`verifyMfaFactor`，`account-security.service.ts:834-873`），测试通过 HTTP enroll/confirm 建立真实 TOTP enrollment（`AUTH_MFA_ENCRYPTION_KEY` 隔离测试值）。

## 2. 环境与服务启动（单 runner）

- 隔离 PG16 容器 `gcos-phaseE-remediation-pg16`，DB `gcos_lead_0066b`；Redis `gcos-phaseE-remediation-redis:6379`（host 16381）每轮 `FLUSHDB` 清限流；未连生产、未写 I 盘、未做 Git 写操作。
- API：独立端口 **3137**（进程 PID 1111，日志 `evidence/http_ticket/api_server.log`），`GCOS_DB_PROFILE=development NODE_ENV=development MOCK_PAYMENT_ENABLED=true AUTH_TOKEN_SIMULATION_DELIVERY=true APP_DB_USER=gcos_app APP_DB_PASSWORD=lead_e2e_pw_2026 POSTGRES_HOST=127.0.0.1 POSTGRES_PORT=55435 POSTGRES_DB=gcos_lead_0066b REDIS_HOST=127.0.0.1 REDIS_PORT=16381 RATE_LIMIT_KEY_SECRET=stepup-verify-secret-2026 PLATFORM_DATABASE_URL=postgresql://gcos_platform_app:***@127.0.0.1:55435/gcos_lead_0066b AUTH_MFA_ENCRYPTION_KEY=<isolated 64-hex>`。
- 重启/跨实例探针：第二个 API 端口 **3138**（`api_server2.log`）。
- 平台 owner 引导脚本在本机因 SASL 配置失败：`[bootstrap] failed: SASL: SCRAM-SERVER-FIRST-MESSAGE: client password must be a string` → 记录 BLOCKED；改用**隔离 DB 内测试夹具**（仅改 `app_user.password_hash`）使真实平台登录可用，生产路径仍以 bootstrap 脚本为唯一授权方式（日志 `platform_bootstrap.log` / `platform_fixture.log`）。
- 商户两组 owner + 平台 owner 均通过真实 HTTP 登录；MFA enroll/confirm 全绿（`[PASS] merchant MFA confirmed` / `platform MFA confirmed`）。

## 3. 12 场景 × 3 操作实测（终版）

状态说明：`PASS` = 断言满足；`PASS(early-guard)` = 实际被上游 Guard/CSRF 拒绝（401/403），**未触达 Ticket 绑定逻辑**，不冒充 ticket 校验通过；`BLOCKED` = 环境/源码限制无法构造；`OBSERVE` = 非断言观察项（发现）。

| # | 场景 | settlement_request | provider_account_upsert | merchant_review_decision |
| --- | --- | --- | --- | --- |
| 1 | 未登录 | **PASS** HTTP 401 | **BLOCKED**（整组，见 §4 F1） | **PASS** HTTP 401 |
| 2 | 已登录权限不足 | **PASS**（商户 B → 403/401） | BLOCKED | **PASS**（商户会话 → `PLATFORM_UNAUTHENTICATED` 401） |
| 3 | 无 Ticket | **PASS** `MFA_STEP_UP_REQUIRED` | BLOCKED | **PASS** `MFA_STEP_UP_REQUIRED` |
| 4 | 合法 Ticket | **PASS(gate)**：Ticket 通过，Controller 到达，业务策略 `403 SETTLEMENT_APPLICATION_NOT_SUPPORTED` | BLOCKED | **PASS(gate)**：Ticket 通过，Controller 到达，业务 `500 INTERNAL_ERROR`（已如实保留，未写成业务成功） |
| 5 | 错误操作类型 Ticket | **PASS** `MFA_STEP_UP_CONTEXT_MISMATCH` | BLOCKED | **PASS** `MFA_STEP_UP_CONTEXT_MISMATCH` |
| 6 | 错误用户 Ticket | **PASS(early-guard)** HTTP 403 `NOT_SUPPORTED`（CsrfGuard） | BLOCKED | **PASS(early-guard)** HTTP 401 `PLATFORM_UNAUTHENTICATED` |
| 7 | 错误租户/作用域 Ticket | **PASS** `MFA_STEP_UP_CONTEXT_MISMATCH`（平台票用于商户操作） | BLOCKED | **PASS** `MFA_STEP_UP_CONTEXT_MISMATCH`（商户票用于平台操作） |
| 8 | 过期 Ticket | **BLOCKED**：TTL 仅 DI token（`step-up.service.ts:64`），env 不生效；默认 5min（`:41`）；未改源码无法构造 | BLOCKED | **BLOCKED**（同左） |
| 9 | 重复消费首次 | **PASS** 首次消费成功进入 Controller | BLOCKED | **PASS** 首次消费成功进入 Controller |
| 10 | 重复消费第二次 | **PASS** `MFA_STEP_UP_REPLAY` | BLOCKED | **PASS** `MFA_STEP_UP_REPLAY` |
| 11 | 修改关键参数后重放 | **OBSERVE**：Ticket 仍被消费（业务返回 `SETTLEMENT_APPLICATION_NOT_SUPPORTED`） | BLOCKED | **OBSERVE**：Ticket 仍被消费，业务侧因 `confirmPassword` 变化得到 `PLATFORM_STEP_UP_FAILED` |
| 12 | 成功/拒绝审计 | **PASS(部分)**：DB `auth_security_event` 中 `MFA_VERIFY_SUCCESS=46`、`MFA_VERIFY_FAILED=1`；**Step-up Ticket 签发/消费本身无 DB 审计行**（§4 F4） | BLOCKED | **PASS(部分)**：同上；`ops_audit_entry` 未见 `MERCHANT_REVIEW_DECIDE` 行（业务 500，审计未落库） |

## 4. 关键发现（不虚构，含源码行号）

| ID | 发现 | 证据 |
| --- | --- | --- |
| F1 | **provider_account_upsert 整组 12 场景无法到达 Step-up 门**：`POST /api/v1/merchant/provider-account` 只有 `@MerchantOwnerOnly()` 而**没有 `@RequireMerchantPermission`**；`MerchantRoleGuard` 在缺少显式能力声明时 fail-closed（`merchant-role.guard.ts:33-38`），真实 HTTP 返回 `403 MERCHANT_FORBIDDEN / MERCHANT_CAPABILITY_INVALID`，发生在 Interceptor 之前。属源码配置缺口，需 backend-lead 补声明后重跑；本轮标 BLOCKED，不写 PASS。 | `merchant-provider-account.controller.ts:17-22`；`merchant-role.guard.ts:33-38`；终版日志 `prv_setup_probe` |
| F2 | **Ticket 不绑定请求体关键参数**：`consume()` 仅比对 operation/user/role/scope/tenant/sessionKey（`step-up.service.ts:165-172`），不绑定 body；修改 `reason`/`orderNo`/`confirmPassword` 后 Ticket 仍被消费，由业务层自行拒绝。若 PRD 要求「参数级绑定」，当前未满足。 | `step-up.service.ts:165-186`；终版日志 `set_11_mutated_payload` / `rev_11_mutated_payload` |
| F3 | **TTL 环境变量无效**：`GCOS_STEP_UP_TTL_MS` 只是 DI token，未由 env provider 注入，设 env 无效；默认 5 分钟（`step-up.service.ts:41,64`），无法在不改源码前提下构造过期 Ticket → 3 个 `08_expired` BLOCKED。 | `step-up.service.ts:41,64`；终版日志 BLOCKED 行 |
| F4 | **Step-up Ticket 决策无 DB 审计**：`StepUpService` 只维护内存 Map（`:58`），challenge/consume 不写 `auth_security_event`；`MfaEnforcementInterceptor.onAuditEvent` 仅用于旧 Phase6 gate（`:163-215`）且生产未接 sink。当前只能看到 MFA factor 验证的 `MFA_VERIFY_SUCCESS/FAILED` 审计，不能从 DB 追溯「谁用哪个 Ticket 做了哪次高风险操作」。 | `step-up.service.ts:58,71-186`；`mfa-enforcement.interceptor.ts:163-215`；`audit_probe.log` |
| F5 | 上游 Guard 抛普通 `ForbiddenException` 时 `AllExceptionsFilter` 把 code 映射为 `NOT_SUPPORTED`（`all-exceptions.filter.ts:59-66`），例如 CsrfGuard 失败；与 `MFA_STEP_UP_*` 语义码不同，排障时不能混为一谈。 | `all-exceptions.filter.ts:59-66`；终版日志 `set_06_wrong_user` |

## 5. 进程内 Map 行为（多实例风险）

- 重启失效：第二个 API 实例（3138）复用第一个实例签发的 Ticket → **`403 MFA_STEP_UP_INVALID`**（PASS，`map_restart_reuse`）。
- 跨实例不共享：`StepUpService.tickets` 是进程内 `Map`（`step-up.service.ts:58`）；未引入 Redis，任何多实例/滚动发布都会使未消费 Ticket 失效（fail-closed，可用性影响）。
- 竞态/重复消费：`consume()` 先读 `usedAt` 再写 `usedAt`（`:146-185`），非原子 CAS；本轮串行探针确认第二次返回 `MFA_STEP_UP_REPLAY`，**未做并发竞态压测**（标 NOT_RUN，不宣称并发安全）。
- 会话撤销：`invalidateSession()`（`:189-199`）在会话吊销/替换时清理同 sessionKey 的 Ticket；本轮未做 HTTP 吊销后复用探针（NOT_RUN）。

## 6. 证据清单（终版目录 `evidence/http_ticket/`）

| 文件 | 内容 |
| --- | --- |
| `run_20261217T234016Z.log` | **终版**完整 stdout（HEAD/命令/时间/PASS/FAIL/BLOCKED/SKIP） |
| `run_20261217T231852Z.log` … `run_20261217T233717Z.log` | 6 次历史运行（含失败与修正过程），保留不删 |
| `api_server.log` / `api_server2.log` | 两个 API 实例真实启动/请求日志（PID/端口/时间） |
| `api_build.log` | `pnpm build` exit 0 |
| `<scenario>.body` / `.headers` / `.status` / `.curlerr` | 每个真实 curl 的原始响应与状态码 |
| `audit_probe.log` | `auth_security_event` / `ops_audit_entry` 真实 DB 查询输出 |
| `platform_bootstrap.log` / `platform_fixture.log` | bootstrap SASL 报错原文与隔离测试夹具结果 |

## 6.1 REMEDIATION-002 决策状态补记（历史快照：文档收口时点，DEC-04/05 仍 OPEN）

> 边界：不把 Mock/Sandbox/InMemory 写成真实能力，不把 BLOCKED/NOT_RUN 计为 PASS；以下 4 项架构性缺口在文档收口时点**仍 OPEN**，需 ChatGPT/owner 决策后另轮实施。证据对应本报告 §4 F1–F5 与 §5。
> **重要更新**：本节是 `REMEDIATION-002` 文档收口时点的历史快照。随后同一任务中的 P0-3.1 源码执行体已修复 body 绑定、审计 sink 与并发原子消费；最新状态见 **§6.2**。多实例持久化仍 OPEN。

| 决策项 | OPEN 缺口 | 当前证据（仍是缺口，未修） | 状态 |
|---|---|---|---|
| DEC-04 | **body 关键参数绑定**：`consume()` 仅比对 operation/user/role/scope/tenant/sessionKey（`step-up.service.ts:165-172`），不绑定 body；改 `reason`/`orderNo`/`confirmPassword` 后 Ticket 仍被消费（§3 场景 11 OBSERVE） | 终版日志 `set_11_mutated_payload` / `rev_11_mutated_payload` | **OPEN** |
| DEC-05 | **审计 sink**：challenge/consume 不写 `auth_security_event`；`mfa-enforcement.interceptor.ts:163-215 onAuditEvent` 生产未接 sink（§4 F4） | `audit_probe.log`（仅见 MFA_VERIFY_SUCCESS/FAILED） | **OPEN** |
| DEC-05 | **单次消费并发原子性**：`consume()` 先读 `usedAt` 再写（`:146-185`），非原子 CAS；并发竞态压测 **NOT_RUN**，串行 replay 通过不等于并发安全（§5） | 本报告 §5，标 NOT_RUN | **OPEN** |
| DEC-05 | **多实例持久化**：`tickets` 为进程内 `Map`（`:58`），重启失效、跨实例不共享，实测 `MFA_STEP_UP_INVALID`（§5） | `map_restart_reuse.body` / `api_server2.log` | **OPEN** |

- 注：08 号交接文件 §1 所列"两处 Step-up 缺陷修复"指 provider 端点权限声明（SETTINGS_MANAGE）与 `GCOS_STEP_UP_TTL_MS` env 生效，**不等同于** DEC-04/05 的架构性缺口；两者不矛盾，DEC-04/05 保持 OPEN。
- `merchant_review_decision` 操作元数据现状（已存在，如实记录）：`apps/api/src/auth/high-risk-operation.registry.ts:278`（`operation:'merchant_review_decision'`、`scope:'PLATFORM'`、`requiredPermission:'platform:merchant:suspend'`）、`apps/api/src/auth/mfa-policy.ts:40`（HIGH_RISK_OPERATIONS 成员）、`apps/api/src/platform/platform-operations.controller.ts:105`（`@RequireHighRiskStepUp('merchant_review_decision')`）。**专项测试状态（如实）**：本报告 §3 表该操作列 12 场景中 PASS 7（场景 1/2/3/5/7/9/10）、PASS(gate) 1（场景 4，业务 500 如实记录）、PASS(early-guard) 1（场景 6）、PASS(部分) 1（场景 12，审计未落库）、OBSERVE 1（场景 11）、BLOCKED 1（场景 8 过期 Ticket）——即门控行为在 HTTP 层有证据，但**非全 PASS**；前端 `apps/web/src/__tests__/phaseJ-admin-completion.test.ts:42` 断言 operation 字面量，`apps/api/src/identity/platform-review.test.ts:102` 覆盖平台审核 step-up 前置校验。**"操作元数据 + 独立专项测试套件"尚未完整闭合**，08 交接文件 §3/05 §3 所列"operation 元数据与专项测试需补齐"仍部分 OPEN，不写成已完全修复。

## 6.2 REMEDIATION-002 P0-3.1 源码修复后的最新状态（本节优先于 §6.1）

> 说明：§6.1 是文档收口时点快照；同一统一任务中的 P0-3.1 随后完成了源码级修复与聚焦测试。以下为**当前源码事实**，未声称重新执行完整 HTTP Ticket 22 项 runner，也未把 Mock 写成真实能力。

| 原 OPEN 项 | 修复后状态 | 证据 |
|---|---|---|
| body 关键参数绑定（原 F2 / DEC-04） | **已修复**：`canonicalStepUpBinding()` 生成稳定 body 指纹，Ticket 新增 `boundBodyHash`，`consume()` 校验实际 `req.body`；改参返回 `MFA_STEP_UP_BINDING_MISMATCH`。绑定为可选，省略 `requestBody` 时兼容旧 unbound 票。 | `apps/api/src/auth/step-up.service.ts`；`apps/api/src/auth/step-up-binding.test.ts`（10 测）；`account-security.controller.ts:48`；`platform-auth.controller.ts:26`；`mfa-enforcement.interceptor.ts:160` |
| 审计 sink（原 F4 / DEC-05） | **已修复**：`AccountSecurityService.auditStepUpEvent()` 写入真实 `auth_security_event`，覆盖签发/消费 SUCCESS 与 DENIED（含 reason / binding / operation 等 metadata）；append-only，非伪造 sink。 | `apps/api/src/auth/account-security.service.ts`；`account-security.service.test.ts` 新增 1 测；`step-up-binding.test.ts` 审计事件测试 |
| 单次消费并发原子性（原 §5 NOT_RUN / DEC-05） | **已修复**：以 `Map.delete()` 为唯一 CAS 点 + 独立 `consumed` ledger；25 并发测试恰好 1 成功。 | `step-up.service.ts` consume()；`step-up-binding.test.ts` 并发测试 |
| 多实例持久化（DEC-04/05） | **仍 OPEN**：进程内 Map 不跨实例共享，跨实例实测 `MFA_STEP_UP_INVALID`（fail-closed 可用性问题）；未擅自改 Redis/DB。 | `evidence/STEP_UP_002_MULTI_INSTANCE_DECISION_EVIDENCE.md`；`map_restart_reuse.body` |
| 服务不可用运行时 kill switch | **仍 OPEN**：`MFA_STEP_UP_UNAVAILABLE`（stepUp 未注入时 fail-closed）已存在，但无显式运行时开关。 | `mfa-enforcement.interceptor.ts` |
| `merchant_review_decision` 元数据一致性 | **已补齐专项测试**：registry / policy / controller 三处一致（platform:merchant:suspend），MFA shadow 不自动 enforce。 | `apps/api/src/platform/merchant-review-step-up.consistency.test.ts`（3 测） |

聚焦测试真实结果：`npx vitest run <5 个测试文件>` → **5 files passed / 36 tests passed，0 failed，0 skipped**；`npx tsc --noEmit -p tsconfig.json` → EXIT 0。完整 HTTP Ticket 22 项 runner 未在修复后重跑，历史日志保留，不虚报重跑结果。

## 7. 结论

- 三处高风险操作里，**settlement_request 与 merchant_review_decision 的 Step-up Ticket 门在真实 HTTP 上工作**：未登录/无 Ticket/错误操作/错误作用域/重放均按预期 fail-closed；合法 Ticket 均通过门并到达 Controller（业务结果如实记录，不冒充业务成功）。
- **provider_account_upsert 无法验证**（F1：上游 Guard 缺能力声明），**过期 Ticket 与 Ticket 服务不可用无法构造**（F3/无运行时开关），共 6 项 BLOCKED；未伪装 PASS。
- F2（Ticket 不绑定 body）与 F4（票据决策无 DB 审计）已由 P0-3.1 源码修复（见 §6.2）；F5（错误码映射）与多实例 Map 限制仍 OPEN，对应 **DEC-04/05 仍 OPEN**（见 §6.2），需 owner 后续处理。
- HTTP 22 项 runner 的结论对应历史源码区间；修复后的源码通过 36 项聚焦测试与 API 全量测试，但未重跑完整 HTTP runner，不把历史 PASS 冒充修复后重跑结果。
