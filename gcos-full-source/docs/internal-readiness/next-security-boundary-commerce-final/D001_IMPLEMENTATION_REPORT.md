# D001_IMPLEMENTATION_REPORT — 0066 平台 DB 信任边界落地记录（**骨架 / 待各组回报补齐**）

- 任务：GCOS-NEXT-SECURITY-BOUNDARY-AND-COMMERCE-FINAL-CLOSURE-001
- 作者：security-lead
- 基线：远端 `delivery/full-source-20261214` = `867b755c`，`main` = `aeeb3afd`（team-lead 给定）
- 当前状态（2026-12-16T07:52Z 实测磁盘）：**Migration 0066 尚未出现在 `infrastructure/db/`**（`ls` 仅到 `0065_phase_platform_media_read_permission.sql`）；`apps/api/src/db/platform-database.module.ts` mtime 仍为 12-16 11:48（上一阶段版本，见 §3 现状）；因此本文件为**骨架**，凡标 `【待 0066 落地后填】` 的项在 Migration/后端代码落盘后按实测回填，**不回填不写 PASS，不编造数字**。
- 独立审计基线（0065 状态，security-lead 自测）：`evidence/db_role_rls_audit_pre0066.log`（脚本 `scripts/next_security_audit_guard.sh`，隔离 PG16 scratch 库 `gcos_sec_audit_*`，67 个 UP 文件 FAIL=0，结束已 DROP）。

---

## 1. 0066 实际内容【待 0066 落地后填】

| 项 | 预期（D-001 方案 C 的 A 骨架 + B 最小集） | 实际（待填） | 证据（文件:行号） |
| --- | --- | --- | --- |
| 新平台登录角色 | `gcos_platform_app`：`LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION`（口令不入 SQL） | 【待填】 | — |
| 两角色互不成员 | `gcos_app` 不是 `gcos_platform_app` 成员（`pg_has_role(...)=false`），且 `gcos_platform_app` 不是 `gcos_app` 成员 | 【待填】 | — |
| RLS 判据函数 | `gcos_is_platform_db_role()`（`current_user='gcos_platform_app'`，或等价 `pg_has_role`） | 【待填】 | — |
| RLS policy 变更清单（平台分支 GUC → DB 角色） | 基线 35 条含 `platform_ops_scope` 的策略 + 2 条含 `platform_context` 的旧式策略（见 `DB_ROLE_AND_RLS_AUDIT.md` §5）；逐表/逐策略列出替换前后 | 【待填】 | — |
| 平台函数 EXECUTE 变更 | outbox v3 family（claim/renew/complete/fail/dead_letter/replay_v3）、`gcos_file_scan_claim`、`gcos_platform_report_aggregates`：`REVOKE EXECUTE FROM gcos_app`、`GRANT EXECUTE TO gcos_platform_app` | 【待填】 | — |
| 表权限变更 | `gcos_app` 对平台面表写权的 `REVOKE` 清单；`gcos_platform_app` 的 `GRANT` 清单（最小集） | 【待填】 | — |
| SECURITY DEFINER owner 收口 | 16 个 `migadmin`-owned 是否迁出（若 0067 未做，如实标未闭合） | 【待填】 | — |
| `ops_audit_entry` 平台审计伪造 | 基线实测：`gcos_app` 可 `INSERT ops_audit_entry(actor_scope='PLATFORM',…)`（pre-0066 **P5=1 行成功**，见 `DB_ROLE_AND_RLS_AUDIT.md` §8）；0066 是否收口【待填】 | 【待填】 | — |

## 2. 平台池 fail-closed 改动【待 backend-lead 落盘后填】

预期（`apps/api/src/db/platform-database.module.ts`）：
- 未配置 `PLATFORM_DATABASE_URL` 时 **直接 fail-closed**（不再回落共享池）—— 基线为 `fallback_to_shared_pool=true` 回落；
- 自建池 `max 5 / idle 30s`；拒绝 `postgres`/`superuser` 角色名与 `options=superuser|bypassrls`；
- 启动/连接自检：连接角色必须为 `gcos_platform_app`（否则拒绝启动或服务 503）。

