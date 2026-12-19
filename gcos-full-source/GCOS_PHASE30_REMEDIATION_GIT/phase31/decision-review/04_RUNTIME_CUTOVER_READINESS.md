# 04 — memory → PostgreSQL 运行时 Cutover 就绪度（只读审查）

任务：`GCOS-PHASE31-PRESTART-FIVE-DECISIONS-READONLY-001`
边界：**严格只读**。未修改业务源码、Migration、配置；未执行 Migration；未切换任何运行模式（含 shadow）；未写数据库；未更新 `<BACKUP_ROOT>\CURRENT`；未 commit/push。

> **最终结论：`CUTOVER_READY = NO` / `BLOCKED`。**
> 当前不具备从 `memory` 切到 `postgres` 的条件。不得以本文件为依据执行切换、预切换或 shadow 试运行。
> 本地权威状态：`docs/internal-readiness/phase31/01_PHASE31_STATUS.md:24-25, 50` 明确新 Migration 0046+ 未创建/未执行，在线 cutover 与 0043/0044/0046 执行均**未授权**。

---

## 1. 开关清单（全量，按源码）

| # | 环境变量 | 默认 | 允许值 | 读取点 | 影响 |
|---|---|---|---|---|---|
| 1 | `OPS_PERSISTENCE_MODE` | `memory` | `memory/shadow/postgres` | `apps/api/src/ops/persistence/ops-persistence-mode.ts:14-22`；`ops-atomic.service.ts:39`；`ops.module.ts:77` | ops 写权威 + 只读读源；`shadow` 仅做回滚投影，**不提交** |
| 2 | `OPS_OUTBOX_MODE` | `memory` | `memory/shadow/postgres` | `apps/api/src/ops/outbox-mode.ts:5-20`；`ops.notification.ts:64-70` | outbox enqueue 路径；NOOP sink 全模式保留 |
| 3 | `ACCOUNT_LIFECYCLE_PERSISTENCE_MODE` | `memory` | `memory/postgres` | `apps/api/src/identity/lifecycle-persistence-mode.ts:3-21`；`account-lifecycle.facade.ts:22-27` | 账户生命周期/legal hold 权威；**无 shadow** |
| 4 | `FULFILLMENT_PERSISTENCE_MODE` | `memory` | `memory/postgres` | `fulfillment/fulfillment-persistence-mode.ts:11-21`；`fulfillment/fulfillment.module.ts:24-30` | 履约仓储权威 |
| 5 | `MERCHANT_ENTITY_BINDING_PERSISTENCE_MODE` | `memory` | `memory/postgres` | `identity/merchant-entity-binding-persistence-mode.ts:10-21`；`identity/identity.module.ts:66-72` | 商户实体绑定（依赖**未执行**的 0043） |
| 6 | `SUBSCRIPTION_PERSISTENCE_MODE` | `memory` | `memory/postgres` | `unified/unified-persistence-mode.ts:15-25`；`unified/unified.module.ts:43-70` | subscription / usage / incident 三个切片共用（依赖 0044） |
| 7 | `MFA_ENFORCEMENT_MODE` | prod/preprod=`enforce`，其余=`shadow`；显式值优先 | `off/shadow/enforce` | `auth/mfa-enforcement-mode.ts:20-31`；`mfa-enforcement.interceptor.ts:93` | 全局 MFA 门禁（与持久化切over 正交但同批） |
| 8 | `PROVIDER_ACCOUNT_PERSISTENCE_MODE` | `memory`（未按枚举校验，只有 `==='postgres'` 才切） | 任意字符串 | `providers/providers.module.ts:26-32` | provider binding 仓储 |
| 9 | `INTERNAL_OPS_MUTATIONS_ENABLED` | 未设即拒绝 | 字面量 `true` | `ops/ops.constants.ts:162-166`；`ops.admin.service.ts:47-60` | 平台用户/角色/配置写门禁 |
| 10 | `NODE_ENV` | `unknown` | development/production/preproduction/unknown | `common/deployment-environment.ts:24-37, 61-70` | Cookie Secure、Mock 支付、token 回显、MFA 默认模式 |

