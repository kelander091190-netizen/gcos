# GCOS-MVP05-S2-POSTGRES-EXECUTION-PLAN-INDEPENDENT-SECURITY-CROSS-AUDIT-003 — 26A3 独立安全与执行就绪交叉审查

- 任务序号：26A3
- 日期：2026-11-28
- 类型：READ-ONLY INDEPENDENT SECURITY AND EXECUTION READINESS CROSS-AUDIT
- 关联依据：26-A、26A1、26A2
- 最终状态：**PASS — READ-ONLY INDEPENDENT CROSS-AUDIT COMPLETE**

> 本 PASS 仅表示“第26号 PostgreSQL 执行方案的只读设计交叉审查完成，且所有 P0 问题均有明确安全解决方案”。它**不代表**数据库执行获批，**不代表**运行态 PASS，**不代表**0014a/0015 补丁已创建或执行。数据库侧在创始人新授权、补丁落地、门禁验收完成前仍为 **BLOCKED — DATABASE EXECUTION NOT AUTHORIZED**。

---

## A. 执行边界

### A.1 实际执行

- 只读审查 17 个文件（SHA 见 I 节）；
- 独立核验 26A1/26A2 的 Owner/ACL/嵌套调用修订；
- 修正 26A2 G.3 的 PUBLIC ACL 验收 SQL；
- 区分显式 GRANT、owner 隐式、成员继承、SECURITY DEFINER 生效权限与 FORCE RLS 影响；
- 审查 0015 Up/Down 安全性；
- 独立核验 Migration 顺序、失败停止条件与应用连接门禁。

### A.2 明确未执行

- 未连接 PostgreSQL；
- 未执行任何 SQL 或 Migration；
- 未创建或修改角色、Migration、补丁、源码、PRD、ADR；
- 未执行 0014a、0015、T1–T12；
- 未切换 CartModule；
- 未操作支付/Provider/Fee/Ledger；
- 未删除容器、数据卷或测试数据；
- 未修改备份或删除旧快照。

### A.3 交叉核验摘要

| 项目 | 结果 |
|---|---|
| 26A2 G.3 `has_function_privilege('public',...)` | **无效，必须修正** |
| PUBLIC ACL 正确检查方式 | `proacl/aclexplode/grantee=0`，并处理 `proacl IS NULL` 默认语义 |
| 26 个 DEFINER 函数 Owner/ACL | 目标态明确；26A2 两条嵌套 GRANT 必须纳入 0015 |
| 五项 Owner 有效权限 | 已区分显式/隐式/继承/DEFINER/RLS |
| 0015 Up | 设计可成立，但必须在应用连接前完成 |
| 0015 Down 现有草案 | **不安全；禁止自动回滚到 SUPERUSER Owner / 重开 PUBLIC ACL** |
| Migration 顺序 | 有证据支持，但需 0014a/0015 与门禁落地 |
| P0 / P1 / P2 | 8 / 6 / 5 |
| 数据库执行是否已授权 | 否 |

---

## B. 26A2 G.3 PUBLIC ACL 修正

### B.1 原 SQL 问题

26A2 G.3 使用：

```sql
has_function_privilege('public', p.oid, 'EXECUTE')
```

该写法无效。`PUBLIC` 是 PostgreSQL 的伪角色（ACL 中 `grantee = 0`），不是名为 `public` 的真实数据库角色；把字符串 `'public'` 作为角色名传入会在运行期报 `role "public" does not exist`。不能用它判断 PUBLIC EXECUTE。

另外，`proacl IS NULL` 表示该函数从未显式改过 ACL，此时 PostgreSQL 使用**默认 ACL**：函数 owner 拥有全部权限，PUBLIC 默认拥有 EXECUTE。验收必须把该默认值纳入，否则会把默认开放误判为无 PUBLIC 授权。

### B.2 修正后的 PostgreSQL 16.6 验收 SQL（设计，本轮不执行）

