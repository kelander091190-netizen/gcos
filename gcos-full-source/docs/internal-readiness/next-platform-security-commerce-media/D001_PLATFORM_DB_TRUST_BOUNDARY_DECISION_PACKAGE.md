# D-001 平台数据库信任边界架构决策包（任务书 §2.2）

- 任务：GCOS-NEXT-PLATFORM-SECURITY-COMMERCE-AND-MEDIA-CLOSURE-001
- 作者：security-lead（Security & Reliability Architect）
- 状态：**决策草案（DECISION REQUIRED）** — 本文件不修改任何源码/Migration/配置；所有 SQL 均为待批准的设计草案。
- 输入证据：本文件 §1（本轮源码/SQL 实读）；**db-lead 实测证据已到达并已并入**：`PLATFORM_DB_TRUST_BOUNDARY_EVIDENCE.md`（25830 B，隔离 PG16 实测，原始日志 `evidence/db/PLATFORM_TRUST_BOUNDARY_RAW.log`，探针全部以 `gcos_app` 角色执行，0001–0065 全部应用）→ 并入内容见 **§1.0** 与 **§11**。文中原标 **[待 db-lead 证据]** 的实测项（角色/继承、gcos_app ACL、SECURITY DEFINER 清单、RLS/FORCE 清单、set_config 全集、连接池、四 Worker 路径）已由 §1.0 给出实测值；未给出实测值的细节仍以 db-lead 原文为准，不在此编造。

---

## 0. 结论摘要（先读这一页）

1. **P0 根因（已由源码与 SQL 确认，非推断）**：平台身份 = 事务本地双 GUC `app.platform_ops_scope='1'` + `app.platform_actor_id` 非空（`set_config(..., true)`）。它只是**会话变量**，任何持有 `gcos_app` 凭据的主体（泄露的连接串、SQL 注入、任意 SQL 执行、误配的只读分析账号）都能在自己的事务里自行 `set_config` 伪造平台身份，从而命中所有以双 GUC 为条件的 RLS 平台分支。`gcos_app` 为 `NOSUPERUSER NOBYPASSRLS`（`infrastructure/db/0015_security_definer_owner_hardening.sql:17,49` 说明唯一 BYPASSRLS 角色是 NOLOGIN 的 `gcos_platform_definer_rls`）——**降权本身没有错，错在把「授权」放在了可被调用方改写的 GUC 上**。
2. **同一根因的第二面**：`app.tenant_id` / `app.user_id` 同样是 GUC（`apps/api/src/db/database.module.ts:71,74`）。所以「租户分支」在 DB 侧同样不可伪造防御，只是平台分支跨全租户且含运维写面（Outbox/SLA/Media/Distribution），危害等级更高。本决策包同时说明如何为租户上下文留出第二阶段。
3. **推荐**：以 **方案 A（独立平台 DB 角色 + 独立连接池）为骨架**，并把 RLS 平台分支的判据从「GUC」换成「数据库当前角色是否平台角色」；对**已经存在的 SECURITY DEFINER 入口**（Outbox v3 系列、文件扫描 claim 等）叠加 **DB 侧 actor 校验**（方案 C 的最小集），不再以 GUC 作为授权条件。即：**推荐 A 为主 + C 的最小集，B 仅作为长期纵深防御不全面铺开**。
4. **硬约束遵守**：不把 `gcos_app` 升权为 superuser/BYPASSRLS；新平台角色同样 `NOSUPERUSER NOBYPASSRLS`，RLS 仍然逐行生效。
5. **本轮不实施**：任何新角色/新连接池/RLS 改写都需要批准的新 Migration（建议编号 **0066**）与新运维凭据 `PLATFORM_DATABASE_URL`，属 **DECISION REQUIRED**。本轮已做的只是模块化准备（`PLATFORM_DATABASE_POOL` token 准备由 backend-lead/本阶段 §5 负责，非本文件）。

---

## 1. 证据：现状逐项（文件:行号）

### 1.1 平台身份与 RLS 平台分支

| 证据 | 位置 | 说明 |
| --- | --- | --- |
| 双 GUC 设置（任务中心） | `apps/api/src/ops/ops-task.service.ts:123-124` | `set_config('app.platform_ops_scope','1',true)` + `set_config('app.platform_actor_id',$1,true)` |
| 双 GUC 设置（Ops 上下文） | `apps/api/src/ops/persistence/ops-context.ts:25-26`（PLATFORM actor）、`:46-47`（platform read 固定 `system:ops-platform-read`）、`:31`（`app.user_id`）、`:37-38`（`app.tenant_id` + `app.user_id`） | 同一文件覆盖三种上下文；全部 `is_local=true` |
| 双 GUC 设置（Feature Flag） | `apps/api/src/ops/feature-flag/postgres-feature-flag.repository.ts:104,186-187` | 读/写各自 `BEGIN` 事务内 |
| 双 GUC 设置（Webhook 审计） | `apps/api/src/providers/adapters/postgres-webhook-audit.store.ts:60-61` | 事务本地 |
| 双 GUC 设置（SLA 服务） | `apps/api/src/ops/sla.service.ts:95-96` | 参数化 `$1` 但取常量 |
| 双 GUC 设置（SLA Worker） | `apps/api/src/ops/sla-worker.service.ts:68-69` | `system:sla-worker`，事务本地，`:32` COMMIT / `:41` ROLLBACK / `:46` `client.release()` |
| 双 GUC 设置（Media 平台上下文） | `apps/api/src/media/media.repository.ts:73-99` | `withPlatformContext(pool, actorId, fn)`：`:83` BEGIN → `:84-85` 双 set_config → `:87` COMMIT → `:91` ROLLBACK → `:97` release |
| 双 GUC 设置（Identity 平台复核） | `apps/api/src/identity/postgres-identity.repository.ts:37`（`IDENTITY_PLATFORM_ACTOR_GUC='app.platform_actor_id'`）、`:281-282` | 另有 `IDENTITY_PLATFORM_REVIEW_GUC` 写 `'1'` |
| 双 GUC 设置（Outbox replay） | `apps/api/src/ops/outbox-worker.service.ts:452-470` | replay 内 `BEGIN` + 双 GUC + 调 `gcos_ops_outbox_replay_v3`；函数内部再次读双 GUC（0061:406-410）——**这是「同源不可伪造」的循环论证，见 §1.5** |
| 遗留 `app.platform_context` | `apps/api/src/auth/account-security.service.ts:600` | 历史路径（session 级 `is_local=true`），不在 0056/0057 信任模型内 |
| 平台分支判定 SQL（Outbox replay） | `infrastructure/db/0061_phase_outbox_fencing_v3.sql:406-412` | `current_setting('app.platform_ops_scope', true)`、`NULLIF(current_setting('app.platform_actor_id', true), '')`、`app.platform_actor_role`、`app.request_id`；`:408-410` `IF v_scope IS DISTINCT FROM '1' OR v_actor IS NULL THEN RAISE ... 42501` |

**GUC 写点全集（源码级，`grep -n "set_config\|platform_ops_scope\|platform_actor_id"`）**：均为 `is_local=true`（第三参 `true`）。**未发现会话级 `is_local=false` 的平台 GUC 路径**。审计旁注：`app.platform_actor_role`、`app.request_id` 两个 GUC 被 0061 replay 读取用于审计（`:407-408`），但 `apps/api/src` 中**没有任何 set_config 写入这两者**（grep 零命中）→ replay 审计行的 `actor_role`/`request_id` 将恒为 NULL。属审计完整性缺陷，应随 0066 或独立补丁修正（归 db-lead/backend-lead）。

### 1.2 连接池

| 证据 | 位置 | 说明 |
| --- | --- | --- |
| 单一共享池 `DATABASE_POOL` | `apps/api/src/db/database.module.ts:6`（token）、`:24-38`（`@Global()` 模块，`:28-34` `new Pool({connectionString: buildConnectionString(), max: 10, idleTimeoutMillis: 30_000})`，`:37` exports） | 全进程唯一池，max=10；**无 `PLATFORM_DATABASE_POOL` 现有定义**（本阶段 §5 规划中） |
| 连接串唯一入口 | `apps/api/src/db/database.module.ts:16-18` → `loadRuntimeDatabaseConfig(env).connectionString`（`apps/api/src/db/database.config.ts`，fail-closed，无默认口令） | 新平台池应复用同一入口模式 |
| 事务封装（租户） | `apps/api/src/db/database.module.ts:56-85` `withTenant`：`:69` BEGIN → `:71,74` set_config…true → `:77` COMMIT / `:80` ROLLBACK / `:83` `client.release()` | 事务本地，异常路径 release 在 `finally` |
| 认证租户封装 | `:93-105` `withAuthenticatedTenant`（`:98-100` 无主体 fail-closed） | 拒绝空 tenantId |

**被共享池注入的模块（源码级）**：`database.module.ts` 标注 `@Global()` 并以 `DATABASE_POOL` 导出，因此**所有**未显式换 token 的注入方都拿到同一池。本轮实读的注入点：

- `ops/sla-worker.service.ts:41`（`@Inject(DATABASE_POOL) private readonly pool?: Pool`）
- `ops/outbox-worker.service.ts:118`（同上，`@Optional()`）
- `files/file-scan.worker.ts:47`（同上）
- `media/media.repository.ts:134`（`constructor(@Inject(DATABASE_POOL) private readonly pool: Pool)`；`:137-139` `get db()` 直接暴露给 worker 的 claim 查询）
- `ops/outbox-worker.service.ts:452-470`（直接用 `this.pool.connect()` 设双 GUC）
- 其余 auth/buyer/cart/order/ops/identity 等业务注入点由 `DATABASE_POOL` 的 `@Global()` 隐式覆盖（本轮 grep 见 `database.module.ts:24-38`；逐文件清单 **[待 db-lead 证据]**）

**结论**：平台上下文与商户/买家上下文共用同一 `pg.Pool`、同一数据库角色 `gcos_app`。这决定了：只要代码里存在任意一处把双 GUC 写进事务，数据库无法区分这是「平台代码写的」还是「攻破 gcos_app 的攻击者写的」。

### 1.3 四个 Worker 的 DB 访问路径

