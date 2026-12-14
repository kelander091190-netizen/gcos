# GCOS-MVP05-S2-SECURITY-DEFINER-NESTED-EXECUTE-ACL-AND-OWNER-MEMBERSHIP-REVIEW-002 — 26A2 嵌套 EXECUTE 与 Owner 成员关系补充审计

- 任务序号：26A2
- 日期：2026-11-28
- 类型：READ-ONLY SECURITY DEFINER ACL SUPPLEMENTARY AUDIT
- 关联报告：26A1
- 最终状态：**PASS — NESTED EXECUTE ACL AND OWNER MEMBERSHIP DESIGN COMPLETE**

> 适用范围：本 PASS 表示“26A1 中遗漏的嵌套 EXECUTE 权限与迁移 Owner 成员关系已通过只读审查并给出完整修订设计”。它**不代表**数据库执行获批，**不代表**0015 补丁已创建或执行，**不代表**运行态已验收。若第26号任务书按 26A1 未修订版本执行，则仍为 **BLOCKED — NESTED EXECUTE ACL MISSING**。

---

## A. 执行边界与审查范围

### A.1 实际执行

- 只读审查 10 个文件（SHA 见 J 节）；
- 逐个核对 26 个目标运行态 SECURITY DEFINER 函数的嵌套调用边；
- 核对 `gcos_platform_require` 与 `gcos_platform_role_permissions` 的 EXECUTE ACL；
- 核对 SUPERUSER 迁移管理员执行 `ALTER FUNCTION ... OWNER TO` 是否必须持有目标 Owner 成员关系；
- 逐 Owner、逐函数列出最小表权限；
- 输出修订后的 0015 ACL 矩阵、运行态验收 SQL 与 26A1 修订建议。

### A.2 明确未执行

- 未连接 PostgreSQL；
- 未执行任何 SQL / Migration；
- 未创建或修改任何角色、Migration、补丁、源码；
- 未执行 0014a / 0015 / T1–T12；
- 未切换 CartModule；
- 未操作支付、Provider、Fee、Ledger；
- 未删除或清理容器、数据卷、测试数据；
- 未覆盖任何历史报告。

### A.3 核心发现

| 项目 | 结果 |
|---|---|
| 目标 SECURITY DEFINER 函数数 | 26 |
| 嵌套调用边总数 | 14 |
| 存在 EXECUTE 缺失的调用边 | **10** |
| 需新增 GRANT 的 ACL 项 | **2** |
| 迁移管理员所需临时 Owner 成员关系 | **0（不需要，必须从 26A1 设计中删除）** |
| 从低权限 Owner 向 SUPERUSER Owner 的调用边 | 0 |
| 当前 26A1 未修订设计状态 | BLOCKED — NESTED EXECUTE ACL MISSING |
| 本报告修订后目标状态 | PASS（设计态） |

---

## B. 完整嵌套 SECURITY DEFINER 调用图

> “调用方执行身份”在 SECURITY DEFINER 函数中等于调用方 Owner。  
> “被调用函数 EXECUTE 授权对象”指 26A1 设计完成后的 ACL（PUBLIC 已 REVOKE，gcos_app 按矩阵授权）。  
> “缺失”指 26A1 当前设计中调用方 Owner 未获 EXECUTE。

