# GCOS-MVP05-S2-POSTGRES-EXECUTION-PLAN-REVISION-001 — 26B 正式分阶段执行方案

- 任务序号：26B
- 日期：2026-11-28
- 类型：DOCUMENTATION ONLY / EXECUTION PLAN CONSOLIDATION
- 依据：26-A、26A1、26A2、26A3
- 最终状态：**PASS — EXECUTION PLAN CONSOLIDATED**

> 本 PASS 仅表示“正式执行方案已完成合并与文档化”。它**不授权**任何数据库操作、补丁创建、T1–T12、CartModule 切换或源码修改。数据库侧在未获得创始人新授权并关闭 G0 门禁前保持 **BLOCKED — DATABASE EXECUTION NOT AUTHORIZED**。

---

## 0. 执行范围与禁止事项

### 0.1 本方案范围

本方案把 26-A、26A1、26A2、26A3 已通过的设计结论转为：

- 明确的 G0–G18 执行阶段；
- 五个专用 Owner 与 26 个 SECURITY DEFINER 函数的最终权限状态；
- 每阶段前置/后置断言；
- 失败停止规则；
- 应用连接门禁；
- 0015 Down fail-closed 策略与人工恢复方案；
- P0/P1/P2 风险登记与创始人待批准事项。

### 0.2 本任务明确未执行

- 未连接 PostgreSQL；
- 未执行任何 SQL 或 Migration；
- 未创建 0014a / 0015 或其他补丁文件；
- 未修改任何 Migration、源码、PRD、ADR、冻结文件；
- 未执行 T1–T12 或回归测试；
- 未切换 CartModule；
- 未操作支付、Provider、Fee、Ledger；
- 未删除容器、数据卷、测试数据或旧备份。

### 0.3 永久冻结边界

以下事项不在本方案授权内，必须保持冻结：

- 支付 / Provider / Fee / Ledger 业务实现与数据；
- PRD、ADR、冻结决策文件；
- `cart.module.ts` 的 InMemory 绑定；
- `database.module.ts` 源码；
- 生产、云端、共享或真实商户数据库；
- 冻结 Migration 文件 0001–0014 的文本；
- 旧备份快照与滚动保留策略。

---

## 1. 吸收的修订结论

| 来源 | 已吸收结论 |
|---|---|
| 26-A | R1 直接用 `gcos_app`；版本账本；0014a 独立补丁；0011→0012 门禁；密码安全轮换 |
| 26A1 | 五个专用 Owner；0007 跨租户函数用 BYPASSRLS-only Owner；0015 Owner hardening；禁止 SUPERUSER Owner |
| 26A2 | 两项嵌套 EXECUTE GRANT；禁止迁移管理员临时 Owner 成员关系；逐 Owner 最小表权限 |
| 26A3 | PUBLIC ACL 检查改为 `proacl/aclexplode/grantee=0`；G.4 正反权限核验；0015 Down fail-closed；完整执行门禁 |

**关键强制修订**：

1. 采用五个 Owner：`gcos_platform_definer_rls`、`gcos_platform_definer`、`gcos_ops_definer`、`gcos_public_index_definer`、`gcos_s1_owner`。
2. 两项嵌套 GRANT 必须写入 0015：
   ```sql
   GRANT EXECUTE ON FUNCTION public.gcos_platform_require(TEXT,TEXT) TO gcos_platform_definer_rls;
   GRANT EXECUTE ON FUNCTION public.gcos_platform_role_permissions(platform_role_name) TO gcos_platform_definer;
   ```
3. `gcos_test_admin` 为 SUPERUSER，`ALTER FUNCTION OWNER` 不需要成员关系；不得设置任何临时 Owner 成员关系窗口。
4. PUBLIC EXECUTE 验收使用 `COALESCE(proacl, acldefault('f'::"char", proowner))` + `aclexplode(grantee=0)`。
5. 0015 Down 必须为 fail-closed no-op，禁止自动恢复 SUPERUSER Owner 或重开 PUBLIC EXECUTE。
6. 0014a 必须在 0014 前；0015 必须在应用连接前；任一失败立即停止。

---

## 2. Migration 顺序与依赖图

