# GCOS 26B 修订 — 27 个 SECURITY DEFINER 函数目标矩阵

- 文件：`26B_27_DEFINER_REVISION_001.md`
- 任务：GCOS-MVP05-S2-POSTGRES-SECURITY-PATCH-COMPLETION-001 / 26D
- 创始人正式决策：**方案 A**
- 类型：DESIGN REVISION / FILE CREATION ONLY
- 状态：**DESIGN REVISION COMPLETE / SECURITY PATCH AUTHORING BLOCKED PENDING SOURCE-TABLE ACL DECISION**

> 本文件不覆盖原始 `26B_POSTGRES_EXECUTION_PLAN_REVISION_001.md`，也不覆盖 26C 报告或 26C 已创建文件。它只记录创始人已批准的 27 函数目标矩阵修订。0015 与 G12 文件因逐字核验发现权限矩阵未覆盖的额外表读取操作而停止创建，详见 `26D_SECURITY_PATCH_COMPLETION_REPORT.md`。

---

## 1. 创始人批准的修订

1. 将 `public.gcos_sync_public_website_index()` 正式纳入 SECURITY DEFINER 目标矩阵。
2. `gcos_sync_public_website_index()` 与 `gcos_sync_public_store_index()` 共用 Owner：`gcos_public_index_definer`。
3. 两个公开索引触发器：
   - `PUBLIC EXECUTE = false`
   - `gcos_app EXECUTE = false`
   - `gcos_test_app EXECUTE = false`
   - `search_path = public`
4. `gcos_public_index_definer` 必须 `NOLOGIN / NOSUPERUSER / NOBYPASSRLS`。
5. 目标 SECURITY DEFINER 函数总数由 **26 修订为 27**。

---

## 2. 五个 Owner 与属性

| Owner | 属性 | BYPASSRLS | 说明 |
|---|---|---|---|
| `gcos_platform_definer_rls` | NOLOGIN / NOSUPERUSER / NOBYPASSRLS=false / NOCREATEDB / NOCREATEROLE / NOREPLICATION / NOINHERIT | **是** | 仅管理 8 个跨租户平台函数 |
| `gcos_platform_definer` | NOLOGIN / NOSUPERUSER / NOBYPASSRLS / NOCREATEDB / NOCREATEROLE / NOREPLICATION / NOINHERIT | 否 | 平台身份/会话/审计函数 |
| `gcos_ops_definer` | 同上 | 否 | 平台 Owner 生命周期函数 |
| `gcos_public_index_definer` | 同上 | 否 | 两个公开索引触发器共用 Owner |
| `gcos_s1_owner` | 0013 已创建：NOLOGIN / NOSUPERUSER / NOBYPASSRLS / NOREPLICATION / NOINHERIT | 否 | Quote/Fee 函数 |

不得建立任何临时 Owner 成员关系。`gcos_test_admin` 为 SUPERUSER，ALTER FUNCTION OWNER 不需要目标 Owner 成员关系。

---

## 3. 27 个 SECURITY DEFINER 函数完整矩阵