| 检查项 | 预期 | 实际（待填，文件:行号） | 实测 |
| --- | --- | --- | --- |
| 缺少 `PLATFORM_DATABASE_URL` 的行为 | fail-closed（503 / 拒绝启动），非回落 | 【待填】 | 【待填】 |
| 连接角色断言 | `current_user = 'gcos_platform_app'` | 【待填】 | 【待填】 |
| `pool.on('error')` 监听 | 有 | 【待填】 | 【待填】 |
| 单元测试 | `platform-database.module.test.ts` 覆盖 fail-closed | 【待填】 | 【待填】 |

## 3. 基线状态（0066 落地前，security-lead 实测 07:51Z，供对照）

| 项 | 基线值（0065 状态） | 来源 |
| --- | --- | --- |
| `gcos_platform_app` 角色 | **不存在**（`ROLE_ABSENT`） | `db_role_rls_audit_pre0066.log` §2/§3 |
| `gcos_app` 属性 | `super=f bypassrls=f login=t inherit=t`；不继承任何角色 | §2/§3 |
| `pg_auth_members`（gcos_*） | 仅 2 条：`gcos_financial_platform_app←gcos_financial_platform_reader`、`gcos_refund_platform_app←gcos_refund_platform_reader` | §3 |
| RLS / FORCE | 158 个表：122 `ENABLE+FORCE`、0 `ENABLE 无 FORCE`、**36 无 RLS** | §4 |
| policy 总数 / 含 `platform_ops_scope` / 含 `platform_context` / 含 DB 角色判据 | 126 / **35** / **2** / **0** | §5 |
| 仍引用任何平台 GUC 的 distinct 表 | **36 张**（account_lifecycle…reporting_metric_snapshot，清单见 §5） | §5 |
| SECURITY DEFINER | 总数 **117**；缺固定 `search_path` **0**；`gcos_app` 可执行 **103**；`public` 可执行 **0**；owner：`migadmin` **16**、`gcos_refund_owner` 25、`gcos_platform_definer_rls` 20… | §6 |
| `gcos_app` 表权限（159 关系） | SELECT 130 / INSERT 125 / UPDATE 73 / **DELETE 31** | §7 |
| 探针 P1（`gcos_app` 仅 `SET LOCAL app.platform_ops_scope='1'`） | `ops_sla_rule` **7 行**（平台策略表仅 scope 即见）；`ops_sla_instance` 0 行 | §11 |
| 探针 P4（outbox v3 family + `gcos_file_scan_claim`） | `gcos_app` EXECUTE **全部 true** | §11 |
| 探针 P5（`gcos_app` 写 `actor_scope='PLATFORM'` 审计） | **成功插入 1 行**（`ops_audit_entry` 无 RLS、`gcos_app` 有 INSERT） | §11 |
| 平台权限矩阵 | OWNER 21 / ADMIN 20 / SUPPORT 13 / VIEWER 8 / SRE 7 | §10 |

## 4. 平台控制器改走平台池的证据【待 backend-lead / media-backend 落盘后填】

| 控制器/服务 | 基线（0065 时） | 期望 | 实际（待填，文件:行号） |
| --- | --- | --- | --- |
| `ops/platform-automation.controller.ts`、`ops/platform-ops.controller.ts`（SLA/Outbox） | 经 `DATABASE_POOL` + 双 GUC | 经 `PLATFORM_DATABASE_POOL`，不再设 `app.platform_ops_scope` | 【待填】 |
| `media/platform-media.controller.ts`（8 条只读路由） | 经 `DATABASE_POOL` + 平台 GUC | 经 `PLATFORM_DATABASE_POOL` | 【待填】 |
| 公开 slug / tracking（`media` 公开读取） | 共享池 | 平台池或受控只读 | 【待填】 |
| 4 个 Worker（SLA、Outbox、File scan、Media Distribution） | SLA/Outbox/File scan 已注入 `PLATFORM_DATABASE_POOL`；**Media Distribution 仍共享池 + `withPlatformContext`**（上轮实测） | 全部平台池；无回落 | 【待填】 |
| 其它平台上下文写点（`ops-task.service.ts`、`feature-flag`、`webhook-audit store`、`postgres-identity.repository.ts`、`ops-context.ts`、`sla.service.ts`） | 写双 GUC | 改平台池+actor-only 归因（GUC 不再作授权） | 【待填】 |