```sql
WITH fn AS (
  SELECT p.oid,
         p.oid::regprocedure AS func,
         p.proowner,
         p.prosecdef,
         p.proconfig,
         p.proacl,
         COALESCE(p.proacl, acldefault('f'::"char", p.proowner)) AS effective_acl
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.prosecdef
),
public_acl AS (
  SELECT f.oid,
         EXISTS (
           SELECT 1
             FROM aclexplode(f.effective_acl) a
            WHERE a.grantee = 0
              AND a.privilege_type = 'EXECUTE'
         ) AS public_execute
    FROM fn f
)
SELECT f.func,
       o.rolname AS owner,
       o.rolsuper AS owner_super,
       o.rolbypassrls AS owner_bypass,
       f.proacl IS NULL AS proacl_is_null,
       pa.public_execute,
       has_function_privilege('gcos_app', f.oid, 'EXECUTE') AS app_execute,
       has_function_privilege('gcos_test_app', f.oid, 'EXECUTE') AS test_execute,
       has_function_privilege('gcos_platform_definer_rls', f.oid, 'EXECUTE') AS rls_owner_execute,
       has_function_privilege('gcos_platform_definer', f.oid, 'EXECUTE') AS definer_owner_execute,
       has_function_privilege('gcos_s1_owner', f.oid, 'EXECUTE') AS s1_owner_execute,
       f.proconfig
  FROM fn f
  JOIN pg_roles o ON o.oid = f.proowner
  JOIN public_acl pa ON pa.oid = f.oid
 ORDER BY f.func;
```

### B.3 期望结果

- 返回 **26 行**；
- `owner_super=false` 全部；
- `public_execute=false` 全部（0015 必须显式 `REVOKE ALL ... FROM PUBLIC`，不能依赖默认值）；
- `test_execute=false` 全部；
- `app_execute=true` 21 行，`false` 5 行；
- `rls_owner_execute` 对 `gcos_platform_require(TEXT,TEXT)` 必须为 true；
- `definer_owner_execute` 对 `gcos_platform_role_permissions(platform_role_name)` 必须为 true；
- `s1_owner_execute` 对 bind/consume/lookup/finalize 均为 true（owner 隐式）；
- `proconfig` 非空，且按 B.4 分组正确。

### B.4 proconfig 期望

| 函数组 | 数量 | 期望 `proconfig` |
|---|---:|---|
| 0006 `gcos_sync_public_store_index()` | 1 | `{search_path=public}` |
| 0007 平台 14 个 DEFINER 函数 | 14 | `{search_path=public}` |
| 0009/0010 目标态 2 个生命周期函数 | 2 | `{search_path=public}` |
| 0013 + patch 9 个 Quote/Fee 函数 | 9 | `{search_path=pg_catalog, public, pg_temp}` |

---

## C. 五个 Owner 的有效权限矩阵

### C.1 权限来源分类

| 来源 | 检查方式 | 说明 |
|---|---|---|
| 显式 GRANT | `information_schema.role_table_grants` / `has_table_privilege` | 0015/0013 明确授予 |
| Owner 隐式 | `pg_class.relowner = owner_oid` | 表 owner 自动拥有全部 DML；不出现在 `role_table_grants` |
| 角色成员继承 | `pg_auth_members` + `rolinherit` | 本设计应为 0；五个 Owner 均 NOINHERIT |
| SECURITY DEFINER 生效权限 | 函数 owner 的显式 + 隐式 + 继承权限 | 调用期间 `current_user` 切换为函数 owner |
| FORCE RLS | `pg_class.relforcerowsecurity` | 对表 owner 同样生效；仅 BYPASSRLS/superuser 可绕过 |

### C.2 有效权限矩阵

