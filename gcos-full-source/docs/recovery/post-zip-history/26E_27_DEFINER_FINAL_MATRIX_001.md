# GCOS 26E 最终 SECURITY DEFINER 与 Owner 权限矩阵

- 文件：`26E_27_DEFINER_FINAL_MATRIX_001.md`
- 任务：GCOS-MVP05-S2-POSTGRES-SECURITY-PATCH-FINALIZATION-001 / 26E
- 创始人正式决策：方案 A（第 27 函数 + 源表列级 SELECT）
- 类型：DESIGN REVISION / FILE CREATION ONLY
- 状态：**FINAL MATRIX RECORDED / FILE-LEVEL AUTHORING ONLY**

> 本文件不覆盖 `26B_POSTGRES_EXECUTION_PLAN_REVISION_001.md`、`26B_27_DEFINER_REVISION_001.md`、26C 或 26D 报告。它是 26E 的最终矩阵记录。它不表示 PostgreSQL Runtime PASS，也不表示数据库执行授权。

---

## 1. 创始人最终批准

### 1.1 第 27 个 SECURITY DEFINER 函数

- 函数：`public.gcos_sync_public_website_index()`
- 纳入目标矩阵，总数 **27**
- Owner：`gcos_public_index_definer`
- 与 `gcos_sync_public_store_index()` 共用 Owner
- `PUBLIC EXECUTE=false`
- `gcos_app EXECUTE=false`
- `gcos_test_app EXECUTE=false`
- `search_path=public`
- Owner 属性：`NOLOGIN / NOSUPERUSER / NOBYPASSRLS`

### 1.2 源业务表列级 SELECT（最终批准）

| 表 | 批准列级 SELECT |
|---|---|
| `public.website` | `id`, `slug`, `tenant_id`, `deleted_at` |
| `public.website_publish` | `website_id`, `current_release_id`, `status` |

限制：

- 仅授予以上列级 SELECT，**不得改为整表 SELECT**；
- 保留 `website` 与 `website_publish` 的 `ENABLE ROW LEVEL SECURITY` 与 `FORCE ROW LEVEL SECURITY`；
- 保留现有租户隔离策略；
- `gcos_public_index_definer` 保持 `NOBYPASSRLS`；
- 不得扩大 `gcos_app` 权限。

### 1.3 两个公开索引表权限

| 表 | Owner 权限 |
|---|---|
| `public.public_store_index` | SELECT, INSERT, UPDATE, DELETE |
| `public.public_website_index` | SELECT, INSERT, DELETE（**不授予 UPDATE**） |

上述权限仅授予 `gcos_public_index_definer`。

---

## 2. 五个 Owner 与属性

| Owner | NOLOGIN | NOSUPERUSER | BYPASSRLS | 管理函数数 |
|---|---|---|---|---:|
| `gcos_platform_definer_rls` | 是 | 是 | **是** | 8 |
| `gcos_platform_definer` | 是 | 是 | 否 | 6 |
| `gcos_ops_definer` | 是 | 是 | 否 | 2 |
| `gcos_public_index_definer` | 是 | 是 | 否 | 2 |
| `gcos_s1_owner` | 是 | 是 | 否 | 9 |

不得建立任何临时 Owner 成员关系。`gcos_app`、`gcos_test_app`、`gcos_test_admin` 对五个 Owner 的 MEMBER/USAGE 必须为 false。

---

## 3. 27 个 SECURITY DEFINER 函数最终矩阵

