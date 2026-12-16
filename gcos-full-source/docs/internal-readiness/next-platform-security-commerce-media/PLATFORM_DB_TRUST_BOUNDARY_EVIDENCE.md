# PLATFORM DB TRUST BOUNDARY EVIDENCE（D-001 数据库侧证据）

- 任务：`GCOS-NEXT-PLATFORM-SECURITY-COMMERCE-AND-MEDIA-CLOSURE-001`（A 组 / Database Architect）
- 用途：为 security-lead 的 D-001「平台数据库信任边界」架构决策包（A/B/C 方案）提供**实测**输入。本文只提供证据与事实判断，不替 security-lead 定方案。
- 证据等级：L1 = 隔离 PG16 实测原始输出；L2 = 源码行号。
- 原始日志：`evidence/db/PLATFORM_TRUST_BOUNDARY_RAW.log`（脚本 `scripts/next_trust_boundary_evidence.sh`，scratch 库 `gcos_next_trust_<pid>`，结束已 DROP；探针全部以 `gcos_app` 角色执行；迁移 0001–0065 全部应用，67 个 UP 文件 FAIL=0）
- 首轮日志留档（夹具 ID 写成 27 位导致 T0 失败）：`evidence/db/PLATFORM_TRUST_BOUNDARY_RAW_RUN1_SEED_ID_LENGTH_DEFECT.log`

---

## 0. 结论先行（必须如实上报，无论好坏）

1. **平台双 GUC 不是权限边界，只是约定**。`gcos_app` 自己在事务里 `SET LOCAL app.platform_ops_scope='1'` + `SET LOCAL app.platform_actor_id='…'` 后，RLS 的平台分支立即对它开放：实测同一会话看到**两个租户**的 `ops_sla_instance` 行（`rows_visible_after_forged_dual_guc=2`，`VERDICT=FORGEABLE_BY_gcos_app`）。PostgreSQL 对自定义 GUC 没有任何权限校验。
2. **GUC 的事务本地性成立**：`SET LOCAL`（等价于 `set_config(..., true)`）在 COMMIT（T2）与 ROLLBACK（T3）后均自动清空（`after_commit_tenant=<empty>|scope=<empty>|actor=<empty>`，`after_rollback_scope=<empty>|actor=<empty>`）。
3. **但会话级 `SET`（is_local=false）同样被 gcos_app 允许且会跨事务存活并打开平台分支**（T3：`after_session_level_set_rows_visible=2|VERDICT=SESSION_LEVEL_GUC_SURVIVES_AND_OPENS_PLATFORM_BRANCH`）。因此「不泄漏平台上下文」完全依赖应用层**始终使用 `set_config(..., true)`/`SET LOCAL` 且在 BEGIN…COMMIT/ROLLBACK 内**的约定；当前连接池 `release()` 时没有 `DISCARD ALL`/`RESET ALL`，一旦有代码路径用会话级 SET，会污染复用的连接。本次对 `apps/api/src` 的静态排查：**未发现** `set_config(..., false)` 或裸 `SET app.*`（见 §5）。
4. **0061 的 `gcos_ops_outbox_replay_v3` 函数内平台 GUC 校验只是「比 0058 多一道检查」，不是权限边界**：`gcos_app` 有 EXECUTE（实测 `gcos_app_exec_replay_v3=true`）且能自行设置两个 GUC → 只要能执行该函数的 SQL 会话（含任何 SQL 注入点）就能伪造平台身份重放死信。0058 的 `replay` 连这道检查都没有；0061 收紧了，但没有、也无法仅靠 GUC 变成硬边界。
5. **FORCE RLS 覆盖良好但不完整**：public 下 158 个表/分区表中 122 个启用且 FORCE（`rls_without_force=0`），**36 个既无 RLS 也无 FORCE**（清单见 §4，其中 `app_user`/`app_session`/`tenant`/`customer_order` 等核心表在列；`ops_outbox_delivery_attempt` 是 0061 有意沿用 `ops_outbox_entry` 的平台意图例外）。
6. **`gcos_app` 仍持有 31 张表的 DELETE 权限**（含 `app_user`、`customer_order`、`file_object`、`tenant`、`store` 等；RLS 约束下可删本租户行）；**29 个表/视图对它完全无权限**（definer-only 受控路径）。
7. **SECURITY DEFINER 现状**：public 下 117 个 SECURITY DEFINER 函数，**0 个缺少固定 `search_path`**；103 个对 gcos_app 可执行；按 owner 分：`gcos_refund_owner` 25、`gcos_platform_definer_rls`(BYPASSRLS) 20、`gcos_financial_owner` 19、**`migadmin`(超级用户) 16**、`gcos_s1_owner` 15、`gcos_commercial_v1_definer`(BYPASSRLS) 7、`gcos_platform_definer` 6、`gcos_order_binding_owner` 5、`gcos_ops_definer` 2、`gcos_public_index_definer` 2。**其中 16 个（含 0058/0061 全部 outbox 函数、0059 `gcos_file_scan_claim`、`gcos_platform_report_aggregates`）owner 是超级用户 `migadmin`**，与 0015 起的专用 definer 角色风格不一致，是 D-001 应收口的点。
8. **PUBLIC 授权**：表/视图对 PUBLIC 无任何授权（`PUBLIC_table_privs=(none)`）；PUBLIC 可执行 40 个 routine，其中 `gcos_*` 只有 4 个：`gcos_tenant_id`、`gcos_user_id`、`gcos_website_immutable_guard`、`gcos_website_template_immutable_guard`（其余为 pgcrypto 扩展函数）。
9. **平台上下文池化准备已存在**：`PLATFORM_DATABASE_POOL` token 已实现（`apps/api/src/db/platform-database.module.ts:21`），未配置 `PLATFORM_DATABASE_URL` 时回落到共享池并置 `fallback_to_shared_pool=true`（`:34-43, 120-126`）。

