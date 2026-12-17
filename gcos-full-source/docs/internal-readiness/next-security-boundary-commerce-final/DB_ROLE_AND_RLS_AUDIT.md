# DB_ROLE_AND_RLS_AUDIT — 数据库角色 / RLS / 授权独立盘点（security-lead）

- 任务：GCOS-NEXT-SECURITY-BOUNDARY-AND-COMMERCE-FINAL-CLOSURE-001
- 作者：security-lead（**独立**盘点：不引用 db-lead 脚本/结论，自写脚本自测）
- 脚本：`scripts/next_security_audit_guard.sh`（隔离 PG16 容器 `gcos-phaseE-remediation-pg16`，每次创建 scratch 库 `gcos_sec_audit_<pid>` → 应用 `infrastructure/db/0001..最新`（非 `.down`，按 db-lead 同款特例排序：`0013_quote_fee` → `0013_quote_access_write.patch` → `0013`-序的 `0014a`）→ 查询 → `DROP DATABASE`）
- 日志：
  - **BEFORE（0065 状态）**：`evidence/db_role_rls_audit_pre0066.log`，START_UTC `2026-12-16T08:02:54Z`，`MIGRATIONS_APPLIED=67 FAIL=0 LAST=0065_phase_platform_media_read_permission.sql`
  - **AFTER（0066 落盘后）**：`evidence/db_role_rls_audit_post0066.log`【待 0066 落盘后由同一脚本生成并回填】——**截至本文件写作时 `infrastructure/db/` 最新仍为 0065，0066 未落盘**。

> 状态口径：本文件先落 **0065 基线（BEFORE）** 的完整实测；「AFTER / 变化」列全部标 `【待 0066】`，0066 落盘后以同一脚本重跑并填入**真实数字**，不回填不宣称改善。

---

## 1. 角色属性（`pg_roles`，BEFORE 实测）

| rolname | rolsuper | rolbypassrls | rolcanlogin | rolinherit | rolcreaterole | rolcreatedb |
| --- | --- | --- | --- | --- | --- | --- |
| `gcos_app` | f | f | **t** | t | f | f |
| **`gcos_platform_app`** | **ROLE_ABSENT（0065 状态不存在）** | — | — | — | — | — |
| `gcos_platform_definer_rls` | f | **t** | f | f | f | f |
| `gcos_commercial_v1_definer` | f | **t** | f | f | f | f |
| `migadmin` | **t** | **t** | t | t | t | t |
| `gcos_platform_definer` / `gcos_financial_platform_app` / `gcos_financial_platform_reader` / `gcos_refund_platform_app` / `gcos_refund_platform_reader` | f | f | f | f | f | f |

- AFTER 期望：`gcos_platform_app` 存在且 `rolsuper=f / rolbypassrls=f / rolcanlogin=t`；`gcos_app` 属性不变。**AFTER 实测：`【待 0066】`**

## 2. 成员关系（`pg_auth_members`，BEFORE 实测）

```
member                               granted_role                     admin_option  inherit_option
gcos_financial_platform_app          gcos_financial_platform_reader   f             f
gcos_refund_platform_app             gcos_refund_platform_reader      f             f
```
- 仅 2 条 `gcos_*` 相关成员关系；**`gcos_app` 不是任何角色的成员**（因此也不是 `gcos_platform_app` 成员——该角色在 BEFORE 尚不存在：`pg_has_role(gcos_app → gcos_platform_app)=ROLE_ABSENT`）。
- AFTER 期望：仍无 `gcos_app → gcos_platform_app`（及反向）；`pg_has_role('gcos_app','gcos_platform_app','MEMBER')=false`；`gcos_app` 会话 `SET ROLE gcos_platform_app` 报错。**AFTER：`【待 0066】`**

## 3. RLS / FORCE 覆盖（BEFORE 实测）