| # | 调用方函数（Owner） | 调用方执行身份 | 被调用函数（Owner） | 被调用方 EXECUTE 授权对象（26A1 设计） | 缺失 | 权限方向 |
|---:|---|---|---|---|---|---|
| 1 | `gcos_platform_dashboard`（`gcos_platform_definer_rls`） | `gcos_platform_definer_rls` | `gcos_platform_require`（`gcos_platform_definer`） | 仅 `gcos_app` | **是** | BYPASS Owner → NOBYPASS Owner（收窄） |
| 2 | `gcos_platform_merchants`（rls） | rls | `gcos_platform_require` | 仅 `gcos_app` | **是** | 收窄 |
| 3 | `gcos_platform_merchant_detail`（rls） | rls | `gcos_platform_require` | 仅 `gcos_app` | **是** | 收窄 |
| 4 | `gcos_platform_stores`（rls） | rls | `gcos_platform_require` | 仅 `gcos_app` | **是** | 收窄 |
| 5 | `gcos_platform_products`（rls） | rls | `gcos_platform_require` | 仅 `gcos_app` | **是** | 收窄 |
| 6 | `gcos_platform_orders`（rls） | rls | `gcos_platform_require` | 仅 `gcos_app` | **是** | 收窄 |
| 7 | `gcos_platform_set_tenant_status`（rls） | rls | `gcos_platform_require` | 仅 `gcos_app` | **是** | 收窄 |
| 8 | `gcos_platform_audit_list`（`gcos_platform_definer`） | `gcos_platform_definer` | `gcos_platform_require`（同 Owner） | Owner 隐式拥有 | 否 | 同 Owner |
| 9 | `gcos_platform_resolve_session`（`gcos_platform_definer`） | `gcos_platform_definer` | `gcos_platform_role_permissions`（invoker-rights，迁移 Owner） | 仅 `gcos_app` | **是** | 非 DEFINER 静态函数，无提升 |
| 10 | `gcos_platform_require`（`gcos_platform_definer`） | `gcos_platform_definer` | `gcos_platform_role_permissions` | 仅 `gcos_app` | **是** | 非 DEFINER 静态函数，无提升 |
| 11 | `gcos_platform_role_for_user`（`gcos_platform_definer`） | `gcos_platform_definer` | `gcos_platform_role_permissions` | 仅 `gcos_app` | **是** | 非 DEFINER 静态函数，无提升 |
| 12 | `gcos_quote_order_finalize`（`gcos_s1_owner`） | `gcos_s1_owner` | `gcos_quote_access_lookup`（同 Owner） | Owner 隐式拥有（gcos_app 也有） | 否 | 同 Owner |
| 13 | `gcos_quote_order_finalize`（s1） | s1 | `gcos_quote_order_bind`（同 Owner） | Owner 隐式拥有；gcos_app 无 | 否 | 同 Owner |
| 14 | `gcos_quote_order_finalize`（s1） | s1 | `gcos_quote_consume`（同 Owner） | Owner 隐式拥有；gcos_app 无 | 否 | 同 Owner |

### B.1 无嵌套调用的 DEFINER 函数

以下函数无 DEFINER → DEFINER 调用边，因此不涉及嵌套 EXECUTE 缺失：

- `gcos_sync_public_store_index()`（0006，触发器）
- `gcos_tenant_is_active(CHAR(26))`（0007，rls Owner，直接读 tenant）
- `gcos_platform_create_session(...)`、`gcos_platform_revoke_session(CHAR(64))`（0007，definer Owner）
- `gcos_platform_owner_bootstrap/revoke` 的 0009 旧签名与 0010 新签名（ops Owner）
- `gcos_fee_policy_require(TEXT,TEXT)`（0013，s1 Owner，内部权限数组，不调用 0007 函数）
- `gcos_quote_access_lookup(...)`、`gcos_quote_order_bind(...)`、`gcos_quote_consume(...)`、`gcos_quote_cancel(...)`（0013）
- `gcos_fee_line_build(...)`（0013）
- `gcos_quote_access_create(...)`、`gcos_quote_access_revoke(...)`（0013 patch）

### B.2 关于 8 个 rls Owner 函数的更正

26A2 任务书表述为“8 个由 `gcos_platform_definer_rls` 拥有的跨租户函数对 `gcos_platform_require` 的调用”。源码核实结果：

- 8 个 rls Owner 函数中，**7 个**调用 `gcos_platform_require`；
- `gcos_tenant_is_active(CHAR(26))` **不调用** `gcos_platform_require`，它只执行 `SELECT EXISTS ... FROM tenant`；
- 因此所需 GRANT 仍是对 `gcos_platform_require` 的一个角色级 GRANT，覆盖 7 个调用方。

### B.3 是否存在向更高权限 Owner 的调用路径

- `gcos_platform_definer_rls`（BYPASSRLS）→ `gcos_platform_definer`（NOBYPASSRLS）：权限**收窄**，不是提升。
- `gcos_platform_definer` → `gcos_platform_role_permissions`：被调用函数是 `LANGUAGE sql IMMUTABLE`、非 `SECURITY DEFINER`、无表访问、仅返回静态权限数组；即使其当前 owner 为迁移 SUPERUSER，调用仍以 invoker 身份运行，不产生 DEFINER 超级用户路径。
- `gcos_s1_owner` → `gcos_s1_owner`：同 Owner，无提升。
- 无任何边指向 `gcos_test_admin` 拥有的 SECURITY DEFINER 函数。

结论：**修订后不存在从低权限 Owner 向 SUPERUSER Owner 的调用路径。**

---

## C. EXECUTE 权限缺失与最小修复清单

### C.1 两处必须新增的 GRANT