| Worker | 入口/循环 | DB 访问路径 | 上下文来源 | 证据 |
| --- | --- | --- | --- | --- |
| SLA Worker | `onModuleInit` 定时 → `runOnce()` | 共享 `this.pool.connect()` → `BEGIN` → 双 GUC → 3 条 guarded `UPDATE ... FOR UPDATE SKIP LOCKED` + `INSERT ops_sla_event` → `COMMIT` | 共享池 + 双 GUC（`system:sla-worker`） | `apps/api/src/ops/sla-worker.service.ts:43-50,61-95,120-160`（具体：`:65` connect、`:67` BEGIN、`:68-69` GUC、`:72-94` breach、`:98-119` escalate、`:124-148` warn、`:151` COMMIT、`:160-161` ROLLBACK、`:167` release） |
| Outbox Worker | 定时/`POST /platform/ops/outbox/worker/run-once` → `runOnce()` | 共享池 → SECURITY DEFINER v3 函数（claim/renew/complete/fail/dead_letter）+ 投递尝试表；**claim 等不依赖双 GUC**（函数以 owner 执行）；replay 走 `BEGIN`+双 GUC+`gcos_ops_outbox_replay_v3` | 共享池 + 双 GUC（仅 replay）；其余靠定义者函数 | `apps/api/src/ops/outbox-worker.service.ts:117-120`（注入）、`:98-105`（注释：tenant context none）、`:452-470`（replay）；`apps/api/src/ops/outbox/outbox-v3.ts:20-27`（函数名） |
| 文件扫描 Worker | 定时 `runOnce()` | 共享池 → `SELECT * FROM public.gcos_file_scan_claim($1,$2)`（定义者函数）→ 每行 `withTenant(pool,{tenantId})` 回写 `file_object` + `INSERT file_security_event` | 共享池；claim 用定义者函数，回写用**租户 GUC**（tenantId 来自 claim 行） | `apps/api/src/files/file-scan.worker.ts:38-58`（定时）、`:94`（claim）、`:134`（withTenant）、`:138-181`（UPDATE file_object + INSERT file_security_event） |
| Media Distribution Worker | `POST /media/distributions/dispatch`（商户路由）或内部触达 → `runOnce()` | 共享池 → `withPlatformContext(pool, actorId, ...)`（跨租户 claim + 发布 + CAS）；后台 claim 语句见 `media.repository.ts` 的 `get db()` | 共享池 + 双 GUC（`media.repository.ts:84-85`，actor 见 `media.constants.ts` `WORKER_ACTOR_ID`） | `apps/api/src/media/distribution.worker.ts:28-40`（并发与 RLS 注释）；`media.repository.ts:73-99,134-139`；触发路由 `media.controller.ts:284-306` |
| （附）Outbox Worker 在 `apps/worker` 的旁路 | `apps/worker/src/*` | `postgres-outbox-source.ts`（仅 worker 应用） | 不在本次 P0 论证内，本轮未改 | `apps/worker/src/postgres-outbox-source.ts` |

关键事实：**SLA Worker 与 Media Worker 明确以「共享池 + 平台双 GUC」访问跨租户数据**（`sla-worker.service.ts:68-69`；`media.repository.ts:84-85`）；文件扫描 Worker 的 claim 走定义者函数、回写走租户 GUC；Outbox Worker 主体走定义者函数、replay 走双 GUC。

### 1.4 SQL 侧规模（静态统计，`infrastructure/db/0*.sql`）

| 指标 | 值 | 命令 |
| --- | --- | --- |
| 出现 `ENABLE ROW LEVEL SECURITY` 的不同表 | **86** | `grep -hoiE 'ALTER TABLE [a-z_.]+ ENABLE ROW LEVEL SECURITY' 0*.sql \| awk '{print $3}' \| sort -u \| wc -l` |
| 出现 `FORCE ROW LEVEL SECURITY` 的不同表 | **29** | 同上（FORCE） |
| `SECURITY DEFINER` 出现次数（全 Migration 合计） | **176** | `grep -ci "SECURITY DEFINER" 0*.sql \| awk -F: '{s+=$2} END{print s}'` |
| 含 `platform_ops_scope` 的 Migration | 0048、0050、0052、0054、0055、0056、0058、0059、0060、0061、0063 | `grep -lci platform_ops_scope 0*.sql` |

> 含义：86 张表启用 RLS，但只有 29 张 FORCE RLS；平台分支被写进 11 个 Migration。逐表「是否 FORCE / 是否有平台分支 / 策略表达式」的精确矩阵 **[待 db-lead 证据]**（`relrowsecurity`/`relforcerowsecurity` 实测与 `pg_policies` 导出）。本文件不虚构逐表数据。

### 1.5 为什么「定义者函数里再读双 GUC」不构成第二道授权

`0061` 的 `gcos_ops_outbox_replay_v3` 注释称「Both platform GUCs are required INSIDE the function; a tenant-scoped caller cannot resurrect a DEAD_LETTER entry」（`0061:390-393`），实现读取 `app.platform_ops_scope`/`app.platform_actor_id`（`:406-412`）。但：**GUC 由调用方所在事务自行设置**（`outbox-worker.service.ts:456-457`），且 `gcos_app` 有权 `EXECUTE`（`0061:448`）并能自行 `set_config`。因此该「第二道授权」对 `gcos_app` 凭据泄露/注入场景**不成立**——它与 API 层走的是同一个可伪造凭据。这正是 P0 在 SQL 侧的体现。

---

## 2. 威胁模型（D-001 范围）

### 2.1 资产

- 全租户业务行：`tenant/store/product/order…`、`ops_task`、`ops_audit_entry`、`ops_outbox_entry`、`ops_sla_*`、`fee_snapshot`、`account_lifecycle`、`order_access`、`ops_dispute*`、`media_*`（14 张租户表）、`file_object`/`file_security_event`、`feature_flag`、`webhook_audit`。
- 平台控制面：`platform_session`、`platform_role`、`platform_role_permission`、`platform_audit_log`。
- 运维副作用：Outbox replay（复活死信）、SLA 状态迁移、Media 跨租户发布、文件 `scan_status='clean'` 写入。

### 2.2 信任边界（现状）

```
[浏览器] --cookie--> [API 进程 (PlatformGuard/SessionGuard)] --gcos_app 连接(共享池)--> [PostgreSQL]
                              ▲ 信任锚点在这里（应用层）                 ▲ DB 侧唯一判据：GUC（可被 gcos_app 改写）
```

- 应用层是真边界：`PlatformGuard`（冻结，未改）每次读 `gcos_platform_resolve_session` 得 `permissions`，按 `@RequirePlatform` 比较（db-lead `RBAC_PERMISSION_MATRIX_REPORT.md` §2）。
- DB 侧现状**不是**边界：双 GUC 可伪造；租户 GUC 同理。

### 2.3 威胁主体与攻击路径（按可行性排序）

| ID | 主体 | 前提 | 攻击路径 | 可达资产 | 现状 |
| --- | --- | --- | --- | --- | --- |
| T1 | 外部攻击者 | 通过 SQL 注入/SSRF/依赖漏洞/配置泄露拿到 `gcos_app` 连接串（或能在 API 进程执行任意 SQL） | 连库 → `BEGIN; SELECT set_config('app.platform_ops_scope','1',true); SELECT set_config('app.platform_actor_id','x',true);` → 查询/改写任何带平台分支的表（含 `ops_audit_entry`、`ops_outbox_entry`、`media_*`） | 全租户数据 + 运维写面 | **OPEN（P0）** |
| T2 | 内部越权（低权限员工/只读分析账号） | 同 T1 凭据 | 同 T1（无需平台会话/权限位，绕过 `PlatformGuard`） | 同上 | **OPEN（P0）** |
| T3 | 被攻破的商户/买家会话 | 无 DB 凭据，仅 HTTP | 走 `POST /media/distributions/dispatch`（商户 owner 路由）触发跨租户平台上下文 Worker → 驱动他租户作业（响应仅聚合计数） | 他租户 Media 分发副作用/资源消耗 | **部分可达（见 RBAC 矩阵 R-4）** |
| T4 | 只读副本/备份泄露 | 拿到 `gcos_app` | 同 T1 | 同上 | 由 T1 修复一并覆盖 |
| T5 | 连接池污染 | 应用缺陷：某请求在事务外/会话级设置 GUC 后归还连接 | 后续借到该连接的请求继承平台上下文 | 平台数据 | 本轮全量检索**未发现** `is_local=false` 的平台 GUC；`withTenant/withPlatformContext` 均事务本地且 `finally release`。但**无运行时断言**（属测试缺口） |
| T6 | 审计缺失掩盖 | 平台操作后审计行 `actor_role/request_id` 为 NULL（§1.1 旁注） | 事后追溯不完整 | 审计完整性 | **OPEN（低-中）** |

### 2.4 非目标 / 假设

- 假设 API 进程与 `gcos_app` 凭据**未被攻破**时，现有 GUC 方案「应用层正确性」成立（这是它今天的全部保证）。
- 假设 PostgreSQL 未开放公网；`pg_hba.conf` 认证方式、TLS、口令轮换不在本包范围（属部署运维）。
- 假设 `platform_session` / `platform_role_permission` 等控制面表不允许 `gcos_app` 直接写（**[待 db-lead 证据]** ACL 明细确认）。

---

## 3. 方案 A — 独立平台 DB 角色 + 独立连接池（推荐骨架）

### 3.1 核心机制

- 新增登录角色 `gcos_platform_app`：`NOLOGIN?` 否——需 `LOGIN`，`NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS`，专用口令（运维密钥，不入库不入仓）。
- 新增第二个 `pg.Pool`（`PLATFORM_DATABASE_POOL`），连接串来自 `PLATFORM_DATABASE_URL`，与 `DATABASE_URL` 分离。
- 把所有 RLS 策略的平台分支从「GUC」改为「**当前数据库角色是否平台角色**」：定义 `public.gcos_is_platform_db_role() RETURNS boolean LANGUAGE sql STABLE`，实现 `SELECT current_user = 'gcos_platform_app'`（或 `pg_has_role(current_user,'gcos_platform_app','MEMBER')`）。
- `gcos_app` 未被授予 `gcos_platform_app` 成员关系 → `SET ROLE gcos_platform_app` 失败（`permission denied to set role`）→ **伪造 GUC 不再命中平台分支**。
- 平台请求（平台 API + 4 个 Worker + 定义者入口）一律从 `PLATFORM_DATABASE_POOL` 取连接；商户/买家/公开读一律走原 `DATABASE_POOL`（`gcos_app`），其策略只保留租户/买家分支。
- `app.platform_actor_id` 保留，但**仅作审计归因**，不再作授权判据；`app.platform_ops_scope` 在授权上**退役**（策略不再引用；如需兼容可保留写入但无判据作用）。