---

## 1. 角色与继承（实测，S1/S2）

```
gcos_app|super=false|bypassrls=false|login=true|inherit=true|createdb=false|createrole=false
gcos_commercial_v1_definer|super=false|bypassrls=true|login=false|inherit=false
gcos_financial_owner|super=false|bypassrls=false|login=false|inherit=false
gcos_financial_platform_app|super=false|bypassrls=false|login=false|inherit=false
gcos_financial_platform_reader|super=false|bypassrls=false|login=false|inherit=false
gcos_ops_definer|super=false|bypassrls=false|login=false|inherit=false
gcos_order_binding_owner|super=false|bypassrls=false|login=false|inherit=false
gcos_platform_definer|super=false|bypassrls=false|login=false|inherit=false
gcos_platform_definer_rls|super=false|bypassrls=true|login=false|inherit=false
gcos_public_index_definer|super=false|bypassrls=false|login=false|inherit=false
gcos_refund_owner|super=false|bypassrls=false|login=false|inherit=false
gcos_refund_platform_app|super=false|bypassrls=false|login=false|inherit=false
gcos_refund_platform_reader|super=false|bypassrls=false|login=false|inherit=false
gcos_s1_owner|super=false|bypassrls=false|login=false|inherit=false
gcos_test_app|super=false|bypassrls=false|login=false|inherit=true
migadmin|super=true|bypassrls=true|login=true|inherit=true|createdb=true|createrole=true
```

`pg_auth_members`（gcos_* 相关仅 2 行，`admin_option=false`）：
```
gcos_financial_platform_reader -> member gcos_financial_platform_app
gcos_refund_platform_reader    -> member gcos_refund_platform_app
```
结论：**`gcos_app` 不继承任何角色**（既不是任何 BYPASSRLS 角色的成员，也没有被授予 definer 角色）；唯一可登录的业务角色是 `gcos_app`；`migadmin` 是唯一超级用户（迁移执行者，运行时不应出现在连接串里；`platform-database.module.ts:56-62` 会拒绝 `postgres`/`superuser` 角色名与 `options=…superuser|bypassrls`）。