说明：
- 任务书中提及的 `OPS_OUTBOX_PERSISTENCE` 在源码中**不存在**；真实开关名是 `OPS_OUTBOX_MODE`（`ops/outbox-mode.ts:5`）。按真实源码记录，未虚构别名。
- 所有模式值非法时 `throw`，进程启动期 fail-closed（除 `PROVIDER_ACCOUNT_PERSISTENCE_MODE` 静默回退 memory，见风险 R1）。
- 各开关相互独立：`unified-persistence-mode.ts:8-10` 明确声明不联动 OPS / LIFECYCLE / FULFILLMENT 等；**不存在统一 cutover 编排器**。

---

## 2. Repository Factory / DI 绑定与两套实现

| 切片 | Port / Token | memory 实现 | postgres 实现 | 路由工厂 |
|---|---|---|---|---|
| Ops 业务 | 6 个 `*RepositoryPort`（`ops/ops.ports.ts`） | `InMemory*Repository`（`ops/adapters/in-memory-ops.repository.ts`） | `PostgresOpsStore`（`ops/persistence/postgres-ops-store.ts`） | **无统一 factory**：`ops.module.ts:63-70` 对 6 个 token **硬编码 useExisting 内存实现**，不随 `OPS_PERSISTENCE_MODE` 改变 |
| Ops 读模型 | `OPS_READ_STORE` | `InMemoryOpsReadStore` | `PostgresOpsReadStore` | `ops.module.ts:73-78` + `postgres-ops-read.store.ts:545-552`（仅 `postgres` 走 PG） |
| Ops outbox | `OPS_OUTBOX_REPOSITORY` | `InMemoryOutboxRepository` | `PostgresOutboxWriter`（只 INSERT） | `ops.notification.ts:64-70` 按 `OPS_OUTBOX_MODE` 自行 new writer；Port 绑定仍为内存 |
| Ops 审计 | `OPS_AUDIT_REPOSITORY` | `InMemoryOpsAuditRepository` | **无 PG 适配器** | `ops.module.ts:69` 恒为内存 |
| 平台 admin/users/settings | `OPS_ADMIN_REPOSITORY` | `InMemoryPlatformAdminRepository` | **无 PG 适配器** | `ops.module.ts:68` 恒为内存 |
| 账户生命周期 | `AccountLifecycleFacade` 双构造参数 | `AccountLifecycleService` | `PostgresAccountLifecycleStore` | `account-lifecycle.facade.ts:20-27` 按 mode 分支 |
| 履约 | `FULFILLMENT_REPOSITORY` | `InMemoryFulfillmentRepository` | `PostgresFulfillmentRepository` | `fulfillment.module.ts:24-30` |
| 实体绑定 | `MERCHANT_ENTITY_BINDING` | `InMemoryMerchantEntityBinding` | `PostgresMerchantEntityBinding` | `identity.module.ts:66-72` |
| Subscription | `SUBSCRIPTION_REPOSITORY` | `InMemorySubscriptionRepository` | `PostgresSubscriptionRepository` | `unified.module.ts:46-53` |
| Usage | `UsageStorePort` | `InMemoryUsageRepository` | `PostgresUsageRepository` | `unified.module.ts:56-59`（PG 模式每次 new 一个 InMemory 当非 PG 分支） |
| Incident | `INCIDENT_REPOSITORY` | `InMemoryIncidentRepository` | `PostgresIncidentRepository` | `unified.module.ts:61-70` |
| Provider binding | `PROVIDER_BINDING_STORE` | `InMemoryProviderBindingStore` | `PostgresProviderBindingStore` | `providers.module.ts:26-32` |

**首要结构性事实**：`OPS_PERSISTENCE_MODE=postgres` 只切换 `OpsAtomicService` 与 `OPS_READ_STORE`；平台 admin、审计、通知、ticket/dispute 的 Repository Port 仍是内存。切模式后 API 的写权威与读权威会出现**双源并存**。