| # | 函数 | Owner | PUBLIC | gcos_app | gcos_test_app | search_path |
|---:|---|---|---|---|---|---|
| 1 | `gcos_sync_public_store_index()` | gcos_public_index_definer | false | false | false | public |
| 2 | `gcos_sync_public_website_index()` | gcos_public_index_definer | false | false | false | public |
| 3 | `gcos_platform_resolve_session(TEXT)` | gcos_platform_definer | false | true | false | public |
| 4 | `gcos_platform_require(TEXT,TEXT)` | gcos_platform_definer | false | true | false | public |
| 5 | `gcos_platform_dashboard(TEXT)` | gcos_platform_definer_rls | false | true | false | public |
| 6 | `gcos_platform_merchants(TEXT,TEXT)` | gcos_platform_definer_rls | false | true | false | public |
| 7 | `gcos_platform_merchant_detail(TEXT,CHAR(26))` | gcos_platform_definer_rls | false | true | false | public |
| 8 | `gcos_platform_stores(TEXT)` | gcos_platform_definer_rls | false | true | false | public |
| 9 | `gcos_platform_products(TEXT)` | gcos_platform_definer_rls | false | true | false | public |
| 10 | `gcos_platform_orders(TEXT,TEXT)` | gcos_platform_definer_rls | false | true | false | public |
| 11 | `gcos_platform_set_tenant_status(TEXT,CHAR(26),TEXT,TEXT)` | gcos_platform_definer_rls | false | true | false | public |
| 12 | `gcos_platform_audit_list(TEXT,INT)` | gcos_platform_definer | false | true | false | public |
| 13 | `gcos_tenant_is_active(CHAR(26))` | gcos_platform_definer_rls | false | true | false | public |
| 14 | `gcos_platform_role_for_user(CHAR(26))` | gcos_platform_definer | false | true | false | public |
| 15 | `gcos_platform_create_session(CHAR(26),CHAR(26),CHAR(64),TIMESTAMPTZ)` | gcos_platform_definer | false | true | false | public |
| 16 | `gcos_platform_revoke_session(CHAR(64))` | gcos_platform_definer | false | true | false | public |
| 17 | `gcos_platform_owner_bootstrap(CHAR(26),TEXT,TEXT,TEXT,TEXT)` | gcos_ops_definer | false | false | false | public |
| 18 | `gcos_platform_owner_revoke(CHAR(26),TEXT,TEXT)` | gcos_ops_definer | false | false | false | public |
| 19 | `gcos_fee_policy_require(TEXT,TEXT)` | gcos_s1_owner | false | true | false | pg_catalog, public, pg_temp |
| 20 | `gcos_quote_access_lookup(CHAR(64),CHAR(26),TEXT)` | gcos_s1_owner | false | true | false | pg_catalog, public, pg_temp |
| 21 | `gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26))` | gcos_s1_owner | false | false | false | pg_catalog, public, pg_temp |
| 22 | `gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26))` | gcos_s1_owner | false | false | false | pg_catalog, public, pg_temp |
| 23 | `gcos_quote_cancel(CHAR(26),CHAR(26))` | gcos_s1_owner | false | true | false | pg_catalog, public, pg_temp |
| 24 | `gcos_quote_order_finalize(CHAR(26),CHAR(26),CHAR(26),TEXT,TEXT,BIGINT,TEXT,TEXT,CHAR(64),CHAR(64))` | gcos_s1_owner | false | true | false | pg_catalog, public, pg_temp |
| 25 | `gcos_fee_line_build(CHAR(26),CHAR(26),TIMESTAMPTZ,CHAR(2),VARCHAR(3),CHAR(26)[])` | gcos_s1_owner | false | true | false | pg_catalog, public, pg_temp |
| 26 | `gcos_quote_access_create(CHAR(64),CHAR(26),CHAR(26),TIMESTAMPTZ)` | gcos_s1_owner | false | true | false | pg_catalog, public, pg_temp |
| 27 | `gcos_quote_access_revoke(CHAR(64),CHAR(26),CHAR(26))` | gcos_s1_owner | false | true | false | pg_catalog, public, pg_temp |

统计：`gcos_app EXECUTE=true` 21 个，`false` 6 个（#1、#2、#17、#18、#21、#22）。`gcos_test_app` 与 PUBLIC 全部 false。

非 SECURITY DEFINER 支撑函数 `gcos_platform_role_permissions(platform_role_name)` 不计入 27 个。

---

## 4. 两项嵌套 EXECUTE GRANT

```sql
GRANT EXECUTE ON FUNCTION public.gcos_platform_require(TEXT,TEXT)
  TO gcos_platform_definer_rls;

GRANT EXECUTE ON FUNCTION public.gcos_platform_role_permissions(platform_role_name)
  TO gcos_platform_definer;
```

### 4.1 三类授权边界（26F-P1-04 澄清）