### 3.2 威胁模型与攻击路径闭合

| 威胁 | 闭合情况 |
| --- | --- |
| T1/T2/T4（`gcos_app` 伪造） | **闭合**：`gcos_app` 写任何 GUC 都不满足 `current_user='gcos_platform_app'`；且不能 `SET ROLE`。剩余风险转为「`gcos_platform_app` 凭据泄露」——其口令可独立轮换、可独立限制来源地址（`pg_hba` 仅 API 宿主机），影响面与 `gcos_app` 隔离，不再是「任何业务连接都能升格」。 |
| T3（商户触发跨租户 Worker） | 需另行把 `POST /media/distributions/dispatch` 从商户路由改为平台位路由（见 RBAC 矩阵 R-4）；与本方案正交。 |
| T5（池污染） | 双池物理隔离，平台上下文不再可能污染业务连接；仍建议保留事务本地 GUC 作为纵深防御。 |
| T6（审计缺字段） | 随 0066 一并补 `app.platform_actor_role`/`app.request_id` 写入（API 侧，backend-lead）。 |

### 3.3 最小权限设计（新角色）

原则：`gcos_platform_app` 只拿「平台 API + 4 个 Worker」真实需要的表/函数，且 `NOBYPASSRLS`（仍受 RLS 约束，只是策略平台分支对它为真）。[待 db-lead 证据] 的 ACL 明细出来后，用 `aclexplode` 对账逐表收敛。

**需要平台读/写面的表（按源码调用面推导，非穷举）**：

- 平台运维：`ops_task`（ops-task.service）、`ops_audit_entry`（ops-task.service / 0061 replay 写审计）、`ops_outbox_entry`、`ops_outbox_delivery_attempt`（0061）、`ops_sla_rule` / `ops_sla_instance` / `ops_sla_event`（0058）、`ops_idempotency`（0035）、`ops_legal_hold` 等（以 db-lead ACL 快照为准）。
- 平台读：`fee_snapshot`（0052）、`account_lifecycle`（0055）、`order_access`/`ops_dispute`/`ops_dispute_evidence`（0056）、`feature_flag`（0050）、`webhook_audit`（0054）、`platform_session`/`platform_role`/`platform_audit_log`（0007/0015）。
- Media 跨租户：0060 的 14 张租户表 + `media_channel_provider`（平台表）+ 0063 新增列/`media_lead_retention_policy` 等。
- 文件扫描：`file_object`（UPDATE 扫描结果列）、`file_security_event`（INSERT）、`gcos_file_scan_claim`（EXECUTE）。
- `USAGE ON SCHEMA public`；对 `gcos_ops_outbox_*_v3`、`gcos_file_scan_claim` 的 `EXECUTE`。

### 3.4 GRANT / REVOKE 清单（草案，待 0066）

```sql
-- 0) 角色（口令由运维注入，SQL 中不出现明文；此处仅占位）
CREATE ROLE gcos_platform_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
  NOINHERIT NOREPLICATION NOBYPASSRLS;
-- 明确：不给 SUPERUSER，不给 BYPASSRLS，不把 gcos_app 加入该角色
-- （DO NOT: GRANT gcos_platform_app TO gcos_app;）
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM gcos_platform_app;      -- 起点清零
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM gcos_platform_app;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM gcos_platform_app;

GRANT USAGE ON SCHEMA public TO gcos_platform_app;

-- 1) 平台判定函数（STABLE，不读 GUC；SECURITY INVOKER 即可）
CREATE OR REPLACE FUNCTION public.gcos_is_platform_db_role() RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT current_user = 'gcos_platform_app' $$;
REVOKE ALL ON FUNCTION public.gcos_is_platform_db_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_is_platform_db_role() TO gcos_app, gcos_platform_app;

-- 2) 平台面表的必要 DML（示例；逐表以 ACL 快照对账后定稿）
GRANT SELECT, INSERT, UPDATE ON public.ops_task, public.ops_sla_rule, public.ops_sla_instance,
  public.ops_sla_event, public.ops_outbox_entry, public.ops_outbox_delivery_attempt TO gcos_platform_app;
GRANT SELECT ON public.ops_audit_entry, public.fee_snapshot, public.account_lifecycle,
  public.order_access, public.ops_dispute, public.ops_dispute_evidence, public.feature_flag,
  public.webhook_audit, public.platform_session, public.platform_role, public.platform_audit_log TO gcos_platform_app;
GRANT SELECT, INSERT ON public.ops_audit_entry TO gcos_platform_app;        -- replay 审计 INSERT（0061:430-433）
GRANT SELECT, INSERT, UPDATE, DELETE ON public.media_lead_retention_policy TO gcos_platform_app; -- 若存在
-- Media 14 张租户表：平台只读监控 + Worker 读写（按 media.repository.ts / distribution.worker.ts 实际语句收敛）
-- file 扫描：
GRANT SELECT, UPDATE (status, scan_status, final_object_key, final_version_id, final_sha256,
  final_size_bytes, scan_engine_version, scan_result_detail, scanned_at, scan_job_id,
  quarantine_reason, updated_at) ON public.file_object TO gcos_platform_app;
GRANT SELECT, INSERT ON public.file_security_event TO gcos_platform_app;

-- 3) 定义者函数执行权：平台池所需
GRANT EXECUTE ON FUNCTION public.gcos_ops_outbox_claim_v3(TEXT, INTEGER, BIGINT, BIGINT) TO gcos_platform_app;
-- renew/complete/fail/dead_letter/replay_v3 同理（签名见 0061:198,239,286,338,385,447）
GRANT EXECUTE ON FUNCTION public.gcos_file_scan_claim(TEXT, INTEGER) TO gcos_platform_app;

-- 4) gcos_app 侧：平台分支退役后不再需要平台专属表的写权（由 ACL 对账收敛）
REVOKE INSERT, UPDATE, DELETE ON public.ops_outbox_entry, public.ops_outbox_delivery_attempt,
  public.ops_sla_rule, public.ops_sla_instance, public.ops_sla_event FROM gcos_app;  -- 若 gcos_app 现状持有
-- 保留 gcos_app 对租户面表的租户分支读写（不动）
```

> 注意：§3.4 中「gcos_app 现状到底持有哪些表权」是 **[待 db-lead 证据]**；REVOKE 必须在 ACL 快照 diff=0/预期差 之后定稿，不得凭猜撤权导致商户接口 500。

### 3.5 RLS 策略改写（草案，待 0066）

统一改写所有引用 `app.platform_ops_scope` 的平台分支。模式对照：

```sql
-- before（现状，例：0058 ops_sla_instance）
USING (tenant_id = public.gcos_tenant_id()
       OR (current_setting('app.platform_ops_scope', true) = '1'
           AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL))
-- after
USING (tenant_id = public.gcos_tenant_id()
       OR public.gcos_is_platform_db_role())
```

需逐条改写的策略（依据 §1.4 grep 命中的 11 个 Migration）：0048 `ops_task`；0050 `feature_flag`；0052 `fee_snapshot`；0054 `webhook_audit`；0055 `account_lifecycle`；0056 `order_access`/`ops_dispute`/`ops_dispute_evidence`；0058 `ops_sla_instance`/`ops_sla_event`/`ops_sla_rule`；0059 `file_security_event`（如有平台分支）；0060 Media 14 表；0061 `ops_outbox_delivery_attempt`（如有）；0063 新增策略。**精确策略名/表达式清单 [待 db-lead 证据：`pg_policies` 导出]**，本文件不编造策略名。

同时：`FORCE ROW LEVEL SECURITY` 应补齐到所有平台面表（当前 FORCE 仅 29/86），以防表 owner 意外绕过；`gcos_platform_definer_rls`（BYPASSRLS，NOLOGIN）仅作定义者函数 owner，保持不变。

### 3.6 连接池与事务管理

- `apps/api/src/db/database.module.ts` 新增 provider：

```ts
export const PLATFORM_DATABASE_POOL = 'PLATFORM_DATABASE_POOL';
// useFactory: () => new Pool({ connectionString: loadPlatformDatabaseConfig().connectionString,
//                               max: 4, idleTimeoutMillis: 30_000 })
```

  （max 建议 4：平台 API 低并发 + 4 个 Worker 各自 `inFlight` 互斥，单次 1 连接；数值待容量评估。）
- 新封装 `withPlatformDb<T>(pool, actorId, fn)`：`BEGIN` → `set_config('app.platform_actor_id',$1,true)`（仅审计；不再写 `platform_ops_scope` 作为授权）→ `fn` → `COMMIT`/`ROLLBACK`/`release`。
- 原有 `withTenant(pool=http, gcos_app)` 完全不变（商户/买家零改动）。
- `PlatformDatabaseModule`（`@Global`）导出 `PLATFORM_DATABASE_POOL`；`DatabaseModule` 继续导出 `DATABASE_POOL`；两池独立 `onApplicationShutdown` `end()`。

### 3.7 NestJS Module / Provider 改造点

| 文件 | 改造 |
| --- | --- |
| `apps/api/src/db/database.module.ts` | 新增 `PLATFORM_DATABASE_POOL` provider + `loadPlatformDatabaseConfig()`（复用 `database.config.ts` 的 fail-closed 风格，读取 `PLATFORM_DATABASE_URL`，无默认口令） |
| `apps/api/src/ops/sla-worker.service.ts:41` | `@Inject(DATABASE_POOL)` → `@Inject(PLATFORM_DATABASE_POOL)`；`:68-69` 保留双 GUC 写入作为纵深防御，但授权由 DB 角色决定 |
| `apps/api/src/ops/sla.service.ts:95-96` | 注入平台池（`withPlatform` 使用平台池） |
| `apps/api/src/ops/persistence/ops-context.ts` / `postgres-ops-*.ts` / `ops-store.ts` | PLATFORM 上下文改走平台池；TENANT/BUYER 仍走 `DATABASE_POOL`（同一服务可能需要两池注入，按 `actor.scope` 分流） |
| `apps/api/src/ops/outbox-worker.service.ts:118,452-470` | `PLATFORM_DATABASE_POOL`；replay 继续调用 replay_v3（函数内授权改为 DB 角色/actor 表校验，见 §3.10） |
| `apps/api/src/media/media.repository.ts:134` | `PLATFORM_DATABASE_POOL`（worker claim）；租户 CRUD 仍 `DATABASE_POOL`；`withPlatformContext` 用平台池 |
| `apps/api/src/files/file-scan.worker.ts:47` | 扫描 Worker 注入 `PLATFORM_DATABASE_POOL`（claim 与回写都在平台连接上；回写可不再依赖 `withTenant`） |
| `apps/api/src/ops/feature-flag/postgres-feature-flag.repository.ts:104,186`、`providers/adapters/postgres-webhook-audit.store.ts:60-61`、`identity/postgres-identity.repository.ts:281-282`、`ops/ops-task.service.ts:123-124` | 平台上下文改用平台池（或由 `ops-context` 统一代理） |

