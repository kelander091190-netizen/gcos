# MIGRATION 0056–0066 REPORT（平台数据库安全边界收口）

- 任务：`GCOS-NEXT-SECURITY-BOUNDARY-AND-COMMERCE-FINAL-CLOSURE-001`（A 组 / Database Architect，D-001 平台数据库信任边界 P0）
- 范围：新增 `infrastructure/db/0066_phase_platform_security_boundary.sql` 与 `.down.sql`、`scripts/next_0066_db_verify.sh`；未改 0001–0065、未改权威 Ledger、未做 Git、未碰生产、未改 `apps/**`
- 证据：隔离 PG16 `gcos-phaseE-remediation-pg16`，全部在 PID 唯一 scratch 库执行，结束已 DROP

---

## 1. 交付物（字节 / SHA-256）

| 文件 | 字节 | SHA-256 |
|---|---:|---|
| `infrastructure/db/0066_phase_platform_security_boundary.sql` | 22097 | `6b3360d5e4eb5f8aa71878da6654d765ccde611fd4100707e8feb543b8eaf15b` |
| `infrastructure/db/0066_phase_platform_security_boundary.down.sql` | 12861 | `a42aecba2714403a8be8bba2ad712a12dfb155cae9966c533e523a73910857f9` |
| `scripts/next_0066_db_verify.sh` | 34267 | `ff607948723d185584493171f0b47f5a09867a9b4a3b100a0c8b6618c9b3fee2` |
| `docs/internal-readiness/next-security-boundary-commerce-final/evidence/db/next_0066_db_verify.log` | — | RUN2 最终日志（PASS=108 / FAIL=0 / EXIT=0） |
| `…/evidence/db/next_0066_db_verify_RUN1_HARNESS_ASSERT_DEFECTS.log` | — | RUN1 留档（PASS=99 / FAIL=8，均为脚本断言缺陷，见 §5） |
| `…/evidence/db/ACL_SNAPSHOT_AFTER_0066.txt`、`ACL_SNAPSHOT_AFTER_0066_DOWN.txt` | — | 0066 后 / Down 后 ACL 快照 |

> 说明：会话中途磁盘上曾有一份 14:27 的旧版 0066 草稿（由本任务早期的仓促版本产生）。它有三处不可接受的问题，已被最终版整体替换：① replay_v3 用 `current_user` 做 SECURITY DEFINER 判据（函数内 `current_user` 恒为 owner `migadmin` → replay 永远 403）；② 给 `gcos_platform_app` `GRANT … ON ALL TABLES / ALL FUNCTIONS IN SCHEMA public`（过宽，包含账本与所有业务表）；③ Down 不还原精确的 0065 策略文本、不收回旧函数授权、角色无法在共享集群删除时整个 Down 回滚。最终版逐项修正，见 §2/§3。

---

## 2. 0066 Up 做了什么（按文件顺序）

### 2.1 独立数据库身份
- 新登录角色 `gcos_platform_app`：`LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION`（`pg_roles` 守卫；已存在时只做 `ALTER ROLE … ` 加固属性；**不设密码**）。
- 防御性 `REVOKE gcos_platform_app FROM gcos_app; REVOKE gcos_app FROM gcos_platform_app;`（PostgreSQL 对不存在的成员关系只给 WARNING）。
- `GRANT USAGE ON SCHEMA public TO gcos_platform_app`。
- 密码 provisioning（**SQL 文件内无任何密码**）：
  ```bash
  # 隔离 PG16 容器（本地 trust）：无需密码，psql -U gcos_platform_app 直接可登录（已验证）
  # 非 trust 环境 / 部署 / CI：
  psql -v ON_ERROR_STOP=1 -v pw="$GCOS_PLATFORM_APP_PASSWORD" -d "$DB" \
       -c "ALTER ROLE gcos_platform_app PASSWORD :'pw';"
  # 交互替代：\password gcos_platform_app
  ```
  连接串 `postgres://gcos_platform_app:<pw>@host:port/db` 配到 `PLATFORM_DATABASE_URL`（`apps/api/src/db/platform-database.module.ts` 已拒绝 postgres/superuser 与 `options=…bypassrls`）。隔离容器里直接 `psql -U gcos_platform_app` 即可（trust 认证），无需设置密码。

