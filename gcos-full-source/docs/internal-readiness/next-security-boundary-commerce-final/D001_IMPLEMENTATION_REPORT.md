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