---

## 3. Memory 与 PostgreSQL 业务语义一致性对比

| 切片 | memory 语义 | postgres 语义 | 一致性 |
|---|---|---|---|
| Ops ticket/dispute 创建 | `Map` 写入，无幂等 claimed、无审计/outbox 原子性 | `OpsAtomicService.createTicket/createDispute` 在单事务写业务 + 审计 + outbox + `ops_idempotency_request`（`postgres-ops-store.ts:113, 163-204, 218-263, 283-336`） | **PARTIAL**：PG 更强，但仅部分 handler 走 atomic（见 `platform-ops.controller.ts:168-204` 的 if/else 分支） |
| Ops 状态转换 | 同步改内存对象 | `transitionDispute/replyTicket/reopenTicket/markNotificationRead` 原子写（`ops-atomic.service.ts:119-156`） | **PARTIAL**：未走 atomic 的 handler（assign/start/resolve/close ticket、request-evidence/under-review）仍写内存 |
| Ops 读 | 内存 Map 过滤，`InMemoryOpsReadStore.listDisputes` 无 tenant/buyer filter 返回 `[]`（`postgres-ops-read.store.ts:344-347`） | PG DEFINER/RLS 读 | **FAIL**：过滤语义不同，切换后列表结果集可能变化；无回归测试 |
| 平台 admin/settings/审计 | 内存 seed + Map | **无 PG 实现** | **FAIL**：`postgres` 模式不覆盖这些 API，行为不变但仍不持久 |
| Outbox | `enqueue()` 内存 + NOOP 投递 | `postgres` 模式只 INSERT，投递交给 Worker；`shadow` 同时写 PG + 内存且不投递（`ops.notification.ts:104-122`） | **PARTIAL**：shadow 明确“不投递”，不是等价影子 |
| 账户生命周期 | `AccountLifecycleService` 内存对象 | `PostgresAccountLifecycleStore` 0032 表 | **PARTIAL**：无 shadow、无数据回灌；legal-hold 是法律敏感状态，切后内存中的 hold 不会迁移 |
| 履约 | `InMemoryFulfillmentRepository` | `0043 service_*` 表 | **FAIL**：0043 未在执行账本中确认（`01_PHASE31_STATUS.md:24`），无执行证据不可切 |
| 实体绑定 | 内存模拟 | 0043 `merchant_entity_binding` | **FAIL**：同上 |
| Subscription/Usage/Incident | 三个独立内存仓储 | 0044 `merchant_subscription(_event)`、`usage_event`、`ops_incident(_event)` | **PARTIAL**：PG 侧有 RLS（`0044:107-126`）与版本/幂等约束；无迁移脚本把内存数据带入 PG |
| MFA | `off/shadow/enforce`；非法值 fail-closed | 同 | **PASS（语义层）**：代码路径清晰；但生产 enforce 的运营授权未确认 |

---

## 4. 12 项 cutover 风险逐条评估

> 任务书原文 12 项清单未随本地文件提供；以下按切over 通用风险 reconstruct 为 12 项，覆盖 team-lead 指定的语义一致性/RLS/权限/回滚/多实例/幂等。若权威清单不同，请 team-lead 给出原文以便逐条重映射；状态结论不变。