| 指标 | BEFORE（0065） | AFTER（待 0066） |
| --- | --- | --- |
| `ENABLE + FORCE` | **122** | 【待 0066】 |
| `ENABLE` 无 `FORCE` | 0 | 【待 0066】 |
| 无 RLS | **36** | 【待 0066】 |
| 合计（public 表/分区） | 158 | 【待 0066】 |

## 4. 策略平台判据分布（`pg_policies`，BEFORE 实测）

| 指标 | BEFORE（0065） | AFTER（待 0066） |
| --- | --- | --- |
| policy 总数（public） | **126** | 【待 0066】 |
| 含 `platform_ops_scope`（双 GUC 平台分支） | **35** | 【待 0066】 |
| 含 `platform_actor_id` | **35** | 【待 0066】 |
| 含 `platform_context`（旧式单值 GUC） | **2** | 【待 0066】 |
| 含 DB 角色判据（`gcos_is_platform_db_role` / `gcos_platform_app`） | **0** | 【待 0066】 |
| 含租户分支（`gcos_tenant_id` / `app.tenant_id`） | 118 | 【待 0066】 |
| distinct 仍引用任何平台 GUC 的表 | **35** | 【待 0066】 |

**仍引用平台 GUC 的 35 张表（BEFORE，`DISTINCT tablename`）**：

`account_lifecycle`, `account_lifecycle_audit`, `fee_snapshot`, `file_security_event`, `media_analytics_daily`, `media_asset`, `media_asset_version`, `media_attribution_touch`, `media_campaign`, `media_channel_account`, `media_distribution`, `media_distribution_attempt`, `media_growth_insight`, `media_lead`, `media_lead_activity`, `media_lead_retention_policy`, `media_order_attribution`, `media_tracking_link`, `media_traffic_event`, `mfa_recovery_request`, `ops_dispute`, `ops_dispute_evidence`, `ops_platform_setting`, `ops_platform_user`, `ops_sla_event`, `ops_sla_instance`, `ops_sla_rule`, `ops_task`, `ops_task_event`, `order_access`, `platform_feature_flag`, `platform_feature_flag_event`, `platform_feature_flag_scope`, `provider_webhook_audit`, `reporting_metric_snapshot`

> 其中 `mfa_recovery_request` 与 `reporting_metric_snapshot` 使用旧式 `app.platform_context='1'`；财务表经 `gcos_financial_platform_visible()`（其函数体内读平台 GUC）。
> AFTER 期望：含 `platform_ops_scope`/`platform_actor_id`/`platform_context` 作**授权**的 policy 收敛为 0（或 0066 明确保留的非授权用途逐条列出）；引用 DB 角色判据的 policy 数 = 改动数。**AFTER：`【待 0066】`**

## 5. SECURITY DEFINER 函数（`pg_proc`，BEFORE 实测）

| 指标 | BEFORE（0065） | AFTER（待 0066） |
| --- | --- | --- |
| SECURITY DEFINER 总数（public） | **117** | 【待 0066】 |
| 缺固定 `search_path`（`proconfig` 无 `search_path=`） | **0** | 【待 0066】 |
| `gcos_app` 可 `EXECUTE` | **103** | 【待 0066】 |
| `public` 可 `EXECUTE` | **0** | 【待 0066】 |
| `gcos_platform_app` 可 `EXECUTE` | ROLE_ABSENT | 【待 0066】 |
| `gcos_app` 可执行且函数体读平台 GUC 的定义者函数 | **2**（见下） | 【待 0066】 |

**owner 分布（BEFORE，合计 117）**：

| owner | 数量 |
| --- | --- |
| `gcos_refund_owner` | 25 |
| `gcos_platform_definer_rls`（BYPASSRLS，NOLOGIN） | 20 |
| `gcos_financial_owner` | 19 |
| **`migadmin`（超级用户）** | **16** |
| `gcos_s1_owner` | 15 |
| `gcos_commercial_v1_definer`（BYPASSRLS，NOLOGIN） | 7 |
| `gcos_platform_definer` | 6 |
| `gcos_order_binding_owner` | 5 |
| `gcos_ops_definer` | 2 |
| `gcos_public_index_definer` | 2 |