```mermaid
flowchart TD
  G0[G0 授权/SHA/隔离/备份] --> G1[0001 auth_tenant]
  G1 --> G2[gcos_app 密码轮换准备]
  G2 --> G3[0002 → 0003 → 0004 → 0005 → 0006 → 0007]
  G3 --> G4[0008 owner uniqueness]
  G4 --> G5[0009 owner lifecycle + 账本]
  G5 --> G6[0010 audit identity + 签名门禁]
  G6 --> G7[0011 website → 0012 ACL]
  G7 --> G8[0013 quote_fee → 0013 patch]
  G8 --> G9[0014a cart guard fix]
  G9 --> G10[0014 cart Up]
  G10 --> G11[0015 owner hardening Up]
  G11 --> G12[Owner/ACL/RLS/proconfig/嵌套 EXECUTE 验收]
  G12 --> G13[gcos_app 应用连接与角色验收]
  G13 --> G14[测试数据]
  G14 --> G15[T1–T12]
  G15 --> G16[Cart/Quote 回归]
  G16 --> G17[Repository 数据库验证]
  G17 --> G18[最终报告与备份]
```

### 2.1 关键依赖

| 依赖 | 说明 |
|---|---|
| 0006 → 0004 | `customer_order_store_fk` / `customer_order_product_fk` 依赖 0004 唯一键 |
| 0007 → 0006 | 平台函数软依赖订单/交付对象 |
| 0008 → 0007 | 单 active OWNER 唯一索引依赖 `platform_role` |
| 0009 → 0008 | bootstrap/revoke 依赖 0008 唯一索引为最终防线 |
| 0010 → 0009 | 0010 必须先 DROP 4/2 参旧签名再建 5/3 参新签名 |
| 0011 → 0012 | 0012 立即撤销 `public_website_index` 写权限 |
| 0013 → 0011 | patch 前置依赖 `gcos_website_immutable_guard()` |
| 0014 → 0004/0013 | 依赖 `store_id_tenant_uq` 与 `quote_id_tenant_uq` |
| 0014a → 0014 | 0014a 添加 `product_id_store_tenant_uq` 并显式前置断言 |
| 0015 → 0014 | 必须在所有 DEFiner 函数与 Cart 对象创建后执行 |
| 应用连接 → 0015 | 0015 全量验收 PASS 前禁止 `gcos_app` 连接 |

---

## 3. 五个 Owner 角色属性与权限矩阵

| Owner | 属性 | 管理函数数 | BYPASSRLS | NOLOGIN | 最小表权限摘要 |
|---|---|---:|---|---|---|
| `gcos_platform_definer_rls` | NOSUPERUSER / NOCREATEDB / NOCREATEROLE / NOREPLICATION / NOINHERIT | 8 | **是** | 是 | SELECT 9 张平台/租户表；INSERT audit；UPDATE tenant |
| `gcos_platform_definer` | 同上，NOBYPASSRLS | 6 | 否 | 是 | SELECT 平台身份/会话/审计表；INSERT/UPDATE platform_session |
| `gcos_ops_definer` | 同上，NOBYPASSRLS | 2 | 否 | 是 | SELECT app_user/platform_role；INSERT 3 表；UPDATE 2 表 |
| `gcos_public_index_definer` | 同上，NOBYPASSRLS | 1 | 否 | 是 | INSERT/UPDATE/DELETE `public_store_index` |
| `gcos_s1_owner` | 0013 已创建：NOBYPASSRLS / NOREPLICATION / NOINHERIT | 9 | 否 | 是 | 7 张表 owner-implicit + 0013 显式 GRANT |

### 3.1 `gcos_platform_definer_rls` 最小表权限

- SELECT：`public.tenant`, `public.store`, `public.product`, `public.customer_order`, `public.merchant_profile`, `public.membership`, `public.app_user`, `public.delivery_entitlement`, `public.platform_role`
- INSERT：`public.platform_audit_log`
- UPDATE：`public.tenant`
- DELETE：无

### 3.2 `gcos_platform_definer` 最小表权限

- SELECT：`public.platform_session`, `public.platform_role`, `public.app_user`, `public.platform_audit_log`
- INSERT：`public.platform_session`
- UPDATE：`public.platform_session`
- DELETE：无
- EXECUTE：`public.gcos_platform_role_permissions(platform_role_name)`

### 3.3 `gcos_ops_definer` 最小表权限

- SELECT：`public.app_user`, `public.platform_role`
- INSERT：`public.app_user`, `public.platform_role`, `public.platform_audit_log`
- UPDATE：`public.platform_role`, `public.platform_session`
- DELETE：无

### 3.4 `gcos_public_index_definer` 最小表权限

- INSERT / UPDATE / DELETE：`public.public_store_index`
- SELECT：无

### 3.5 `gcos_s1_owner` 最小表权限

- Owner-implicit 表：`approved_currency`, `quote`, `quote_order_binding`, `fee_line`, `quote_access`, `fee_policy_global`, `fee_policy_region`
- 0013 显式 GRANT：`SELECT, INSERT ON public.customer_order`；`SELECT ON public.product, public.platform_session, public.platform_role, public.app_user`
- 禁止新增：任何 `DELETE` 权限；`cart/cart_item` 权限；对平台身份表的 INSERT/UPDATE/DELETE