| # | 函数 | Owner | PUBLIC | gcos_app | gcos_test_app | search_path | 嵌套/说明 |
|---:|---|---|---|---|---|---|---|
| 1 | `gcos_sync_public_store_index()` | gcos_public_index_definer | false | false | false | public | store 触发器间接调用 |
| 2 | `gcos_sync_public_website_index()` | gcos_public_index_definer | false | false | false | public | website / website_publish 触发器间接调用 |
| 3 | `gcos_platform_resolve_session(TEXT)` | gcos_platform_definer | false | true | false | public | → role_permissions |
| 4 | `gcos_platform_require(TEXT,TEXT)` | gcos_platform_definer | false | true | false | public | → role_permissions；rls Owner 需 EXECUTE |
| 5 | `gcos_platform_dashboard(TEXT)` | gcos_platform_definer_rls | false | true | false | public | → require |
| 6 | `gcos_platform_merchants(TEXT,TEXT)` | gcos_platform_definer_rls | false | true | false | public | → require |
| 7 | `gcos_platform_merchant_detail(TEXT,CHAR(26))` | gcos_platform_definer_rls | false | true | false | public | → require |
| 8 | `gcos_platform_stores(TEXT)` | gcos_platform_definer_rls | false | true | false | public | → require |
| 9 | `gcos_platform_products(TEXT)` | gcos_platform_definer_rls | false | true | false | public | → require |
| 10 | `gcos_platform_orders(TEXT,TEXT)` | gcos_platform_definer_rls | false | true | false | public | → require |
| 11 | `gcos_platform_set_tenant_status(TEXT,CHAR(26),TEXT,TEXT)` | gcos_platform_definer_rls | false | true | false | public | → require |
| 12 | `gcos_platform_audit_list(TEXT,INT)` | gcos_platform_definer | false | true | false | public | → require |
| 13 | `gcos_tenant_is_active(CHAR(26))` | gcos_platform_definer_rls | false | true | false | public | 无嵌套 |
| 14 | `gcos_platform_role_for_user(CHAR(26))` | gcos_platform_definer | false | true | false | public | → role_permissions |
| 15 | `gcos_platform_create_session(CHAR(26),CHAR(26),CHAR(64),TIMESTAMPTZ)` | gcos_platform_definer | false | true | false | public | 无嵌套 |
| 16 | `gcos_platform_revoke_session(CHAR(64))` | gcos_platform_definer | false | true | false | public | 无嵌套 |
| 17 | `gcos_platform_owner_bootstrap(CHAR(26),TEXT,TEXT,TEXT,TEXT)` | gcos_ops_definer | false | false | false | public | 0010 新 5 参签名 |
| 18 | `gcos_platform_owner_revoke(CHAR(26),TEXT,TEXT)` | gcos_ops_definer | false | false | false | public | 0010 新 3 参签名 |
| 19 | `gcos_fee_policy_require(TEXT,TEXT)` | gcos_s1_owner | false | true | false | pg_catalog, public, pg_temp | 无嵌套 |
| 20 | `gcos_quote_access_lookup(CHAR(64),CHAR(26),TEXT)` | gcos_s1_owner | false | true | false | pg_catalog, public, pg_temp | 被 finalize 调用 |
| 21 | `gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26))` | gcos_s1_owner | false | false | false | pg_catalog, public, pg_temp | 内部同 Owner |
| 22 | `gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26))` | gcos_s1_owner | false | false | false | pg_catalog, public, pg_temp | 内部同 Owner |
| 23 | `gcos_quote_cancel(CHAR(26),CHAR(26))` | gcos_s1_owner | false | true | false | pg_catalog, public, pg_temp | 无嵌套 |
| 24 | `gcos_quote_order_finalize(CHAR(26),CHAR(26),CHAR(26),TEXT,TEXT,BIGINT,TEXT,TEXT,CHAR(64),CHAR(64))` | gcos_s1_owner | false | true | false | pg_catalog, public, pg_temp | → lookup/bind/consume |
| 25 | `gcos_fee_line_build(CHAR(26),CHAR(26),TIMESTAMPTZ,CHAR(2),VARCHAR(3),CHAR(26)[])` | gcos_s1_owner | false | true | false | pg_catalog, public, pg_temp | 无嵌套 |
| 26 | `gcos_quote_access_create(CHAR(64),CHAR(26),CHAR(26),TIMESTAMPTZ)` | gcos_s1_owner | false | true | false | pg_catalog, public, pg_temp | 无嵌套 |
| 27 | `gcos_quote_access_revoke(CHAR(64),CHAR(26),CHAR(26))` | gcos_s1_owner | false | true | false | pg_catalog, public, pg_temp | 无嵌套 |

统计：`gcos_app EXECUTE = true` 共 **21** 个，`false` 共 **6** 个（#1、#2、#17、#18、#21、#22）。`gcos_test_app` 全为 false；PUBLIC 全为 false。

非 SECURITY DEFINER 支撑函数 `gcos_platform_role_permissions(platform_role_name)` 不计入 27 个，终态为 PUBLIC=false、gcos_app=true、gcos_test_app=false、gcos_platform_definer=true。

---

## 4. 两项嵌套 EXECUTE GRANT

必须保留在 0015 Up：