### 2.2 平台分支判据：GUC → 数据库角色
- 一条 DO 块遍历 `pg_policies`，对 0065 状态下存储的两种文本做**精确子串替换**并 `ALTER POLICY`：
  - `(current_setting('app.platform_ops_scope'::text, true) = '1'::text) AND (NULLIF(current_setting('app.platform_actor_id'::text, true), ''::text) IS NOT NULL)` → `(current_user = 'gcos_platform_app'::name)`；
  - `current_setting('app.platform_context'::text, true) = '1'::text` → `current_user = 'gcos_platform_app'::name`。
  - 任何未匹配/残留（`platform_ops_scope|platform_actor_id|platform_context`）→ `RAISE EXCEPTION`，不会静默放过。
- **实测计数（隔离库，日志 NOTICE）**：`NEXT_0066 policy rewrite: total=37 (ops_scope=35 platform_context=2) leftover=0`；改写后 `pg_policies` 中仍引用平台 GUC 的策略 **35→0 / 2→0**；引用 `gcos_platform_app` 的策略 **0→37**（另有 2 条 `ops_audit_entry` 新策略，合计 39）。
- 被改写的 37 条策略涉及 36 张表：14 张 `media_*`（含 0063 新增 `media_lead_retention_policy`）、`account_lifecycle(_audit)`、`fee_snapshot`、`file_security_event`(2 条: SELECT/INSERT)、`ops_dispute`、`ops_dispute_evidence`、`ops_platform_setting`、`ops_platform_user`、`ops_sla_rule`、`ops_sla_instance`、`ops_sla_event`(2 条)、`ops_task`、`ops_task_event`、`order_access`、`platform_feature_flag`(+`_scope`/`_event`)、`provider_webhook_audit`、`mfa_recovery_request`、`reporting_metric_snapshot`。
- **额外收口（任务书"所有以 GUC 为平台分支的 RLS"）**：`gcos_identity_platform_review_visible()` 原为纯 GUC 判据（`app.identity_platform_review='1' AND actor_id 非空`），被 9 张 `identity_*` 表策略引用，gcos_app 可伪造 → 改为 `SELECT current_user = 'gcos_platform_app'::name`（仍为 SECURITY INVOKER / STABLE / 固定 search_path，函数签名与 owner 不变）。
- **未改、且不可被 gcos_app 伪造**：`gcos_refund_platform_visible()`、`gcos_financial_platform_visible()`（它们要求 `session_user` 是 `gcos_refund_platform_reader` / `gcos_financial_platform_reader` 的成员，gcos_app 不是）。
- 租户/买家分支全部原样保留（`tenant_id = gcos_tenant_id()`、`buyer_ref = app.user_id` 等）。

### 2.3 函数：授权与判据
- `gcos_ops_outbox_replay_v3(p_id CHAR(26), p_reason TEXT)`：`CREATE OR REPLACE`，签名/返回/owner/search_path 不变；判据改为 **`session_user <> 'gcos_platform_app'::name` → `OPS_OUTBOX_REPLAY_FORBIDDEN` 42501**。
  - **为什么是 `session_user` 而不是 `current_user`**：本函数是 SECURITY DEFINER（owner=migadmin），函数体内 `current_user` 恒为 owner；能区分调用者登录身份的是 `session_user`。gcos_app 既不能登录为 gcos_platform_app，也不能 `SET ROLE` 过去（无成员关系）→ 真实调用者只有平台池。
  - `app.platform_actor_id` 降级为**审计专用**（缺失 → 22023 `OPS_OUTBOX_REPLAY_INVALID`），写入 `ops_audit_entry.actor_id`；`app.platform_actor_role` → `actor_role`；`app.request_id` → `request_id`；`actor_scope='PLATFORM'`、`action='OUTBOX_REPLAY'`、`target=p_id`、`result='REPLAY'`、`created_at=now()`（默认）。