## 5. 12 个验收场景逐项实测结果（**待各组日志到位后回填；不回填不写 PASS**）

> 说明：12 个场景编号/口径以 team-lead 任务书或 db-lead 0066 验收脚本为准；当前磁盘尚无 0066 与对应验收日志，下列为占位行，逐项标注来源日志（db-lead / backend-lead / qa-lead 原始文件）与实测时间。

| # | 场景（待对齐任务书口径） | 预期 | 实测结果（来源日志） | 结论 |
| --- | --- | --- | --- | --- |
| 1 | 0066 Up / Down / ReUp 幂等，ACL 快照 diff=0 | 通过 | 【待 db-lead 日志】 | 【待填】 |
| 2 | `gcos_platform_app` 属性（NOSUPERUSER NOBYPASSRLS LOGIN） | 符合 | 【待填】 | 【待填】 |
| 3 | 两角色互不成员；`gcos_app` `SET ROLE gcos_platform_app` 失败 | 42501 | 【待填】 | 【待填】 |
| 4 | `gcos_app` 自设双 GUC → 平台表 0 行（不再命中平台分支） | 0 行 | 【待填】 | 【待填】 |
| 5 | `gcos_app` 对 outbox v3 / `gcos_file_scan_claim` 无 EXECUTE | false | 【待填】 | 【待填】 |
| 6 | `gcos_platform_app` 可执行平台函数、可见跨租户平台数据 | 允许 | 【待填】 | 【待填】 |
| 7 | 平台池缺 `PLATFORM_DATABASE_URL` → fail-closed（不回落共享池） | 503/拒启 | 【待填】 | 【待填】 |
| 8 | 商户/买家 API 不回归（`DATABASE_POOL` + `withTenant` 正常） | 全绿 | 【待填】 | 【待填】 |
| 9 | 平台 API（outbox/SLA/media/自动化）经平台池工作正常 | 全绿 | 【待填】 | 【待填】 |
| 10 | 4 个 Worker 经平台池运行；Media Distribution 不再走共享池 | 通过 | 【待填】 | 【待填】 |
| 11 | `gcos_app` 不能写 `actor_scope='PLATFORM'` 审计；平台审计含真实 actor/request_id | 拒绝/正确 | 【待填】 | 【待填】 |
| 12 | 连接池隔离（并发/归还后无 GUC 残留、无跨池污染） | 通过 | 【待填】 | 【待填】 |

## 6. 未决问题（当前）

1. **0066 未落盘**（`infrastructure/db/` 仅到 0065）→ 本报告 §1/§5 全部待填。
2. **`ops_audit_entry` 平台审计伪造（pre-0066 实测可写）**：`gcos_app` 有 INSERT 且该表无 RLS，探针 P5 成功插入 `actor_scope='PLATFORM'` 行。若 0066 未处理，建议随 0066/0067 收口（`REVOKE INSERT ON ops_audit_entry FROM gcos_app` + 平台池/定义者函数写入，或加 RLS 策略限制 `actor_scope`）。已向 db-lead/team-lead 提出。
3. **16 个 `migadmin`-owned SECURITY DEFINER**：pre-0066 仍在（含 outbox 全 family、`gcos_file_scan_claim`、`gcos_platform_report_aggregates`）→ 是否在本轮 0067 处理待 team-lead 确认。
4. 36 个无 RLS 关系、31 张 `gcos_app` 可 DELETE、12 条旧式/2 条 `platform_context` 策略：是否随 0066 处理待回填（见 `DB_ROLE_AND_RLS_AUDIT.md`）。