| # | 风险项 | 状态 | 证据与判定 |
|---|---|---|---|
| R1 | 配置/环境变量校验与默认值 | **PARTIAL** | 8/10 开关非法值 fail-closed；`providers.module.ts:26-32` 只识别字面量 `postgres`，其余静默 memory（伪装成功）。`MFA_ENFORCEMENT_MODE` 在 `unknown` 环境回落到 `shadow`（`mfa-enforcement-mode.ts:30-31`）而非 fail-closed。 |
| R2 | DI/Factory 一致性 | **FAIL** | `ops.module.ts:63-70` 六个 Port 恒绑内存，不随 mode 变化；`OPS_PERSISTENCE_MODE=postgres` 后仍存在内存权威，双源。 |
| R3 | 目标表/Migration 就绪 | **BLOCKED** | `01_PHASE31_STATUS.md:24-25`：0043/0044/0046 未创建/未执行；`00_PHASE31_AUDIT_SYNTHESIS.md:34`：0023–0045 未登记账本。无隔离 PG16 执行证据。 |
| R4 | 数据模型/字段一致性 | **FAIL** | `SystemSetting` 无 version/scope/state（`ops.types.ts:188-193`）；`OpsAuditEntry` 无 PG 适配器；ticket/dispute 内存实体与 0032/0040 PG 列未做字段对账；无 schema diff 证据。 |
| R5 | 事务原子性 | **PARTIAL** | `withTenant` 单事务 SET LOCAL（`db/database.module.ts:56-85`）、PG atomic store 同事务写业务+审计+outbox（`postgres-ops-store.ts:218-263`）；但 `merchant-team.service.ts:134-175, 383-385, 643-664` 等业务与审计非同事务，且平台 admin 仍是内存无事务。 |
| R6 | 幂等与并发 | **FAIL** | PG 侧有 `ops_idempotency_request` 唯一键 + `ON CONFLICT`（`postgres-ops-store.ts:163-204`）；但多数写路径的 key 是客户端可控 `req.requestId`（`common/request-id.middleware.ts:18-19`；`platform-ops.controller.ts:181/229/336/426/500`），虚构幂等；内存侧无幂等；团队邀请先查后插存在 TOCTOU（`merchant-team.service.ts:354-366`）。 |
| R7 | RLS / 跨租户隔离 | **FAIL** | 0044 租户表 ENABLE+FORCE RLS（`0044_subscription_usage_and_incident.sql:107-126`）可复用；但 `ops_*` 表明确无 RLS（`0035_ops_idempotency.sql:33-34` 注释，`00_PHASE31_AUDIT_SYNTHESIS.md:32` 建议 0050 补 RLS 且需单独授权）；`merchant-team.service.ts:178-193` 已在内存模式存在裸 `pool.query` 跨租户读取。切 PG 不会自动修复。 |
| R8 | 权限/授权一致性 | **PARTIAL** | PlatformGuard 从 DB 解析权限（`platform.guard.ts:74-98`），MerchantRoleGuard 现场查 membership（`merchant-role.guard.ts:78-115`）；但平台 handler 未声明权限即放行（`platform.guard.ts:91-98`），website/onboarding/ops 六处无角色门（见 03 号文与 api 审计）；SRE 角色无 DB 权限位。 |
| R9 | 审计可追溯/append-only | **FAIL** | `OPS_AUDIT_REPOSITORY` 恒为内存（`ops.module.ts:69`；`in-memory-ops.repository.ts:278-290`）；`merchant-team.service.ts:656` 硬编码 `actor_role=OWNER`；`x-request-id` 客户端可控进入审计。即使切 PG 模式，平台设置审计仍不落库。 |
| R10 | 通知/outbox 与投递语义 | **PARTIAL** | NOOP sink 全模式保留（`outbox-mode.ts:1`）；`shadow` 写 PG+内存且不投递（`ops.notification.ts:104-122`）；Worker 生命周期由 0031 DEFINER 管理，本审查未获得 Worker 实证；平台通知收件人硬编码 `PLATFORM_SUPPORT`（`platform-ops.controller.ts:464/478/514`）。 |
| R11 | 重启 / 多实例 / 数据共享 | **FAIL** | `OpsMemoryStore` 为进程单例（`ops.module.ts:56`，`in-memory-ops.repository.ts:29-37`）；切 PG 后仍有 6 个内存 Port + 内存审计 + 内存 admin，多实例继续分裂。无数据回灌/双读校验方案。 |
| R12 | 健康检查、监控、回滚与独立授权 | **BLOCKED** | `health.service.ts:22-29` 的 readiness 把 database/redis 标为 `skipped`，不校验 mode 或 schema；无按 mode 的指标/告警；无回滚脚本；`01_PHASE31_STATUS.md:50` 明确在线 cutover 未授权。 |