1. **21 个 `gcos_app EXECUTE` 授权**：由第 3 节 27 函数矩阵正式批准，逐函数列于 `gcos_app=true` 行。#4 `gcos_platform_require(TEXT,TEXT)` 的 `gcos_app EXECUTE=true` 属于这一类，**是已批准权限，不是未批准泄露**。
2. **两项 Owner 专用嵌套 EXECUTE 授权**：即上表 `gcos_platform_definer_rls` 对 `gcos_platform_require`、以及 `gcos_platform_definer` 对 `gcos_platform_role_permissions` 的授权。这两项是函数内部调用所需，不得授予 PUBLIC 或 `gcos_test_app`；它们也不得被描述为给 `gcos_app` 新增权限。
3. **支撑函数 `gcos_platform_role_permissions(platform_role_name)` 的独立边界**：该函数为 INVOKER，不计入 27；`PUBLIC=false`、`gcos_test_app=false`、`gcos_app=true`（沿用 0007 基线授权），`gcos_platform_definer=true`（新增 Owner 嵌套授权）。除上述四项外不得扩大。

综上：PUBLIC 与 `gcos_test_app` 对 27 个 SECURITY DEFINER 函数及两项 Owner 专用嵌套授权均为 false；`gcos_app` 的 21 个函数授权与两项 Owner 专用授权相互独立，不得混为一谈。

---

## 5. Owner 最小表权限最终矩阵

### 5.1 `gcos_platform_definer_rls`

- SELECT：`tenant`, `store`, `product`, `customer_order`, `merchant_profile`, `membership`, `app_user`, `delivery_entitlement`, `platform_role`
- INSERT：`platform_audit_log`
- UPDATE：`tenant`
- DELETE：无

### 5.2 `gcos_platform_definer`

- SELECT：`platform_session`, `platform_role`, `app_user`, `platform_audit_log`
- INSERT / UPDATE：`platform_session`
- DELETE：无

### 5.3 `gcos_ops_definer`

- SELECT：`app_user`, `platform_role`
- INSERT：`app_user`, `platform_role`, `platform_audit_log`
- UPDATE：`platform_role`, `platform_session`
- DELETE：无

### 5.4 `gcos_public_index_definer`

| 对象 | 权限 |
|---|---|
| `public_store_index` | SELECT, INSERT, UPDATE, DELETE |
| `public_website_index` | SELECT, INSERT, DELETE |
| `public.website` | 列级 SELECT：`id`, `slug`, `tenant_id`, `deleted_at` |
| `public.website_publish` | 列级 SELECT：`website_id`, `current_release_id`, `status` |

不得整表 SELECT `website` / `website_publish`；不得 UPDATE `public_website_index`；不得 BYPASSRLS。

### 5.5 `gcos_s1_owner`

- Owner-implicit：`approved_currency`, `quote`, `quote_order_binding`, `fee_line`, `quote_access`, `fee_policy_global`, `fee_policy_region`
- 显式：`SELECT, INSERT ON customer_order`；`SELECT ON product, platform_session, platform_role, app_user`
- 禁止：DELETE、cart/cart_item 权限、平台身份表 INSERT/UPDATE/DELETE

---

## 6. 两个索引触发器权限证明

- `gcos_sync_public_store_index()`：DELETE WHERE 读 `store_id/slug` → SELECT；INSERT ON CONFLICT DO UPDATE → INSERT + UPDATE；共 SELECT/INSERT/UPDATE/DELETE on `public_store_index`。
- `gcos_sync_public_website_index()`：DELETE WHERE 读 `website_id` → SELECT；INSERT → INSERT；函数体无 UPDATE → SELECT/INSERT/DELETE on `public_website_index`；`INSERT...SELECT` 读 `website(id,slug,tenant_id,deleted_at)` 与 `website_publish(website_id,current_release_id,status)`，恰好被列级批准覆盖。
- 两个函数均为 `SECURITY DEFINER`、`search_path=public`，Owner 为 NOBYPASSRLS；FORCE RLS 仍生效，不绕过租户隔离。
- `gcos_app` 对 `public_website_index` 仅保留 0012 的 SELECT；0015 不扩大其权限。

---

## 7. G12 验收要求

未来的 `postgres_security_acceptance.sql` 必须断言：

1. SECURITY DEFINER 函数总数 = 27；
2. 27 个签名逐一匹配；
3. Owner、PUBLIC、gcos_app、gcos_test_app、proconfig 逐项匹配；
4. 列级 SELECT 精确匹配，整表 SELECT 为 false；
5. 表权限正反矩阵、Schema USAGE/CREATE、RLS/策略、成员关系、嵌套 GRANT；
6. 支撑函数不计入 27。

---

## 8. 未执行声明

本文件仅为设计记录。未连接数据库、未执行 SQL/Migration、未创建数据库对象、未修改源代码或冻结文件。