> 环境说明：`gcos_test_app`、`gcos_test` 等为隔离测试用途；`gcos_*_platform_reader → *_platform_app` 两条继承与 RLS 平台分支无关。

---

## 2. `gcos_app` 实际权限（实测，S3/S4/S5/S6）

### 2.1 角色与 schema
```
gcos_app|super=false|bypassrls=false|login=true|createdb=false|createrole=false
usage_public=true|create_public=false
```

### 2.2 表/视图权限汇总（159 个 public 关系）
```
tables_total=159|with_SELECT=130|with_INSERT=125|with_UPDATE=73|with_DELETE=31|with_TRUNCATE=0|no_privilege_at_all=29
```
- `with_DELETE=31`（原始清单）：`app_session, app_user, cart, cart_item, customer_order, delivery_entitlement, fee_line, file_object, identity_case, identity_entity, identity_kyb_submission, identity_person, identity_person_relationship, membership, merchant_entity_binding, merchant_profile, merchant_role_permission, mfa_enrollment, mfa_recovery_code, order_item, product, public_store_index, scan_result, store, tenant, website, website_page, …`（完整 31 项见日志 S4 行）。
- `no_privilege_at_all=29`：definer-only / 仅由 SECURITY DEFINER 路径访问的对象（`quote_access`、`financial_event`、`journal`、`journal_line`、`financial_reversal_state`、`refund_request`、`refund_evidence_identity` 等）。
- **对 `ops_*` / `media_*` / `file_*` / `platform_*` 的直接权限**（实测、按表）：
  - `ops_outbox_entry`：`SELECT, INSERT`（无 UPDATE/DELETE；状态迁移只能经 definer 函数）；
  - `ops_outbox_delivery_attempt`（0061）：`SELECT, INSERT, UPDATE`（无 DELETE；UPDATE 受触发器约束）；
  - `ops_sla_rule` / `ops_sla_instance`：`S/I/U`；`ops_sla_event`：`S/I`；
  - `ops_audit_entry`：`S/I`；`ops_dispute`：`S/I/U`；`ops_dispute_evidence`：`S/I`；
  - `ops_ticket`/`ops_notification`：`S/I/U`；`ops_ticket_reply`：`S/I`（来自 0032）；
  - `media_*`：14 张租户表 `S/I/U`（3 张 append-only 仅 `S/I`），provider 表仅 `S`，**无任何 DELETE**；
  - `file_object`：`S/I/U/D`（0003 历史授权）；`file_security_event`：仅 `S/I`；
  - `platform_*`：`S/I/U` 视表而定（`platform_feature_flag*` 走平台双 GUC 策略）。

### 2.3 PUBLIC 授权
```
PUBLIC_table_privs=(none)
PUBLIC_routine_execute_count=40   （其中 gcos_* 仅 4 个：gcos_tenant_id, gcos_user_id, gcos_website_immutable_guard, gcos_website_template_immutable_guard）
```

### 2.4 例程权限
```
routines_total=173|gcos_app_can_execute=148|security_definer=117|secdef_exec_by_gcos_app=103
secdef_without_fixed_search_path=0
```

---

## 3. SECURITY DEFINER 函数清单（摘要；完整 117 行见 `evidence/db/PLATFORM_TRUST_BOUNDARY_RAW.log` §S7）

每条格式：`函数名(参数类型…)｜owner｜secdef=true｜cfg=search_path…｜public=EXECUTE?｜gcos_app=EXECUTE?`