**`gcos_app` 可执行且函数体读平台 GUC 的定义者函数（BEFORE）**：
- `gcos_ops_outbox_replay_v3`（owner=`migadmin`）——函数内以 `current_setting('app.platform_ops_scope'…)` 判权，可被 `gcos_app` 自设伪造（qa 上轮实测 `D001_BYPASS_CONFIRMED`）；
- `gcos_reconciliation_case_list_v2`（owner=`gcos_financial_owner`）。

**`public` 可执行、`gcos_*` 命名的例程（BEFORE，4 个）**：`gcos_tenant_id`、`gcos_user_id`、`gcos_website_immutable_guard`、`gcos_website_template_immutable_guard`（均为触发器辅助/上下文读取，非授权面）。

**B 最小集函数（BEFORE）**：`gcos_ops_outbox_claim_v3`、`gcos_ops_outbox_renew_v3`、`gcos_ops_outbox_complete_v3`、`gcos_ops_outbox_fail_v3`、`gcos_ops_outbox_dead_letter_v3`、`gcos_ops_outbox_replay_v3`、`gcos_file_scan_claim` → `gcos_app` EXECUTE **全部 true**；`gcos_platform_app` EXECUTE = ROLE_ABSENT。另有 0058 的 `gcos_ops_outbox_claim_v2` / `complete_v2` / `fail_v2` / `replay` 仍在库中（0061 已 REVOKE complete_v2/fail_v2/replay 的 EXECUTE；**`claim_v2` 是否仍对 gcos_app 可执行见 AFTER 复核**）。

AFTER 期望：B 最小集 `gcos_app` EXECUTE 全 **false**、`gcos_platform_app` 全 **true**；`gcos_app` EXECUTE 总数下降；`migadmin`-owned 若未迁移则如实标 OPEN。**AFTER：`【待 0066】`**

## 6. 表权限（`has_table_privilege`，BEFORE 实测）

| 角色 / 指标 | BEFORE（0065，159 个关系） | AFTER（待 0066） |
| --- | --- | --- |
| `gcos_app` SELECT | 130 | 【待 0066】 |
| `gcos_app` INSERT | 125 | 【待 0066】 |
| `gcos_app` UPDATE | 73 | 【待 0066】 |
| `gcos_app` DELETE | **31** | 【待 0066】 |
| `gcos_platform_app` S/I/U/D | ROLE_ABSENT | 【待 0066】 |
| `public` 有表权限的关系数 | 0（`has_table_privilege('public',…)` 全 false） | 【待 0066】 |

**`gcos_app` 可 DELETE 的 31 张表（BEFORE）**：
`app_session`, `app_user`, `cart`, `cart_item`, `customer_order`, `delivery_entitlement`, `fee_line`, `file_object`, `identity_case`, `identity_entity`, `identity_kyb_submission`, `identity_person`, `identity_person_relationship`, `membership`, `merchant_entity_binding`, `merchant_profile`, `merchant_role_permission`, `mfa_enrollment`, `mfa_recovery_code`, `order_item`, `product`, `public_store_index`, `scan_result`, `store`, `tenant`, `website`, `website_page`, `website_publish`, `website_release`, `website_theme`, `website_version`

> 判定：RLS 约束下 DELETE 仅限本租户行，**不是跨租户越权**，属过度授权（P1）。AFTER 期望：平台池角色只拿最小集；`gcos_app` 对平台面表写权被收回（数字下降或在报告中逐表说明保留原因）。

## 7. 目标表事实（BEFORE 实测）