> 改造清单以 grep `set_config('app.platform_ops_scope'` 的 9 个非测试文件为准：`ops-task.service.ts`、`feature-flag/postgres-feature-flag.repository.ts`、`providers/adapters/postgres-webhook-audit.store.ts`、`ops/persistence/ops-context.ts`、`sla.service.ts`、`sla-worker.service.ts`、`media/media.repository.ts`、`outbox-worker.service.ts`、`identity/postgres-identity.repository.ts`（另有 `auth/account-security.service.ts:600` 遗留 `app.platform_context`）。

### 3.8 Worker 调用链（改造后）

```
SLA Worker (in-process timer)
  └─ PLATFORM_DATABASE_POOL.connect()  [role=gcos_platform_app]
       └─ BEGIN; set_config(app.platform_actor_id,'system:sla-worker',true)
            └─ UPDATE ops_sla_instance ...（RLS: gcos_is_platform_db_role()=true）
            └─ INSERT ops_sla_event ...
       └─ COMMIT; ROLLBACK on error; release()

Outbox Worker
  └─ PLATFORM_DATABASE_POOL → gcos_ops_outbox_claim_v3 / renew_v3 / complete_v3 / fail_v3 / dead_letter_v3
  └─ replay: platform pool → BEGIN → actor GUC → gcos_ops_outbox_replay_v3(id, reason) → COMMIT

File Scan Worker
  └─ PLATFORM_DATABASE_POOL → gcos_file_scan_claim(owner, limit)  [DEFINER]
  └─ per-row: PLATFORM_DATABASE_POOL → UPDATE file_object ...; INSERT file_security_event ...

Media Distribution Worker
  └─ PLATFORM_DATABASE_POOL → withPlatformDb(actor=WORKER_ACTOR_ID) → claim/发布/CAS
  └─ POST /media/distributions/dispatch 改为平台位路由（见 R-4）后，商户不再可达
```

### 3.9 故障恢复

- 平台池不可用（`PLATFORM_DATABASE_URL` 缺失/连不上）：所有平台 API 返回 503（fail-closed），Worker 记录 `lastError` 并跳过本次 tick（与现 `sla-worker.service.ts` `lastError` 语义一致）；**不影响**商户/买家（他们只走 `DATABASE_POOL`）。
- 平台池耗尽：`max=4` + Worker `inFlight` 互斥；`connectionTimeoutMillis` 设 5s，超时快速失败，不阻塞事件循环。
- 连接被服务器断开：`pg.Pool` 自动剔除；`error` 事件需挂监听避免未处理异常（现 `database.module.ts` 未挂 `pool.on('error')` —— 建议两池都补）。
- 回滚策略：`0066.down.sql` 恢复 GUC 版策略、删除新角色/授权；应用层通过 env `PLATFORM_DATABASE_URL` 未设时回退到 `DATABASE_POOL`？**不建议自动回退**（会静默恢复 P0）；应显式回滚发布。

### 3.10 已存在的 SECURITY DEFINER 入口（方案 C 的最小集，叠加在 A 上）

对已经以定义者身份执行、且当前以 GUC 作判据的函数（首当其冲 `gcos_ops_outbox_replay_v3`，`0061:394-449`），把 `IF v_scope IS DISTINCT FROM '1' OR v_actor IS NULL` 换成**查表校验**：`v_actor` 必须能在 `platform_session`（或 `platform_user`/`platform_role` 绑定）中解析为有效的平台主体并具备对应权限位（可复用 `gcos_platform_role_permissions`）。这样即使攻击者持 `gcos_app` 且有 `EXECUTE`，也无法伪造主体。其余定义者函数逐个评估（[待 db-lead 证据] 的 owner/search_path/EXECUTE 清单）。

### 3.11 测试方案（须在隔离 PG16 与本仓库 vitest/HTTP E2E 实跑）

1. **静态**：`grep -R "app.platform_ops_scope" infrastructure/db/0*.sql` 在 0066 后仅允许出现在注释/非授权位置；策略判据只允许 `gcos_is_platform_db_role()`。
2. **PG16 负向（关键）**：以 `gcos_app` 连接，`BEGIN; SELECT set_config('app.platform_ops_scope','1',true); SELECT set_config('app.platform_actor_id','attacker',true); SELECT count(*) FROM ops_task;` → 期望 **0 行**（或按租户分支仅见本租户）；对 `ops_sla_*`、14 张 media 表、`file_object` 同样断言。
3. `SET ROLE gcos_platform_app` 由 `gcos_app` 执行 → 期望 `42501 permission denied`。
4. 以 `gcos_platform_app` 连接执行同等查询 → 期望可见跨租户行；执行 `ops_outbox_replay_v3` 时传无效 actor → 期望 42501。
5. 池隔离：并发跑商户请求（`DATABASE_POOL`）与 SLA Worker tick（平台池），断言商户响应不出现跨租户行、连接归还后无 GUC 残留（检查 `pg_settings`/`current_setting` 为空）。
6. ACL：`aclexplode` 快照 diff（Up 后 / Down 后恢复为 Up 前），`relforcerowsecurity` 覆盖表清单达标。
7. 回归：API vitest 全量、Web vitest 全量、`tsc --noEmit`、交易 A–M（qa-lead 独立）。
8. 负向：`PLATFORM_DATABASE_URL` 缺失时平台 API 503、商户 API 正常。

### 3.12 迁移与回滚

- 新 Migration 文件（追加，不改 0001–0065）：`0066_phase_platform_db_role_boundary.sql` + `.down.sql`；Up/Down/ReUp 幂等；Down 后 ACL 与 Up 前一致（`aclexplode` 快照 diff=0）。
- 建议分两次上线以降低爆炸半径：0066a（建角色/池/授权 + 策略改为 `tenant OR gcos_is_platform_db_role()`，并**保留** GUC 分支作为过渡）→ 切换应用注入 → 验证 → 0066b（删除 GUC 授权分支，P0 闭合）。若必须一次到位，则需在维护窗口一次性发布。
- 回滚：Down 恢复 GUC 版策略与授权；角色 `DROP OWNED` 后 `DROP ROLE`。

### 3.13 对现有商户端/平台端 API 的影响

- **商户端/买家端**：无 API 合同变化；仍 `gcos_app` + `withTenant`；仅当某商户接口误用了平台表时，会在 RLS 收敛后暴露为 0 行 → 需在 0066a 的过渡期用集成测试抓出。
- **平台端**：无 API 合同变化（路由、响应、权限位均不变）；内部改为平台池；若 `PLATFORM_DATABASE_URL` 未配 → 平台端 503（显式失败，不静默降级）。
- **Worker**：启动前置条件由「有 DB」变为「有平台池」；健康端点字段不变。
- **运维**：新增一个密钥（`PLATFORM_DATABASE_URL`）与一个角色；连接数上限 +4。

### 3.14 兼容性评估

| 维度 | 评估 |
| --- | --- |
| 现有 Migration | 不需修改 0001–0065；仅新增 0066，策略 `CREATE OR REPLACE` 兼容 |
| 现有测试 | 断言 `set_config('app.platform_ops_scope'` 的静态/单测需要更新（如 `distribution.worker.test.ts:90,94` 模拟 GUC 文本）→ 属预期改动，须由对应 owner 改 |
| 连接串/部署 | 新增 `PLATFORM_DATABASE_URL` 环境变量；缺失则平台端 503 |
| 性能 | 平台分支判定由 `current_setting()` 变为 `current_user` 比较（更便宜）；无额外查询 |
| 风险 | 中等：涉及 11 个 Migration 的策略改写与 9 个文件注入切换；需 0066a 过渡期 + 集成回归 |

---

## 4. 方案 B — 平台操作全部下沉到受限 SECURITY DEFINER 入口

### 4.1 机制

- `gcos_app` 不再拥有任何平台面表的直接 DML/SELECT；所有平台读写只能经定义者函数（owner = 现有 `gcos_platform_definer_rls`/`gcos_ops_definer` 等 NOLOGIN 角色，`SET search_path` 固定，`REVOKE ALL FROM PUBLIC` + `GRANT EXECUTE TO gcos_app`）。
- 函数签名**接收 actor 凭据**（如平台会话 token hash 或 `platform_user_id`），函数内部查询 `platform_session`/`platform_role_permission` 校验有效性、未过期、具备权限位，再执行操作。
- RLS 策略不再需要「平台分支」：因为定义者以 owner 执行绕过 RLS，授权完全在函数体内做。

### 4.2 威胁模型与攻击路径

- T1/T2/T4：`gcos_app` 即使写 GUC，也没有任何表权限可读平台面数据；`EXECUTE` 的函数会先校验 actor 凭据 → **闭合**（前提：函数体校验严密、无动态 SQL 注入、`search_path` 固定）。
- T3：同 A（需另改商户 dispatch 路由）。
- T5：无 GUC 授权，池污染不再有授权意义 → 闭合。
- T6：函数内写审计，字段可完整。

### 4.3 最小权限 / GRANT-REVOKE 设计

```sql
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM gcos_app;   -- 起点清零（示例；实际按业务表保留租户面 DML）
-- 平台面逐表（ops_*, media_*, fee_snapshot, account_lifecycle, order_access, ops_dispute*, feature_flag, webhook_audit, platform_*）：
REVOKE ALL ON public.ops_task, public.ops_sla_rule, public.ops_sla_instance, public.ops_sla_event,
  public.ops_outbox_entry, public.ops_outbox_delivery_attempt, public.ops_audit_entry FROM gcos_app;
-- 只经函数暴露：
GRANT EXECUTE ON FUNCTION public.gcos_platform_ops_task_list(...) TO gcos_app;
-- 每个函数：REVOKE ALL ... FROM PUBLIC; SET search_path = pg_catalog, public; SECURITY DEFINER
```

