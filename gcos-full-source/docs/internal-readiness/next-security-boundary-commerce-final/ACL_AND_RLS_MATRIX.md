# ACL_AND_RLS_MATRIX（0066 前后 · 隔离 PG16 实测 · 截至 0066）

- 任务：`GCOS-NEXT-SECURITY-BOUNDARY-AND-COMMERCE-FINAL-CLOSURE-001`（A 组）
- 数据来源：`scripts/next_0066_db_verify.sh` RUN2 日志 `evidence/db/next_0066_db_verify.log`（PASS=108 / FAIL=0）与 ACL 快照 `ACL_SNAPSHOT_AFTER_0066.txt` / `ACL_SNAPSHOT_AFTER_0066_DOWN.txt`；基线为 0001–0065 应用后的 `s65` 快照（脚本内比对，diff=0）
- 口径：`ACL = aclexplode(relacl|proacl|nspacl)` 展开行 + `gcos*` 角色属性行；`RLS` = `pg_class.relrowsecurity/relforcerowsecurity` + `pg_policies`

---

## 1. 角色

| 角色 | 0065（前） | 0066（后） |
|---|---|---|
| `gcos_app` | LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE；无成员关系 | 不变（不继承、不可 SET ROLE 到平台角色、也不可被平台角色 SET ROLE） |
| `gcos_platform_app` | 不存在（本任务首次由 0066 创建） | **LOGIN · NOSUPERUSER · NOBYPASSRLS · NOCREATEDB · NOCREATEROLE · NOREPLICATION**；无任何成员关系（双向 `pg_auth_members`=0，`pg_has_role(...,'MEMBER')=false`）；**不设密码**（外部 provisioning） |
| 平台/definer 既有角色（`gcos_platform_definer*`、`gcos_refund_*`、`gcos_financial_*`、`gcos_s1_owner` 等 15 个） | 不变 | 不变 |

实测（RUN2）：`role gcos_platform_app: LOGIN=true|SUPER=false|BYPASSRLS=false|CREATEDB=false|CREATEROLE=false|REPLICATION=false`；`no membership between gcos_app and gcos_platform_app = 0`；`gcos_app SET ROLE gcos_platform_app` → `permission denied`；`SET LOCAL ROLE` → `permission denied`。

---

## 2. RLS 策略矩阵（平台分支判据）

| 类别 | 0065（前） | 0066（后） | 实测断言 |
|---|---|---|---|
| 含 `app.platform_ops_scope` 的策略 | **35 条**（涉及 35 张表/视图分支：14 media_*、account_lifecycle(_audit)、fee_snapshot、file_security_event、ops_dispute(_evidence)、ops_platform_setting、ops_platform_user、ops_sla_rule/instance/event、ops_task(_event)、order_access、platform_feature_flag(_scope/_event)、provider_webhook_audit，其中 file_security_event 与 ops_sla_event 各含 SELECT/INSERT 两条） | **0 条** —— 平台子句统一改为 `(current_user = 'gcos_platform_app'::name)` | before 35 → after 0；`NEXT_0066 policy rewrite: total=37 (ops_scope=35 platform_context=2) leftover=0` |
| 含 `app.platform_context` 的策略 | **2 条**：`mfa_recovery_request`（ALL）、`reporting_metric_snapshot`（ALL） | **0 条** → `current_user = 'gcos_platform_app'::name` | before 2 → after 0 |
| 角色判据策略（`gcos_platform_app`） | 0 | **37 条**（改写）+ **2 条**（`ops_audit_entry` 新策略）= **39 条** | after = 39 |
| 旧式财务/退款 GUC 辅助 | `gcos_financial_platform_visible()`（10 张财务表）、`gcos_refund_platform_visible()`（6 张退款表） | **不变**：函数要求 `session_user` 是 `gcos_financial_platform_reader` / `gcos_refund_platform_reader` 成员 + GUC；gcos_app 非成员 → 不可伪造 | 未改（不在 0066 范围） |
| identity 平台复核可见性 | `gcos_identity_platform_review_visible()` = 纯 GUC（`app.identity_platform_review='1' AND actor 非空`），被 9 张 `identity_*` 策略引用、gcos_app 可伪造 | 改为 `SELECT current_user = 'gcos_platform_app'::name`（SECURITY INVOKER 不变） | `identity helper now role-based = true`；S3 伪造该 GUC 读 `identity_case`=0 |
| `ops_audit_entry` RLS | 无 RLS（`relrowsecurity=false`、无 FORCE） | **ENABLE + FORCE**；4 策略：`insert_scope` / `select_scope`（`actor_scope <> 'PLATFORM' OR current_user = 'gcos_platform_app'::name`）、`no_update`（USING false + WITH CHECK false）、`no_delete`（USING false） | `ops_audit_entry ENABLE + FORCE RLS = true|true`；`boundary policies = 4`；gcos_app INSERT PLATFORM → RLS 拒；MERCHANT → 成功 |
| 其它 126 条策略的租户/买家分支 | — | 全部原样保留（仅替换平台子句） | Down 后策略文本快照 diff=0 |
| RLS 覆盖总数（public 表/分区） | 158 关系中 122 ENABLE+FORCE、36 无 RLS（`ops_audit_entry` 在其中） | 158 中 **123** ENABLE+FORCE（`ops_audit_entry` 入列）、**35** 无 RLS（`ops_outbox_entry`、`ops_outbox_delivery_attempt`、`app_user/app_session` 等 documented 例外不变） | `ops_audit_entry relrowsecurity|relforcerowsecurity = true|true` |

