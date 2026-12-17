# MIGRATION_0066_REPORT — 平台数据库安全边界（D-001）

- 任务书：`GCOS-NEXT-SECURITY-BOUNDARY-AND-COMMERCE-FINAL-CLOSURE-001` §2、§9
- 基线：`delivery/full-source-20261214` HEAD `867b755c4a76f3457416b7932d009c49e75fa76f`；`main` `aeeb3afde795c2aa420bf9b8df99c031f2bffa6c`
- 迁移文件：
  - `infrastructure/db/0066_phase_platform_security_boundary.sql`（Up）
  - `infrastructure/db/0066_phase_platform_security_boundary.down.sql`（Down）
  - 验证脚本：`scripts/next_0066_db_verify.sh`
  - 原始日志：`evidence/db/next_0066_db_verify.log`

## 1. 目标架构（任务书 §2.2）
| 层 | 内容 |
|---|---|
| A 独立数据库身份 | 新增 LOGIN 角色 `gcos_platform_app`（NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE）；与 `gcos_app` 互不成员、不可互相 `SET ROLE`；两角色均非 superuser/bypassrls；密码不写入迁移，由运维 `ALTER ROLE gcos_platform_app PASSWORD :'pw'` 外置设置 |
| B 数据库层强制边界 | 37 条 RLS 策略的平台分支由可伪造的 `app.platform_ops_scope` / `app.platform_context` GUC **改写为** `current_user = 'gcos_platform_app'::name`；平台敏感 SECURITY DEFINER 函数的 EXECUTE 从 `gcos_app`（及 PUBLIC）回收并改授 `gcos_platform_app`；`gcos_ops_outbox_replay_v3` 内部以 `current_user` 判权 |
| C 平台审计 | `ops_audit_entry` 启用 RLS：`gcos_app` 不能 INSERT `actor_scope='PLATFORM'`、不能 UPDATE/DELETE 审计行；平台审计由 `gcos_platform_app` 写入；审计保留真实 `actor_id/request_id` |

**威胁模型边界（明确声明）**：该边界用于阻断"普通 `gcos_app` 凭据失陷后的平台权限提升"；**不**声称能抵御平台专用凭据 `gcos_platform_app` 自身失陷，也不声称解决租户级 GUC 隔离或 superuser 属主函数问题。

## 2. 0066 Up 内容（按实际落盘）
1. `CREATE ROLE gcos_platform_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION`（幂等守卫）。
2. 角色成员关系：`REVOKE gcos_platform_app FROM gcos_app`（防御性）。
3. 权限基线：平台角色获得 public schema usage、平台所需表 SELECT/INSERT/UPDATE 与函数 EXECUTE（具体清单见 Up 文件注释/`next_0066_db_verify.sh` 断言）。
4. RLS：把 35 条 `app.platform_ops_scope` + 2 条 `app.platform_context` 的判据改写为 `current_user = 'gcos_platform_app'::name`；改写后 `pg_policies` 引用平台 GUC 的条数必须为 **0**。
5. 函数：`gcos_ops_outbox_replay_v3` 体内改为校验 `current_user = 'gcos_platform_app'`；回收 `gcos_app` 对 outbox v3 family、`gcos_ops_outbox_mark`、`gcos_file_scan_claim`、`gcos_platform_report_aggregates` 的 EXECUTE 并改授 `gcos_platform_app`；**认证/会话函数（`gcos_platform_resolve_session/create_session/revoke_session/role_for_user/require/role_permissions`）保留给 `gcos_app`**（PlatformGuard 以 SECURITY DEFINER 入口解析会话）。
6. `ops_audit_entry`：ENABLE RLS + SELECT(true) / INSERT 边界（`actor_scope <> 'PLATFORM' OR current_user='gcos_platform_app'`）/ UPDATE、DELETE 拒绝。
7. 未修改 0001–0065。

## 3. Down 语义
- 还原 37 条策略的 GUC 表达式（含 `mfa_recovery_request`、`reporting_metric_snapshot` 两条使用 `app.platform_context` 的还原）；
- 还原函数 EXECUTE 授权、恢复 replay 函数原体；
- 移除 `ops_audit_entry` 边界策略并 DISABLE RLS；
- 撤销给 `gcos_platform_app` 的表/函数授权。
- **已知说明**：`DROP ROLE` 在同集群其他库仍持有该角色授权时会被 PostgreSQL 阻止，脚本会保留角色并输出 `NEXT_0066_DOWN_ROLE_RETAINED` 提示（本隔离容器内存在其它测试库如此）；单库环境可正常删除。