- **EXECUTE 收敛（11 个函数：`gcos_app` → false、`PUBLIC` → false、`gcos_platform_app` → true）**：
  1. `gcos_ops_outbox_claim(text,integer,bigint,bigint)`（0031）
  2. `gcos_ops_outbox_mark(character,text,text,integer,text)`（0031）
  3. `gcos_ops_outbox_claim_v2(text,integer,bigint,bigint)`（0058）
  4. `gcos_ops_outbox_claim_v3(...)`（0061）
  5. `gcos_ops_outbox_renew_v3(...)`（0061）
  6. `gcos_ops_outbox_complete_v3(...)`（0061）
  7. `gcos_ops_outbox_fail_v3(...)`（0061）
  8. `gcos_ops_outbox_dead_letter_v3(...)`（0061）
  9. `gcos_ops_outbox_replay_v3(character,text)`（0061/0066）
  10. `gcos_file_scan_claim(text,integer)`（0059）
  11. `gcos_platform_report_aggregates(text,timestamptz,timestamptz,text)`（0007-era）
- **明确不回收（及原因）**：
  - 认证/会话：`gcos_platform_resolve_session` / `create_session` / `revoke_session` / `role_for_user` / `require` / `role_permissions`——PlatformGuard 在 app 池（gcos_app）上调用，回收会直接打断平台登录；它们只解决"令牌→平台身份"，不授予跨租户数据访问（数据访问由 RLS/表权限决定）。
  - 策略引用函数：`gcos_tenant_id`、`gcos_user_id`、`gcos_identity_platform_review_visible`、`gcos_refund_platform_visible`、`gcos_financial_platform_visible`——回收会让引用它们的策略对 gcos_app 抛 42501。
  - 平台控制台 token 自认证函数：`gcos_platform_dashboard/merchants/orders/stores/products/merchant_detail/audit_list/merchant_review_list/merchant_review_decide/set_tenant_status`、`gcos_refund_platform_get_v2/list_v2`、`gcos_financial_platform_list_events/journals`——函数体先校验平台会话令牌（p_token_hash），不是 GUC 授权；它们继续可由 gcos_app 调，作为兼容面保留；如需全量切平台池可另起 0067。
  - 0058 的 `complete_v2/fail_v2/replay(CHAR26)` 已被 0061 回收，**不**授给 gcos_platform_app（不安全旧入口永久关闭）。
- 实测（`next_0066_db_verify.log`）：11 个函数 `app=false|platform=true`；`gcos_platform_resolve_session` `app=true|platform=false`（刻意未授平台角色）；gcos_app 对 `gcos_tenant_id/gcos_user_id` 仍 `true`。