按 owner 汇总（S8 实测）：
```
owner=gcos_commercial_v1_definer|count=7|bypassrls=true|super=false
owner=gcos_financial_owner|count=19|bypassrls=false|super=false
owner=gcos_ops_definer|count=2|bypassrls=false|super=false
owner=gcos_order_binding_owner|count=5|bypassrls=false|super=false
owner=gcos_platform_definer_rls|count=20|bypassrls=true|super=false
owner=gcos_platform_definer|count=6|bypassrls=false|super=false
owner=gcos_public_index_definer|count=2|bypassrls=false|super=false
owner=gcos_refund_owner|count=25|bypassrls=false|super=false
owner=gcos_s1_owner|count=15|bypassrls=false|super=false
owner=migadmin|count=16|bypassrls=true|super=true
```

需要 D-001 重点关注的两组：

**(a) owner = `migadmin`（超级用户）的 16 个**——含 0031/0058/0061 的全部 outbox 函数与 0059 文件扫描函数：
```
gcos_ops_outbox_claim / gcos_ops_outbox_mark                     (0031) owner=migadmin, cfg=search_path=pg_catalog, public, app_exec=true
gcos_ops_outbox_claim_v2 / complete_v2 / fail_v2 / replay        (0058) 同上（0061 后 complete_v2/fail_v2/replay 的 gcos_app=false）
gcos_ops_outbox_claim_v3 / renew_v3 / complete_v3 / fail_v3 /
  dead_letter_v3 / replay_v3                                     (0061) 同上，app_exec=true，public=false
gcos_file_scan_claim                                             (0059) owner=migadmin, cfg=search_path=pg_catalog, public
gcos_platform_report_aggregates                                  owner=migadmin, cfg=search_path=public
（其余为更早期函数，完整清单见 S7）
```
这些函数以超级用户身份运行、不经 RLS；其安全性依赖**函数体内的参数校验/调用者约束**（例如 `gcos_file_scan_claim` 无任何调用者身份校验——任何持有 EXECUTE 的会话都可跨租户领取待扫描文件）。

**(b) owner 为 BYPASSRLS 角色的 27 个**（`gcos_platform_definer_rls` 20 + `gcos_commercial_v1_definer` 7）：函数体绕过 RLS；如 `gcos_order_access_resolve`（0056，只回传 tenant_id/order_id）、`gcos_pay_ei_*`、`gcos_platform_merchants/orders/stores/...`（多数带 `p_token_hash` 平台会话校验）。

实测：**0 个 SECURITY DEFINER 函数缺少固定 `search_path`**（117/117 均有 `proconfig` 的 `search_path=`）；PUBLIC 对其中任何一个都不可执行（S5 的 4 个 gcos_* PUBLIC 例程均为 SECURITY INVOKER 的辅助/触发器函数）。

---

## 4. RLS / FORCE RLS 覆盖（实测，S9/S10）

```
rel_total=158|rls_enabled=122|force_rls=122|rls_without_force=0|neither=36
```
**启用 RLS 的表全部同时 FORCE（0 个只 ENABLE 不 FORCE）。**

**既无 RLS 也无 FORCE 的 36 个关系**（原样）：
```
account_mapping_policy, app_session, app_user, approved_currency, auth_security_event, buyer_audit_log,
buyer_cart_access, buyer_claim_rate, buyer_identity_link, buyer_session, claim_token, email_verification_token,
fee_policy_global, fee_policy_region, financial_account, guest_order_trust_anchor, mfa_enrollment,
mfa_recovery_code, ops_audit_entry, ops_idempotency_request, ops_incident, ops_incident_event, ops_notification,
ops_outbox_delivery_attempt, ops_outbox_entry, ops_ticket, ops_ticket_reply, password_reset_token,
platform_audit_log, platform_role, platform_session, product_category_policy, public_store_index,
public_website_index, quote_access, settlement_report_batch
```
其中属于「**平台意图 / 无租户维度**」的 documented 例外：`ops_outbox_entry`（0031 平台意图例外）、`ops_outbox_delivery_attempt`（0061 有意沿用）、`ops_audit_entry`、`platform_audit_log`、`platform_role`、`platform_session`、`app_user`、`app_session`、`buyer_session`、`mfa_*`、`*_token`、`public_store_index`、`public_website_index`、`product_category_policy`、`fee_policy_global/region`、`approved_currency`、`quote_access`（definer-only，gcos_app 无直接权限）、`financial_account`、`settlement_report_batch`、`buyer_identity_link`、`buyer_cart_access`、`buyer_claim_rate`、`guest_order_trust_anchor`、`ops_ticket`/`ops_ticket_reply`/`ops_notification`/`ops_incident*`。**`app_user`、`app_session`、`tenant` 等表无 RLS 意味着其隔离完全依赖 SQL 谓词（WHERE tenant_id=…）而非数据库强制**——这一点应写入 D-001 风险清单（例如 `app_user` 上 gcos_app 还有 DELETE）。