| # | 缺失 ACL | 调用方 Owner | 被调用函数 | 修复 SQL（设计，本轮不执行） | 影响 |
|---:|---|---|---|---|---|
| 1 | `gcos_platform_definer_rls` 不能调用 `gcos_platform_require` | `gcos_platform_definer_rls` | `gcos_platform_require(TEXT,TEXT)` | `GRANT EXECUTE ON FUNCTION public.gcos_platform_require(TEXT,TEXT) TO gcos_platform_definer_rls;` | 修复 7 个跨租户平台函数的 `permission denied for function` |
| 2 | `gcos_platform_definer` 不能调用 `gcos_platform_role_permissions` | `gcos_platform_definer` | `gcos_platform_role_permissions(platform_role_name)` | `GRANT EXECUTE ON FUNCTION public.gcos_platform_role_permissions(platform_role_name) TO gcos_platform_definer;` | 修复 `resolve_session`、`require`、`role_for_user` 的嵌套失败 |

说明：

- `gcos_platform_role_permissions` 不在 26 个 DEFINER 函数清单内，但它是 3 个 DEFINER 函数的被调函数，必须在 0015 ACL 最终矩阵中作为“支撑函数”列出。
- 两项 GRANT 应在 0015 内部、Owner 变更完成后、`REVOKE ALL FROM PUBLIC/gcos_test_app` 与 `GRANT EXECUTE TO gcos_app` 一同重放，保证 `proacl` 终态可验证。

### C.2 该 GRANT 不会使 gcos_app 获得额外权限

1. GRANT 的被授权方是 `gcos_platform_definer_rls` / `gcos_platform_definer`，不是 `gcos_app`。
2. `gcos_app` 不是这两个 Owner 的成员；0015 必须断言 `pg_has_role('gcos_app', owner, 'MEMBER'|'USAGE') = false`。
3. 两个 Owner 均为 `NOLOGIN`，不能作为应用连接角色使用。
4. `gcos_app` 在 0007 中已直接拥有 `gcos_platform_require` 与 `gcos_platform_role_permissions` 的 EXECUTE；新增 GRANT 没有扩大 `gcos_app` 的直接 ACL。
5. 嵌套调用时，被调用函数以被调用方 Owner 执行（`require` 为 NOBYPASSRLS，`role_permissions` 为 invoker-rights），不会让 `gcos_app` 获得 BYPASSRLS 或 SUPERUSER 能力。

---

## D. 迁移管理员成员关系必要性结论

### D.1 PostgreSQL 权限语义

`ALTER FUNCTION ... OWNER TO new_owner` 要求执行者：

- 是 `new_owner` 的成员；并且
- `new_owner` 对函数所在 schema 具有 CREATE 权限；

**但 SUPERUSER 自动绕过这些限制。**

23 号环境已证明迁移连接使用 `gcos_test_admin`，其属性为 `rolsuper=true`。因此：

- `gcos_test_admin` 可以直接把函数 owner 改为任意 NOLOGIN Owner；
- **不需要** `GRANT gcos_platform_definer_rls TO gcos_test_admin` 等临时成员关系；
- 也不需要先给新 Owner 显式 `GRANT CREATE ON SCHEMA public`（SUPERUSER 绕过；且本设计刻意不授予 schema CREATE 以保持最小权限）。

### D.2 对 26A1 的修正

26A1 H.3 中“迁移管理员执行；迁移完成后再撤销其成员关系”以及 I.2 中“`gcos_test_admin` 的临时成员关系在补丁后也为 0 行”的表述应删除/改写为：

> `gcos_test_admin` 为 SUPERUSER，执行 `ALTER FUNCTION OWNER` 不需要任何目标 Owner 成员关系。0015 必须全程保持 `gcos_app`、`gcos_test_app`、`gcos_test_admin` 对全部高权限 Owner 的成员关系为 0，不设“临时允许”窗口。

### D.3 失败停止条件

- 若未来迁移不再使用 SUPERUSER 角色，而是改用非超级用户迁移账户，则本结论失效；该场景必须重新审查并单独授权，当前视为 BLOCKED。
- 若运行态发现任何 `pg_auth_members` 行包含上述三个角色作为 member、且 granted role 为任一高权限 Owner，立即 BLOCKED，不得继续。

---

## E. 五个 Owner 的最小表权限清单（逐函数）

> “owner-implicit”表示该表由 0013 `ALTER TABLE ... OWNER TO gcos_s1_owner` 拥有，owner 隐式具备全部 DML；仍逐项列出以证明最小性。  
> 未列出的表不得授予。  
> 所有 RLS 表仍受 `FORCE ROW LEVEL SECURITY` 约束；BYPASSRLS 仅授予 `gcos_platform_definer_rls`。

### E.1 `gcos_platform_definer_rls`（8 函数）