---

## 7. 0066 落盘后回填（2026-12-17；**本节覆盖上文 §1–§5 的占位，未提的项仍为 OPEN**）

### 7.1 0066 实际内容（文件级核验）

| 项 | 实际 | 证据 |
| --- | --- | --- |
| Migration 文件 | `infrastructure/db/0066_phase_platform_security_boundary.sql`（22,097 B，SHA256 `6b3360d5e4eb5f8aa71878da6654d765ccde611fd4100707e8feb543b8eaf15b`）与 `.down.sql`（12,861 B，`a42aecba2714403a8be8bba2ad712a12dfb155cae9966c533e523a73910857f9`） | 本人 `sha256sum` 核验（与 db-lead 报告一致） |
| 建角色 | `:67 CREATE ROLE gcos_platform_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION`；SQL 中无口令 | 0066:67；本人 AFTER 实测 `gcos_platform_app super=f bypassrls=f login=t replication=f` |
| 角色继承 | 无 `GRANT gcos_platform_app TO gcos_app`；AFTER 实测 `pg_has_role('gcos_app','gcos_platform_app','MEMBER')=false`、gcos_app 直连 `SET ROLE gcos_platform_app` → `permission denied` | 0066；`evidence/db_role_rls_audit_post0066.log` §2/§3/P3 |
| RLS 策略改写 | 本人 AFTER 实测：含 `platform_ops_scope` 的策略 **35→0**、`platform_actor_id` **35→0**、`platform_context` **2→0**；含 DB 角色判据 **0→39**；distinct 引用平台 GUC 的表 **35→0**；`ops_audit_entry` 加入 `ENABLE+FORCE RLS` | `evidence/db_role_rls_audit_post0066.log` §4/§5；`DB_ROLE_AND_RLS_AUDIT.md` §10 |
| 函数 EXECUTE 变更 | 0066:313-315 以 `EXECUTE format` 批量 `REVOKE EXECUTE … FROM gcos_app`/`FROM PUBLIC`、`GRANT EXECUTE … TO gcos_platform_app`；AFTER 实测 `gcos_app` 可执行 SECURITY DEFINER **103→92（−11）**，`gcos_platform_app` **11**；B 最小集 7 个函数（outbox v3 ×6 + `gcos_file_scan_claim`）`gcos_app=false` / `gcos_platform_app=true` | 0066:313-315；本人 AFTER §6/P4 |
| 表权限变更 | `ops_outbox_delivery_attempt`：`REVOKE INSERT, UPDATE … FROM gcos_app`（0066:367），AFTER 实测 I/U=false；`gcos_app` DELETE 表数 **31→19**（收紧 12 张）；`gcos_platform_app` S/I/U = 45/44/26、DELETE=0 | 0066:367；本人 AFTER §7/P6 |
| 平台审计写入 | `ops_audit_entry ENABLE+FORCE RLS`（0066:402-403）；`ops_audit_entry_insert_scope`/`select_scope` = `actor_scope <> 'PLATFORM' OR current_user='gcos_platform_app'::name`（:406-414）；`ops_audit_entry_no_update`（USING false + WITH CHECK false，:416-420）/ `ops_audit_entry_no_delete`（USING false，:422-424） | 0066:402-424；本人 AFTER §8/P5 |
| db-lead 验收 | `evidence/db/next_0066_db_verify.log`：**PASS=108 FAIL=0 END_UTC=2026-12-17T06:38:05Z** | db-lead 原始日志；本人未重复投入其断言数 |
| 未覆盖（仍 OPEN） | `migadmin`-owned SECURITY DEFINER **16→16**；`gcos_app` DELETE 表 19；无 RLS 关系 35；`gcos_reconciliation_case_list_v2`（owner `gcos_financial_owner`）仍为 `gcos_app` 可执行且函数体读平台 GUC | 本人 AFTER §6/§10.4 |
| Down / ReUp | db-lead 报告 ACL 快照 diff=0、126 条策略文本 diff=0、ReUp 幂等；共享容器旧草稿库（`gcos_lead_0066` 等）会使 Down 保留角色对象并 NOTICE——**本人未执行 Down**（纪律：不改 Migration/不销毁他人 scratch 库） | db-lead `MIGRATION_0056_0066_REPORT.md` / `DB_ROLE_AND_RLS_AUDIT_0066_DB_EVIDENCE.md` |