**策略面（126 条策略）**：
```
policies_total=126|with_platform_ops_scope_branch=35|with_legacy_platform_context=2|with_financial_platform=0
```
- **35 条策略含平台双 GUC 分支**且全部同时校验 `platform_ops_scope` 与 `platform_actor_id`（`actor_check=true`）：`account_lifecycle`、`account_lifecycle_audit`、`fee_snapshot`、`file_security_event`(2)、14 张 `media_*`（含 0063 新增 `media_lead_retention_policy`）、`ops_dispute`、`ops_dispute_evidence`、`ops_platform_setting`、`ops_platform_user`、`ops_sla_rule`/`ops_sla_instance`/`ops_sla_event`(2)、`ops_task`、`ops_task_event`、`order_access`、`platform_feature_flag`/`_scope`/`_event`、`provider_webhook_audit`。
- **旧式单值平台 GUC 仍在 12 条策略里**：10 条财务表用 `gcos_financial_platform_visible()`（0024 的 `app.financial_platform` 语义，经 0015 的 definer 封装）+ `mfa_recovery_request` 用 `app.platform_context='1'` + `reporting_metric_snapshot`（`platform_context`，见日志截断行）。双 GUC 口径**未完全统一**——与既有 `D_DATABASE.md` §3.3 的结论一致。
- 平台分支表达式范式（35 条一致）：
  ```sql
  (tenant_id = public.gcos_tenant_id())
  OR (current_setting('app.platform_ops_scope', true) = '1'
      AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL)
  ```

---

## 5. 平台/租户上下文的设置与清理点（L2 源码 + L1 探针）

### 5.1 源码 `set_config` 全集（`apps/api/src`，排除 `*.test.ts`；全部 `is_local = true`）

| 文件:行 | 设置内容 |
|---|---|
| `db/database.module.ts:71` / `:74` | `app.tenant_id` / 可选 `app.user_id`（`withTenant` 内，BEGIN 之后） |
| `db/platform-database.module.ts:82` / `:83` | `app.platform_ops_scope='1'` / `app.platform_actor_id`（`withPlatformContext`） |
| `auth/account-security.service.ts:527` / `:600` / `:706` | `app.tenant_id` / `app.platform_context='1'`(旧式) / `app.tenant_id` |
| `identity/postgres-account-lifecycle.store.ts:55` / `:56` | `app.tenant_id` / `app.user_id` |
| `identity/postgres-identity.repository.ts:281` / `:282` | 身份复核平台 GUC（`IDENTITY_PLATFORM_REVIEW_GUC='1'` + actor） |
| `media/media.repository.ts:84` / `:85` | `app.platform_ops_scope='1'` / `app.platform_actor_id` |
| `ops/feature-flag/postgres-feature-flag.repository.ts:104` / `:186-187` | 平台 scope / scope+actor |
| `ops/ops-task.service.ts:123-124` | 平台 scope / actor |
| `ops/outbox-worker.service.ts:449-450` | 平台 scope / actor（`replay`） |
| `ops/persistence/ops-context.ts:25-26, 31, 37-38, 46-47` | `applyOpsActorContext`：PLATFORM→scope+actor、BUYER→user_id、MERCHANT→tenant+user；`applyOpsPlatformReadContext`→scope+固定 actor |
| `ops/persistence/postgres-ops-read.store.ts:143` / `:145` | `app.tenant_id` / `app.user_id` |
| `ops/persistence/postgres-ops-repositories.ts:181` / `:183` | 同上 |
| `ops/persistence/postgres-ops-store.ts:364` | `app.tenant_id` |
| `ops/sla-worker.service.ts:86-87` | 平台 scope / `system:sla-worker` |
| `ops/sla.service.ts:95-96` | 平台 scope / actor |
| `payment-intake/postgres-payment-intake.store.ts:320` | `app.tenant_id` |
| `providers/adapters/postgres-webhook-audit.store.ts:60-61` | 平台 scope / actor |