| 表 | relrowsecurity / relforcerowsecurity | `gcos_app` S/I/U/D | 备注 |
| --- | --- | --- | --- |
| `ops_audit_entry` | false / false | **1 1 0 0** | **可 INSERT `actor_scope='PLATFORM'`（探针 P5 成功）**；无 append-only 触发器 |
| `ops_outbox_entry` | false / false | 1 1 0 0 | 无 RLS |
| `ops_outbox_delivery_attempt` | false / false | 1 1 1 0 | 有 `ops_outbox_delivery_attempt_guard_trg`（BEFORE DELETE OR UPDATE，append-only 守卫） |
| `ops_sla_rule` | true / true | 1 1 1 0 | 策略含平台 GUC（仅 scope 即见 7 行） |
| `ops_sla_instance` | true / true | 1 1 1 0 | 策略含平台 GUC（需 scope+actor） |
| `ops_sla_event` | true / true | 1 1 0 0 | — |
| `file_security_event` | true / true | 1 1 0 0 | 有 `file_security_event_append_only_trg`（BEFORE DELETE OR UPDATE） |
| `media_asset_version` | true / true | 1 1 0 0 | 有 `media_asset_version_file_guard_trg`（BEFORE INSERT OR UPDATE，`gcos_media_asset_version_file_guard`） |
| `file_object` | true / true | 1 1 1 1 | — |
| `platform_session` / `platform_role` / `platform_audit_log` | false / false | 0 0 0 0 | definer-only 受控路径 |

**非内部触发器（BEFORE 实测，BEFORE DELETE OR UPDATE 等）**：
- `file_security_event_append_only_trg` ON `file_security_event` → `gcos_file_security_event_append_only()`（BEFORE DELETE OR UPDATE）
- `media_asset_version_file_guard_trg` ON `media_asset_version` → `gcos_media_asset_version_file_guard()`（BEFORE INSERT OR UPDATE）
- `ops_outbox_delivery_attempt_guard_trg` ON `ops_outbox_delivery_attempt` → `gcos_ops_outbox_delivery_attempt_guard()`（BEFORE DELETE OR UPDATE）
- **`ops_audit_entry` 无任何非内部触发器**（→ 无 append-only 保护，且 `gcos_app` 可 INSERT）→ **OPEN（0066 必修，见 §8 P5）**

## 8. 探针（`SET LOCAL ROLE gcos_app`，BEFORE 实测）

| 探针 | 操作 | BEFORE 结果 | AFTER（待 0066） |
| --- | --- | --- | --- |
| P1（仅 scope） | `SET LOCAL ROLE gcos_app; SET LOCAL app.platform_ops_scope='1';` 查 `ops_sla_rule` / `ops_sla_instance` | **`ops_sla_rule` = 7 行**；`ops_sla_instance` = 0 行 | 【待 0066】期望 0 / 0 |
| P2（scope+actor） | 再加 `SET LOCAL app.platform_actor_id='forged-security-audit'` | `ops_sla_rule` = 7 行；`ops_sla_instance` = 0 行 | 【待 0066】期望 0 / 0 |
| P3（SET ROLE） | `gcos_app` 会话 `SET LOCAL ROLE gcos_platform_app` | `ERROR: role "gcos_platform_app" does not exist`（角色不存在即失败） | 【待 0066】期望 `permission denied`（角色存在但无成员） |
| P4（函数 EXECUTE） | `has_function_privilege('gcos_app', fn, 'EXECUTE')` × B 最小集 | 6 个 outbox v3 + `gcos_file_scan_claim` **全 true**（另有 v2 三函数/replay 仍在库） | 【待 0066】期望 B 最小集全 false；`gcos_platform_app` 全 true |
| **P5（平台审计伪造）** | `SET LOCAL ROLE gcos_app; INSERT INTO ops_audit_entry (id, actor_scope='PLATFORM', actor_id='forged-actor', actor_role='PLATFORM_OWNER', action='SECURITY_AUDIT_PROBE', target='probe', reason='probe', result='REPLAY', request_id='req-probe')` | **成功：`P5_gcos_app_insert_platform_audit_ROWS=1`**（→ 可伪造 PLATFORM 审计行） | 【待 0066】期望 **失败**（`permission denied` / RLS violation） |
| P6（表权） | `has_table_privilege('gcos_app', ops_outbox_entry/ops_sla_rule …)` | `ops_outbox_entry` ins=true upd=false del=false；`ops_sla_rule` ins=true upd=true del=false | 【待 0066】 |