---

## 4. 26 个 SECURITY DEFINER 函数最终 ACL 矩阵

| # | 函数 | Owner | PUBLIC | gcos_app | gcos_test_app | 其他 Owner EXECUTE | 嵌套/触发 | search_path |
|---:|---|---|---|---|---|---|---|---|
| 1 | `gcos_sync_public_store_index()` | public_index_definer | false | false | false | 无 | 触发器间接 | public |
| 2 | `gcos_platform_resolve_session(TEXT)` | definer | false | true | false | 无 | → role_permissions | public |
| 3 | `gcos_platform_require(TEXT,TEXT)` | definer | false | true | false | **rls** | → role_permissions | public |
| 4 | `gcos_platform_dashboard(TEXT)` | rls | false | true | false | 无 | → require | public |
| 5 | `gcos_platform_merchants(TEXT,TEXT)` | rls | false | true | false | 无 | → require | public |
| 6 | `gcos_platform_merchant_detail(TEXT,CHAR(26))` | rls | false | true | false | 无 | → require | public |
| 7 | `gcos_platform_stores(TEXT)` | rls | false | true | false | 无 | → require | public |
| 8 | `gcos_platform_products(TEXT)` | rls | false | true | false | 无 | → require | public |
| 9 | `gcos_platform_orders(TEXT,TEXT)` | rls | false | true | false | 无 | → require | public |
| 10 | `gcos_platform_set_tenant_status(TEXT,CHAR(26),TEXT,TEXT)` | rls | false | true | false | 无 | → require | public |
| 11 | `gcos_platform_audit_list(TEXT,INT)` | definer | false | true | false | 无 | 同 Owner → require | public |
| 12 | `gcos_tenant_is_active(CHAR(26))` | rls | false | true | false | 无 | 无嵌套 | public |
| 13 | `gcos_platform_role_for_user(CHAR(26))` | definer | false | true | false | 无 | → role_permissions | public |
| 14 | `gcos_platform_create_session(CHAR(26),CHAR(26),CHAR(64),TIMESTAMPTZ)` | definer | false | true | false | 无 | 无嵌套 | public |
| 15 | `gcos_platform_revoke_session(CHAR(64))` | definer | false | true | false | 无 | 无嵌套 | public |
| 16 | `gcos_platform_owner_bootstrap(CHAR(26),TEXT,TEXT,TEXT,TEXT)` | ops | false | false | false | 无 | ops only | public |
| 17 | `gcos_platform_owner_revoke(CHAR(26),TEXT,TEXT)` | ops | false | false | false | 无 | ops only | public |
| 18 | `gcos_fee_policy_require(TEXT,TEXT)` | s1 | false | true | false | 无 | 无嵌套 | pg_catalog, public, pg_temp |
| 19 | `gcos_quote_access_lookup(CHAR(64),CHAR(26),TEXT)` | s1 | false | true | false | 无 | 被 finalize 调用 | pg_catalog, public, pg_temp |
| 20 | `gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26))` | s1 | false | **false** | false | 无 | 内部，同 Owner | pg_catalog, public, pg_temp |
| 21 | `gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26))` | s1 | false | **false** | false | 无 | 内部，同 Owner | pg_catalog, public, pg_temp |
| 22 | `gcos_quote_cancel(CHAR(26),CHAR(26))` | s1 | false | true | false | 无 | 无嵌套 | pg_catalog, public, pg_temp |
| 23 | `gcos_quote_order_finalize(10 args)` | s1 | false | true | false | 无 | → lookup/bind/consume | pg_catalog, public, pg_temp |
| 24 | `gcos_fee_line_build(6 args)` | s1 | false | true | false | 无 | 无嵌套 | pg_catalog, public, pg_temp |
| 25 | `gcos_quote_access_create(CHAR(64),CHAR(26),CHAR(26),TIMESTAMPTZ)` | s1 | false | true | false | 无 | 无嵌套 | pg_catalog, public, pg_temp |
| 26 | `gcos_quote_access_revoke(CHAR(64),CHAR(26),CHAR(26))` | s1 | false | true | false | 无 | 无嵌套 | pg_catalog, public, pg_temp |

支撑函数（非 SECURITY DEFINER，不计入 26）：`gcos_platform_role_permissions(platform_role_name)` — PUBLIC=false，gcos_app=true，**gcos_platform_definer=true（新增）**，gcos_test_app=false。

---

## 5. 两项嵌套 EXECUTE 授权

必须写入 0015 Up，且在 Owner 变更后执行：