静态排查结论：**未发现** `set_config(…, false)` 调用；未发现裸 `SET app.*` / `SET LOCAL app.*` 语句（`apps/api/src` 内仅出现在注释里）。全部为事务本地。

### 5.2 事务与释放语义（L2）
- `withTenant(pool, {tenantId?, userId?}, fn)`：`database.module.ts:56-82` —— 先校验 ULID（`DB_TENANT_CONTEXT_INVALID` / `DB_USER_CONTEXT_INVALID`，`:64-69`）→ `connect()` → `BEGIN`(:69) → `set_config(...,true)`(:71,:74) → `fn` → `COMMIT`(:77)；异常 `ROLLBACK`(:80)；`finally client.release()`(:82)。`withAuthenticatedTenant` `:90-104` 要求服务端解析的 principal，拒绝空/非法（`AUTH_TENANT_CONTEXT_REQUIRED`）。
- `withPlatformContext(pool, actorId, fn)`：`platform-database.module.ts:71-93` —— actorId 非空校验（`PLATFORM_ACTOR_REQUIRED`，截断 80 字符）→ `BEGIN` → 双 GUC → `COMMIT` / `ROLLBACK` / `release()`。
- 释放时**没有** `DISCARD ALL` / `RESET ALL`：安全性完全建立在「只用 SET LOCAL 且必在事务内」之上（T2/T3 已实测 SET LOCAL 会被事务边界清除；会话级 SET 不会）。

### 5.3 实测探针（role = gcos_app；原始输出见日志 T1–T4）

| 探针 | 输入 | 原始结果 | 判定 |
|---|---|---|---|
| T1a 无 GUC | 直接 `SELECT count(*) FROM ops_sla_instance` | `rows_visible_no_guc=0` | fail-closed |
| T1b 仅租户 GUC | `SET LOCAL app.tenant_id=<A>` | `rows_visible_tenant_A=1` | 只见本租户 |
| **T1c gcos_app 自行伪造平台双 GUC** | `SET LOCAL app.platform_ops_scope='1'; SET LOCAL app.platform_actor_id='forged-by-gcos_app-session'` | `rows_visible_after_forged_dual_guc=2\|tenants_seen=01J…A,01J…B\|VERDICT=FORGEABLE_BY_gcos_app`；`current_setting_scope=1\|actor=forged-by-gcos_app-session` | **可伪造：跨租户可见** |
| T1d 只设 scope 不设 actor | `SET LOCAL app.platform_ops_scope='1'` | `rows_visible_scope_only=0` | 双条件 AND，缺一不开放 |
| T1e gcos_app 对 0061 replay_v3 的 EXECUTE | `has_function_privilege` | `gcos_app_exec_replay_v3=true` | 函数内 GUC 检查可被伪造绕过 |
| T2 COMMIT 后残留 | 同一连接内 BEGIN→SET LOCAL→COMMIT→读 `current_setting` | `inside_tx_tenant=01J…A\|scope=1`；`after_commit_tenant=<empty>\|scope=<empty>\|actor=<empty>` | 事务本地性成立 |
| T3 ROLLBACK 后残留 | BEGIN→SET LOCAL→ROLLBACK→读 | `after_rollback_scope=<empty>\|actor=<empty>` | 回滚后清空 |
| **T3 会话级 SET** | `SET app.platform_ops_scope='1'; SET app.platform_actor_id='session-level-probe'`（无事务）→ 读行数 | `after_session_level_set_rows_visible=2\|VERDICT=SESSION_LEVEL_GUC_SURVIVES_AND_OPENS_PLATFORM_BRANCH` | **会话级 SET 被允许且打开平台分支** |
| T4 跨租户写入 | `SET LOCAL app.tenant_id=<A>` 后 INSERT `tenant_id=<B>` 的 SLA 实例 | `ERROR: new row violates row-level security policy for table "ops_sla_instance"` | 租户分支 WITH CHECK 生效 |