汇总：**PASS 0 / PARTIAL 5 / FAIL 5 / BLOCKED 2 / NOT_TESTED 0（其中 R3、R12 同时含未测试事实）**。无任何一项达到可切换门槛。

---

## 5. 是否具备 cutover 条件

**不具备。** 判定：
- `CUTOVER_DECISION = BLOCKED`；
- 不得设置 `OPS_PERSISTENCE_MODE=postgres`、`shadow`，也不得设置其余 8 个开关为 `postgres/enforce`；
- 不得把 `PARTIAL` 记为 `PASS`，不得用“默认 memory 是内部模拟”替代真实交付；
- 本文件不授权、不执行任何切换（含 shadow 试运行）。

---

## 6. 最小修复范围（按依赖顺序）

1. **授权与账本先行**：取得在线 cutover 与 0043/0044/0046 执行授权；先解决 0023–0045 未登记，再登记新版本控制文件（`00_PHASE31_AUDIT_SYNTHESIS.md:34`）。
2. **消除双权威**：把 `ops.module.ts:63-70` 的 6 个 Port 改为按 mode 的 factory（新增 PG 适配器或明确限定只有 atomic 路径可用），并让 `OpsAuditService` 写入 0032 `ops_audit_entry`；`PlatformAdminService` 的 PG 化按 03 号文走 ADM-006 重设计，不在本次 cutover 内。
3. **统一幂等契约**：禁用 `req.requestId` 作为幂等键，改为 `Idempotency-Key` 头 + `ops_idempotency_request`（扩展 operation CHECK 或独立表）；修 `merchant-team.service.ts:354-366` 的 TOCTOU。
4. **RLS 加固**：`0050` 为 `ops_notification/ops_audit_entry/ops_ticket/ops_dispute` 补 RLS，先定义 buyer 行 `tenant_id IS NULL` 的 scope 分支；此步需单独授权。
5. **权限门**：website / merchant-ops / onboarding / account-lifecycle / kyb / identity 六处补 MerchantRoleGuard；`PlatformGuard` 未声明权限改 fail-closed。
6. **可观测性**：readiness 校验目标表存在与 mode 一致；暴露只读 mode/metrics 端点；无 PG 连接时启动失败。
7. **数据与回滚**：编写各切片 memory→PG 回灌脚本（仅授权后执行）、Down migration、配置回滚清单。

---

## 7. 必要测试（cutover 前门禁，全部需真实执行）

- **静态**：`@RequirePlatform` 缺失扫描；`this.pool.query` 直连业务表扫描；`idempotencyKey: req.requestId` 清零；`x-request-id` 不再进入幂等/审计。
- **隔离 PG16**：0043/0044 及新增 0050 的 Up/Down、RLS FORCE 断言、`gcos_app` 权限矩阵、跨租户 SELECT/UPDATE 必须 0 行。
- **语义对账**：同一组输入在 memory 与 postgres 模式下的响应 JSON 逐字段比对；不一致项清单必须为空（当前至少 Ops 读过滤不一致，R4）。
- **事务/并发**：并发同幂等键只产生一条业务行/审计/outbox；同版本冲突返回 409；PRE_COMMIT/POST_COMMIT 故障钩（`postgres-ops-store.ts:123-147`）验证回滚与重放。
- **重启/多实例**：两实例交替写入后重启，数据仍一致；step-up 票据为进程内存（`step-up.service.ts:52-58`），需明确单实例约束或改造为共享存储。
- **权限**：FINANCE/STAFF 越权矩阵 403；平台 VIEWER 写 403；SRE 角色存在性与权限位。
- **通知审计**：markRead 按 userId/principal 隔离；审计重启后仍可查且 append-only。
- **回滚演练**：postgres→memory 恢复后不产生重复 outbox/审计；以备份恢复验证 RPO/RTO。