### 4.4 RLS 设计

平台面表可仅保留 FORCE RLS + 无平台分支（或 owner-only），因为 `gcos_app` 无表权；租户面表保持现状。

### 4.5 连接池与事务

- 无需新连接池、无需新 DB 角色/密钥；仍用 `DATABASE_POOL`。函数内部可以使用 `SET LOCAL`，函数自行 `BEGIN/COMMIT` 与否需按调用方式定。

### 4.6 NestJS 改造点

- 所有平台仓储/服务改为调用 `SELECT * FROM gcos_platform_*($1,...)` 的 RPC；`ops-context`/`withPlatform` 失去意义；`media.repository.ts`、`sla.service.ts`、`feature-flag`、`webhook-audit store`、`ops-task.service.ts`、`identity` 平台复核等全部重写为函数调用。**改动面远大于 A**（数十个查询，含动态拼装的功能开关/审核/对账查询）。

### 4.7 Worker 调用链

SLA/Outbox/File/Media 四个 Worker 的每条 SQL 都要包成定义者函数（例如 `gcos_sla_worker_tick(now, batch)`、`gcos_media_claim(...)`），Worker 只调一个入口。

### 4.8 故障恢复

函数抛错即回滚（单事务）；无新故障域；回滚需删除函数并恢复表权（Down 脚本工作量大）。

### 4.9 测试方案

- 负向：`gcos_app` 直接 `SELECT * FROM ops_task` → 期望 `42501 permission denied`（而非 0 行）；调用函数传无效 actor → 42501；参数注入 fuzz；`search_path` 劫持测试。
- 正向：每个函数在 PG16 的权限/业务断言 + API 回归。
- 覆盖：需为每个新增函数写用例，数量大。

### 4.10 迁移与回滚

- 需为每个平台域单独 Migration 与 Down；周期长；回滚粒度细但文件多。

### 4.11 对 API 的影响

- 商户端/平台端 HTTP 合同不变，但平台端实现全部换血；性能上每次调用一次函数 RPC（通常等价一次查询）。

### 4.12 兼容性

- 与现有 ORM/查询构造方式（`pg` 直接 SQL、动态 WHERE、分页）冲突大：需大量 SQL 重构与回归，风险高；周期以周计。

---

## 5. 方案 C — 混合（A 骨架 + B 的敏感写入口 + 过渡期控制）

### 5.1 机制

- **读与常规平台运维**：方案 A 的独立角色 `gcos_platform_app` + 独立池；RLS 平台分支 = `gcos_is_platform_db_role()`。
- **高敏写/不可逆操作**（Outbox replay、SLA 规则启停、Media 跨租户重试/取消、文件 `scan_status='clean'` 确认）：保持/新增 SECURITY DEFINER 函数，函数内**查表校验 actor + 权限位**（不读 GUC）。
- **过渡期**：0066a 先切池与角色、保留旧 GUC 分支；0066b 再删 GUC 分支。`gcos_app` 仍不能 `SET ROLE`。
- 长期可把更多平台读也逐域下沉为 B，但非必需。

### 5.2 威胁模型与攻击路径

同 A（T1/T2/T4 闭合）+ B 的高敏写入口闭合（即使平台池凭据泄露，高敏写仍需有效 actor 凭据）；T3/T5/T6 同 A。

### 5.3 最小权限 / GRANT-REVOKE

A 的授权清单 + 高敏函数对 `gcos_platform_app`（而非 `gcos_app`）的 `EXECUTE`。

### 5.4 RLS

同 A；高敏表（outbox、sla_rule）对平台池可仅 `SELECT`，写只经函数。

### 5.5 连接池与事务

双池（A）；高敏函数内部单事务，调用方不预开事务。

### 5.6 NestJS 改造

A 的 9 个文件 + 高敏写点改调函数（replay 已是函数）。

### 5.7 Worker 调用链

Worker 用平台池；高敏写（replay 调用、media 重试/取消、文件 clean 确认）走函数。

### 5.8 故障恢复

同 A；函数错误按 A 的事务语义处理。

### 5.9 测试方案

A 的 1–8 + 高敏函数的 actor 校验负向用例。

### 5.10 迁移与回滚

0066a/0066b 两步 + 每个高敏函数的 Up/Down；回滚按步撤销。

### 5.11 对 API 影响

同 A；高敏写接口响应不变。

### 5.12 兼容性

介于 A 与 B 之间，明显优于 B。

---

## 6. 方案对比

| 维度 | A（独立角色+池） | B（全量定义者函数） | C（A + 高敏函数） |
| --- | --- | --- | --- |
| 消除 `gcos_app` 伪造平台身份 | 是 | 是 | 是 |
| 改动面 | 中（1 新角色、1 新池、策略改写、9 文件注入） | 大（数十个函数 + 全部平台仓储重写） | 中偏大 |
| 周期 | 短-中（1 个 Migration + 注入切换） | 长（多域多周） | 中 |
| 新增运维物 | 1 个密钥 + 1 个角色 + +4 连接 | 无 | 同 A |
| 过度授权风险 | 平台角色持有跨租户读/写表权，仍受 RLS 与角色边界保护 | 最小（只暴露函数） | 较小（高敏写仅函数） |
| 兼容现有 SQL/仓储 | 高 | 低 | 高 |
| 回滚难度 | 中（策略 Down + 去角色） | 高（删函数 + 恢复大量表权） | 中 |
| 对商户/买家 API | 无变化 | 无变化（实现变） | 无变化 |
| 推荐度 | ★★★★☆（骨架） | ★★☆☆☆ | ★★★★★（终局） |

---

## 7. 推荐方案与理由

**推荐：方案 C，其中以方案 A 为骨架、叠加方案 B 的最小集（已存在的 SECURITY DEFINER 高敏入口改为 DB 侧 actor 校验）。**

理由：

1. 只有把「平台分支判据」从可伪造 GUC 换成**数据库当前角色**才能闭合 P0；方案 A 用最小改动实现这一点（新增 1 个角色/池 + 策略 `CREATE OR REPLACE`），不触碰 0001–0065。
2. 平台面的大部分代码是读查询与动态筛选（ops 任务、对账、Media 监控），全量下沉为定义者函数（B）会引入大量动态 SQL 与回归面，周期长、风险高，不适合当前 P0 窗口。
3. 高敏写（outbox replay / media 跨租户重试、取消 / 文件 clean 确认）天然适合留在定义者函数中，只需把函数内「读 GUC」改为「查表校验 actor + 权限位」，成本很低却能防住「平台池凭据被滥用」的最坏情形。
4. 分两步（0066a 过渡 / 0066b 删 GUC 分支）可把 11 个 Migration 的策略改写风险控制在可回滚范围内，并用 PG16 负向断言（`gcos_app` 写 GUC → 0 行）作为验收门。

**明确不做**：不把 `gcos_app` 升权为 SUPERUSER/BYPASSRLS；不把 `gcos_platform_app` 设为 BYPASSRLS；不做「只改名 GUC」这类可被同样伪造的伪修复。

---

## 8. 本决策包建议的最终决策项（6 项，每项：决策什么 / 触发的迁移与代码改动 / 回滚方式）

> 依据 db-lead 实测（§1.0/§11）：`gcos_app` 可自行伪造双 GUC（`FORGEABLE_BY_gcos_app`）、会话级 SET 可跨事务存活（`SESSION_LEVEL_GUC_SURVIVES`）、replay_v3 虽有函数内校验但 `gcos_app` 有 EXECUTE 故只是「提高门槛」。以下 6 项为闭合该边界的全部决策面。

### D-001-1（必选）是否批准「方案 C = A 骨架 + B 最小集」为目标架构
- **决策什么**：批准以「独立平台登录角色 `gcos_platform_app`（NOSUPERUSER NOBYPASSRLS）+ 独立连接池 `PLATFORM_DATABASE_POOL` 强制不回落到共享池 + RLS 平台分支判据改为 `current_user='gcos_platform_app'`（函数 `gcos_is_platform_db_role()`）」为骨架，并对既有 SECURITY DEFINER 高敏入口叠加 DB 侧 actor 表校验（§5、§11.4）。
- **触发的迁移**：新增 `0066_phase_platform_db_role_boundary`（+ `.down.sql`）。含：建角色；`gcos_is_platform_db_role()`；逐表 GRANT 给新角色；对 gcos_app REVOKE 平台专属表写权；`CREATE OR REPLACE` 全部含平台分支的策略（db-lead 实测 **35 条**，以及旧式单值 GUC 的 **12 条**须同步评估，见 D-001-4）；撤掉 `gcos_*_platform_*` 之外的遗留 GUC 授权路径。建议拆 `0066a`（角色+授权+`tenant OR db_role OR 旧GUC` 过渡）/`0066b`（删 GUC 分支）。
- **触发的代码改动**：`apps/api/src/db/platform-database.module.ts`（去掉 fallback，缺 `PLATFORM_DATABASE_URL` 直接 fail-closed；`PLATFORM_DATABASE_POOL` token 已存在 `:21`，自建池 max 5/idle 30s，已拒绝 postgres/superuser 角色名与 options 超权 `:56-62`）；（backend-lead）Media Worker 从共享 `withPlatformContext(pool…)` 改用平台池（`distribution.worker.ts:306,360`、`media.repository.ts:84-85`）；Outbox attempt 行 INSERT/UPDATE 改走平台池（`outbox-v3.ts:165-199`）；9 个 `set_config('app.platform_ops_scope'` 文件按 `ops-context` 统一分流；测试中基于 GUC 文本的 mock（如 `distribution.worker.test.ts:90,94`）与静态断言同步更新。
- **回滚**：`0066b.down.sql` 恢复 GUC 版策略 → `0066a.down.sql` 删授权与角色（`DROP OWNED BY gcos_platform_app` 后 `DROP ROLE`）；应用层发布回退至前一版镜像（env `PLATFORM_DATABASE_URL` 保留不影响旧版）。**不做自动回落**（自动回落=静默恢复 P0）。