```sql
GRANT EXECUTE ON FUNCTION public.gcos_platform_require(TEXT,TEXT)
  TO gcos_platform_definer_rls;

GRANT EXECUTE ON FUNCTION public.gcos_platform_role_permissions(platform_role_name)
  TO gcos_platform_definer;
```

不得授予 PUBLIC、`gcos_app`、`gcos_test_app`。

---

## 5. Owner 最小表权限矩阵（含索引表修订）

### 5.1 `gcos_platform_definer_rls`

- SELECT：`tenant`, `store`, `product`, `customer_order`, `merchant_profile`, `membership`, `app_user`, `delivery_entitlement`, `platform_role`
- INSERT：`platform_audit_log`
- UPDATE：`tenant`
- DELETE：无

### 5.2 `gcos_platform_definer`

- SELECT：`platform_session`, `platform_role`, `app_user`, `platform_audit_log`
- INSERT / UPDATE：`platform_session`
- DELETE：无
- EXECUTE：`gcos_platform_role_permissions(platform_role_name)`

### 5.3 `gcos_ops_definer`

- SELECT：`app_user`, `platform_role`
- INSERT：`app_user`, `platform_role`, `platform_audit_log`
- UPDATE：`platform_role`, `platform_session`
- DELETE：无

### 5.4 `gcos_public_index_definer`（本轮修订重点）

基于逐字函数体与 PostgreSQL 权限规则：

| 表 | 最小权限 | 依据 |
|---|---|---|
| `public_store_index` | SELECT, INSERT, UPDATE, DELETE | `DELETE ... WHERE store_id=... OR slug=...` 需要 SELECT 读取列；`INSERT ... ON CONFLICT DO UPDATE` 需要 INSERT + UPDATE |
| `public_website_index` | SELECT, INSERT, DELETE | `DELETE ... WHERE website_id=...` 需要 SELECT 读取列；函数只 INSERT，不 UPDATE；0012 已撤销 gcos_app 直接写权限 |
| `website` | SELECT（**未获矩阵授权，待批准**） | `INSERT ... SELECT FROM website w ...` 读取 `slug/id/tenant_id/deleted_at` |
| `website_publish` | SELECT（**未获矩阵授权，待批准**） | `INSERT ... SELECT ... JOIN website_publish p` 读取 `current_release_id/status/website_id` |

> 停止条件：`website` 与 `website_publish` 的 SELECT 不在创始人已批准的 Owner 最小权限矩阵内。按 26D 指令“不自行扩大授权”，本轮未创建 0015 Up/Down 与 G12；这两项待创始人明确批准后才能写入。

### 5.5 `gcos_s1_owner`

- Owner-implicit：`approved_currency`, `quote`, `quote_order_binding`, `fee_line`, `quote_access`, `fee_policy_global`, `fee_policy_region`
- 0013 显式：`SELECT, INSERT ON customer_order`；`SELECT ON product, platform_session, platform_role, app_user`
- 禁止新增：DELETE；cart/cart_item 权限；平台身份表 INSERT/UPDATE/DELETE

---

## 6. G12 验收更新要求

未来 0015 获批并创建后，`postgres_security_acceptance.sql` 必须：

1. 断言 `SECURITY DEFINER` 函数总数 **= 27**，不是 26；
2. 逐函数断言上表 27 行 Owner、PUBLIC、gcos_app、gcos_test_app、proconfig；
3. 特别断言两个公开索引触发器 Owner=`gcos_public_index_definer`、ACL 全 false、`search_path=public`；
4. PUBLIC ACL 使用 `COALESCE(p.proacl, acldefault('f'::"char", p.proowner))` + `aclexplode()` + `grantee=0`；
5. 成员关系查询同时限定 `granted_role` 与 `member`；
6. 正向/负向表权限包含 `public_store_index`、`public_website_index`，以及获批后的 `website`、`website_publish` SELECT；
7. 不得把 `gcos_platform_role_permissions` 等非 DEFINER 支撑函数计入 27。

---

## 7. 本文件未执行事项

- 未连接数据库；
- 未执行 SQL 或 Migration；
- 未创建 0015 Up/Down；
- 未创建 G12 验收 SQL；
- 未修改 0001–0014 冻结文件、源码、CartModule、PRD、ADR 或历史报告。