---

## 6. 连接池（L2）

| 项 | 值 | 位置 |
|---|---|---|
| 共享池 token | `DATABASE_POOL` | `db/database.module.ts:8` |
| 共享池配置 | `new Pool({ connectionString: buildConnectionString(), max: 10, idleTimeoutMillis: 30_000 })`；连接串经 `loadRuntimeDatabaseConfig(env)` 单一 fail-closed 入口构造，源码无默认 host/password | `db/database.module.ts:28-38`；`:15-19` |
| 平台池 token | **`PLATFORM_DATABASE_POOL` 已存在**（本阶段完成的模块化准备） | `db/platform-database.module.ts:21` |
| 平台池解析 | 读 `PLATFORM_DATABASE_URL`；未设/空白 → **回落共享池**并 `fallback_to_shared_pool=true`；自建池 `max: 5, idleTimeoutMillis: 30_000`；拒绝角色名 `postgres`/`superuser` 与 `options=…superuser|bypassrls`（`PLATFORM_DATABASE_URL_PRIVILEGED_ROLE_FORBIDDEN`）；连接角色仍必须是 `gcos_app` | `:34-64` |
| 回落状态暴露 | `isPlatformPoolFallback()` / `markPlatformPoolFallback()`，供 health 使用 | `:120-126`；`onApplicationShutdown` 仅关闭自建池 `:114-117` |
| 是否已有独立平台角色/独立库 | **没有**：平台池即使配置了 `PLATFORM_DATABASE_URL` 仍是 `gcos_app`（NOSUPERUSER NOBYPASSRLS）连接，平台能力仍只靠双 GUC 表达 | 同上注释 `:5-20` |

---

## 7. 四个 Worker 的 DB 访问路径（L2）

| Worker | 池 | 访问方式 | 位置 |
|---|---|---|---|
| **Outbox worker**（0061 v3） | `PLATFORM_DATABASE_POOL`（`@Optional`） | 状态迁移全走 SECURITY DEFINER v3 函数：`claim_v3`、`complete_v3`、`fail_v3`、`renew_v3`、`replay_v3`（replay 与审计用 `BEGIN` + 双 GUC 的 `set_config(..., true)`）；交付尝试行 `ops_outbox_delivery_attempt` 以 **gcos_app 直接 SQL** `INSERT … ON CONFLICT (entry_id, attempt_no) DO NOTHING` 与 `UPDATE … WHERE status='IN_PROGRESS' AND generation=$2 AND worker_owner=$7`（无事务跨外部调用） | `ops/outbox-worker.service.ts:161-164`（注入）、`:218`（claim）、`:326`（complete）、`:347`（fail）、`:390`（renew 心跳）、`:449-451`（replay）；SQL 常量 `ops/outbox/outbox-v3.ts:165-183`（OPEN）、`:188-199`（FINALIZE） |
| **SLA worker** | `PLATFORM_DATABASE_POOL`（`@Optional`） | `pool.connect()` → `BEGIN` → `set_config('app.platform_ops_scope','1',true)` + `set_config('app.platform_actor_id','system:sla-worker',true)` → 直接对 `ops_sla_instance`/`ops_sla_event`/`ops_audit_entry` 做 CTE 写入 → `COMMIT` | `ops/sla-worker.service.ts:53`（注入）、`:83-90`（上下文）、`:92-…`（breach CTE） |
| **Media Distribution worker**（0063 契约） | `DATABASE_POOL`（共享池） | `withPlatformContext(pool, WORKER_ACTOR, …)`（`media.repository.ts:84-85` 事务本地双 GUC）→ 直接对 `media_distribution` / `media_distribution_attempt` DML（RLS 平台分支放行） | `media/distribution.worker.ts:306`（注入 `DATABASE_POOL`）、`:360, :557-558, :580, :670, :702, :963, :1062, :1154`（`withPlatformContext`） |
| **File scan worker**（0059/0064） | `PLATFORM_DATABASE_POOL`（`@Optional`） | 直接 `SELECT * FROM public.gcos_file_scan_claim($1,$2)`（SECURITY DEFINER，owner `migadmin`，**函数内不校验平台 GUC**，仅靠 EXECUTE 授权）；文件状态更新与 `file_security_event` 写入随后在调用方事务内 | `files/file-scan.worker.ts:48`（注入）、`:95`（claim 调用）、`:174`（`INSERT INTO public.file_security_event`） |