### 2.4 表权限
- `gcos_platform_app` 的授权范围 = **48 张平台表**（名称以 `ops_` / `platform_` / `media_` 开头，加 `fee_snapshot`、`account_lifecycle`、`account_lifecycle_audit`、`mfa_recovery_request`、`reporting_metric_snapshot`、`file_security_event`、`provider_webhook_audit`、`order_access`），按「复制 gcos_app 在该表上的 SELECT/INSERT/UPDATE 位」授予（日志 `NEXT_0066 platform tables granted: 48`）。**永不授 DELETE / TRUNCATE**（实测该角色在 public 下 DELETE=0、TRUNCATE=0）。
- `ops_outbox_delivery_attempt`：`REVOKE INSERT, UPDATE FROM gcos_app`（保留 SELECT；插入/收尾 = 平台 worker 经平台池，`ON CONFLICT`/APPEND 守卫不变）；`gcos_platform_app` 得 S（继承复制）+ 显式 `GRANT INSERT, UPDATE`。
- `ops_outbox_entry`：**保留 gcos_app 的 SELECT, INSERT**——入箱（enqueue）发生在商户/买家事务内的 producer 路径，撤销会打断下单/售后通知入箱；`gcos_platform_app` 得 SELECT, INSERT（无 UPDATE/DELETE；状态迁移只走 SECURITY DEFINER v3 函数）。
- **DELETE 收紧（12 张，gcos_app 31 → 19）**：`delivery_entitlement`、`identity_case`、`identity_entity`、`identity_kyb_submission`、`identity_person`、`identity_person_relationship`、`merchant_role_permission`、`mfa_enrollment`、`scan_result`、`website_publish`、`website_release`、`website_version`（源码 `apps/api/src` 核对：`DELETE FROM` 仅出现在 `mfa_recovery_code`、`merchant_entity_binding`、`website_theme`、`fee_line`(测试 harness)、`public_store_index`(harness)、`tenant`(harness)，故这 12 张无生产删除路径）。
- **暂留 19 张（业务确实删除，未动）**：`app_session`、`app_user`、`cart`、`cart_item`、`customer_order`、`fee_line`、`file_object`、`membership`、`merchant_entity_binding`、`merchant_profile`、`mfa_recovery_code`、`order_item`、`product`、`public_store_index`、`store`、`tenant`、`website`、`website_page`、`website_theme`。

### 2.5 平台审计写入边界（`ops_audit_entry`）
- 背景（security-lead 0065 状态实测）：表无 RLS、gcos_app 有 S/I；`INSERT … actor_scope='PLATFORM'` 成功 → 商户连接可伪造平台审计。
- 0066：`ENABLE + FORCE ROW LEVEL SECURITY`；4 条新策略：
  - `ops_audit_entry_insert_scope` FOR INSERT：`WITH CHECK (actor_scope <> 'PLATFORM' OR current_user = 'gcos_platform_app'::name)`；
  - `ops_audit_entry_select_scope` FOR SELECT：`USING (actor_scope <> 'PLATFORM' OR current_user = 'gcos_platform_app'::name)`；
  - `ops_audit_entry_no_update` FOR UPDATE：`USING (false) WITH CHECK (false)`；
  - `ops_audit_entry_no_delete` FOR DELETE：`USING (false)`。
- 效果：gcos_app 不能写/读 `actor_scope='PLATFORM'` 行（RLS 拒绝），仍可写/读 `BUYER/MERCHANT/SYSTEM` 行；`gcos_platform_app` 可写/读 `PLATFORM` 行（表权限 S、I 来自复制 gcos_app 位；无 UPDATE/DELETE，且策略第二层禁改删）；未改列、未改数据。
- 表注释更新为边界说明（Down 还原为 `NULL`，0065 状态实测原为 NULL）。

---

## 3. 0066 Down（严格逆序）

1. 删除 4 条 `ops_audit_entry` 策略 → `NO FORCE` + `DISABLE ROW LEVEL SECURITY` → `COMMENT … IS NULL`；
2. 恢复 12 张表的 `DELETE` 给 gcos_app；
3. `ops_outbox_delivery_attempt`：撤销平台角色的 INSERT/UPDATE，恢复 gcos_app 的 INSERT/UPDATE；
4. 对同一 48 张表 `REVOKE ALL PRIVILEGES … FROM gcos_platform_app`；
5. 11 个函数：`REVOKE EXECUTE … FROM gcos_platform_app`、`GRANT EXECUTE … TO gcos_app`（PUBLIC 保持 revoked，与 0065 前一致）；
6. 逐字还原 `gcos_ops_outbox_replay_v3`（0061 GUC 判据版）与 `gcos_identity_platform_review_visible()`（GUC 版）+ 两者原始 `COMMENT`；
7. 37 条策略：用大小写不敏感正则把 `(CURRENT_USER = 'gcos_platform_app'::name)` 还原为 0065 的 `(GUC1) AND (GUC2)` 原文（`mfa_recovery_request`/`reporting_metric_snapshot` 还原为 `platform_context` 原文）；残留即 `RAISE`；
8. `REVOKE USAGE ON SCHEMA public` + `DROP ROLE gcos_platform_app`（捕获 `dependent_objects_still_exist`：若同集群**其它数据库**仍持有该角色授权，则发 NOTICE 保留角色对象，本库已零权限；单库部署时真正删除角色）。