| 函数 | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| `gcos_platform_dashboard(TEXT)` | `tenant`, `store`, `product`, `customer_order` | 无 | 无 | 无 |
| `gcos_platform_merchants(TEXT,TEXT)` | `tenant`, `merchant_profile`, `membership`, `store`, `product`, `customer_order` | 无 | 无 | 无 |
| `gcos_platform_merchant_detail(TEXT,CHAR(26))` | `tenant`, `merchant_profile`, `membership`, `app_user`, `store`, `product`, `customer_order` | 无 | 无 | 无 |
| `gcos_platform_stores(TEXT)` | `store`, `tenant`, `product` | 无 | 无 | 无 |
| `gcos_platform_products(TEXT)` | `product`, `tenant`, `store` | 无 | 无 | 无 |
| `gcos_platform_orders(TEXT,TEXT)` | `customer_order`, `tenant`, `delivery_entitlement` | 无 | 无 | 无 |
| `gcos_platform_set_tenant_status(TEXT,CHAR(26),TEXT,TEXT)` | `tenant`, `platform_role` | `platform_audit_log` | `tenant` | 无 |
| `gcos_tenant_is_active(CHAR(26))` | `tenant` | 无 | 无 | 无 |

**Union 最小 GRANT**：
- SELECT：`public.tenant`, `public.store`, `public.product`, `public.customer_order`, `public.merchant_profile`, `public.membership`, `public.app_user`, `public.delivery_entitlement`, `public.platform_role`
- INSERT：`public.platform_audit_log`
- UPDATE：`public.tenant`
- DELETE：无

### E.2 `gcos_platform_definer`（6 函数 + 1 支撑函数）

| 函数 | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| `gcos_platform_resolve_session(TEXT)` | `platform_session`, `platform_role`, `app_user` | 无 | 无 | 无 |
| `gcos_platform_require(TEXT,TEXT)` | `platform_session`, `platform_role` | 无 | 无 | 无 |
| `gcos_platform_audit_list(TEXT,INT)` | `platform_audit_log` | 无 | 无 | 无 |
| `gcos_platform_role_for_user(CHAR(26))` | `platform_role` | 无 | 无 | 无 |
| `gcos_platform_create_session(CHAR(26),CHAR(26),CHAR(64),TIMESTAMPTZ)` | 无 | `platform_session` | 无 | 无 |
| `gcos_platform_revoke_session(CHAR(64))` | 无 | 无 | `platform_session` | 无 |
| `gcos_platform_role_permissions(platform_role_name)`（非 DEFINER 支撑函数） | 无（静态 CASE） | 无 | 无 | 无 |

**Union 最小 GRANT**：
- SELECT：`public.platform_session`, `public.platform_role`, `public.app_user`, `public.platform_audit_log`
- INSERT：`public.platform_session`
- UPDATE：`public.platform_session`
- DELETE：无
- EXECUTE：`public.gcos_platform_role_permissions(platform_role_name)`（见 C.1）

### E.3 `gcos_ops_definer`（2 函数）

| 函数 | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| `gcos_platform_owner_bootstrap(CHAR(26),TEXT,TEXT,TEXT,TEXT)` | `app_user`, `platform_role` | `app_user`, `platform_role`, `platform_audit_log` | 无 | 无 |
| `gcos_platform_owner_revoke(CHAR(26),TEXT,TEXT)` | 无（UPDATE 的 WHERE 不需要额外 SELECT） | `platform_audit_log` | `platform_role`, `platform_session` | 无 |

**Union 最小 GRANT**：
- SELECT：`public.app_user`, `public.platform_role`
- INSERT：`public.app_user`, `public.platform_role`, `public.platform_audit_log`
- UPDATE：`public.platform_role`, `public.platform_session`
- DELETE：无

### E.4 `gcos_public_index_definer`（1 函数）

| 函数 | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| `gcos_sync_public_store_index()` | 无（只读 `NEW/OLD`） | `public_store_index` | `public_store_index`（`ON CONFLICT DO UPDATE`） | `public_store_index` |

**Union 最小 GRANT**：
- INSERT / UPDATE / DELETE：`public.public_store_index`
- SELECT：无

### E.5 `gcos_s1_owner`（9 函数）