| Owner | 角色属性 | 显式 GRANT（目标） | Owner 隐式 | 继承 | DEFINER 执行时实际能力 | FORCE RLS 影响 |
|---|---|---|---|---|---|---|
| `gcos_platform_definer_rls` | NOLOGIN / NOSUPERUSER / **BYPASSRLS** / NOINHERIT | SELECT `tenant, store, product, customer_order, merchant_profile, membership, app_user, delivery_entitlement, platform_role`; INSERT `platform_audit_log`; UPDATE `tenant` | 无表 owner 身份 | 0 | 8 个跨租户平台函数可跨 `app.tenant_id` 读写白名单列 | BYPASSRLS 生效，可跨租户；这是平台语义所需 |
| `gcos_platform_definer` | NOLOGIN / NOSUPERUSER / NOBYPASSRLS / NOINHERIT | SELECT `platform_session, platform_role, app_user, platform_audit_log`; INSERT/UPDATE `platform_session`; EXECUTE `gcos_platform_role_permissions` | 无 | 0 | 6 个平台身份/会话函数在无 RLS 平台表上运行 | 不访问租户 RLS 表 |
| `gcos_ops_definer` | NOLOGIN / NOSUPERUSER / NOBYPASSRLS / NOINHERIT | SELECT `app_user, platform_role`; INSERT `app_user, platform_role, platform_audit_log`; UPDATE `platform_role, platform_session` | 无 | 0 | 2 个 ops 生命周期函数；gcos_app 无 EXECUTE | 不访问租户 RLS 表 |
| `gcos_public_index_definer` | NOLOGIN / NOSUPERUSER / NOBYPASSRLS / NOINHERIT | INSERT/UPDATE/DELETE `public_store_index` | 无 | 0 | 0006 触发器写非 RLS 公共索引 | 不涉及租户 RLS |
| `gcos_s1_owner` | NOLOGIN / NOSUPERUSER / NOBYPASSRLS / **NOINHERIT**（0013） | SELECT,INSERT `customer_order`; SELECT `product, platform_session, platform_role, app_user` | 7 张表：`approved_currency, quote, quote_order_binding, fee_line, quote_access, fee_policy_global, fee_policy_region` | 0 | 9 个 Quote/Fee 函数在 token 派生 `app.tenant_id` 内运行 | **FORCE RLS 对 owner 生效**；NOBYPASSRLS，不能跨租户裸读 |

### C.3 修正后的 G.4 有效权限验收 SQL（设计，本轮不执行）

> 执行身份要求：以下 catalog / information_schema 查询必须以迁移管理员或 superuser 连接执行。`information_schema.role_table_grants` 会按当前角色可见性过滤；用 `gcos_app` 连接会得到不完整结果，不得据此判定权限匹配。

```sql
-- 1) 显式 GRANT
SELECT grantee, table_name, string_agg(privilege_type, ',' ORDER BY privilege_type) AS privileges
  FROM information_schema.role_table_grants
 WHERE table_schema = 'public'
   AND grantee IN ('gcos_platform_definer_rls','gcos_platform_definer',
                   'gcos_ops_definer','gcos_public_index_definer','gcos_s1_owner')
 GROUP BY grantee, table_name
 ORDER BY grantee, table_name;

-- 2) Owner 隐式权限来源
SELECT c.relname, r.rolname AS table_owner
  FROM pg_class c
  JOIN pg_roles r ON r.oid = c.relowner
  JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public'
   AND r.rolname IN ('gcos_s1_owner','gcos_platform_definer_rls',
                     'gcos_platform_definer','gcos_ops_definer','gcos_public_index_definer')
 ORDER BY r.rolname, c.relname;

-- 3) 成员继承（期望 0 行）
SELECT m.rolname AS member, g.rolname AS granted_role, m.rolinherit
  FROM pg_auth_members a
  JOIN pg_roles m ON m.oid = a.member
  JOIN pg_roles g ON g.oid = a.roleid
 WHERE m.rolname IN ('gcos_platform_definer_rls','gcos_platform_definer',
                     'gcos_ops_definer','gcos_public_index_definer','gcos_s1_owner',
                     'gcos_app','gcos_test_app','gcos_test_admin');

-- 4) 有效权限逐项断言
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
       has_table_privilege(role_name, 'public.' || table_name, priv) AS expected_privilege
  FROM req
 ORDER BY role_name, table_name, priv;

-- 5) FORCE RLS 状态
SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public'
   AND c.relname IN ('tenant','store','product','customer_order','order_item',
                     'delivery_entitlement','quote','quote_order_binding','fee_line',
                     'cart','cart_item')
 ORDER BY c.relname;
```