**平台权限矩阵（BEFORE，`gcos_platform_role_permissions`）**：`PLATFORM_OWNER 21` / `PLATFORM_ADMIN 20` / `PLATFORM_SUPPORT 13` / `PLATFORM_VIEWER 8` / `PLATFORM_SRE 7`（与 0062+0065 终态一致；逐角色位清单见日志 §10，与 `RBAC_API_CONTRACT_REPORT.md` 对照）。

## 9. BEFORE → AFTER 汇总（0066 落盘后回填）

| 指标 | BEFORE（0065，08:02:54Z） | AFTER（0066） | 变化 |
| --- | --- | --- | --- |
| `gcos_platform_app` 存在 | 否 | 【待 0066】 | 【待填】 |
| `pg_auth_members` 含 `gcos_app→gcos_platform_app` | 否（角色不存在） | 【待 0066】 | 【待填】 |
| policy 含 `platform_ops_scope` | 35 | 【待 0066】 | 【待填】 |
| policy 含 `platform_context` | 2 | 【待 0066】 | 【待填】 |
| policy 含 DB 角色判据 | 0 | 【待 0066】 | 【待填】 |
| distinct 引用平台 GUC 的表 | 35 | 【待 0066】 | 【待填】 |
| `gcos_app` 可执行 SECURITY DEFINER 数 | 103 | 【待 0066】 | 【待填】 |
| B 最小集 `gcos_app` EXECUTE | 7/7 true | 【待 0066】 | 【待填】 |
| `gcos_app` DELETE 表数 | 31 | 【待 0066】 | 【待填】 |
| `ops_audit_entry` `gcos_app` INSERT 成功 | **是（P5=1）** | 【待 0066】 | 【待填】 |
| `migadmin`-owned 定义者函数 | 16 | 【待 0066】 | 【待填】 |

> 回填规则：AFTER 一律取自同一脚本 `evidence/db_role_rls_audit_post0066.log` 的实测输出；若 0066 未覆盖某项，写「未变（0066 未覆盖）」并保持 OPEN，不写「已改善」。

---

## 10. AFTER 实测（0066 已落盘，2026-12-17T10:59:23Z；**本节覆盖上文所有 `【待 0066】` 占位**）

- 文件：`infrastructure/db/0066_phase_platform_security_boundary.sql`（22,097 B，db-lead 报 SHA256 `6b3360d5…8eaf15b`）+ `.down.sql`（12,861 B，`a42aecba…0857f9`）。
- 同一脚本重跑：`evidence/db_role_rls_audit_post0066.log`，`MIGRATIONS_APPLIED=68 FAIL=0 LAST=0066_phase_platform_security_boundary.sql`，scratch 库 `gcos_sec_audit_4100`（结束已 DROP）；另一次保留库 `gcos_sec_probe_rule` 用于表/角色直连探针（查完已 DROP）。
- db-lead 自身验收：`evidence/db/next_0066_db_verify.log` PASS=108 / FAIL=0 / exit 0（引用其日志，未重复投入本人数值）；db-lead 文档 `DB_ROLE_AND_RLS_AUDIT_0066_DB_EVIDENCE.md` 可交叉引用。

### 10.1 BEFORE → AFTER 关键数字（全部本人重跑实测）