| 函数 | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| `gcos_fee_policy_require(TEXT,TEXT)` | `platform_session`, `platform_role`, `app_user`（0013 显式 GRANT） | 无 | 无 | 无 |
| `gcos_quote_access_lookup(CHAR(64),CHAR(26),TEXT)` | `quote_access`（owner-implicit）, `quote`（owner-implicit） | 无 | 无 | 无 |
| `gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26))` | `quote`（owner-implicit）, `quote_order_binding`（owner-implicit）, `customer_order`, `product` | `quote_order_binding`（owner-implicit） | 无 | 无 |
| `gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26))` | `quote`（owner-implicit）, `quote_order_binding`（owner-implicit）, `customer_order`, `product` | 无 | `quote`（owner-implicit） | 无 |
| `gcos_quote_cancel(CHAR(26),CHAR(26))` | 无 | 无 | `quote`（owner-implicit） | 无 |
| `gcos_quote_order_finalize(10 args)` | `quote`（owner-implicit）, `product` | `customer_order` | `quote_access`（owner-implicit） | 无 |
| `gcos_fee_line_build(CHAR(26),CHAR(26),TIMESTAMPTZ,CHAR(2),VARCHAR(3),CHAR(26)[])` | `quote`（owner-implicit）, `fee_policy_region`（owner-implicit）, `fee_policy_global`（owner-implicit） | `fee_line`（owner-implicit） | 无 | 无 |
| `gcos_quote_access_create(CHAR(64),CHAR(26),CHAR(26),TIMESTAMPTZ)` | `quote`（owner-implicit）, `quote_access`（owner-implicit） | `quote_access`（owner-implicit） | 无 | 无 |
| `gcos_quote_access_revoke(CHAR(64),CHAR(26),CHAR(26))` | 无 | 无 | `quote_access`（owner-implicit） | 无 |

**Owner-implicit 表**（0013:815-821）：`approved_currency`, `quote`, `quote_order_binding`, `fee_line`, `quote_access`, `fee_policy_global`, `fee_policy_region`。  
**0013 显式 GRANT**（0013:838-842）：`SELECT, INSERT ON customer_order`；`SELECT ON product, platform_session, platform_role, app_user`。  
**不得新增**：`DELETE` 任何表；对 `cart`/`cart_item` 的任何权限；对 `platform_session/platform_role/app_user` 的 INSERT/UPDATE/DELETE。

---

## F. 修订后的 0015 ACL 最终矩阵（26 函数）

> 缩写：PUB=PUBLIC EXECUTE；APP=gcos_app EXECUTE；TEST=gcos_test_app EXECUTE；其他=其他 Owner 必要 EXECUTE；内部/触发=调用链或触发器说明。

| # | 函数 | Owner | PUB | APP | TEST | 其他 Owner EXECUTE | 内部 / 触发 |
|---:|---|---|---|---|---|---|---|
| 1 | `gcos_sync_public_store_index()` | `gcos_public_index_definer` | false | false | false | 无 | 触发器间接；由 `store` DML 触发 |
| 2 | `gcos_platform_resolve_session(TEXT)` | `gcos_platform_definer` | false | true | false | 无 | 调用 `gcos_platform_role_permissions`（需 GRANT） |
| 3 | `gcos_platform_require(TEXT,TEXT)` | `gcos_platform_definer` | false | true | false | **`gcos_platform_definer_rls`（新增）** | 调用 `gcos_platform_role_permissions`（需 GRANT） |
| 4 | `gcos_platform_dashboard(TEXT)` | `gcos_platform_definer_rls` | false | true | false | 无 | 调用 require（已由 #3 修复） |
| 5 | `gcos_platform_merchants(TEXT,TEXT)` | rls | false | true | false | 无 | 调用 require |
| 6 | `gcos_platform_merchant_detail(TEXT,CHAR(26))` | rls | false | true | false | 无 | 调用 require |
| 7 | `gcos_platform_stores(TEXT)` | rls | false | true | false | 无 | 调用 require |
| 8 | `gcos_platform_products(TEXT)` | rls | false | true | false | 无 | 调用 require |
| 9 | `gcos_platform_orders(TEXT,TEXT)` | rls | false | true | false | 无 | 调用 require |
| 10 | `gcos_platform_set_tenant_status(TEXT,CHAR(26),TEXT,TEXT)` | rls | false | true | false | 无 | 调用 require |
| 11 | `gcos_platform_audit_list(TEXT,INT)` | `gcos_platform_definer` | false | true | false | 无 | 同 Owner 调用 require，无需额外 GRANT |
| 12 | `gcos_tenant_is_active(CHAR(26))` | rls | false | true | false | 无 | 无嵌套 |
| 13 | `gcos_platform_role_for_user(CHAR(26))` | `gcos_platform_definer` | false | true | false | 无 | 调用 `gcos_platform_role_permissions` |
| 14 | `gcos_platform_create_session(CHAR(26),CHAR(26),CHAR(64),TIMESTAMPTZ)` | `gcos_platform_definer` | false | true | false | 无 | 无嵌套 |
| 15 | `gcos_platform_revoke_session(CHAR(64))` | `gcos_platform_definer` | false | true | false | 无 | 无嵌套 |
| 16 | `gcos_platform_owner_bootstrap(CHAR(26),TEXT,TEXT,TEXT,TEXT)` | `gcos_ops_definer` | false | false | false | 无 | 仅 ops 连接 |
| 17 | `gcos_platform_owner_revoke(CHAR(26),TEXT,TEXT)` | `gcos_ops_definer` | false | false | false | 无 | 仅 ops 连接 |
| 18 | `gcos_fee_policy_require(TEXT,TEXT)` | `gcos_s1_owner` | false | true | false | 无 | 无嵌套 |
| 19 | `gcos_quote_access_lookup(CHAR(64),CHAR(26),TEXT)` | `gcos_s1_owner` | false | true | false | 无 | 被 finalize 调用 |
| 20 | `gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26))` | `gcos_s1_owner` | false | **false** | false | 无 | 内部；仅 finalize 同 Owner 调用 |
| 21 | `gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26))` | `gcos_s1_owner` | false | **false** | false | 无 | 内部；仅 finalize 同 Owner 调用 |
| 22 | `gcos_quote_cancel(CHAR(26),CHAR(26))` | `gcos_s1_owner` | false | true | false | 无 | 无嵌套 |
| 23 | `gcos_quote_order_finalize(10 args)` | `gcos_s1_owner` | false | true | false | 无 | 调用 lookup/bind/consume（同 Owner） |
| 24 | `gcos_fee_line_build(6 args)` | `gcos_s1_owner` | false | true | false | 无 | 无嵌套 |
| 25 | `gcos_quote_access_create(CHAR(64),CHAR(26),CHAR(26),TIMESTAMPTZ)` | `gcos_s1_owner` | false | true | false | 无 | 无嵌套 |
| 26 | `gcos_quote_access_revoke(CHAR(64),CHAR(26),CHAR(26))` | `gcos_s1_owner` | false | true | false | 无 | 无嵌套 |