期望：第 4 项全部 `true`；第 3 项 0 行；第 5 项全部 `relrowsecurity=true, relforcerowsecurity=true`。

---

## D. SECURITY DEFINER 全量交叉核验

### D.1 26 函数最终 ACL 矩阵（摘要）

| # | 函数组 / 函数 | Owner | PUB EXEC | gcos_app | gcos_test_app | 其他 Owner | search_path |
|---:|---|---|---|---|---|---|---|
| 1 | `gcos_sync_public_store_index()` | public_index_definer | false | false | false | 无 | public |
| 2–15 | 0007 平台 14 函数 | definer_rls(8) / definer(6) | false | true | false | require→definer_rls（#3） | public |
| 16–17 | 0010 生命周期 2 函数 | ops_definer | false | false | false | 无 | public |
| 18–26 | 0013/patch 9 函数 | s1_owner | false | true 7 / false 2 | false | finalize→lookup/bind/consume 同 Owner | pg_catalog, public, pg_temp |

详细 26 行矩阵以 26A2 F 节为基础，并按本报告的 B 节修正 PUBLIC ACL 检查方式。函数签名与数量在 26A1 B 节已逐个列出，26A3 独立核验一致：0006=1、0007=14、0009/0010 目标态=2、0013/patch=9，合计 26。

### D.2 两项嵌套 EXECUTE GRANT

26A2 提出的两项 GRANT 是必须项，且本轮独立核验认为正确：

```sql
GRANT EXECUTE ON FUNCTION public.gcos_platform_require(TEXT,TEXT)
  TO gcos_platform_definer_rls;

GRANT EXECUTE ON FUNCTION public.gcos_platform_role_permissions(platform_role_name)
  TO gcos_platform_definer;
```

验证结果：

- 7 个 definer_rls 函数 → require：修复后授权成立；方向为 BYPASSRLS → NOBYPASSRLS，权限收窄。
- resolve_session/require/role_for_user → role_permissions：修复后授权成立；支撑函数为 invoker-rights 静态函数，无 DEFINER 提升。
- gcos_app 不是这两个 Owner 的成员，两个 Owner 均 NOLOGIN，故 gcos_app 不获得新能力。

### D.3 触发器间接调用边界

- `gcos_sync_public_store_index()` 是 SECURITY DEFINER 触发器函数，PUBLIC EXECUTE 在 0006 未撤销；0015 必须 REVOKE。
- gcos_app 不能也不能需要直接调用该函数；它通过在 `store` 上的 DML 间接触发。
- 0015 后该函数 owner 为 `gcos_public_index_definer`（NOBYPASSRLS），消除了间接 SUPERUSER 执行面。

### D.4 调用链无向高权限身份提升

- definer_rls(BYPASSRLS) → definer(NOBYPASSRLS)：收窄。
- definer → role_permissions(invoker)：非 DEFINER，无提升。
- s1_owner → s1_owner：同 Owner。
- 无任何 DEFINER 函数调用 `gcos_test_admin` 拥有的函数。

---

## E. 0015 Up / Down 安全审查

### E.1 0015 Up

0015 Up 在 `0014a Up → 0014 Up` 之后、任何应用连接之前执行，设计上可成立。必须包含：

1. 创建 4 个新 Owner（0013 已创建 s1_owner）；
2. 按 C 节最小 GRANT 授予表权限；
3. `ALTER FUNCTION OWNER` 到 5 个 Owner；
4. 重放 PUBLIC / gcos_app / gcos_test_app 的 REVOKE/GRANT；
5. 新增两条嵌套 EXECUTE GRANT；
6. 成员关系 fail-closed 断言（gcos_app/gcos_test_app/gcos_test_admin 全为 0 行）；
7. B/C 节运行态验收全部 PASS 后，才允许应用连接。

`gcos_test_admin` 为 SUPERUSER，`ALTER FUNCTION OWNER` 不需要临时 Owner 成员关系；26A1 的临时成员关系窗口必须删除。

### E.2 0015 Down 现有草案不安全