**平台分支新表达式（37 条一致）**：
```sql
(current_user = 'gcos_platform_app'::name)
```
（`fee_snapshot`/`ops_task` 等带 `scope='PLATFORM'`/`owner_scope='PLATFORM'` 前缀的保留其前缀条件：`(owner_scope='PLATFORM') AND (current_user = 'gcos_platform_app'::name)`。）

---

## 3. 函数 EXECUTE 矩阵

| 函数 | owner | 0065：gcos_app / PUBLIC | 0066：gcos_app / PUBLIC / gcos_platform_app | 说明 |
|---|---|---|---|---|
| `gcos_ops_outbox_claim(text,int,bigint,bigint)` | migadmin | true / false | **false / false / true** | 0031 |
| `gcos_ops_outbox_mark(character,text,text,int,text)` | migadmin | true / false | **false / false / true** | 0031 |
| `gcos_ops_outbox_claim_v2(text,int,bigint,bigint)` | migadmin | true / false | **false / false / true** | 0058 |
| `gcos_ops_outbox_claim_v3` | migadmin | true / false | **false / false / true** | 0061 |
| `gcos_ops_outbox_renew_v3` | migadmin | true / false | **false / false / true** | 0061 |
| `gcos_ops_outbox_complete_v3` | migadmin | true / false | **false / false / true** | 0061 |
| `gcos_ops_outbox_fail_v3` | migadmin | true / false | **false / false / true** | 0061 |
| `gcos_ops_outbox_dead_letter_v3` | migadmin | true / false | **false / false / true** | 0061 |
| `gcos_ops_outbox_replay_v3` | migadmin | true / false | **false / false / true** | 判据改为 `session_user='gcos_platform_app'`（0066 重定义） |
| `gcos_file_scan_claim(text,int)` | migadmin | true / false | **false / false / true** | 0059 |
| `gcos_platform_report_aggregates(text,timestamptz,timestamptz,text)` | migadmin | true / false | **false / false / true** | 0007-era |
| `gcos_ops_outbox_complete_v2` / `fail_v2` / `replay(character)` | migadmin | 0061 起 false / false | false / false / **false**（不授平台角色） | 不安全旧入口永久关闭 |
| `gcos_platform_resolve_session` / `create_session` / `revoke_session` / `role_for_user` / `require` / `role_permissions` | gcos_platform_definer / migadmin | true | **true / false / false**（平台角色未授） | PlatformGuard 在 app 池使用；不决定数据可见性 |
| `gcos_tenant_id` / `gcos_user_id` | — | true | true / — / — | 策略引用，保留 |
| `gcos_identity_platform_review_visible()` | migadmin | true | true（函数体改角色判据） | 策略引用 |
| `gcos_refund_platform_visible()` / `gcos_financial_platform_visible()` | gcos_refund_owner / gcos_financial_owner | true | 不变（策略引用，且本身基于角色成员） | 不改 |
| 平台控制台 token 自认证函数（`gcos_platform_dashboard/merchants/orders/stores/products/merchant_detail/audit_list/merchant_review_list/merchant_review_decide/set_tenant_status`、`gcos_refund_platform_get_v2/list_v2`、`gcos_financial_platform_list_events/journals`） | 各 definer | true | **不变（gcos_app 仍可调）** | 函数体校验平台会话令牌；兼容面，未回收 |
| 其余 SECURITY DEFINER（117 总数中除上表外） | — | — | 基本不变 | — |

实测：11 个函数逐个 `app=false|platform=true`；`gcos_platform_resolve_session app=true|platform=false`；`gcos_platform_app` 可执行函数总数 ≤160（gcos_app 为 148，角色/平台合计 173 个例程）。

---

## 4. 表权限矩阵（0066 变更部分）