### 7.2 平台池 fail-closed 改动（backend-lead 已落盘，实测代码核对）

| 检查项 | 实际（文件:行号） | 结论 |
| --- | --- | --- |
| 无回落 | `apps/api/src/db/platform-database.module.ts:8-15` 注释明确无 shared-pool fallback；`:71 return { pool: createPool(url), fallbackToSharedPool: false }`；`:36` `resolvePlatformPool` 缺 env/空值 → `throw new Error('PLATFORM_DATABASE_URL_REQUIRED')`（`:47`）；非法协议/URL → `:54,:57`；特权角色名 → `:62,:65`；`options=superuser|bypassrls` → `:65`；**连接角色必须为 `gcos_platform_app`（`:28` 常量、`:68-69` `role !== PLATFORM_DB_ROLE → PLATFORM_DATABASE_URL_ROLE_FORBIDDEN`）** | **PASS**（静态核对） |
| Provider 启动即解析 | 同文件 `:110-118` `provide: PLATFORM_DATABASE_POOL` 的 `useFactory` 调 `resolvePlatformPool(process.env).pool`（`:112` 注释 fail-closed at bootstrap） | PASS（静态） |
| 事务本地 / GUC 生命周期 | 同文件 `:76-102` `withPlatformContext`：actor 为空即拒（`:88`），异常 ROLLBACK（`:100`），`finally release`；两个 GUC 仍 `set_config(...,true)`（仅审计归因） | PASS（静态 + 单测） |
| 单测覆盖 | `apps/api/src/db/platform-database.module.test.ts:50`（URL 缺失 fail-closed）、`:54`（空白 URL）、`:60`（有效平台 URL）、`:72`（拒绝 gcos_app）、`:81,:90`（非法协议/格式）、`:96,:105`（拒绝 superuser/BYPASSRLS）、`:117`（永不返回共享池）、`:130-182`（GUC 事务本地/回滚/释放/无残留） | 见 §7.5 复验 |
| 消费面 | `grep -rl PLATFORM_DATABASE_POOL apps/api/src` 非测试文件 **17 个**，关键：ops-task.service.ts:115、feature-flag.repository.ts:94、outbox-worker.service.ts:176、sla-worker.service.ts:53、outbox-writer.ts:51、ops-store.ts:110、ops-read.store.ts:127、ops-repositories.ts:157/318/402/457/512/591/629、file-scan.worker.ts:48、identity.repository.ts:299、media.repository/worker、platform-media.controller.ts:39、media-public-tracking.service.ts:56、distribution.worker.ts:320 | PASS（改造已落盘） |

### 7.3 平台控制器 / Worker 改走平台池的证据（逐文件）