```sql
GRANT EXECUTE ON FUNCTION public.gcos_platform_require(TEXT,TEXT)
  TO gcos_platform_definer_rls;

GRANT EXECUTE ON FUNCTION public.gcos_platform_role_permissions(platform_role_name)
  TO gcos_platform_definer;
```

不得把这两项 GRANT 授予 `gcos_app`、`gcos_test_app` 或 PUBLIC。  
`gcos_app` 不因这两项 GRANT 获得额外权限，因为它不是 rls/definer Owner 的成员，两个 Owner 均 NOLOGIN。

---

## 6. 修正后的验收 SQL（G12 使用）

> 所有 catalog / information_schema 查询必须以迁移管理员或 superuser 连接执行。`information_schema.role_table_grants` 会按当前角色过滤，不能用 `gcos_app` 连接判定。

### 6.1 PUBLIC / gcos_app / gcos_test_app EXECUTE 与 proconfig

```sql
WITH fn AS (
  SELECT p.oid,
         p.oid::regprocedure AS func,
         p.proowner,
         p.prosecdef,
         p.proconfig,
         p.proacl IS NULL AS proacl_is_null,
         COALESCE(p.proacl, acldefault('f'::"char", p.proowner)) AS effective_acl
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.prosecdef
),
acl AS (
  SELECT f.oid,
         COALESCE(bool_or(a.grantee = 0 AND a.privilege_type = 'EXECUTE'), false) AS public_execute,
         COALESCE(bool_or(a.grantee = (SELECT oid FROM pg_roles WHERE rolname='gcos_app')
                          AND a.privilege_type='EXECUTE'), false) AS app_explicit_execute,
         COALESCE(bool_or(a.grantee = (SELECT oid FROM pg_roles WHERE rolname='gcos_test_app')
                          AND a.privilege_type='EXECUTE'), false) AS test_explicit_execute
    FROM fn f
    LEFT JOIN LATERAL aclexplode(f.effective_acl) a ON TRUE
   GROUP BY f.oid
)
SELECT f.func,
       o.rolname AS owner,
       o.rolsuper AS owner_super,
       o.rolbypassrls AS owner_bypass,
       f.proacl_is_null,
       a.public_execute,
       has_function_privilege('gcos_app', f.oid, 'EXECUTE') AS app_effective_execute,
       has_function_privilege('gcos_test_app', f.oid, 'EXECUTE') AS test_effective_execute,
       has_function_privilege('gcos_platform_definer_rls', f.oid, 'EXECUTE') AS rls_owner_execute,
       has_function_privilege('gcos_platform_definer', f.oid, 'EXECUTE') AS definer_owner_execute,
       has_function_privilege('gcos_s1_owner', f.oid, 'EXECUTE') AS s1_owner_execute,
       f.proconfig
  FROM fn f
  JOIN pg_roles o ON o.oid = f.proowner
  JOIN acl a ON a.oid = f.oid
 ORDER BY f.func;
```

期望：26 行；`owner_super=false`；`public_execute=false`；`test_effective_execute=false`；`app_effective_execute` 21 true / 5 false；`proconfig` 非空且符合第 4 节分组；两项嵌套 GRANT 对应行为 true。

### 6.2 Owner 表权限：显式 / 隐式 / 继承 / 有效 / RLS