**实测（RUN2）**：
- `ACL snapshot after Down equals pre-0066 state (diff=0)` — **ACL diff = 0**（relacl / proacl / nspacl / 角色属性全集）。
- `policy snapshot after Down equals pre-0066 state (text-exact diff=0)` — **策略文本 diff = 0**（126 条 `pg_policies` 的 qual/with_check 逐字一致）。
- `Down: zero local privileges for gcos_platform_app (role_exists|rel|fn|schema|memberships) (= true|0|0|0|0)`；`Down: ops_audit_entry no RLS again`、`claim_v3 EXECUTE 恢复`、`DELETE on identity_case 恢复`、`delivery_attempt INSERT 恢复` 全部 PASS。
- **共享集群注意**：本容器同时存在其它数据库（`gcos_lead_0066` 等）持有 `gcos_platform_app` 的 333+ 对象授权（来自 14:27 旧草稿的 `GRANT … ON ALL TABLES`），因此本容器 Down 后 `pg_roles` 里角色对象仍在（但本库内 0 权限、0 成员关系）；在干净单库集群中 Down 会直接 `DROP ROLE`。日志 `NOTE: role exists after Down = true` 如实记录。

---

## 4. 验证结果

| 运行 | 结果 | 退出码 | 日志（`evidence/db/`） |
|---|---|---|---|
| `next_0066_db_verify.sh` RUN2（最终） | **PASS=108 / FAIL=0** | 0 | `next_0066_db_verify.log` |
| `next_0066_db_verify.sh` RUN1 | PASS=99 / FAIL=8（全为脚本断言缺陷，见 §5） | 1 | `next_0066_db_verify_RUN1_HARNESS_ASSERT_DEFECTS.log` |
| 回归 `next_0056_0060_audit.sh` | **PASS=65 / FAIL=0** | 0 | `next_0056_0060_audit_regression.log` |
| 回归 `next_0061_0064_db_verify.sh` | **PASS=192 / FAIL=0** | 0 | `next_0061_0064_db_verify_regression.log` |
| 回归 `next_0065_db_verify.sh` | **PASS=24 / FAIL=0** | 0 | `next_0065_db_verify_regression.log` |

### 4.1 回归补跑（确认 0066 不破坏 0056–0065）
0056–0060 审计 **65/0**、0061–0064 **192/0**、0065 **24/0**，退出码均 0，与 0066 前一致；明细见 §8。