---

## 8. 数据一致性要求

- 切换前对所有内存态数据做**只读盘点并确认无生产数据**：当前内存数据主要来自 seed（`in-memory-ops.repository.ts:43-80`）与运行中模拟写入；若存在真实业务写入，禁止丢弃式切换。
- 业务行、审计行、outbox 行、幂等声明必须在**同一事务**提交；任一失败全回滚。
- 租户行必须携带 `tenant_id` 且在 RLS GUC `app.tenant_id` 下读写；buyer 行 `tenant_id IS NULL` 需显式 scope 分支，不得靠“无 RLS”放行。
- 切换窗口内禁止双写；`shadow` 仅做回滚投影，不能作为数据迁移手段。
- 版本字段用于乐观锁；幂等键按 `(scope, principal_id, tenant_key, operation, key)` 唯一。

---

## 9. 回滚方案（仅设计，未执行）

| 触发条件 | 动作 |
|---|---|
| 启动期 mode 非法 / 目标表缺失 | 进程启动失败，不降级为 memory（当前多数读取器已是 fail-closed；`providers.module.ts:29` 例外需修） |
| 运行期错误率/PG 延迟超阈值 | 配置回退 `memory`，**但必须先冻结写入**并确认回退期间无双写；内存侧数据不回灌，避免污染权威 |
| 数据损坏 | 使用迁移前 PG 备份恢复；Down migration 仅在授权演练中执行 |
| 审计缺失 | 以 PG `ops_audit_entry` / `platform_audit_log` 为准，内存审计不作为证据 |

关键限制：**当前没有自动回滚脚本，也没有 mode 热切换能力**；所有切换需重启进程，因此回滚是“配置 + 重启 + 数据核对”的人工流程，必须演练后授权。

---

## 10. 监控方案（cutover 前必须补齐）

- Readiness：`GET /health/ready` 当前 database/redis 均 `skipped`（`health.service.ts:28`），需改为按 mode 校验目标表与连接；PG 模式下 DB 不可达应返回 not-ready。
- 指标：按 mode 暴露 `OpsAtomicService.getMetrics()`（`ops-atomic.service.ts:46-48`）、`NotificationCenterService.getOutboxMetrics()`（`ops.notification.ts:144-147`）、幂等重放率、审计写入失败数、跨租户拒绝数。
- 告警：幂等冲突突增、outbox DEAD_LETTER 增长、审计写入失败、读源与写源不一致、未知 mode 启动失败。
- 日志：所有拒绝写审计（含 DENIED），`request_id` 服务端生成；禁止把 token/密码写入 value/reason。

---

## 11. 是否需要独立授权

**需要。** 至少覆盖：
1. 在线 cutover（含 shadow）本身：`01_PHASE31_STATUS.md:50` 明确未授权；
2. 0043 / 0044 / 0046 及候选 0047–0050 Migration 的创建与隔离库执行；
3. `0050` ops 表 RLS 加固（高风险，需单独授权，见 `00_PHASE31_AUDIT_SYNTHESIS.md:32`）；
4. 生产 `MFA_ENFORCEMENT_MODE=enforce` 的运营授权（代码默认 prod/preprod 已是 enforce，但商业 enforce 未获授权）；
5. ADM-006 重设计与 SRE 新增权限位（见 03 号文）；
6. 备份恢复与 `<BACKUP_ROOT>\CURRENT` 更新——本任务明确不动。

---

## 12. 一句话结论

`OPS_PERSISTENCE_MODE` 等开关的 PG 路径在代码层**部分存在**，但 DI 双权威、审计/admin 无 PG 实现、幂等键失真、RLS 缺口、迁移未执行与无回滚/无监控共同构成阻断；**当前不具备 cutover 条件，所有相关项保持 BLOCKED，不执行任何模式切换。**

（本文件为只读审查产物，未做任何变更。）