### D-001-2 过渡期（0066a）窗口与「是否允许保留旧 GUC 分支」
- **决策什么**：是否同意 0066a 先上线「`db_role OR 旧GUC` 并存」的过渡策略，窗口多长（建议 ≤ 1 个发布周期，且必须当日完成应用切换并紧接着上 0066b）。**过渡期内 P0 仍 OPEN**（gcos_app 仍可靠 GUC 命中平台分支），必须明确记录为「未闭合」而非 PASS。
- **触发**：仅迁移时序（0066a/0066b 两份 Up/Down）；无额外代码。
- **回滚**：0066a 的 Down 即恢复现状策略；若 0066b 上线后发现商户面回归，可先 Down 到 0066a（保留新角色但恢复 GUC 并集），再排查。

### D-001-3 平台池凭据（`PLATFORM_DATABASE_URL`）的口令来源、限源与轮换
- **决策什么**：`gcos_platform_app` 口令由谁生成/存放（运维密钥库，不入库不入仓不入 CI），是否 `pg_hba` 限定仅 API 主机可连、是否强制 TLS，轮换周期（建议 90 天，双口令滚动）。
- **触发**：部署 env 增加 `PLATFORM_DATABASE_URL`；`apps/api/src/db/platform-database.module.ts` 增加「未配置即抛错」与 `pool.on('error')` 监听；运维 runbook 一页。
- **回滚**：改回旧口令/旧 env 即可（不影响库结构）；角色级回滚随 D-001-1 的 Down。

### D-001-4 遗留 GUC 与「无 RLS 面」的收口范围（是否本轮必须做）
- **决策什么**：db-lead 实测还有——① **12 条策略仍用旧式单值 GUC**：10 条财务表经 `gcos_financial_platform_visible()`、`mfa_recovery_request` 用 `app.platform_context='1'`、`reporting_metric_snapshot` 同用 `platform_context`（即 `gcos_app` 同样可伪造 `app.platform_context` 命中）；② **36 个关系既无 RLS 也无 FORCE**（含 `app_user`/`app_session`/`tenant`/`customer_order`/`ops_audit_entry`/`ops_outbox_entry`、`platform_*`、`mfa_*`、`*_token` 等；`ops_outbox_delivery_attempt` 为 0061 有意沿用）；③ **31 张表 `gcos_app` 可 DELETE**（含 `app_user`、`tenant`、`store`、`customer_order`、`file_object`，RLS 约束下仅限本租户行）；④ **16 个 SECURITY DEFINER 函数 owner 为超级用户 `migadmin`**（含 0058/0061 全部 outbox 函数、`gcos_file_scan_claim`、`gcos_platform_report_aggregates`）；⑤ **117 个定义者函数中 103 个 `gcos_app` 可 EXECUTE**。
  - **我的建议**：①必须并入 0066（与 35 条同一批改写，否则「财务面」仍可被 GUC 伪造）；④必须在 0066b 前把 owner 迁到专用 NOLOGIN 角色（`migadmin` 是超级用户，定义者函数以其身份执行会**绕过 RLS 且绕过一切权限检查**，等于任何 EXECUTE 者获得超级用户对目标表的操作能力——这是与 D-001 同级的问题，不应推迟）；②③⑤ 列为 D-001 之后的独立最小权限收敛 Migration（P1，逐表逐个函数 ACL 对账后撤权），本轮只记录清单不盲撤（避免商户接口 500）。
- **触发**：0066 增加财务策略/旧 `platform_context` 策略改写；新增 `0067_phase_security_definer_owner_hardening` 把 16 个 migadmin-owned 函数 `ALTER FUNCTION ... OWNER TO gcos_ops_definer`（或新建专用 `gcos_ops_definer` 授权）；P1 另立 `0068+` 收 ②③⑤。
- **回滚**：各 Migration 均带 `.down.sql`（owner 改回 `migadmin` 或相应原 owner；策略恢复原文）；以 `aclexplode` + `pg_proc.proowner` 快照 diff 验证。

### D-001-5 平台角色 SRE 的 `platform:ops:*:manage` 是否保留
- **决策什么**：0062 给 `PLATFORM_SRE` 全部 4 个 ops 位（含 `outbox:manage`/`sla:manage`），且其原有 `platform:role:manage`（0057:67）——是否拆分「SRE 只读 + Step-up 才 manage」。
- **触发**：若拆分 → 追加 `0069` 改 `gcos_platform_role_permissions`（`CREATE OR REPLACE`，不碰 0062/0065 文件），并同步 `ops.constants.ts:209-217 PLATFORM_SRE_PERMISSIONS` 与 `ops-automation.permissions.test.ts:104-107`；无需改 Controller。
- **回滚**：Down 恢复 0065 的函数体；前端/测试回退同一提交。

### D-001-6 商户路由 `POST /media/distributions/dispatch` 是否迁为平台位
- **决策什么**：见 RBAC 矩阵 R-4——调用方是商户 owner（`MerchantPermission.PUBLISH`），却驱动 `withPlatformContext` 跨租户 Worker；**响应只回聚合计数（不泄露他租户数据）**，但属「商户可驱动跨租户副作用/配额消耗」的边界错位。建议把 dispatch 迁到平台位（如新增 `platform:ops:media:manage` 仅 OWNER/ADMIN/SRE，或复用 `platform:ops:sla:manage` 同级的 ops 位），商户侧仅保留本租户状态只读。
- **触发**：若迁 → `media.controller.ts:284-306` 改 `@UseGuards(PlatformGuard)` + `@RequirePlatform(新位)`；新增 Migration 加位并 `CREATE OR REPLACE` 权限函数；`ops.constants.ts` + `platform-permissions.ts` + 前端入口同步。
- **回滚**：恢复路由装饰器与权限函数旧体。
- **附带（D-001-6b）**：`gcos_ops_outbox_replay_v3` 读 `app.platform_actor_role`/`app.request_id`（0061:407-408）但 API 无写入点 → 审计列恒 NULL；随 0066 或 backend-lead 独立补丁补 `set_config`。

---

## 9. 附录：A/C 所需改写的判据函数与策略模式（供 0066 起稿，未执行）

```sql
-- 0066a（过渡）：平台分支 = 旧 GUC 或 数据库角色
CREATE OR REPLACE FUNCTION public.gcos_is_platform_db_role() RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT current_user = 'gcos_platform_app' $$;

-- 每条策略的 USING / WITH CHECK 中：
--   (current_setting('app.platform_ops_scope', true) = '1'
--     AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL)
-- 替换为：
--   (public.gcos_is_platform_db_role())            -- 0066b 终态
-- 或（0066a 过渡）：
--   (public.gcos_is_platform_db_role()
--     OR (current_setting('app.platform_ops_scope', true) = '1'
--         AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL))
```

> 所有策略的精确名称、目标表、USING/WITH CHECK 原文以 db-lead 的 `pg_policies` 导出（`PLATFORM_DB_TRUST_BOUNDARY_EVIDENCE.md`）为准，本文件不臆造。

---

## 10. 变更记录

| 时间（UTC 近似） | 内容 |
| --- | --- |
| 2026-12-16 13:2x | 初稿：证据（§1）、威胁模型（§2）、A/B/C（§3–5）、对比与推荐（§6–7）、决策项（§8）。等待 db-lead 证据文件补全 §1.4/§3.3/§3.5 的实测数据。 |
| 2026-12-16 13:5x | 并入 db-lead 实测证据（§1.0 / §11）；§8 决策项改写为 6 项（每项含决策什么 / 触发迁移与代码 / 回滚）；§0 的「四条闭合判据」原文保留并强化。 |

---

## 11. 并入 db-lead 实测证据（硬事实）后的重估

> 来源：`PLATFORM_DB_TRUST_BOUNDARY_EVIDENCE.md`（db-lead，25830 B）+ `evidence/db/PLATFORM_TRUST_BOUNDARY_RAW.log`。下列均为 **L1 隔离 PG16 实测**（探针以 `gcos_app` 角色执行，0001–0065 全部应用，scratch 库已 DROP），不是我方推断。原文引用请以 db-lead 文档 §0–§9 为准。

### 1.0 实测事实清单（本决策包直接采用）