```sql
-- 显式 ACL（含默认 ACL 展开）
WITH t AS (
  SELECT c.oid, c.relname, c.relowner,
         COALESCE(c.relacl, acldefault('r'::"char", c.relowner)) AS effective_acl
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public'
)
SELECT t.relname, r.rolname AS grantee,
       string_agg(DISTINCT a.privilege_type, ',' ORDER BY a.privilege_type) AS privileges
  FROM t
  LEFT JOIN LATERAL aclexplode(t.effective_acl) a ON TRUE
  LEFT JOIN pg_roles r ON r.oid = a.grantee
 WHERE r.rolname IN ('gcos_platform_definer_rls','gcos_platform_definer',
                     'gcos_ops_definer','gcos_public_index_definer','gcos_s1_owner')
 GROUP BY t.relname, r.rolname
 ORDER BY r.rolname, t.relname;

-- Owner 隐式权限来源
SELECT c.relname, o.rolname AS table_owner
  FROM pg_class c
  JOIN pg_roles o ON o.oid = c.relowner
  JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public'
   AND o.rolname IN ('gcos_s1_owner','gcos_platform_definer_rls',
                     'gcos_platform_definer','gcos_ops_definer','gcos_public_index_definer')
 ORDER BY o.rolname, c.relname;

-- 有效权限正向断言
WITH req(role_name, table_name, priv) AS (
  VALUES
    ('gcos_platform_definer_rls','tenant','SELECT'),
    ('gcos_platform_definer_rls','store','SELECT'),
    ('gcos_platform_definer_rls','product','SELECT'),
    ('gcos_platform_definer_rls','customer_order','SELECT'),
    ('gcos_platform_definer_rls','merchant_profile','SELECT'),
    ('gcos_platform_definer_rls','membership','SELECT'),
    ('gcos_platform_definer_rls','app_user','SELECT'),
    ('gcos_platform_definer_rls','delivery_entitlement','SELECT'),
    ('gcos_platform_definer_rls','platform_role','SELECT'),
    ('gcos_platform_definer_rls','platform_audit_log','INSERT'),
    ('gcos_platform_definer_rls','tenant','UPDATE'),
    ('gcos_platform_definer','platform_session','SELECT'),
    ('gcos_platform_definer','platform_role','SELECT'),
    ('gcos_platform_definer','app_user','SELECT'),
    ('gcos_platform_definer','platform_audit_log','SELECT'),
    ('gcos_platform_definer','platform_session','INSERT'),
    ('gcos_platform_definer','platform_session','UPDATE'),
    ('gcos_ops_definer','app_user','SELECT'),
    ('gcos_ops_definer','platform_role','SELECT'),
    ('gcos_ops_definer','app_user','INSERT'),
    ('gcos_ops_definer','platform_role','INSERT'),
    ('gcos_ops_definer','platform_audit_log','INSERT'),
    ('gcos_ops_definer','platform_role','UPDATE'),
    ('gcos_ops_definer','platform_session','UPDATE'),
    ('gcos_public_index_definer','public_store_index','INSERT'),
    ('gcos_public_index_definer','public_store_index','UPDATE'),
    ('gcos_public_index_definer','public_store_index','DELETE'),
    ('gcos_s1_owner','customer_order','SELECT'),
    ('gcos_s1_owner','customer_order','INSERT'),
    ('gcos_s1_owner','product','SELECT'),
    ('gcos_s1_owner','platform_session','SELECT'),
    ('gcos_s1_owner','platform_role','SELECT'),
    ('gcos_s1_owner','app_user','SELECT')
)
SELECT role_name, table_name, priv,
       has_table_privilege(role_name, 'public.'||table_name, priv) AS expected_ok
  FROM req
 ORDER BY role_name, table_name, priv;

-- 不应有权限反向断言
WITH deny(role_name, table_name, priv) AS (
  VALUES
    ('gcos_app','platform_role','SELECT'),
    ('gcos_app','platform_session','SELECT'),
    ('gcos_app','platform_audit_log','SELECT'),
    ('gcos_app','public_website_index','INSERT'),
    ('gcos_app','public_website_index','UPDATE'),
    ('gcos_app','public_website_index','DELETE'),
    ('gcos_platform_definer_rls','platform_session','SELECT'),
    ('gcos_platform_definer_rls','platform_audit_log','SELECT'),
    ('gcos_ops_definer','tenant','SELECT'),
    ('gcos_public_index_definer','store','SELECT'),
    ('gcos_s1_owner','cart','SELECT'),
    ('gcos_s1_owner','cart_item','SELECT'),
    ('gcos_s1_owner','platform_session','INSERT'),
    ('gcos_s1_owner','platform_role','UPDATE'),
    ('gcos_s1_owner','app_user','UPDATE')
)
SELECT role_name, table_name, priv,
       has_table_privilege(role_name, 'public.'||table_name, priv) AS forbidden_granted
  FROM deny
 ORDER BY role_name, table_name, priv;

-- FORCE RLS
SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public'
   AND c.relname IN ('tenant','store','product','customer_order','order_item',
                     'delivery_entitlement','quote','quote_order_binding','fee_line',
                     'cart','cart_item')
 ORDER BY c.relname;
```

期望：正向断言全部 true；反向断言全部 false；FORCE RLS 列表全部 `true,true`。

### 6.3 高权限 Owner 成员关系与间接继承