- `apps/api/src/media/platform-media.controller.ts:6,25-27,39`（导入 `PLATFORM_DATABASE_POOL`；注释「Every query runs on the DEDICATED PLATFORM_DATABASE_POOL (platform role, 0066) inside withPlatformContext()」；构造函数注入平台池）；8 条只读路由仍 `@RequirePlatform('platform:ops:media:read')`（见 `RBAC_API_CONTRACT_REPORT.md` §3 5c）。
- `apps/api/src/media/distribution.worker.ts:4,72,320`（导入平台池；`:72` 注释「Every transaction runs on the DEDICATED PLATFORM_DATABASE_POOL (0066 platform…)」；`:320` 构造注入）→ Media Distribution Worker **已由上一轮的共享池改为平台池**。
- `apps/api/src/media/media-public-tracking.service.ts:4,36,56`（公开 slug 查询走平台池；仅只读）。
- `apps/api/src/ops/outbox-worker.service.ts:6,176`（注入平台池 + `isPlatformPoolFallback` 判定）；`sla-worker.service.ts:3,53`（同上）；`files/file-scan.worker.ts:7,48`；`identity/postgres-identity.repository.ts:5,299`（平台复核走平台池）。
- 其它平台服务/仓储：`ops/ops-task.service.ts:4,115`、`ops/feature-flag/postgres-feature-flag.repository.ts:4,94`、`ops/adapters/postgres-outbox-writer.ts:3,51`、`ops/persistence/postgres-ops-store.ts:6,110`、`postgres-ops-read.store.ts:3,127`、`postgres-ops-repositories.ts:3,157/318/402/457/512/591/629`。
- **HTTP 端到端**（平台 API 成功、商户 API 拒绝）由 backend-lead / qa-lead 独立验收；本节只给静态证据与 DB 侧断言，不代替其 PASS。

### 7.4 12 个验收场景逐项结果（team-lead §2.4 原文口径）

> 标注规则：`PASS`（本人 DB 直连实测或代码行号静态核对）/ `PARTIAL`（有例外，已列明）/ `NOT_RUN_BY_ME`（应由 backend/qa 的 HTTP 原始日志验收，未拿到前不写 PASS）。DB 数字全部来自 `evidence/db_role_rls_audit_post0066.log`（START 2026-12-17T10:59:23Z，68 个 UP FAIL=0）与保留库 `gcos_sec_probe_rule` 的直连补测。