26A1 H.4 草案包含“将函数 owner 恢复为迁移管理员（隔离库为 gcos_test_admin）、重放冻结文件原始 ACL、DROP OWNER/DROP ROLE”。本轮判定该自动回滚**不安全**：

| 风险 | 说明 |
|---|---|
| 恢复 SUPERUSER Owner | 直接重新引入 26A1 P0 权限提升路径 |
| 重放原始 ACL | 0006 默认 PUBLIC EXECUTE 会被恢复；可能重新开放 PUBLIC |
| 丢失当前 ACL | 未保存 0015 后的 `proacl` 快照，无法准确恢复 |
| DROP OWNER/DROP ROLE | 若函数仍依赖 Owner，会失败；使用 CASCADE 会误删函数 |
| 成员关系误授 | 自动流程可能为了 ALTER OWNER 而 GRANT Owner 给迁移角色，违反零成员关系门禁 |

### E.3 强制修订策略

- **0015 Down 不得自动回滚。** 建议实现为 fail-closed no-op：`RAISE EXCEPTION 'SECURITY_DOWN_AUTOMATIC_ROLLBACK_FORBIDDEN' USING ERRCODE='42501';`
- 如需恢复，必须采用**人工恢复策略**：
  1. 0015 Up 前保存 `pg_proc.oid/regprocedure/proowner/proacl` 与 Owner 表权限快照到证据文件；
  2. 创始人单独授权；
  3. DBA 人工按快照恢复，但**不得把任何 gcos_app 可调用函数 owner 恢复为 SUPERUSER**；
  4. 恢复后重新执行 B/D 节 ACL/Owner 全量验收；
  5. 只有在所有函数/表都不再依赖新 Owner 时，才可DROP OWNER/DROP ROLE。
- 未获人工恢复授权前，0015 视为不可逆安全加固步骤。

---

## F. Migration 顺序与失败停止条件

### F.1 独立核验的执行顺序

```text
G0  创始人新授权 + 依据 SHA 门禁 + 备份前置
G1  0001 auth_tenant Up
G2  gcos_app 密码安全轮换（准备可在应用连接前完成，实际轮换不应泄露）
G3  0002 → 0003 → 0004 → 0005 → 0006 → 0007 Up
G4  0008 Up
G5  0009 Up（版本账本门禁）
G6  0010 Up（签名/审计列后置断言；禁止倒序重放 0009）
G7  0011 → 0012 Up（立即 ACL 门禁；正确表名 public.public_website_index）
G8  0013_quote_fee → 0013_quote_access_write.patch Up
G9  0014a_cart_guard_fix Up
G10 0014_cart Up（失败即停止，24 号先例）
G11 0015_security_definer_owner_hardening Up（必须在应用连接前）
G12 Owner/ACL/RLS/proconfig/嵌套权限全量验收 PASS
G13 应用连接建立，测试数据准备
G14 T1–T12
G15 Cart 与 Quote 回归测试
G16 Cart Repository 数据库验证结论
G17 最终备份
```

### F.2 关键步骤核验

| 步骤 | 核验结论 |
|---|---|
| 0006 FORCE RLS backfill | 迁移角色需具备 BYPASSRLS/superuser；干净库无数据，风险可接受；复用库 BLOCKED |
| 0007 DEFINER Owner | 迁移初期 owner 为 SUPERUSER，必须保持应用断连；0015 后收口 |
| 0009/0010 防重放 | 必须版本账本；0009 不得在 0010 后重放生成 4/2 参旧签名 |
| 0011→0012 | 0012 必须紧随 0011；`public.public_website_index` SELECT=true，写权限=false |
| 0013 Quote/Fee Owner | 9 函数 owner=gcos_s1_owner NOBYPASSRLS；FORCE RLS 依赖正确 tenant GUC |
| 0014 依赖 | 依赖 0004 `store_id_tenant_uq` 与 0013 `quote_id_tenant_uq`；0014a 添加 `product_id_store_tenant_uq` |
| 0014a → 0014 | 0014a 必须在 0014 前；Down 必须在 0014 Down 后 |
| 0015 | 必须在 0014 后、应用连接前；Down 禁止自动回滚 |
| 最终备份 | 必须在全部验收与报告生成后执行；滚动删除授权未决 |