| 对象 | 角色 | 0065 | 0066 | 备注 |
|---|---|---|---|---|
| 48 张平台表（`ops_%`、`platform_%`、`media_%` 共 40 张 + `fee_snapshot`、`account_lifecycle`、`account_lifecycle_audit`、`mfa_recovery_request`、`reporting_metric_snapshot`、`file_security_event`、`provider_webhook_audit`、`order_access`） | `gcos_platform_app` | （角色不存在） | **S/I/U = 复制 gcos_app 的位；DELETE=0、TRUNCATE=0** | `NEXT_0066 platform tables granted: 48`；`DELETE on any table = 0`、`TRUNCATE = 0` |
| `ops_outbox_delivery_attempt` | `gcos_app` | S=true I=true U=true D=false | **S=true I=false U=false D=false** | 写入=平台 worker |
| `ops_outbox_delivery_attempt` | `gcos_platform_app` | — | S=true I=true U=true D=false | 显式 GRANT I,U（S 已随 48 表复制） |
| `ops_outbox_entry` | `gcos_app` | S=true I=true（无 U/D） | **不变** | 入箱 producer 在商户/买家事务内 |
| `ops_outbox_entry` | `gcos_platform_app` | — | S=true I=true（无 UPDATE/DELETE） | 状态迁移只走 v3 SECURITY DEFINER |
| `ops_audit_entry` | `gcos_app` | S=true I=true U=false D=false | **不变**（S、I；无 U/D）；RLS 限制不可写/读 PLATFORM 行 | 双层：无 U/D 授权 + append-only 策略 |
| `ops_audit_entry` | `gcos_platform_app` | — | S=true I=true（无 U/D） | 可写/读 PLATFORM 行 |
| 12 张 DELETE 收紧表（`delivery_entitlement`、`identity_case`、`identity_entity`、`identity_kyb_submission`、`identity_person`、`identity_person_relationship`、`merchant_role_permission`、`mfa_enrollment`、`scan_result`、`website_publish`、`website_release`、`website_version`） | `gcos_app` | DELETE=true | **DELETE=false** | 源码核对无生产 DELETE 路径 |
| 其余 19 张 gcos_app 可 DELETE 的表 | `gcos_app` | DELETE=true | 不变 | 业务必需：`app_session`、`app_user`、`cart`、`cart_item`、`customer_order`、`fee_line`、`file_object`、`membership`、`merchant_entity_binding`、`merchant_profile`、`mfa_recovery_code`、`order_item`、`product`、`public_store_index`、`store`、`tenant`、`website`、`website_page`、`website_theme` |
| schema `public` | `gcos_platform_app` | — | USAGE=true、CREATE 不授 | 同 gcos_app 的 USAGE |

实测：`gcos_app lost DELETE on 12 tightened tables (19 left of 31) (= 19)`；`gcos_platform_app holds no DELETE/TRUNCATE (= 0/0)`。

---

## 5. 访问判定矩阵（谁的什么操作 → 结果）

| 操作 | `gcos_app` | `gcos_app` + 伪造 GUC（scope/actor/context/identity_review） | `gcos_platform_app` | 无权限角色 / 其它 |
|---|---|---|---|---|
| 读 `ops_sla_instance`（平台分支） | 0 行 | **0 行**（S2/S3） | 2 行（跨租户，S6） | — |
| 读 `ops_dispute` | 0 行 | 0 行 | 1 行 | — |
| 读 `ops_sla_rule` | 7 行（`ops_sla_rule_read USING(true)` 设计） | 7 行 | 7 行 | — |
| 读 `ops_audit_entry` PLATFORM 行 | 0 行 | 0 行 | 1/3 行 | — |
| 写 `ops_audit_entry(actor_scope='PLATFORM')` | **RLS 拒绝** | — | 成功（带 actor_id/role/request_id） | — |
| 写 `ops_audit_entry(actor_scope='MERCHANT')` | 成功 | — | 成功 | — |
| UPDATE/DELETE `ops_audit_entry` | permission denied | — | permission denied（策略第二层 `USING false`） | owner/superuser 可绕过 RLS（DBA 运维） |
| 读 `identity_case`（平台分支） | 0 行 | 0 行（伪造 `identity_platform_review` 无效） | 可见（按角色） | — |
| `SET ROLE gcos_platform_app` | permission denied | — | — | — |
| 调 `gcos_ops_outbox_*_v3` / `gcos_file_scan_claim` / `gcos_platform_report_aggregates` | permission denied for function | — | 成功（S6：claim→complete=SENT、replay=PENDING|0） | — |
| 调 0058 `complete_v2` / `fail_v2` | permission denied | — | permission denied | — |
| `ops_outbox_delivery_attempt` INSERT/UPDATE | permission denied | — | 允许（S/I/U，仅 IN_PROGRESS→终态触发器约束） | — |
| 写 `app_user`（非平台表） | 允许（商户流程） | — | permission denied（S7 超范围） | — |
| DELETE `ops_sla_instance` | 0 行（无 DELETE 授权） | — | permission denied（S7） | — |

---

## 6. 快照比对结论（Down / ReUp）

| 比对 | 结果 |
|---|---|
| 0066 Down 后 ACL 快照 vs 0065 快照 | **diff = 0** |
| 0066 Down 后策略文本快照（126 条 qual/with_check）vs 0065 | **diff = 0** |
| 0066 ReUp（第 2 次 Up）ACL / 策略 vs 首次 Up | **diff = 0 / diff = 0** |
| 第 3 次 Up | 0 条 GUC 策略残留（幂等） |
| 0066 Down 后角色本地权限 | rel=0、fn=0、schema=0、memberships=0；角色对象在共享集群因其它库仍持有授权而保留（单库部署会 DROP） |
| 快照文件 | `evidence/db/ACL_SNAPSHOT_AFTER_0066.txt`、`evidence/db/ACL_SNAPSHOT_AFTER_0066_DOWN.txt`（0065 基线为脚本内 `s65`，由 diff=0 证明与 Down 后一致） |