| # | 场景 | 本人实测 / 证据 | 结论 |
| --- | --- | --- | --- |
| 1 | `gcos_app` 直接读取平台敏感表：拒绝 | gcos_app 直连：`ops_task`、`ops_outbox_entry`、`ops_sla_instance`、`ops_audit_entry`、`platform_feature_flag`、`ops_platform_setting`、`ops_platform_user`、`provider_webhook_audit`、`reporting_metric_snapshot`、`media_distribution` 全部 **0 行**；**例外**：`ops_sla_rule`=7、`media_channel_provider`=3，源于早于 0066 就存在的 `USING true` SELECT 策略（`0058:239-240`、`0060:122-123`），非 GUC 伪造 | **PARTIAL**（核心平台表 PASS；两表例外需业务判定是否属"敏感"） |
| 2 | `gcos_app` 伪造平台 scope GUC：拒绝 | 仅 `scope='1'` 时 `ops_sla_rule`=7（由 read-all 策略造成，**不设 GUC 同为 7**）、`ops_sla_instance`=0；含 `platform_ops_scope` 的 policy 35→0；平台核心表不可见 | **PASS**（GUC 不再打开平台分支） |
| 3 | `gcos_app` 伪造 actor_id：拒绝 | scope+actor 与仅 scope 结果相同（7/0），actor_id 无授权增益；含 `platform_actor_id` 的 policy 35→0 | **PASS** |
| 4 | `gcos_app` 尝试 SET ROLE：拒绝 | gcos_app 直连 `SET LOCAL ROLE gcos_platform_app` → `ERROR: permission denied to set role "gcos_platform_app"`；`pg_has_role(...)=false` | **PASS** |
| 5 | `gcos_app` 调用平台敏感 SECURITY DEFINER 函数：拒绝 | outbox v3 ×6 + `gcos_file_scan_claim`：`gcos_app_exec=false` / `gcos_platform_app_exec=true`；`gcos_app` 可执行 SECURITY DEFINER 103→92（−11） | **PASS**（B 最小集）；残余 `gcos_reconciliation_case_list_v2`（非最小集）见 §7.5 |
| 6 | `gcos_platform_app` 在授权范围内访问：成功 | gcos_platform_app 直连：非超级用户/非 BYPASSRLS；`INSERT ops_audit_entry(actor_scope='PLATFORM', actor_id='real-platform-actor',…)` 成功（事务内回滚）；平台函数 EXECUTE=true；表权 S45/I44/U26 | **PASS**（DB 侧；scratch 库无平台业务数据，行数全 0 不作为失败） |
| 7 | `gcos_platform_app` 超出授权范围访问：拒绝 | gcos_platform_app 直连 `SELECT count(*) FROM public.product` → `permission denied for table product`；DELETE 权限 0 | **PASS** |
| 8 | 平台 API 正常认证后执行平台操作：成功 | 静态：平台控制器类级 `PlatformGuard` + 路由 `@RequirePlatform`（`RBAC_API_CONTRACT_REPORT.md` §3 5a–5d）；平台服务均已走平台池（§7.3）。**HTTP 实测须由 backend/qa 日志确认** | **NOT_RUN_BY_ME**（DB/静态证据齐备，未拿到 HTTP 原始日志前不写 PASS） |
| 9 | 普通商户 API 尝试调用同一平台操作：拒绝 | DB 侧：商户用 `gcos_app`，不具平台表/函数权限（场景 1/4/5）；`@RequirePlatform` 会拒绝无平台会话者（`platform.guard.ts:69,84,95`）。**HTTP 实测须由 backend/qa 日志确认** | **NOT_RUN_BY_ME**（同上） |
| 10 | 两个连接池并发工作：不得发生身份上下文串用 | `platform-database.module.ts:8-15,71`（无回落）+ `platform-database.module.test.ts:117`（永不返回共享池）、`:182`（复用连接不继承上一事务上下文）；双池物理隔离 | **PASS_WITH_GAPS**（代码/单测层；并发 HTTP 集成测试待 qa） |
| 11 | 连接复用、事务回滚、连接释放后重新借用：不得残留身份 | `platform-database.module.test.ts:131,150,161,167,175,182`（事务本地双 GUC、异常回滚清空、always release、reuse 无残留）；0066 后 GUC 仅审计归因不再授权 | **PASS**（单测层；DB 侧已无授权依赖） |
| 12 | 平台操作审计必须能追溯到真实操作者 | `gcos_app` INSERT `actor_scope='PLATFORM'` → RLS 拒绝（P5）；`gcos_app` 读 PLATFORM 行=0（P5c）；`gcos_platform_app` INSERT PLATFORM 成功且 `actor_id` 由其提供；Controller `platform-automation.controller.ts:90-97` 取 `req.platform.userId/role` 与 `requestId` 传入 replay（不取 body）；审计 append-only（`ops_audit_entry_no_update/no_delete`，0066:416-424） | **PASS**（DB + 静态；真实平台会话 → 审计 actor/request_id 的端到端断言待 qa） |

### 7.5 终态仍 OPEN / PENDING（不得写 PASS）

| 项 | 状态 | 说明 |
| --- | --- | --- |
| `migadmin`-owned SECURITY DEFINER **16 个** | **OPEN（未覆盖）** | 含 outbox 全 family、`gcos_file_scan_claim`、`gcos_platform_report_aggregates`；owner 仍超级用户，需后续硬化 |
| `gcos_reconciliation_case_list_v2` | **OPEN（残余）** | owner `gcos_financial_owner`，`gcos_app` 可执行且函数体读平台 GUC；非 B 最小集但属"定义者函数读 GUC"残余面 |
| `gcos_app` DELETE 表 **19** 张 / 无 RLS **35** 关系 | **OPEN（P1）** | 31→19 已收紧 12 张；剩余为逐表业务需要，待下表收口 |
| 2 条 `USING true` 全域读策略（`ops_sla_rule`、`media_channel_provider`） | **PARTIAL / 待决策** | 早于 0066 存在，非 GUC 绕过；若列入"平台敏感表"需 db-lead 改策略 |
| 验收 8/9/10（HTTP 端到端） | **NOT_RUN_BY_ME** | 待 backend-lead / qa-lead 原始日志引用；未拿到不写 PASS |
| 004 判据的应用层部分（不回落共享池） | **PASS（静态+单测）** | 真实 env 缺失场景的平台 API 503 断言待 qa HTTP 日志 |