| # | 事实（实测） | 原文位置 | 对 D-001 的含义 |
| --- | --- | --- | --- |
| E1 | `gcos_app` 自行 `SET LOCAL app.platform_ops_scope='1'` + `SET LOCAL app.platform_actor_id='…'` 后，同一会话看到**两个租户**的 `ops_sla_instance`：`rows_visible_after_forged_dual_guc=2 | VERDICT=FORGEABLE_BY_gcos_app` | 证据 §0.1 | **P0 已被实测证实**：双 GUC 只是应用层约定，不是权限边界 |
| E2 | 仅设 `scope` 不设 `actor` → 0 行（双 GUC 是 AND，fail-closed）；tenant A 上下文向 tenant B 行 INSERT → `new row violates row-level security policy` | 证据 §0.1 / 团队转述 T4 | 说明 fail-closed 设计存在，但不能阻止 E1（攻击者两者都设） |
| E3 | `SET LOCAL` 在 COMMIT / ROLLBACK 后清空（`after_commit_tenant=<empty>|scope=<empty>|actor=<empty>`）；**但会话级 `SET`（is_local=false）被 `gcos_app` 允许、跨事务存活并打开平台分支**：`SESSION_LEVEL_GUC_SURVIVES_AND_OPENS_PLATFORM_BRANCH` | 证据 §0.2–0.3、§5.3 | 事务本地性依赖应用自律；池 `release()` 无 `DISCARD ALL`，一旦有会话级 SET 即污染复用连接。静态排查 `apps/api/src` 未见 `set_config(...,false)`（约 30 处全为 true）——但**这是静态约定，不是 DB 边界** |
| E4 | `gcos_app` 对 `gcos_ops_outbox_replay_v3` 有 EXECUTE（实测 `gcos_app_exec_replay_v3=true`），且函数内校验读的是同一对可自设的 GUC → **只提高门槛，不是边界** | 证据 §0.4 | 直接否定「定义者函数里再读 GUC 就是第二道授权」的写法（§1.5 已指出，现被实测确认） |
| E5 | 角色：唯一可登录业务角色 `gcos_app`（super=false, bypassrls=false, inherit=true），**不继承任何角色**；`pg_auth_members` 仅 2 条（`gcos_financial_platform_reader→gcos_financial_platform_app`、`gcos_refund_platform_reader→gcos_refund_platform_app`）；BYPASSRLS 角色 3 个：`gcos_commercial_v1_definer`、`gcos_platform_definer_rls`、`migadmin`(super) | 证据 §1 | **对 A 有利**：`gcos_app` 目前不是任何角色成员 → 若 `gcos_platform_app` 建成且不给成员关系，`SET ROLE` 不可能成功 |
| E6 | `gcos_app` 权限（159 关系）：SELECT 130 / INSERT 125 / UPDATE 73 / **DELETE 31** / TRUNCATE 0 / 无权限 29；`ops_outbox_entry` 仅 S/I；`ops_sla_*` S/I/U；`media_*` S/I/U（3 张 append-only 仅 S/I，provider 仅 S）；`file_security_event` S/I；`ops_audit_entry` S/I；PUBLIC 表/视图授权 0；PUBLIC 可执行 40 例程，`gcos_*` 仅 4 个（`gcos_tenant_id`/`gcos_user_id`/2 个 website 不变性触发器助手） | 证据 §2 | 最小权限基线；31 张 DELETE 见 §11.3 |
| E7 | SECURITY DEFINER：**117 个**，**0 个缺固定 `search_path`**；**103 个 `gcos_app` 可执行**；owner 分布：`gcos_refund_owner` 25、`gcos_platform_definer_rls`(BYPASSRLS) 20、`gcos_financial_owner` 19、**`migadmin`(超级用户) 16**、`gcos_s1_owner` 15、`gcos_commercial_v1_definer`(BYPASSRLS) 7、`gcos_platform_definer` 6、`gcos_order_binding_owner` 5、`gcos_ops_definer` 2、`gcos_public_index_definer` 2 | 证据 §0.7、§3 | 见 §11.2/§11.4：`migadmin`-owned 16 个 = 以超级用户身份执行的定义者函数；103 个对 `gcos_app` 可执行 = 巨大攻击面 |
| E8 | RLS：public 下 158 表中 **122 个 ENABLE+FORCE**（`rls_without_force=0`）；**36 个既无 RLS 也无 FORCE**；126 条策略中 **35 条含平台双 GUC 分支**（均同时校验 scope 与 actor）；**旧式单值 GUC 仍在 12 条策略**：10 条财务表经 `gcos_financial_platform_visible()`、`mfa_recovery_request` 用 `app.platform_context='1'`、`reporting_metric_snapshot` 同用 `platform_context` | 证据 §0.5、§4 | 改写面 = 35 + 12 条策略；36 个无 RLS 面见 §11.3 |
| E9 | set_config：`apps/api/src` 非测试代码约 30 处，**全部 `is_local=true`**；无 `set_config(...,false)` 或裸 `SET app.*`；`withTenant`（`database.module.ts:56-82`）、`withPlatformContext`（`platform-database.module.ts:71-93`）、`applyOpsActorContext`（`ops-context.ts:18-40`）；release 时无 DISCARD/RESET ALL | 证据 §0.3、§5 | 应用侧当前干净，靠的是代码自律 |
| E10 | 连接池：共享 `DATABASE_POOL` = `new Pool({connectionString: loadRuntimeDatabaseConfig, max: 10, idleTimeoutMillis: 30000})`（`database.module.ts:30-38`）；**`PLATFORM_DATABASE_POOL` token 已存在**（`apps/api/src/db/platform-database.module.ts:21`），未设 `PLATFORM_DATABASE_URL` 时**回落共享池**（`fallback_to_shared_pool=true`，`:34-43,120-126`），自建池 max 5/idle 30s，拒绝 postgres/superuser 角色名与 `options=superuser|bypassrls`（`:56-62`），**连接角色仍是 `gcos_app`** | 证据 §0.9、§6 | **关键：现有 `PLATFORM_DATABASE_POOL` 只是「连接池的壳」**——角色仍是 `gcos_app`、缺 env 还回落共享池、策略判据仍是 GUC ⇒ 对 P0 **零闭合**。A 方案必须同时满足 §11.2 四条 |
| E11 | 四 Worker 路径（实测+源码）：Outbox = `PLATFORM_DATABASE_POOL` + v3 定义者函数（claim `:218`/complete `:326`/fail `:347`/renew `:390`/replay `:451` 带 BEGIN+双 GUC `:449-450`），attempt 行用 `gcos_app` 直插（`outbox-v3.ts:165-199`）；SLA = `PLATFORM_DATABASE_POOL` + `pool.connect()` + BEGIN + 双 GUC（`sla-worker.service.ts:53,83-90`）直接 DML；Media = **共享 `DATABASE_POOL`** + `withPlatformContext(pool, WORKER_ACTOR,…)`（`distribution.worker.ts:306,360`、`media.repository.ts:84-85`）直接 DML；File scan = `PLATFORM_DATABASE_POOL` + `gcos_file_scan_claim($1,$2)`（`file-scan.worker.ts:48,95`，定义者，函数内无 GUC 校验） | 证据 §7 | Media 仍走共享池（未切平台池）；File scan 的 definer 函数**完全无调用者校验** |
| E12 | 0065 权限矩阵实测终态：**OWNER 21 / ADMIN 20 / SUPPORT 13 / VIEWER 8 / SRE 7**，`platform:ops:media:read` 五角色全有，无 media 写位 | 证据 §8 | 与 `RBAC_PERMISSION_MATRIX.md` 一致 |

### 11.2 对方案 A 的严格判定（**「四条闭合判据」原文保留，不得弱化**）

> **A 只有在 ①策略判据改为 `current_user='gcos_platform_app'` ②不给 `gcos_app` 该角色成员 ③删 GUC 分支 ④不回落到共享池 四条同时成立才闭合；缺任一条则否。**

逐条对实测：

| 判据 | 现状（实测） | 缺此条会怎样 |
| --- | --- | --- |
| ① 判据改 DB 角色 | 未做：35 条策略 + 12 条旧式仍在用 GUC（E8） | 仍可伪造（E1） |
| ② 不给 `gcos_app` 成员 | 目前天然成立：`gcos_app` 不继承任何角色、`pg_auth_members` 无相关授予（E5）；但 Migration 必须显式 `-- DO NOT GRANT gcos_platform_app TO gcos_app` 并以测试断言 | 若误授成员，`SET ROLE` 即可升格，A 失去意义 |
| ③ 删 GUC 分支 | 未做 | 即使有角色隔离，GUC 分支仍在 ⇒ `gcos_app` 继续凭 E1 通过 |
| ④ 池不回落 | 未做：`platform-database.module.ts` 现为回落共享池且角色仍是 `gcos_app`（E10） | 即使库侧改完，应用混用 `gcos_app` 连接 ⇒ 平台请求仍以 `gcos_app` 身份跑，平台分支对其关闭 ⇒ 平台功能直接坏掉（或迫使回退到 GUC 分支） |

**A 的完整结论**：
1. A 是**唯一能在 DB 层真正消除「`gcos_app` 自设 GUC 即跨租户」的机制**——因为它在 PostgreSQL 的权限模型里工作：`current_user` 由连接认证决定，`gcos_app` 不能改（不是成员、不能 `SET ROLE`）；GUC 自设无效。
2. 但 A 必须作为**整体**实施（四条齐备 + 应用注入切换 + 策略改写 35+12 条）；任何「保留 GUC 分支」「回落共享池」「角色仍是 `gcos_app`」的简化都会让 P0 原样残留（E10 的现有 `PLATFORM_DATABASE_POOL` 就是反例）。
3. 会话级 SET 残留（E3）在 A 下丧失授权意义（因为判据不是 GUC），但仍建议 `release` 前 `RESET ALL`/仅用事务本地，作为纵深防御。
4. A 的残余风险：`gcos_platform_app` 凭据自身（独立口令/限源/轮换）→ D-001-3；以及 A 不解决「`gcos_app` 对同一批表仍有 S/I/U/D」这一事实（它只让平台分支对它关闭，租户分支仍在——租户分支的 `app.tenant_id` 同样可伪造，见 D-001-4）。

### 11.3 16 个 superuser-owned 函数、31 张可 DELETE 表、36 个无 RLS 关系：影响与「本轮是否必修」

| 发现（实测） | 安全影响（精确） | 是否本轮必修 | 处置 |
| --- | --- | --- | --- |
| **16 个 SECURITY DEFINER owner = `migadmin`（超级用户）**：含 0058/0061 全部 outbox 函数、`gcos_file_scan_claim`、`gcos_platform_report_aggregates` | 定义者函数以 owner 身份执行；owner 是超级用户 ⇒ **以超级用户权限运行，绕过 RLS 与一切授权**。任何拿到 EXECUTE 的主体（103/117 个对 `gcos_app` 可执行，E7；包括任何 SQL 注入点）只要满足函数体内检查即可借超级用户之手操作目标表。`gcos_file_scan_claim`（E11）函数内**无调用者校验** ⇒ 只要能连库就能调用它领取/改写扫描队列（虽其作用被限定在该函数 SQL 内，但仍属越权面）；outbox 系列虽有 GUC 检查但 E4 已证明可伪造 ⇒ 等于 `gcos_app` 可借超级用户身份抢占/完成/重放 outbox | **是（建议列为本轮 0066 之后、发布前的必要硬化 0067）**；至少 `gcos_file_scan_claim` 属即时风险 | `ALTER FUNCTION ... OWNER TO gcos_ops_definer`（或新建专用 NOLOGIN NOSUPERUSER 的 owner 角色）并逐函数 `REVOKE ALL FROM PUBLIC` + 仅 `gcos_platform_app` 可 EXECUTE；函数内改为 DB 侧 actor 表校验；以 `pg_proc.proowner` 快照断言「无超级用户 owner 的 SECURITY DEFINER」 |
| **31 张表 `gcos_app` 可 DELETE**（含 `app_user`、`tenant`、`store`、`customer_order`、`file_object` 等） | RLS 仍生效（仅本租户行可删，E2 证明跨租户 INSERT 被拒），所以**不是跨租户越权**；但属过度授权（应用运行角色拥有删除主体表/审计相关表的权利），一旦出现注入或逻辑缺陷可删除本租户数据/证据；且 `ops_audit_entry`/`file_security_event` 仅 S/I 说明设计本意是 append-only，其它表应逐表核对是否真需要 DELETE | **否（P1，D-001 之后的独立收敛 Migration）** | 用 db-lead §2 的 31 表清单逐表最小权限对账；`REVOKE DELETE` 前先在隔离 PG16 跑全量 API 测试确认无删除路径依赖；保留合理删除（如购物车行、会话行）并写明理由 |
| **36 个关系既无 RLS 也无 FORCE**（含 `app_user`/`app_session`/`tenant`/`customer_order`/`ops_audit_entry`/`ops_outbox_entry`、`platform_*`、`mfa_*`、`*_token` 等；`ops_outbox_delivery_attempt` 为 0061 有意沿用） | 这些表**不经 RLS 保护**：任何 `gcos_app` 连接（含 E1 的伪造会话）都能按 SQL 授权直接读/写（受 2.2 的 GRANT 约束：`ops_outbox_entry` 仅 S/I、`ops_audit_entry` S/I 等）。其中 `tenant`/`app_user`/`app_session`/`customer_order` 属核心资产却无 RLS——当前它们靠应用层 WHERE 与 GRANT 限制，**一旦有注入即全表可读**；`platform_*`、`mfa_*`、`*_token` 更敏感 | **是（建议列入本轮收口清单，至少把核心/敏感表补 RLS+FORCE；worker/平台表配合 A 的角色边界）**；若窗口不足，则必须作为 D-001-4 的显式决策项记录为「已知未闭合」 | 逐表评估：租户表补 `ENABLE+FORCE RLS` + 租户策略；平台表补「仅 `gcos_is_platform_db_role()`」策略；`ops_outbox_delivery_attempt` 按 0061 注释与 A 角色边界收口；全部在 0066a 过渡期完成并 PG16 断言 |
| **117 个定义者函数中 103 个 `gcos_app` 可 EXECUTE** | 攻击面大：任意 SQL 执行点可调用其中任一个；0 个缺固定 `search_path` 是好的（无 search_path 劫持），但函数体的调用者校验质量参差（E4/E11） | **部分本轮**：B 最小集（outbox 全 family、`gcos_file_scan_claim`、`gcos_platform_report_aggregates`）必须改为 DB 侧 actor 校验；其余列入 P1 逐函数审计 | 随 0066/0067 修最小集；P1 出「定义者函数调用者校验矩阵」（117 行） |