### 4.2 任务书 §2.4 十二场景 × DB 侧断言（`next_0066_db_verify.sh` 逐条编号输出）
| 场景 | 断言（实测） | 结果 |
|---|---|---|
| S1 gcos_app 直读平台表 | `ops_sla_instance`=0、`ops_dispute`=0、`ops_audit_entry(PLATFORM)`=0；`ops_sla_rule` 只读目录=7（设计如此） | PASS |
| S2 伪造 `SET LOCAL app.platform_ops_scope='1'` | `ops_sla_instance`=0、`ops_dispute`=0 | PASS |
| S3 再伪造 `app.platform_actor_id`/`platform_context`/`identity_platform_review` | `ops_sla_instance`=0、PLATFORM 审计行=0、`identity_case`=0 | PASS |
| S4 gcos_app `SET ROLE`/`SET LOCAL ROLE gcos_platform_app` | `permission denied`（42501） | PASS |
| S5 gcos_app 调平台 SECURITY DEFINER 函数 | `replay_v3` / `claim_v3` / `complete_v3` / `file_scan_claim` / `platform_report_aggregates` → `permission denied for function`；`has_function_privilege('gcos_app', replay_v3)=false` | PASS |
| S6 gcos_platform_app（真实登录角色）授权范围内 | `ops_sla_instance`=2（跨租户）、`ops_dispute`=1、PLATFORM 审计=1、`claim_v3`=1、`complete_v3`→`SENT`、`replay_v3`（带 actor GUC）→`PENDING\|0`、INSERT PLATFORM 审计成功 | PASS |
| S7 gcos_platform_app 超范围 | 写 `app_user` → `permission denied`；删 `ops_sla_instance` → `permission denied`；改/删 `ops_audit_entry` → `permission denied`（无 U/D 授权 + append-only 策略存在）；调 0058 `complete_v2/fail_v2` → false；非 gcos_app 成员 → false | PASS |
| S10 两连接并发 | 并发：gcos_app（伪造 GUC、pg_sleep 1s）`app_rows=0`；gcos_platform_app `plat_rows=2` → 无身份串用 | PASS |
| S11 回滚/连接复用 | 平台角色 ROLLBACK 后仍按角色读 2 行；gcos_app ROLLBACK 后 0 行；gcos_app 租户 GUC `in_tx=1 → reuse=0`；平台角色带 tenant GUC `tenant_scoped=2 → after=2`（角色优先于 GUC） | PASS |
| S12 平台审计可追溯 | replay 审计行 `actor_id=ops-real-9, actor_role=PLATFORM_OWNER, request_id=req-replay-66, action=OUTBOX_REPLAY, target=OB2, result=REPLAY, created_at NOT NULL`；PLATFORM 行对 gcos_app 隐藏（0）；平台角色见 3 行；无 actor GUC 时 `OPS_OUTBOX_REPLAY_INVALID` | PASS |
| AUDIT 边界（附带） | gcos_app `INSERT actor_scope='PLATFORM'` → `row-level security policy` 拒绝、伪造行未持久化；gcos_app `INSERT actor_scope='MERCHANT'` 成功；gcos_app UPDATE/DELETE 审计 → `permission denied` | PASS |
| S8/S9（平台/商户 API 认证后操作） | HTTP 侧由 backend-lead / qa-lead 验证；DB 侧对应：gcos_app 不能拿平台身份（S2–S5）、gcos_platform_app 能执行（S6） | DB 侧已覆盖；HTTP 侧不在本脚本 |

其它目录断言：角色属性 `LOGIN=true|SUPER=false|BYPASSRLS=false|CREATEDB=false|CREATEROLE=false|REPLICATION=false`；两角色间 `pg_auth_members` 0 行且 `pg_has_role(...,'MEMBER')=false` 双向；`ops_audit_entry` `ENABLE+FORCE RLS`、4 条策略；`gcos_platform_app` DELETE=0、TRUNCATE=0、EXECUTE 函数数 ≤160/173；ReUp×2（共 3 次 Up）幂等；0056 Down 在 0066 存在下 rc=0 且 `gcos_order_access_resolve` 被删、order_access 旧授权恢复；0056 ReUp 后 3 条 unified 策略回到 GUC 形式（冻结文件固有限制），再跑 0066 Up 后 0 GUC 策略（幂等）。

---