```sql
SELECT pg_has_role('gcos_app', r.rolname, 'MEMBER') AS app_member,
       pg_has_role('gcos_app', r.rolname, 'USAGE') AS app_usage,
       pg_has_role('gcos_test_app', r.rolname, 'MEMBER') AS test_member,
       pg_has_role('gcos_test_admin', r.rolname, 'MEMBER') AS admin_member,
       r.rolname
  FROM pg_roles r
 WHERE r.rolname IN ('gcos_platform_definer_rls','gcos_platform_definer',
                     'gcos_ops_definer','gcos_public_index_definer','gcos_s1_owner')
 ORDER BY r.rolname;

WITH RECURSIVE role_graph AS (
  SELECT a.member, a.roleid, 1 AS depth
    FROM pg_auth_members a
  UNION ALL
  SELECT rg.member, a.roleid, rg.depth + 1
    FROM role_graph rg
    JOIN pg_auth_members a ON a.member = rg.roleid
   WHERE rg.depth < 10
)
SELECT m.rolname AS member, g.rolname AS reachable_role, min(rg.depth) AS depth
  FROM role_graph rg
  JOIN pg_roles m ON m.oid = rg.member
  JOIN pg_roles g ON g.oid = rg.roleid
 WHERE m.rolname IN ('gcos_app','gcos_test_app','gcos_test_admin')
   AND g.rolname IN ('gcos_platform_definer_rls','gcos_platform_definer',
                     'gcos_ops_definer','gcos_public_index_definer','gcos_s1_owner')
 GROUP BY m.rolname, g.rolname
 ORDER BY depth;
```

期望：全部布尔 false；递归查询 0 行。该门禁只阻断**高权限 Owner**成员关系；`pg_read_all_data` 等无关系统角色成员关系不在此白/黑名单判定内，若存在须另行审查。

### 6.4 0015 Down 静态与运行态检查

静态（创建 0015 后执行，本方案不执行）：

```bash
grep -nE "ALTER FUNCTION .* OWNER TO gcos_test_admin|GRANT EXECUTE .* TO PUBLIC|GRANT .* TO gcos_app" \
  infrastructure/db/0015_security_definer_owner_hardening.down.sql
```

期望：无匹配。Down 只允许包含 fail-closed 异常：

```sql
RAISE EXCEPTION 'SECURITY_DOWN_AUTOMATIC_ROLLBACK_FORBIDDEN'
  USING ERRCODE = '42501';
```

运行态（需创始人单独授权后才可执行）：

```sql
BEGIN;
\i infrastructure/db/0015_security_definer_owner_hardening.down.sql
ROLLBACK;
```

期望：SQLSTATE `42501`，消息 `SECURITY_DOWN_AUTOMATIC_ROLLBACK_FORBIDDEN`；随后 ROLLBACK 完成，数据库状态不变。

---

## 7. G0–G18 阶段门禁

| 阶段 | 前置断言 | 后置断言 | 失败停止 | 继续条件 |
|---|---|---|---|---|
| G0 授权/SHA/隔离/备份 | 创始人新授权；依据 SHA 一致；容器 healthy；隔离库身份；备份前置解决 | 授权记录与证据齐全 | 任一失败 | 全部 PASS |
| G1 0001 | 空库、版本 0 | gcos_app/tenant/gcos_tenant_id 存在 | Up 非 0 | 对象存在 |
| G2 密码轮换准备 | `.gcos_pg16_env/db.env` 可读，凭证不外泄 | 轮换命令准备完毕；未写明文 | 泄露面存在 | 通道确认 |
| G3 0002–0007 | 0001 成功 | 基础对象、平台函数存在；应用仍断连 | 任一 Up 非 0 | 对象齐全 |
| G4 0008 | 0007 成功 | 单 active OWNER 唯一索引存在 | 前置 count >1 | 索引存在 |
| G5 0009 | 账本 max=9 前，旧签名不存在 | 4/2 参函数存在；账本=9 | 重放/签名冲突 | 账本推进 |
| G6 0010 | 账本 max=9，4/2 参存在 | 5/3 参唯一存在；4/2 参不存在；actor_source 约束存在 | 签名断言失败 | 账本=10 |
| G7 0011→0012 | 0011 Up 成功 | `public.public_website_index` SELECT=true，INSERT/UPDATE/DELETE=false | ACL 断言失败 | 立即完成 0012 |
| G8 0013 + patch | 0011/0012/0007 依赖存在 | 9 DEFINER 函数 owner=s1_owner；patch guard PASS | guard 失败 | 函数完整 |
| G9 0014a | 0004/0013 约束存在 | product constraint 存在；前置断言 PASS | 缺依赖 | 约束存在 |
| G10 0014 | 0014a 成功 | cart/cart_item、RLS、索引、复合 FK 存在 | 任一失败，24 号先例 | 对象验收 PASS |
| G11 0015 | 0014 成功；应用断连 | 5 Owner + 嵌套 GRANT + ACL 终态 | 任一失败 | 补丁验收 PASS |
| G12 全量验收 | 0015 成功 | 第 6 节全部 SQL PASS | 任一失败 | 全量 PASS |
| G13 应用连接 | G12 PASS；密码轮换完成 | gcos_app 连接成功；角色属性正确 | 角色/密码异常 | 连接与属性 PASS |
| G14 测试数据 | G13 PASS | 两租户/两 store/product/quote fixture 就绪 | fixture 异常 | 数据完整 |
| G15 T1–T12 | fixture 就绪 | 19A 逐项结果完整 | 任一 BLOCKED | 全部通过或明确 N/A |
| G16 Cart/Quote 回归 | T1–T12 完成 | 回归结果完整 | 回归失败 | 无回归 |
| G17 Repository 验证 | 回归通过 | 数据库验证结论可出具 | 证据不足 | 结论明确 |
| G18 报告与备份 | G17 完成 | 最终报告、总包、受管备份 PASS | 备份删除未授权 | 全部交付 |