**直接回答团队问题「是否属本轮必须修或列为 D-001 决策后的迁移工作」**：
- **16 个 migadmin-owned**：属**必须闭合**（与 P0 同级：超级用户 owner 的定义者函数 = 任何 EXECUTE 者可借超级用户权限操作表）；建议本轮 0067 完成，至少 `gcos_file_scan_claim` 立即（函数内无任何调用者校验）。
- **36 个无 RLS 关系**：**本轮应至少补核心/敏感表**（`tenant`/`app_user`/`app_session`/`customer_order`/`platform_*`/`mfa_*`/`*_token`）；若排期不许，则写入 D-001-4 作为显式「已知未闭合」决策项，不得静默。
- **31 张可 DELETE**：**P1**（非跨租户越权，但属过度授权；逐表对账后撤权）。

### 11.4 对方案 B 的严格判定：`migadmin`-owner 的定义者函数**不是**安全入口

- 如果 B 的 SECURITY DEFINER 入口 owner 仍是 `migadmin`（超级用户）且 `gcos_app` 有 EXECUTE：**函数内做任何参数检查都只是在函数语义层面做过滤**；一旦函数体内某条 SQL 的作用域比预期大（或存在动态 SQL/拼接、`search_path` 虽固定但表名拼接仍可被参数影响），调用者即获得超级用户对目标表的操作能力。且 B 把授权完全托付给「函数体写对了」——没有 DB 角色层的双保险。
- 若 B 要成立，必须同时：**(i) owner 改为 NOSUPERUSER NOBYPASSRLS 的专用 NOLOGIN 角色（如 `gcos_ops_definer`）且该角色仅持有最小表权；(ii) `REVOKE ALL ... FROM PUBLIC`，EXECUTE 只给平台池角色（不是 `gcos_app`）；(iii) 函数内以「表查询」校验 actor 凭据（平台会话/权限位），不读 GUC；(iv) 无动态 SQL 拼接用户输入。**
- 因此 **B 不适合作为本轮 P0 的唯一修复**（工程量 + 上述前提不满足时仍可被任意调用）；它只能作为 C 中的**最小集**（高敏写入口）叠加在 A 上。

### 11.5 C（推荐）的关键组合（最终版）

1. **骨架 = A 四条齐备**：新角色 `gcos_platform_app`（NOSUPERUSER NOBYPASSRLS LOGIN，不给 `gcos_app` 成员）+ 强制平台池（不回落到共享池、连接角色为 `gcos_platform_app`）+ 35 条双 GUC 策略 + 12 条旧式策略改判据为 `gcos_is_platform_db_role()`（`gcos_financial_platform_visible()` 同步改）+ 删 GUC 分支（`0066a`→`0066b`）。
2. **B 最小集（本轮点名）**：`gcos_ops_outbox_claim_v3`、`gcos_ops_outbox_renew_v3`、`gcos_ops_outbox_complete_v3`、`gcos_ops_outbox_fail_v3`、`gcos_ops_outbox_dead_letter_v3`、`gcos_ops_outbox_replay_v3`、`gcos_file_scan_claim`、`gcos_platform_report_aggregates` —— 全部：owner 从 `migadmin` 迁到非超级用户专用角色（`0067`）、EXECUTE 仅给 `gcos_platform_app`（不再给 `gcos_app`）、函数体校验改为「按 actor 查平台会话/权限表」而非读 GUC。
3. **本轮顺手收口**：核心/敏感无 RLS 关系补 `ENABLE+FORCE RLS`；`app.platform_context` 旧式策略清零；`gcos_app` 对平台专属表的写权按 ACL 对账撤销；`08` 决策项 D-001-5/6 由 team-lead 拍板。
4. **不弱化的结论**：在以上全部落地前，任何「P0 已修复 / 双 GUC 不可伪造 / `PLATFORM_DATABASE_POOL` 已隔离」的表述都是不成立的；当前状态 = **P0 OPEN**。

### 11.6 qa-lead 独立实测（`evidence/qa/ev_qa_deep_tests.log`，独立库 `gcos_qa_deep`）——与 db-lead 的差异逐条写清，不合并数字

qa-lead 以独立 scratch 库 `gcos_qa_deep` 复测，**结论 `VERDICT=D001_BYPASS_CONFIRMED`（高危，与 0061 设计目标冲突）**：

| # | 探针（qa 原文口径） | 结果 | 与 db-lead 实测的差异（必须分开陈述） |
| --- | --- | --- | --- |
| Q1 | `gcos_app` **仅** `SET LOCAL app.platform_ops_scope='1'`（**不设 `app.platform_actor_id`**）→ 查 `ops_sla_rule` | **返回 7 行**（平台策略表可见） | db-lead 的「仅 scope 无 actor → 0 行」测的是**租户表 `ops_sla_instance`**（其策略要求 scope **AND** actor）；qa 测的是**平台策略表 `ops_sla_rule`**（其写/读策略仅以 `app.platform_ops_scope='1'` 为条件，不要求 actor）。→ **两表策略不同，不合并成一个结论**：`ops_sla_rule` 这类「仅 scope」策略比 db-lead 单点结论更宽松，攻击者连 actor 都不用伪造即可读平台策略表。 |
| Q2 | `gcos_app` 设 scope + 伪造 `app.platform_actor_id`（任意已存在 `app_user` id）→ 查 `ops_sla_rule` / `ops_dispute` | `ops_sla_rule` **7 行**；`ops_dispute` **0 行**（该表要求真实 actor 条件） | 与 db-lead E1（`ops_sla_instance` 看到 2 个租户行）互为补充：不同表的策略强度不一，需逐策略评估——**12 条旧式单值 GUC 策略 + 35 条双 GUC 策略中「仅 scope」的分支必须逐个核对**（0066 改写时不能假设都做了 AND 校验）。 |
| Q3 | COMMIT 后 `current_setting(..., true)` | 为空 | 与 db-lead E3 一致：事务本地性成立。 |
| Q4 | **会话级** `SET app.platform_ops_scope='1'`（非 LOCAL）→ 后续语句 | 仍可见 7 行（`SESSION_LEVEL_GUC_SURVIVES`） | 与 db-lead E3 独立互证：会话级伪造可长久驻留同一连接。 |
| Q5 | `gcos_app` 调用 `gcos_ops_outbox_replay_v3(fake_id,'QA-FORGED')` | **带伪造 GUC**：未报 `42501`，而是进入函数体报 `OPS_OUTBOX_NOT_FOUND`；**不带 GUC**：报 `OPS_OUTBOX_REPLAY_FORBIDDEN` | **决定性**：授权只依赖 `gcos_app` 可自设的 GUC，DB 层没有绑定真实平台身份。0061 注释声称的「database-side second authorization」在 `gcos_app` 凭据下**被实测绕过**（含 `EXECUTE` 可用）。 |

**由 Q5 得到的 B 方案硬约束（写入 §4/§11.4，不得以 GUC 作为身份来源）**：

> **B 方案（SECURITY DEFINER 入口）的硬约束**：入口函数内的身份校验**必须来自 `gcos_app` 无法自行设置/伪造的来源**——即下列任一或其组合：(a) `current_user`/独立登录角色（如平台池以 `gcos_platform_app` 连接，函数内校验 `current_user = 'gcos_platform_app'` 或 `pg_has_role`）；(b) 写入 DB 的 actor 表 + 独立凭据（如平台会话 `platform_session` 的 token hash 校验、或一次性 actor 票据表由 API 在独立事务写入且 `gcos_app` 无写权）；(c) 服务端签名票据（HMAC 密钥不在 DB 内）。**严禁**以 `app.platform_ops_scope` / `app.platform_actor_id` / `app.platform_context` 等 `gcos_app` 可 `SET`/`SET LOCAL` 的 GUC 作为唯一授权依据（Q5 已证可绕过）。同时满足：owner 为非超级用户专用 NOLOGIN 角色、`REVOKE ALL FROM PUBLIC`、EXECUTE 不给 `gcos_app`、无动态 SQL。**B 的最小集（outbox 全 family、`gcos_file_scan_claim`、`gcos_platform_report_aggregates`）在当前实现下（owner=`migadmin` + `gcos_app` 有 EXECUTE + 读 GUC）均不满足硬约束 → 现状即 `D001_BYPASS_CONFIRMED`。**

**结论**：qa 的 Q1/Q5 把风险面从「租户跨租户可见」扩展到「平台策略表仅凭 scope 即可见」与「定义者入口可被伪造 GUC 进入业务逻辑」；本决策包 §11.2 的四条闭合判据、§11.5 的 C 组合、§8 的 6 项决策**全部维持且不变**（方向一致，紧迫性上调）。