**支撑函数（非 DEFINER，不计入 26）**：`gcos_platform_role_permissions(platform_role_name)` — PUBLIC=false，gcos_app=true，**gcos_platform_definer=true（新增）**，gcos_test_app=false。

应用账户直接 EXECUTE 统计：`APP=true` 共 **21 行**（#2–#15 的 14 个平台函数 + #18/#19/#22/#23/#24/#25/#26 的 7 个 Quote/Fee 对外函数）；`APP=false` 共 **5 行**（#1 触发器函数、#16/#17 两个 ops 生命周期函数、#20/#21 两个内部函数）。该统计与 26A1 I.4 一致。

---

## G. PostgreSQL 16.6 运行态验收 SQL 设计（仅设计，本轮不执行）

### G.1 嵌套 EXECUTE 验证

```sql
SELECT p.oid::regprocedure AS func,
       has_function_privilege('gcos_platform_definer_rls', p.oid, 'EXECUTE') AS rls_owner_exec,
       has_function_privilege('gcos_platform_definer', p.oid, 'EXECUTE') AS definer_owner_exec,
       has_function_privilege('gcos_s1_owner', p.oid, 'EXECUTE') AS s1_owner_exec
  FROM pg_proc p
 WHERE p.oid = 'public.gcos_platform_require(TEXT,TEXT)'::regprocedure
    OR p.oid = 'public.gcos_platform_role_permissions(platform_role_name)'::regprocedure
    OR p.oid = 'public.gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26))'::regprocedure
    OR p.oid = 'public.gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26))'::regprocedure
 ORDER BY func;
```

期望：
- `gcos_platform_require`：`rls_owner_exec=true`, `definer_owner_exec=true`（同 Owner）
- `gcos_platform_role_permissions`：`definer_owner_exec=true`
- `gcos_quote_order_bind` / `gcos_quote_consume`：`s1_owner_exec=true`（owner 隐式），`gcos_app` 的执行权限另由 G.2 验证为 false

### G.2 应用账户与成员关系门禁

```sql
SELECT pg_has_role('gcos_app', r.rolname, 'MEMBER') AS app_member,
       pg_has_role('gcos_app', r.rolname, 'USAGE')  AS app_usage,
       pg_has_role('gcos_test_app', r.rolname, 'MEMBER') AS test_member,
       pg_has_role('gcos_test_admin', r.rolname, 'MEMBER') AS admin_member,
       r.rolname
  FROM pg_roles r
 WHERE r.rolname IN ('gcos_platform_definer_rls','gcos_platform_definer',
                     'gcos_ops_definer','gcos_public_index_definer','gcos_s1_owner')
 ORDER BY r.rolname;

SELECT m.rolname AS member, g.rolname AS granted_role
  FROM pg_auth_members a
  JOIN pg_roles m ON m.oid = a.member
  JOIN pg_roles g ON g.oid = a.roleid
 WHERE m.rolname IN ('gcos_app','gcos_test_app','gcos_test_admin')
   AND g.rolname IN ('gcos_platform_definer_rls','gcos_platform_definer',
                     'gcos_ops_definer','gcos_public_index_definer','gcos_s1_owner');
```