**任何步骤失败：立即停止；不自动重试、不自动 Down、不跳过门禁。**

---

## 8. 应用连接门禁

在 G13 前必须全部满足：

- 0015 Up 完成且 G12 全量 PASS；
- `gcos_app`：`rolsuper=false`, `rolbypassrls=false`, `rolcreaterole=false`, `rolcreatedb=false`；
- `gcos_app/gcos_test_app/gcos_test_admin` 对五个高权限 Owner 的成员/USAGE 全为 false；
- 密码通过 `\password gcos_app` + stdin 等非 argv、非明文 SQL 方式轮换；
- `APP_DB_PASSWORD` 显式注入，覆盖源码默认开发密码回退；
- 连接串、日志、报告、ZIP 中无密码明文；
- 应用仍不得切换 CartModule。

---

## 9. 0015 Down 与人工恢复策略

- 0015 Down 必须是 fail-closed no-op，抛出 `SECURITY_DOWN_AUTOMATIC_ROLLBACK_FORBIDDEN`。
- 禁止自动恢复 SUPERUSER Owner、重开 PUBLIC EXECUTE、自动 DROP OWNER/ROLE。
- 0015 Up 前必须保存 `regprocedure/proowner/proacl/relacl/memberships` 快照到证据文件。
- 如需恢复，必须创始人单独授权，由 DBA 人工执行，且不得把 `gcos_app` 可调用函数 owner 恢复为 SUPERUSER。
- 恢复后必须重新执行第 6 节全量验收。

---

## 10. P0/P1/P2 风险登记

### P0（8 项，均为执行前门禁）

1. 创始人尚未授予第26号数据库执行授权。
2. 0014a 补丁尚未授权创建。
3. 0015 补丁尚未授权创建。
4. 0009/0010 版本账本与防重放门禁尚未实现。
5. `gcos_app` 密码安全轮换与 `APP_DB_PASSWORD` 注入尚未完成。
6. 备份滚动保留授权未决，最终备份无法无条件完成。
7. T8/T9 DB trigger 授权未决。
8. 0001–0015 Migration 执行尚未授权。

### P1（6 项）

1. 0006 backfill 在 FORCE RLS 下需迁移管理员绕过 RLS。
2. 0007 迁移初期函数 owner 为 SUPERUSER，必须维持应用断连。
3. 0011→0012 ACL 门禁尚未执行。
4. 0013 Quote/Fee 函数依赖 tenant GUC 与 FORCE RLS 正确性。
5. 0014 依赖对象与 0014a 生命周期需运行态验证。
6. 人工恢复策略需创始人批准后才可使用。

### P2（5 项）

1. `database.module.ts` 默认开发密码回退仍在源码。
2. `gcos_platform_role_permissions` 仍由迁移 SUPERUSER 拥有（invoker-rights，无提升）。
3. 0004 同类 regclass 守卫风险仅记录。
4. CartModule 仍绑定 InMemory。
5. 0006 触发器默认 PUBLIC EXECUTE 需 0015 撤销。

---

## 11. 创始人待批准事项清单

以下事项**不得视为本任务或 26A/26A1/26A2/26A3 已经授权**：

1. 创建 `infrastructure/db/0014a_cart_guard_fix.sql` 与 `.down.sql`。
2. 创建 `infrastructure/db/0015_security_definer_owner_hardening.sql` 与 `.down.sql`。
3. 执行 0001–0015 Migration。
4. 执行 T1–T12。
5. 执行 Cart/Quote 回归与 Repository 数据库验证。
6. 修改 `database.module.ts`。
7. 切换 CartModule 到 PostgreSQL Repository。
8. 删除测试容器或数据卷。
9. 删除旧备份快照或调整滚动保留策略。
10. 在人工恢复场景下执行 0015 Down 的替代恢复流程。
11. 授权 T8/T9 新增 DB trigger。
12. 触碰支付、Provider、Fee、Ledger 或任何生产/云端数据库。

---

## 12. 文件 SHA-256 清单