---

## G. 应用连接与密码安全

### G.1 数据库执行前必须解决

- 创始人新数据库执行授权；
- 0014a / 0015 补丁文件授权与创建；
- 版本账本与防重放门禁；
- 备份保留授权或明确风险接受；
- T8/T9 trigger 决策。

### G.2 应用连接前必须解决

- 0015 Up 完成；
- B/C/D 节全部验收 PASS；
- `gcos_app` 角色属性：SUPERUSER=false、BYPASSRLS=false、CREATEROLE=false、CREATEDB=false；
- `gcos_app/gcos_test_app/gcos_test_admin` 对高权限 Owner 成员关系全为 0；
- `gcos_app` 密码通过 `\password` + stdin 等非 argv、非明文 SQL 方式轮换；
- `APP_DB_PASSWORD` 环境变量显式提供，覆盖 `database.module.ts:13` 的开发密码默认回退；
- 应用连接字符串、日志、报告、ZIP 中均无密码明文。

### G.3 可在后续处理

- 移除 `database.module.ts` 默认开发密码回退（需源码修改授权，P2）；
- 0004 同类 regclass guard 修复（P2）；
- CartModule 切换（本阶段不授权）。

---

## H. 第26号执行门禁（修订建议）

| 步骤 | 执行角色 | 前置断言 | 后置断言 | 失败停止点 | 是否允许继续 | 新授权 |
|---|---|---|---|---|---|---|
| G0 门禁 | 创始人/执行器 | SHA 全一致、隔离库身份可证明、备份前置解决 | 授权记录存在 | 任一失败 | 否 | 是 |
| 0001–0005 | `gcos_test_admin` | 空库/版本 0 | 对象存在、角色存在 | 任一 Up 非 0 | 否 | 已含于 G0 |
| 0006 | `gcos_test_admin` | 0002/0004 存在 | 5 张表/索引/策略存在；backfill 合规 | backfill 异常 | 否 | 已含 |
| 0007 | `gcos_test_admin` | 0006 存在 | 平台函数创建；应用仍断连 | 函数/ACL 异常 | 否 | 已含 |
| 0008–0010 | `gcos_test_admin` | 版本账本严格递增 | 5/3 参签名唯一、旧签名不存在 | 重放/签名异常 | 否 | 已含 |
| 0011→0012 | `gcos_test_admin` | 0011 Up 成功 | `public.public_website_index` 仅 SELECT | ACL 断言失败 | 否 | 已含 |
| 0013 + patch | `gcos_test_admin` | 0011/0012/0007 依赖存在 | 9 DEFINER 函数 owner=s1_owner | patch guard 失败 | 否 | 已含 |
| 0014a → 0014 | `gcos_test_admin` | 基础对象齐全 | product constraint + cart/cart_item 存在 | 任一失败 | 否，24 号先例 | 已含 |
| 0015 Up | `gcos_test_admin` | 应用断连、函数全存在 | 5 Owner + 嵌套 GRANT + ACL 终态 | 任一失败 | 否 | 补丁授权已含 |
| B/C/D 验收 | 只读验证 | 0015 Up 成功 | 26 行 ACL/Owner/RLS/proconfig 全 PASS | 任一失败 | 否 | 已含 |
| 应用连接 | `gcos_app` | 密码轮换 + 环境注入 | 连接成功且角色属性正确 | 密码/角色异常 | 否 | 已含 |
| 测试数据/T1–T12 | `gcos_app` + fixture | 门禁全 PASS | 19A 逐项结果 | 任一项 BLOCKED | 否 | 已含 |
| 回归/Repository 验证 | `gcos_app` | T1–T12 完成 | 回归结果完整 | 回归失败 | 否 | 已含 |
| 最终备份 | 备份系统 | 报告/总包完成 | 受管备份 PASS | 滚动删除未授权 | 否 | 需单独授权 |

---

## I. 风险登记

### I.1 P0（8 项）