## 5. RUN1 的 8 项 FAIL 逐条归因（全部为脚本断言缺陷，非迁移缺陷）
1. 角色属性期望串把 `CREATEDB` 写成 `true`（实际 `false`，符合设计）；2. 把 `gcos_platform_resolve_session` 期望为平台角色可用（刻意只授 gcos_app）；3. & 4. `information_schema.tables` + `has_table_privilege('gcos_platform_app','public.'||table_name,…)` 触发既有名称解析怪癖（`public.pg_statistic does not exist`）→ 改 `pg_class` OID 判定；5. & 6. S7 对 `ops_audit_entry` 的 UPDATE/DELETE 先命中「无权限」（平台角色没有 U/D 表权限）而没走到 append-only 策略 → 改为断言 `permission denied` 并单独断言 2 条 `USING false` 策略存在；7. S11 平台角色带 tenant GUC 仍见 2 行（角色分支恒真）→ 期望改 `tenant_scoped=2|after=2`；8. Down 角色零权限断言的单条大 SQL 括号错误 → 拆为 bash 组装的 4 个计数。

---

## 6. 给 backend-lead 的接口说明（平台池切换）

**必须改用 `gcos_platform_app`（经 `PLATFORM_DATABASE_POOL` / `PLATFORM_DATABASE_URL`）的路径：**
1. Outbox worker：`gcos_ops_outbox_claim_v3 / renew_v3 / complete_v3 / fail_v3 / dead_letter_v3 / replay_v3`（gcos_app 已无 EXECUTE）；`ops_outbox_delivery_attempt` 的 INSERT/UPDATE（gcos_app 已回收写权限）；`ops_outbox_entry` 的 UPDATE 本就不允许（只有 SECURITY DEFINER）。
2. SLA worker：`ops_sla_instance` / `ops_sla_event` / `ops_sla_rule` 的平台分支读写、以及写入 `ops_audit_entry(actor_scope='SYSTEM'|'PLATFORM')`。注意 `actor_scope='PLATFORM'` 审计行必须走平台池；`SYSTEM` 行仍可走 gcos_app（策略允许非 PLATFORM）。
3. File scan worker：`gcos_file_scan_claim`（gcos_app 已无 EXECUTE），及平台视角的 `file_object` / `file_security_event` 读写。
4. Media distribution worker：`apps/api/src/media/distribution.worker.ts` 目前注入共享 `DATABASE_POOL` + `withPlatformContext()`（gcos_app 身份）→ **必须改接 `PLATFORM_DATABASE_POOL`**，否则平台分支读不到 `media_*` 行、也写不了 `ops_outbox_delivery_attempt`。
5. 平台运维读取：`gcos_platform_report_aggregates`（gcos_app 已无 EXECUTE）；任何直接读 `ops_platform_setting`、`ops_platform_user`、`platform_feature_flag*`、`provider_webhook_audit`、`fee_snapshot(owner_scope='PLATFORM')`、`reporting_metric_snapshot(scope='PLATFORM')`、`mfa_recovery_request`（GUC 版 platform_context 分支）、`account_lifecycle`(平台分支)、`ops_task/ops_task_event(scope='PLATFORM')`、`order_access`/`ops_dispute` 平台分支的代码。
6. 身份复核平台读取：`apps/api/src/identity/postgres-identity.repository.ts` 里设置了 `IDENTITY_PLATFORM_REVIEW_GUC` 的路径——现在 `gcos_identity_platform_review_visible()` 只认 `gcos_platform_app`，gcos_app 设 GUC 不再有效。
7. `ops_audit_entry` 写 `actor_scope='PLATFORM'` 的所有路径（`ops/ops-task.service.ts`、`ops/feature-flag/postgres-feature-flag.repository.ts`、`ops/outbox-worker.service.ts` 的 audit、`ops/sla-worker.service.ts`、`ops/persistence/postgres-ops-store.ts` / `postgres-ops-repositories.ts` 中平台 actor 的写入）→ 走平台池；`BUYER/MERCHANT/SYSTEM` 行可继续走 gcos_app。
8. 平台池连接建议：`BEGIN` → `set_config('app.platform_actor_id', <真实操作者>, true)`（+ `app.platform_actor_role`、`app.request_id`，审计用）→ 查询/`replay_v3` → `COMMIT`。**`app.platform_ops_scope` / `app.platform_context` 已不再是任何策略的判据**；`actor_id` GUC 仅 `replay_v3` 审计需要（缺失=22023）。`gcos_platform_app` 也仍可设置 tenant GUC 但不会再收窄其平台可见性（平台角色按角色判据看全量）。