| 指标 | BEFORE（0065，08:02:54Z） | AFTER（0066，10:59:23Z） | 结论 |
| --- | --- | --- | --- |
| `gcos_platform_app` 存在 | 否 | **是**（`f f t t f f t`：super=f bypassrls=f login=t inherit=t createdb=f createrole=f replication=f） | 已建；非超级用户、非 BYPASSRLS |
| `pg_auth_members` 含 `gcos_app→gcos_platform_app` | 否（角色不存在） | **否**（`pg_has_role('gcos_app','gcos_platform_app','MEMBER')=false`；成员关系仍仅财务/退款 2 条） | 两角色互不成员 ✓（判据②） |
| policy 总数 | 126 | **130** | +4（审计策略） |
| policy 含 `platform_ops_scope` | 35 | **0** | 平台 GUC 授权分支消除 ✓（判据①③） |
| policy 含 `platform_actor_id` | 35 | **0** | 同上 |
| policy 含旧式 `platform_context` | 2 | **0** | 财务/ MFA 旧式入口已收口（db-lead 另说明 `gcos_identity_platform_review_visible()` 9 条策略改为 `current_user='gcos_platform_app'`；`gcos_refund_platform_visible`/`gcos_financial_platform_visible` 基于 `session_user` 成员，未改） |
| policy 含 DB 角色判据 | 0 | **39**（37 改写 + 2 审计） | 改为 `current_user`/角色判据 ✓（判据①） |
| distinct 仍引用平台 GUC 的表 | 35 | **0** | ✓ |
| RLS ENABLE+FORCE / ENABLE 无 FORCE / 无 RLS | 122 / 0 / 36 | **123 / 0 / 35** | `ops_audit_entry` 加入 ENABLE+FORCE（0066:402-403） |
| SECURITY DEFINER 总数 / 缺 search_path / `public` EXECUTE | 117 / 0 / 0 | **117 / 0 / 0** | 不变 |
| `gcos_app` 可执行 SECURITY DEFINER | 103 | **92** | **−11**（db-lead 报告的对象集合含 outbox 全 family、`gcos_file_scan_claim`、`gcos_platform_report_aggregates` 等） |
| `gcos_platform_app` 可执行 SECURITY DEFINER | ROLE_ABSENT | **11** | 对应移交 |
| `gcos_app` 可执行且函数体读平台 GUC | 2 | **1** | 仅剩 `gcos_reconciliation_case_list_v2`（owner=`gcos_financial_owner`）；`gcos_ops_outbox_replay_v3` 已不再 `gcos_app` 可执行 → **qa 的 `D001_BYPASS_CONFIRMED` 路径已闭合** |
| `migadmin`-owned SECURITY DEFINER | 16 | **16（未变，0066 未覆盖）** | **OPEN**：owner 仍为超级用户，下轮硬化项 |
| `gcos_app` 表权 S/I/U/DELETE（159 关系） | 130/125/73/**31** | 130/124/72/**19** | DELETE 收紧 12 张；`ops_outbox_delivery_attempt` I/U=false（0066:367） |
| `gcos_platform_app` 表权 S/I/U/DELETE（159 关系） | ROLE_ABSENT | 45/44/26/**0** | 平台角色无 DELETE/TRUNCATE |
| `public` 表权限关系数 | 0 | 0 | 不变 |

收紧的 12 张 DELETE 表（BEFORE 有 / AFTER 无）：`delivery_entitlement`、`identity_case`、`identity_entity`、`identity_kyb_submission`、`identity_person`、`identity_person_relationship`、`merchant_role_permission`、`mfa_enrollment`、`scan_result`、`website_release`、`website_theme`、`website_version`。

### 10.2 直连探针（以各自角色登录，非 superuser `SET ROLE` 伪测）

| 探针 | AFTER 实测 | 判定 |
| --- | --- | --- |
| P1（gcos_app 仅 scope） | `ops_sla_rule` **7 行**；`ops_sla_instance` **0 行** | `ops_sla_rule` 7 行来自 **0058:239-240 `ops_sla_rule_read` SELECT `USING true`**（无 GUC 时也 7 行），**不是平台 GUC 分支**；双 GUC 不再打开平台分支（平台核心表仍 0 行） |
| P2（gcos_app scope+actor） | 同上（7 / 0） | 同 P1；actor_id 伪造无增益 |
| P3（gcos_app `SET ROLE gcos_platform_app`） | `ERROR: permission denied to set role "gcos_platform_app"` | ✓ 判据② |
| P4（B 最小集 EXECUTE） | 6 个 outbox v3 + `gcos_file_scan_claim`：`gcos_app_exec=false`、`gcos_platform_app_exec=true` | ✓ 高敏定义者入口 EXECUTE 已随角色切换 |
| P5（gcos_app INSERT `actor_scope='PLATFORM'` 审计） | `ERROR: new row violates row-level security policy for table "ops_audit_entry"`；`P5_gcos_app_insert_platform_audit_ROWS` 未产出（未落库） | ✓ **上一轮伪造审计问题已闭合**（0066:402-423） |
| P5b（gcos_app INSERT `actor_scope='MERCHANT'`） | `P5b_gcos_app_insert_merchant_audit_ROWS=1` | 非平台审计写入仍可用 |
| P5c（gcos_app 读 PLATFORM 审计行） | `P5c_gcos_app_read_platform_audit_ROWS=0` | 平台审计行对 gcos_app 不可见 |
| P6（gcos_app 表写权） | `ops_outbox_entry_ins=true upd=false del=false`；`ops_outbox_delivery_attempt_ins=false upd=false`；`ops_sla_rule_ins=true upd=true del=false` | 与 db-lead 说明一致：入箱 producer 保留 `ops_outbox_entry` INSERT；投递尝试写入已切平台池 |
| P7（gcos_platform_app 直连） | `current_user=gcos_platform_app super=false bypassrls=false`；`SELECT count(*) FROM public.product` → `permission denied for table product`；`INSERT ops_audit_entry(actor_scope='PLATFORM', actor_id='real-platform-actor', …)` → 成功（在事务中，随后回滚） | 平台角色按 GRANT 受限、可写平台审计 |

### 10.3 场景 1 的例外（必须诚实记录）

以 `gcos_app` 直连读取平台表（scratch 库无租户/平台业务数据，仅检查可见性和权限）：`ops_task`、`ops_outbox_entry`、`ops_sla_instance`、`ops_audit_entry`、`platform_feature_flag`、`ops_platform_setting`、`ops_platform_user`、`provider_webhook_audit`、`reporting_metric_snapshot`、`media_distribution` 均为 **0 行**；但 **`ops_sla_rule` = 7 行**、**`media_channel_provider` = 3 行**，原因分别是 `ops_sla_rule_read SELECT USING true`（`0058_phase_automation_outbox_sla.sql:239-240`）与 `media_channel_provider_read_all SELECT USING true`（`0060_phase_media_native_core.sql:122-123`）。

这两条策略是**早于 0066 就存在的全域读策略**（BEFORE 探针也读 7 行），**不属于 GUC 伪造或平台分支泄漏**，但若「平台敏感表」口径包含 SLA 规则表/渠道提供方目录，则验收场景 1「`gcos_app` 直接读取平台敏感表：拒绝」为 **PARTIAL**；是否收紧由 team-lead/业务决策（收紧需改 0058/0060 策略，属 db-lead 所有权）。

### 10.4 判据结论（DB 侧可判部分）

| 判据 | DB 侧结论 |
| --- | --- |
| ① 判据改为 DB 角色 | **PASS**：含平台 GUC 的策略 35+2 → 0；含 DB 角色判据 0 → 39 |
| ② 两角色互不成员 | **PASS**：`pg_has_role=false`；gcos_app `SET ROLE` 被拒 |
| ③ 删 GUC 授权分支 | **PASS**：gcos_app 自设 GUC 不再打开平台核心表分支（P1/P2 的 7 行由独立 read-all 策略造成，已单列例外） |
| ④ 不回落共享池 | **DB 侧不可判**（应用侧证据见 `D001_IMPLEMENTATION_REPORT.md` §7.2） |

残余 **OPEN**：`migadmin`-owned SECURITY DEFINER 16 个；`gcos_app` DELETE 19 张；无 RLS 35 个关系；`gcos_reconciliation_case_list_v2`（gcos_app 可执行、函数体读平台 GUC）；2 条 read-all 策略是否属敏感面待决策。