- P0-01：26A2 G.3 PUBLIC ACL SQL 无效；本报告 B 节已给出安全替代，未修订前 BLOCKED。
- P0-02：26A1 0015 Down 草案会自动恢复 SUPERUSER Owner / 重开 PUBLIC ACL；必须改为 fail-closed no-op + 人工恢复策略。
- P0-03：两项嵌套 EXECUTE GRANT 仍未落地到 0015 设计文件。
- P0-04：0014a / 0015 补丁尚未授权创建与执行。
- P0-05：0009/0010 版本账本与防重放门禁尚未实现。
- P0-06：`gcos_app` 密码安全轮换通道与 `APP_DB_PASSWORD` 注入尚未完成。
- P0-07：备份滚动保留授权未决，最终备份无法无条件完成。
- P0-08：创始人尚未授予第26号数据库执行授权。

### I.2 P1（6 项）

- P1-01：0006 backfill 在 FORCE RLS 下需迁移管理员绕过 RLS。
- P1-02：0007 迁移初期函数 owner 为 SUPERUSER，必须维持应用断连至 0015 完成。
- P1-03：0011→0012 ACL 门禁未执行，表名已纠正。
- P1-04：0013 Quote/Fee 函数依赖 tenant GUC 与 FORCE RLS 正确性。
- P1-05：0014 依赖对象与 0014a 生命周期需运行态验证。
- P1-06：T8/T9 DB trigger 授权未决。

### I.3 P2（5 项）

- P2-01：`database.module.ts` 默认开发密码回退仍在源码。
- P2-02：`gcos_platform_role_permissions` 仍由迁移 SUPERUSER 拥有（invoker-rights，无 DEFINER 提升）。
- P2-03：0004 同类 `regclass` 守卫风险仅记录。
- P2-04：CartModule 仍绑定 InMemory。
- P2-05：0006 触发器默认 PUBLIC EXECUTE 需 0015 撤销。

---

## J. 文件 SHA-256 清单

| 文件 | 大小 | SHA-256 |
|---|---:|---|
| `infrastructure/db/0006_orders_delivery.sql` | 11,451 | `365d2cd457651b010144b277386de813ffd3dc17ea54107fbb98783a7f9b8627` |
| `infrastructure/db/0007_platform_admin.sql` | 22,858 | `75a1453a8e9aea157db1ce5775fecd5e5f7b7a99e71a03da1bdee36e059b1cb7` |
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
| `GCOS_BACKUP_SYSTEM/M26_MIGRATION_SHA256.csv` | 3,631 | `1979941e52d6e5c0d33bf0c0254815f1b7e8c974b31c0cf4dd99cbee0778a587` |
| `GCOS_ALL_OUTPUTS_20261128.zip` | 44,665,767 | `230b8fca13b3067eb5d6c8aa82fdc2ea37b6b04eb197d33a1aaff8d7e7521b94` |

---

## K. 最终结论

**PASS — READ-ONLY INDEPENDENT CROSS-AUDIT COMPLETE**

成立条件：

- 26 个 SECURITY DEFINER 函数均有明确 Owner 与 ACL 终态；
- 两项嵌套 EXECUTE GRANT 已确认正确；
- PUBLIC EXECUTE 验收 SQL 已修正为 `proacl/aclexplode/grantee=0/acldefault` 方案；
- 五个 Owner 的有效权限已区分显式/隐式/继承/DEFINER/RLS；
- 不存在应用角色取得高权限 Owner 成员资格的设计路径；
- 修订后不存在不必要的 SUPERUSER 函数 Owner；
- 0015 Down 自动回滚方案已被判不安全，并改为 fail-closed + 人工恢复策略；
- Migration 顺序与依赖有 24/25/26-A/26A1/26A2 证据支持；
- 应用连接前置门禁已明确；
- 全部 P0 均有安全解决方案。

限制：

- 本 PASS **不是**数据库运行态 PASS；
- 数据库执行仍需创始人新授权；
- 0014a/0015 补丁尚未创建或执行；
- 所有 P0 门禁未关闭前，数据库侧保持 **BLOCKED — DATABASE EXECUTION NOT AUTHORIZED**。