期望：全部布尔 false；第二条查询 0 行（包括 `gcos_test_admin`，无临时窗口）。

### G.3 26 函数 Owner / ACL 全量矩阵

```sql
SELECT p.oid::regprocedure AS func,
       o.rolname AS owner,
       o.rolsuper AS owner_super,
       o.rolbypassrls AS owner_bypass,
       has_function_privilege('public', p.oid, 'EXECUTE') AS pub_exec,
       has_function_privilege('gcos_app', p.oid, 'EXECUTE') AS app_exec,
       has_function_privilege('gcos_test_app', p.oid, 'EXECUTE') AS test_exec,
       p.prosecdef, p.proconfig
  FROM pg_proc p
  JOIN pg_roles o ON o.oid = p.proowner
  JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.prosecdef
 ORDER BY func;
```

期望：26 行；`owner_super=false` 全部；`pub_exec=false` 全部；`test_exec=false` 全部；`app_exec=true` 21 行 / false 5 行；`owner_bypass=true` 恰好 8 行。

### G.4 Owner 最小表权限验证

```sql
SELECT grantee, table_name,
       string_agg(privilege_type, ',' ORDER BY privilege_type) AS privileges
  FROM information_schema.role_table_grants
 WHERE grantee IN ('gcos_platform_definer_rls','gcos_platform_definer',
                   'gcos_ops_definer','gcos_public_index_definer','gcos_s1_owner')
   AND table_schema = 'public'
 GROUP BY grantee, table_name
 ORDER BY grantee, table_name;
```

期望：与 E 节 Union 最小 GRANT 完全一致；`gcos_s1_owner` 的 owner-implicit 表不出现在 `role_table_grants` 中属正常，需另以表 owner 检查确认。

### G.5 0011→0012 正确表名

```sql
SELECT has_table_privilege('gcos_app','public.public_website_index','SELECT') AS select_ok,
       has_table_privilege('gcos_app','public.public_website_index','INSERT') AS insert_bad,
       has_table_privilege('gcos_app','public.public_website_index','UPDATE') AS update_bad,
       has_table_privilege('gcos_app','public.public_website_index','DELETE') AS delete_bad;
```

期望：SELECT=true，其余 false。

---

## H. 对 26A1 报告的逐项修订建议

| 26A1 位置 | 问题 | 修订要求 |
|---|---|---|
| H.3 第 3 步注释 | 写“迁移管理员执行；迁移完成后再撤销其成员关系” | 删除；改为“gcos_test_admin 为 SUPERUSER，直接 ALTER OWNER，不需要任何成员关系” |
| I.2 | 期望 `gcos_test_admin` 临时成员关系补丁后为 0 | 改为“全程为 0，不设临时窗口” |
| H.3 ACL 重放段 | 只写 REVOKE/GRANT 给 gcos_app，未含嵌套调用方 | 新增两条 GRANT：`require → gcos_platform_definer_rls`、`role_permissions → gcos_platform_definer` |
| B.2 / A.3 | 表述“8 个 rls 函数对 require 的调用” | 更正为“8 个 rls 函数中 7 个调用 require；tenant_is_active 不调用” |
| E 节 | 表权限用“最小表权限（省略逐表清单）” | 替换为 26A2 E 节逐函数、逐 DML 清单 |
| F 节 | RLS 风险矩阵未列嵌套 EXECUTE 缺失 | 新增 P0 项：7 个平台函数缺 require EXECUTE、3 个函数缺 role_permissions EXECUTE |
| I.4 | 未验证嵌套调用方 Owner 的 EXECUTE | 新增 26A2 G.1 查询 |
| J 节前置条件 | 未包含嵌套 ACL 门禁 | 新增“G.1/G.2 全部 PASS 后才允许应用连接” |
| L 节风险计数 | 未计入嵌套 ACL 缺失 | P0 由 5 增至 8（本轮定位两项 ACL 缺失 + 一项成员关系设计错误） |

---

## I. 未解决问题与风险等级

### I.1 P0（8 项）

- **P0-01**：7 个 rls Owner 平台函数缺少对 `gcos_platform_require` 的 EXECUTE（26A1 未授）。
- **P0-02**：3 个 definer Owner 函数缺少对 `gcos_platform_role_permissions` 的 EXECUTE（26A1 未授）。
- **P0-03**：26A1 H.3/I.2 设计了一个不必要的 SUPERUSER 临时 Owner 成员关系窗口，违反“始终不能成为 Owner 成员”的验收标准。
- **P0-04**：0014a Cart guard 补丁尚未授权创建/执行。
- **P0-05**：0015 Owner hardening 补丁尚未授权创建/执行。
- **P0-06**：0009/0010 版本账本与防重放门禁尚未实现。
- **P0-07**：`gcos_app` 密码轮换安全通道尚未落实。
- **P0-08**：24/25/26-A/26A1/26A2 成果尚未进入受管备份；滚动保留授权未决。