| 文件 | 大小 | SHA-256 |
|---|---:|---|
| `infrastructure/db/0001_auth_tenant.sql` | 6,239 | `fd4dbfb266618d08f238768fd93e2a5a3085a9daccd44870766d54763ddaa87d` |
| `infrastructure/db/0006_orders_delivery.sql` | 11,451 | `365d2cd457651b010144b277386de813ffd3dc17ea54107fbb98783a7f9b8627` |
| `infrastructure/db/0007_platform_admin.sql` | 22,858 | `75a1453a8e9aea157db1ce5775fecd5e5f7b7a99e71a03da1bdee36e059b1cb7` |
| `infrastructure/db/0008_platform_owner_uniqueness.sql` | 2,321 | `d9c9cb2e04bb38c0ad444811486764077257195dbe42929e11b5c1b60abfbd3c` |
| `infrastructure/db/0009_platform_owner_lifecycle.sql` | 5,628 | `e2a6ef128204c5c8f56d00c06e8643d72a1ecee5a746067d8735c1e7158b4bc0` |
| `infrastructure/db/0010_platform_owner_audit_identity.sql` | 7,386 | `b6f19c05a0fa9ce7d2dcf0f452ba971945a8499045860fc5d971c617363a4e94` |
| `infrastructure/db/0011_website_builder.sql` | 15,890 | `fd61bcbdbc18ead55020ab8b138b2903cb347d6b1e4bda97e52d012f3ce0404d` |
| `infrastructure/db/0012_website_public_index_acl.sql` | 1,765 | `4d650c99122e12cf93d68b5980f55e90bf8ded4344a3fb09f7588b9ff29e8e51` |
| `infrastructure/db/0013_quote_fee.sql` | 42,722 | `a7ef1228d135921c3e29a0c80943c4cccb227e9e21471b978cef46f87adcc0bb` |
| `infrastructure/db/0013_quote_access_write.patch.sql` | 26,864 | `08f2669ee6204d9140942a4bd21c37f898fe8dd089b4ff66d4a0b95c85b8c5e4` |
| `infrastructure/db/0014_cart.sql` | 7,602 | `5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97` |
| `infrastructure/db/0014_cart.down.sql` | 1,473 | `16265935cceb37adb82d094e03623a95bd8c01ba8a5ba09f5ff39b518871f6e4` |
| `apps/api/src/db/database.module.ts` | 2,348 | `06c53d6e5d42f67ea1910caac73e42eba55172baad9ad1fd53db7cbc557d4bbd` |
| `apps/api/src/db/test-db.config.ts` | 7,264 | `3deee1602124593b95d93fa38ec8f26fcbb7a7b4340fb660beb396bd8f662e08` |
| `docs/recovery/post-zip-history/26A_GCOS_POSTGRES_EXECUTION_READINESS_FINALIZATION_REPORT.md` | 24,513 | `c1859f6a6b296f6dcbdf44c1977bbdfbe74ef7ea302489dadf7366ff421c2d06` |
| `docs/recovery/post-zip-history/26A1_SECURITY_DEFINER_OWNER_AND_RLS_PRIVILEGE_REMEDIATION_DESIGN.md` | 47,225 | `6b5bd90a5dcdc08a652e24b644ea5b1a3d7bbddf0720674fb71273c4d29c64c4` |
| `docs/recovery/post-zip-history/26A2_SECURITY_DEFINER_NESTED_EXECUTE_ACL_AND_OWNER_MEMBERSHIP_REVIEW.md` | 30,062 | `a45980fced57a6945c8cccff76264d422c6c8d17b8eaa54e5e1d19aec5dbb87b` |
| `docs/recovery/post-zip-history/GCOS-MVP05-S2-POSTGRES-EXECUTION-PLAN-INDEPENDENT-SECURITY-CROSS-AUDIT-003.md` | 26,667 | `08ddcdf56a0cc8efbe1a79aaa81db62d67d84a42ce53fec66b977ea3f78715d4` |
| `GCOS_BACKUP_SYSTEM/M26_MIGRATION_SHA256.csv` | 3,631 | `1979941e52d6e5c0d33bf0c0254815f1b7e8c974b31c0cf4dd99cbee0778a587` |
| `GCOS_ALL_OUTPUTS_20261128.zip` | 44,665,767 | `230b8fca13b3067eb5d6c8aa82fdc2ea37b6b04eb197d33a1aaff8d7e7521b94` |

---

## 13. 最终状态

**PASS — EXECUTION PLAN CONSOLIDATED**

该 PASS 仅表示正式执行方案已完成合并，且所有设计级 P0 均有安全解决方案。它不表示数据库执行授权、不表示运行态 PASS、不表示补丁已创建或执行。创始人批准第 11 节事项并关闭 G0 门禁前，数据库侧保持 **BLOCKED — DATABASE EXECUTION NOT AUTHORIZED**。