## 4. 隔离 PG16 验证结果（真实执行）
- 应用顺序：0001..0066 共 **68 个** UP，**fail=0**（注意 `0014a_*` 排序 rank=2、`*quote_access_write.patch*` rank=1）。
- **脚本 `scripts/next_0066_db_verify.sh`（db-lead 最终版，34,771 B）真实运行：`SUMMARY PASS=108 FAIL=0`，exit 0**（原始日志 `evidence/db/next_0066_db_verify.log`；含 Up/Down/ReUp、0056 Down 兼容、审计边界、S1–S12 断言、策略/ACL 快照 diff）。
- 脚本断言要点（原始日志）：
  - 平台 GUC 策略残留 = **0**；`current_user=gcos_platform_app` 策略 = 37（+审计边界策略）
  - `gcos_platform_app`：LOGIN、NOSUPERUSER、NOBYPASSRLS；非 `gcos_app` 成员
  - **S1** `gcos_app` 无上下文读 `ops_task` = 0 行
  - **S2/S3** `gcos_app` 伪造 `app.platform_ops_scope='1'` + `app.platform_actor_id`：`ops_task` = 0 行、`ops_outbox_entry` = 0 行
  - **S4** `gcos_app` `SET ROLE gcos_platform_app` → `permission denied to set role`
  - **S5** `gcos_app` EXECUTE `gcos_ops_outbox_replay_v3` = false；`gcos_file_scan_claim` = false
  - **S6** `gcos_platform_app` 读 `ops_sla_rule` = 7 行；`gcos_platform_app` 有 replay_v3 EXECUTE 权限
  - **S11** `SET LOCAL` 后新事务读 `ops_task` = 0（GUC 无残留）
  - 审计：`gcos_app` INSERT `actor_scope='PLATFORM'` → `row-level security policy` 拒绝；`gcos_app` INSERT `actor_scope='MERCHANT'` 允许；`gcos_platform_app` INSERT PLATFORM 审计允许；`gcos_app` UPDATE 审计被拒
  - Down：还原 37 条 GUC 策略、gcos_app replay EXECUTE 恢复 true、`ops_audit_entry` RLS 关闭；ReUp 后 gcos_app EXECUTE 再次为 false
- 手工冒烟比对（同一批探针，独立于脚本）：结论与上表一致。
- **重要口径更正**：上一轮 qa 的 `ops_sla_rule` 7 行"仅 scope 即可见"并非 GUC 越权证据 —— `ops_sla_rule` 本身有 `ops_sla_rule_read` SELECT 策略 `USING (true)`（SLA 规则表对任意角色可读）。真正越权证据是 `gcos_app` 以伪造 GUC 可进入 `gcos_ops_outbox_replay_v3` 函数体（已由函数 EXECUTE 回收 + `current_user` 判权修复）。本报告如实更正。

## 5. 应用层闭环（backend-lead 落盘，已核对使用）
- `apps/api/src/db/platform-database.module.ts`：`PLATFORM_DATABASE_URL` 缺失/空白 → 抛 `PLATFORM_DATABASE_URL_REQUIRED`（**无共享池回退**）；拒绝 postgres/superuser/bypassrls 角色；要求连接用户名严格为 `gcos_platform_app`（否则 `PLATFORM_DATABASE_URL_ROLE_FORBIDDEN`）；`isPlatformPoolFallback()` 恒 false。
- 已切 `PLATFORM_DATABASE_POOL`：`ops/persistence/postgres-ops-read.store.ts`、`postgres-ops-repositories.ts`、`postgres-ops-store.ts`、`ops/ops-task.service.ts`、`ops/feature-flag/postgres-feature-flag.repository.ts`、`ops/adapters/postgres-outbox-writer.ts`、`providers/adapters/postgres-webhook-audit.store.ts`（平台路径）；以及 media 侧 `platform-media.controller.ts`、`media-public-tracking.service.ts`、`media.module.ts`（`PlatformDatabaseModule` import）。
- 已有：`outbox-worker.service.ts`、`sla.service.ts`、`sla-worker.service.ts`、`file-scan.worker.ts` 注入平台池。
- 实测：缺 `PLATFORM_DATABASE_URL` 启动 API → 进程以 `PLATFORM_DATABASE_URL_REQUIRED` 退出（Nest ExceptionHandler）。
- **尚未处理**：`media/distribution.worker.ts` 仍注入 `DATABASE_POOL`（见 `OPEN_ISSUES_AND_EXTERNAL_BLOCKERS.md`），在 0066 生效后会因 RLS 读不到跨租户任务；需后续改为平台池（本轮未完成，不宣称 PASS）。

## 6. 迁移账本 / 冻结边界
- 未修改权威 Ledger；未执行生产 Migration；0066 仅在隔离 PG16 scratch 库验证。
- 0001–0065 未修改；三冻结文件哈希未变（`session.guard ae4ce7cd…`、`platform.guard 1f2cf6c2…`、`payment-state-machine b2eb4b06…`）。