### I.2 P1（6 项）

- P1-01：8 个 rls Owner 函数的 BYPASSRLS 范围需运行态验证。
- P1-02：0006 `public_store_index` 对 `gcos_app` 保留直接 DML。
- P1-03：`gcos_s1_owner` FORCE RLS 下 tenant GUC 正确性需验证。
- P1-04：0011→0012 ACL 门禁尚未执行，表名已纠正。
- P1-05：T8/T9 DB trigger 授权未决。
- P1-06：未来若改用非 SUPERUSER 迁移账户，Owner 成员关系结论失效，须重新审查。

### I.3 P2（5 项）

- P2-01：`database.module.ts` 默认开发密码回退仍在源码。
- P2-02：`gcos_platform_role_permissions` 仍由迁移 SUPERUSER 拥有（invoker-rights，无 DEFINER 提升，属卫生问题）。
- P2-03：0004 同类 `regclass` 风险仅记录。
- P2-04：CartModule 仍绑定 InMemory。
- P2-05：0006 触发器函数默认 PUBLIC EXECUTE 需在 0015 中撤销。

---

## J. 审查文件 SHA-256

| 文件 | 大小 | SHA-256 |
|---|---:|---|
| `infrastructure/db/0006_orders_delivery.sql` | 11,451 | `365d2cd457651b010144b277386de813ffd3dc17ea54107fbb98783a7f9b8627` |
| `infrastructure/db/0007_platform_admin.sql` | 22,858 | `75a1453a8e9aea157db1ce5775fecd5e5f7b7a99e71a03da1bdee36e059b1cb7` |
| `infrastructure/db/0009_platform_owner_lifecycle.sql` | 5,628 | `e2a6ef128204c5c8f56d00c06e8643d72a1ecee5a746067d8735c1e7158b4bc0` |
| `infrastructure/db/0010_platform_owner_audit_identity.sql` | 7,386 | `b6f19c05a0fa9ce7d2dcf0f452ba971945a8499045860fc5d971c617363a4e94` |
| `infrastructure/db/0010_platform_owner_audit_identity.down.sql` | 5,156 | `3e52329b74deae842161b1bd3e000266386b270ed772f0e82baa1d7e3e2a60c9` |
| `infrastructure/db/0013_quote_fee.sql` | 42,722 | `a7ef1228d135921c3e29a0c80943c4cccb227e9e21471b978cef46f87adcc0bb` |
| `infrastructure/db/0013_quote_access_write.patch.sql` | 26,864 | `08f2669ee6204d9140942a4bd21c37f898fe8dd089b4ff66d4a0b95c85b8c5e4` |
| `apps/api/src/db/database.module.ts` | 2,348 | `06c53d6e5d42f67ea1910caac73e42eba55172baad9ad1fd53db7cbc557d4bbd` |
| `apps/api/src/db/test-db.config.ts` | 7,264 | `3deee1602124593b95d93fa38ec8f26fcbb7a7b4340fb660beb396bd8f662e08` |
| `docs/recovery/post-zip-history/26A1_SECURITY_DEFINER_OWNER_AND_RLS_PRIVILEGE_REMEDIATION_DESIGN.md` | 47,225 | `6b5bd90a5dcdc08a652e24b644ea5b1a3d7bbddf0720674fb71273c4d29c64c4` |

---

## K. 最终结论

**PASS — NESTED EXECUTE ACL AND OWNER MEMBERSHIP DESIGN COMPLETE**

严格含义：

- 14 条嵌套调用边已全部列出；
- 10 条缺失 EXECUTE 的边已定位，并归结为 2 条最小 GRANT；
- 已证明 `gcos_test_admin` SUPERUSER 不需要任何目标 Owner 成员关系，26A1 的临时成员关系设计必须删除；
- 5 个 Owner 的逐函数、逐 DML 最小权限清单已完整给出；
- 26 个目标函数的 Owner / PUBLIC / gcos_app / gcos_test_app / 其他 Owner EXECUTE / 内部 / 触发器终态已明确；
- 修订后目标状态不存在权限不足的调用失败路径，也不存在向 SUPERUSER Owner 的调用路径。

限制：

- 本 PASS **不代表**数据库执行获批；
- 本 PASS **不代表**0015 补丁已创建或执行；
- 26A1 未修订版本仍为 **BLOCKED — NESTED EXECUTE ACL MISSING**；
- 第26号任务书必须吸收 H 节全部修订，并在 G.1/G.2 全量验收 PASS 后才允许应用连接。