> 注意：media worker 仍用共享 `DATABASE_POOL` + `withPlatformContext`，而不是 `PLATFORM_DATABASE_POOL`；四个 worker 中只有 outbox / sla / file-scan 使用 `PLATFORM_DATABASE_POOL`（默认仍回落共享池）。

---

## 8. 0065 权限矩阵实测（供 security-lead 引用 RBAC 矩阵）

```
PLATFORM_OWNER   | 21 | dashboard:read, merchant:read, store:read, product:read, order:read, merchant:suspend, audit:read, role:manage,
                       refund:read, refund:decide, refund:submit, refund:resolve, ledger:read, risk:read,
                       account:legal-hold, account:recovery-approve,
                       ops:outbox:read, ops:outbox:manage, ops:sla:read, ops:sla:manage, ops:media:read
PLATFORM_ADMIN   | 20 | 同上但无 role:manage
PLATFORM_SUPPORT | 13 | dashboard/merchant/store/product/order:read, merchant:suspend, refund:read/decide/submit, risk:read,
                       ops:outbox:read, ops:sla:read, ops:media:read
PLATFORM_VIEWER  |  8 | dashboard/merchant/store/product/order:read, refund:read, risk:read, ops:media:read
PLATFORM_SRE     |  7 | dashboard:read, role:manage, ops:outbox:read, ops:outbox:manage, ops:sla:read, ops:sla:manage, ops:media:read
```
（`platform:ops:media:read` 由 0065 新增，只读、五个角色全有；无任何 media 写位。）

---

## 9. 对 D-001 的事实性提示（不含方案选择）

- 只要平台路径与租户路径共用同一个数据库角色（`gcos_app`），**平台上下文就只能是「应用层声明」**；任何能执行任意 SQL 的路径（SQL 注入、被攻陷的依赖、误用的 raw query）都可以声明平台身份并越过 RLS 平台分支（T1c/T3 实测）。
- 当前真正具备「非调用方可伪造」性质的访问路径只有：**SECURITY DEFINER 函数**（117 个，其中 103 个 gcos_app 可执行；这些函数的边界 = 函数体自身校验 + owner 的权限，而不依赖 GUC——但注意 `gcos_file_scan_claim` 这类无调用者校验的 definer 函数本身就是跨租户入口，任何拿到 EXECUTE 的会话都能用）。
- 另需纳入风险清单：36 个无 RLS 关系的隔离靠 SQL 谓词；31 张表对 gcos_app 开放 DELETE；16 个 definer 函数 owner 为超级用户 `migadmin`；旧式单值平台 GUC 仍有 12 条策略。
- 本证据不改变任何默认持久化模式（Outbox/Ops 默认 memory 等），也不代表生产已执行任何迁移。