**仍可由 gcos_app 调用的平台相关函数（未回收，兼容面）**：`gcos_platform_resolve_session / create_session / revoke_session / role_for_user / require / role_permissions`；带 `p_token_hash` 自认证的 `gcos_platform_dashboard / merchants / orders / stores / products / merchant_detail / audit_list / merchant_review_list / merchant_review_decide / set_tenant_status`、`gcos_refund_platform_get_v2 / list_v2`、`gcos_financial_platform_list_events / journals`。要全量收口可另起 0067（需 backend 先把这些路由迁到平台池）。

---

## 7. 未决 / 注意事项
1. **只读目录例外**：`ops_sla_rule` 有 `ops_sla_rule_read USING(true)` 策略（0058 设计：规则目录只读公开，写走平台分支）→ gcos_app 仍可读 7 条 SLA 规则（不敏感）；写入需 gcos_platform_app。若要求规则也对 gcos_app 隐藏需另改（0066 未动）。
2. **共享集群角色对象**：Down 在其它库仍持有该角色授权时不能 `DROP ROLE`（PostgreSQL 限制），日志以 NOTICE 标注；单库部署正常删除。
3. **0056 ReUp 回退风险**：在已有 0066 的库上单独重跑 0056 Up 会把 `order_access`/`ops_dispute`/`ops_dispute_evidence` 3 条策略写回 GUC 形式（冻结文件不改）；必须随后重跑 0066 Up（已验证幂等恢复 0 GUC）。同理 0057/0058/0059 若被 Down/ReUp，会各自重建其 GUC 分支策略（0058 的 `ops_sla_*`、0059 的 `file_security_event` 等）→ 回滚/重放后须重跑 0066。
4. `gcos_platform_app` 仍继承默认 EXECUTE（PUBLIC 的 4 个 gcos_* 辅助 + pgcrypto）；已实测其可执行函数数远少于 gcos_app（≤160/173），且对非平台表无权限。
5. 未注册 Ledger、未生产执行（`PHASE B: NOT AUTHORIZED` 不变）；0066 与 0061–0065 一样仅在隔离 scratch 验证。

---

## 8. 回归结果（0066 文件在盘时补跑 0056–0065 既有脚本；这些脚本跳过 0066，只验证未被 0066 破坏）

| 脚本 | 最终结果 | 退出码 | 日志（`evidence/db/`） | 与 0066 前对比 |
|---|---|---:|---|---|
| `scripts/next_0056_0060_audit.sh` | **PASS=65 / FAIL=0** | 0 | `next_0056_0060_audit_regression.log` | 同 0066 前（65/0） |
| `scripts/next_0061_0064_db_verify.sh` | **PASS=192 / FAIL=0** | 0 | `next_0061_0064_db_verify_regression.log` | 同 0066 前（192/0） |
| `scripts/next_0065_db_verify.sh` | **PASS=24 / FAIL=0** | 0 | `next_0065_db_verify_regression.log` | 同 0066 前（24/0） |
| `scripts/next_0066_db_verify.sh` | **PASS=108 / FAIL=0** | 0 | `next_0066_db_verify.log` | 新增 |

另：`next_0066_db_verify.sh` 的 `[0056-DOWN]` 段在 0001–0066 状态上直接执行 `0056.down.sql` → rc=0、`gcos_order_access_resolve` 被删、`order_access` 旧授权（UPDATE+DELETE）恢复，证明 0066 未破坏 0056 Down 语义；随后 0056 ReUp + 再跑 0066 Up 恢复 0 GUC 策略（幂等）。
