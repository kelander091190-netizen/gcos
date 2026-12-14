# GCOS-MVP05-S2-SECURITY-DEFINER-OWNER-AND-RLS-PRIVILEGE-REMEDIATION-DESIGN-001 — 26A1 权限修复设计报告

- 任务序号：26A1
- 日期：2026-11-28
- 类型：READ-ONLY SECURITY DEFINER / RLS PRIVILEGE AUDIT AND DESIGN
- 审查性质：只读源码审查与设计输出
- 最终状态：**PASS — SECURITY DEFINER PRIVILEGE DESIGN COMPLETE**

> 适用范围说明：本 PASS 仅表示“权限修复设计完整、目标状态可验证、无未解决的权限提升路径”。它**不表示**数据库执行获批，**不表示**补丁已创建或执行，**不表示**运行态已验收。若第26号任务书不做本报告 H/J 节修订而直接沿用 26-A 草案（以 `gcos_test_admin` SUPERUSER 执行冻结 Migration 后即允许应用连接），则当前路径仍为 **BLOCKED — PRIVILEGE ESCALATION PATH NOT RESOLVED**。

---

## A. 执行边界与审查文件

### A.1 本轮实际执行

- 只读读取并逐项审查 20 个文件（详见 M 节 SHA 清单）；
- 枚举 0006、0007、0009、0010、0013、0013 patch、0014 中全部 `SECURITY DEFINER` 函数；
- 审查 `database.module.ts` 与其测试配置中的连接角色默认行为；
- 设计专用 Owner 拆分、EXECUTE ACL、成员关系门禁、独立修复补丁与 PostgreSQL 16.6 运行态验收 SQL；
- 复核 26-A 报告遗留的 0011→0012 表名歧义、密码轮换泄露面、0014a 生命周期与 0004 regclass 风险。

### A.2 本轮明确未执行

- 未连接 PostgreSQL；
- 未执行任何 SQL 或 Migration；
- 未创建/修改任何数据库角色；
- 未创建/修改任何 Migration 或补丁文件；
- 未修改源码、PRD、ADR 或冻结决策文件；
- 未执行 T1–T12、回归测试、CartModule 切换；
- 未执行支付/Provider/Fee/Ledger 操作；
- 未清理容器、数据卷或测试数据。

### A.3 关键结论摘要

| 指标 | 结果 |
|---|---|
| 审查文件数 | 20 |
| `SECURITY DEFINER` 定义出现次数 | 31 |
| 目标运行态唯一 `SECURITY DEFINER` 函数数 | 26 |
| 当前设计下 `gcos_app` 可调用/间接调用且由 SUPERUSER 拥有的函数数 | 15 |
| 完成 0015 补丁后由 SUPERUSER 拥有的 `gcos_app` 可调用函数数 | 0 |
| 需要 BYPASSRLS 的函数数 | 8 |
| 推荐 Owner 数量 | 5（含既有 `gcos_s1_owner`） |
| P0 风险数 | 5 |
| P1 风险数 | 6 |
| P2 风险数 | 5 |
| 修订后目标状态是否仍有权限提升路径 | 否 |
| 当前未打补丁的 26-A 草案是否仍有权限提升路径 | 是（P0-01） |
| 是否建议进入第26号任务书修订 | 是，必须修订 |

---

## B. SECURITY DEFINER 完整函数清单

> 缩写说明：  
> **RLS 策略**列为该函数触及的 RLS 表/策略；`无` 表示只访问非 RLS 平台表或公共索引表。  
> **跨租户**表示函数是否需要在单次调用中读取/修改非当前 `app.tenant_id` 的数据。  
> **BYPASS** 表示函数 owner 是否必须具备 `BYPASSRLS`。  
> **当前 owner** 指冻结 SQL 在 `gcos_test_admin` SUPERUSER 迁移连接下执行的默认结果；0013 因显式 `ALTER FUNCTION OWNER TO gcos_s1_owner` 例外。  
> **预期 owner** 为本报告 H 节修复补丁完成后的目标状态。  
> 风险格式：`当前→目标`。

### B.1 0006 — 公共索引同步触发器（1 个定义）

| # | 函数完整签名 | 定义位置 | 用途 | 调用方 | 访问表 | RLS 策略 | 跨租户 | BYPASS | 当前 EXECUTE | 当前 owner | 预期 owner | search_path | 风险 |
|---:|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `gcos_sync_public_store_index() RETURNS trigger` | `0006_orders_delivery.sql:51-67` | 从 `store` 写操作同步白名单公共字段到 `public_store_index` | `trg_store_public_index` 触发器；`gcos_app` 写 `store` 时间接调用 | `public_store_index`（写入）；`NEW/OLD` 记录（不查 `store`） | `public_store_index` 无 RLS；触发器源表 `store` 有 `store_isolation`，但函数不直接 SELECT | 否 | 否 | 默认 PUBLIC EXECUTE（0006 未 REVOKE） | `gcos_test_admin`（SUPERUSER） | `gcos_public_index_definer` | `public` | **P0→P2** |

说明：触发器函数不能被客户端直接 `SELECT func()` 调用，但可由 `gcos_app` 的 `store` DML 间接触发并以 owner 身份运行。当前 owner 为 SUPERUSER 构成不必要的超级用户执行面；且默认 PUBLIC EXECUTE 应在修复补丁中显式撤销。

### B.2 0007 — 平台管理员（14 个定义，全部 SECURITY DEFINER）

| # | 函数完整签名 | 用途 | 调用方 | 访问表 | RLS 策略 | 跨租户 | BYPASS | 当前 EXECUTE | 当前 owner | 预期 owner | search_path | 风险 |
|---:|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 2 | `gcos_platform_resolve_session(TEXT)` | 由 token_hash 解析平台会话/角色/权限 | `gcos_app`；登录路径 | `platform_session`, `platform_role`, `app_user` | 无 | 否 | 否 | `gcos_app`；PUBLIC 已 REVOKE | SUPERUSER | `gcos_platform_definer` | `public` | **P0→P2** |
| 3 | `gcos_platform_require(TEXT,TEXT)` | 每个平台函数的统一鉴权 guard | 其他 `gcos_platform_*` 函数；`gcos_app` 可直接调用 | `platform_session`, `platform_role` | 无 | 否 | 否 | `gcos_app`；PUBLIC 已 REVOKE | SUPERUSER | `gcos_platform_definer` | `public` | **P0→P2** |
| 4 | `gcos_platform_dashboard(TEXT)` | 平台仪表盘跨租户聚合 | `gcos_app` | `tenant`, `store`, `product`, `customer_order` | `tenant_isolation`, `store_isolation`, `product_isolation`, `customer_order_isolation` | 是 | 是 | `gcos_app`；PUBLIC 已 REVOKE | SUPERUSER | `gcos_platform_definer_rls` | `public` | **P0→P1** |
| 5 | `gcos_platform_merchants(TEXT,TEXT DEFAULT '')` | 跨租户商户列表 | `gcos_app` | `tenant`, `merchant_profile`, `membership`, `store`, `product`, `customer_order` | 对应 6 项 RLS 策略 | 是 | 是 | `gcos_app`；PUBLIC 已 REVOKE | SUPERUSER | `gcos_platform_definer_rls` | `public` | **P0→P1** |
| 6 | `gcos_platform_merchant_detail(TEXT,CHAR(26))` | 指定商户详情（用户/店铺/商品/订单） | `gcos_app` | `tenant`, `merchant_profile`, `membership`, `app_user`, `store`, `product`, `customer_order` | 对应 RLS 策略 | 是 | 是 | `gcos_app`；PUBLIC 已 REVOKE | SUPERUSER | `gcos_platform_definer_rls` | `public` | **P0→P1** |
| 7 | `gcos_platform_stores(TEXT)` | 跨租户店铺列表 | `gcos_app` | `store`, `tenant`, `product` | `store_isolation`, `tenant_isolation`, `product_isolation` | 是 | 是 | `gcos_app`；PUBLIC 已 REVOKE | SUPERUSER | `gcos_platform_definer_rls` | `public` | **P0→P1** |
| 8 | `gcos_platform_products(TEXT)` | 跨租户商品列表 | `gcos_app` | `product`, `tenant`, `store` | 对应 RLS 策略 | 是 | 是 | `gcos_app`；PUBLIC 已 REVOKE | SUPERUSER | `gcos_platform_definer_rls` | `public` | **P0→P1** |
| 9 | `gcos_platform_orders(TEXT,TEXT DEFAULT '')` | 跨租户订单列表 | `gcos_app` | `customer_order`, `tenant`, `delivery_entitlement` | `customer_order_isolation`, `tenant_isolation`, `entitlement_isolation` | 是 | 是 | `gcos_app`；PUBLIC 已 REVOKE | SUPERUSER | `gcos_platform_definer_rls` | `public` | **P0→P1** |
| 10 | `gcos_platform_set_tenant_status(TEXT,CHAR(26),TEXT,TEXT)` | 唯一平台写：变更商户状态并写审计 | `gcos_app` | `tenant`, `platform_role`, `platform_audit_log` | `tenant_isolation`（跨租户 UPDATE） | 是 | 是 | `gcos_app`；PUBLIC 已 REVOKE | SUPERUSER | `gcos_platform_definer_rls` | `public` | **P0→P1** |
| 11 | `gcos_platform_audit_list(TEXT,INT DEFAULT 100)` | 平台审计只读 | `gcos_app` | `platform_audit_log` | 无 | 否 | 否 | `gcos_app`；PUBLIC 已 REVOKE | SUPERUSER | `gcos_platform_definer` | `public` | **P0→P2** |
| 12 | `gcos_tenant_is_active(CHAR(26))` | 匿名店铺/下单路径判断商户是否 active | `gcos_app` 公开路径 | `tenant` | `tenant_isolation` | 是 | 是 | `gcos_app`；PUBLIC 已 REVOKE | SUPERUSER | `gcos_platform_definer_rls` | `public` | **P0→P1** |
| 13 | `gcos_platform_role_for_user(CHAR(26))` | 密码校验后解析平台角色 | `gcos_app` | `platform_role` | 无 | 否 | 否 | `gcos_app`；PUBLIC 已 REVOKE | SUPERUSER | `gcos_platform_definer` | `public` | **P0→P2** |
| 14 | `gcos_platform_create_session(CHAR(26),CHAR(26),CHAR(64),TIMESTAMPTZ)` | 创建平台会话（仅 token hash） | `gcos_app` | `platform_session` | 无 | 否 | 否 | `gcos_app`；PUBLIC 已 REVOKE | SUPERUSER | `gcos_platform_definer` | `public` | **P0→P2** |
| 15 | `gcos_platform_revoke_session(CHAR(64))` | 撤销平台会话 | `gcos_app` | `platform_session` | 无 | 否 | 否 | `gcos_app`；PUBLIC 已 REVOKE | SUPERUSER | `gcos_platform_definer` | `public` | **P0→P2** |

非 DEFINER 但相关：`gcos_platform_role_permissions(platform_role_name)` 是 `LANGUAGE sql IMMUTABLE`，非 `SECURITY DEFINER`；0007 已 `REVOKE FROM PUBLIC` 并 `GRANT EXECUTE TO gcos_app`。它只做静态权限数组映射，无表访问，不列入 26 个 DEFINER 函数。

### B.3 0009 / 0010 — PLATFORM_OWNER 生命周期（4 个定义，目标态 2 个）

| # | 函数完整签名 | 定义位置 | 用途 | 调用方 | 访问表 | RLS | 跨租户 | BYPASS | 当前 EXECUTE | 当前 owner | 预期 owner | search_path | 风险 |
|---:|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 16 | `gcos_platform_owner_bootstrap(CHAR(26),TEXT,TEXT,TEXT)` | 0009 | 旧 4 参签名：创建首位 active OWNER | 仅 ops 管理连接 | `app_user`, `platform_role`, `platform_audit_log` | 无 | 否 | 否 | PUBLIC/gcos_app 均已 REVOKE | SUPERUSER | 目标态应不存在（0010 后由版本门禁保证） | `public` | **P0→P1** |
| 17 | `gcos_platform_owner_revoke(CHAR(26),TEXT)` | 0009 | 旧 2 参签名：撤销 OWNER | 仅 ops 管理连接 | `platform_role`, `platform_session`, `platform_audit_log` | 无 | 否 | 否 | PUBLIC/gcos_app 均已 REVOKE | SUPERUSER | 目标态应不存在 | `public` | **P0→P1** |
| 18 | `gcos_platform_owner_bootstrap(CHAR(26),TEXT,TEXT,TEXT,TEXT)` | 0010 | 新 5 参签名：诚实 actor + operation_ref | 仅 ops 管理连接 | `app_user`, `platform_role`, `platform_audit_log` | 无 | 否 | 否 | PUBLIC/gcos_app 均已 REVOKE | SUPERUSER | `gcos_ops_definer` | `public` | **P0→P1** |
| 19 | `gcos_platform_owner_revoke(CHAR(26),TEXT,TEXT)` | 0010 | 新 3 参签名：诚实 actor + operation_ref | 仅 ops 管理连接 | `platform_role`, `platform_session`, `platform_audit_log` | 无 | 否 | 否 | PUBLIC/gcos_app 均已 REVOKE | SUPERUSER | `gcos_ops_definer` | `public` | **P0→P1** |

说明：0009 的两个旧签名在 0010 中被 `DROP FUNCTION IF EXISTS`。若防重放门禁失效，旧签名会重新出现并遮蔽新签名，形成审计 actor 伪造回退；该门禁属于第26号 P0 前置条件，本轮只设计不执行。

### B.4 0013 quote_fee + 0013 patch（9 个目标态唯一函数；定义出现 12 次）

| # | 函数完整签名 | 定义位置 | 用途 | 调用方 | 访问表 | RLS 策略 | 跨租户 | BYPASS | 当前 EXECUTE | 当前 owner | 预期 owner | search_path | 风险 |
|---:|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 20 | `gcos_fee_policy_require(TEXT,TEXT)` | 0013:280 | 平台费用权限 guard | `gcos_app` | `platform_session`, `platform_role`, `app_user` | 无 | 否 | 否 | `gcos_app`；PUBLIC REVOKE | `gcos_s1_owner` | `gcos_s1_owner` | `pg_catalog, public, pg_temp` | **P2→P2** |
| 21 | `gcos_quote_access_lookup(CHAR(64),CHAR(26),TEXT)` | 0013:340 | 凭 Quote 访问凭证解析租户与 Quote 状态 | `gcos_app`；finalize 内部调用 | `quote_access`（无 RLS）, `quote`（`quote_isolation`） | `quote_isolation` | 否（按凭证解析出的单一租户） | 否 | `gcos_app`；PUBLIC REVOKE | `gcos_s1_owner` | `gcos_s1_owner` | `pg_catalog, public, pg_temp` | **P2→P2** |
| 22 | `gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26))` | 0013:458；patch 重定义 | 内部绑定 Quote↔Order | 仅 finalize | `quote_order_binding`, `quote` | `quote_order_binding_isolation`, `quote_isolation` | 否 | 否 | 无 EXECUTE（内部）；PUBLIC REVOKE | `gcos_s1_owner` | `gcos_s1_owner` | `pg_catalog, public, pg_temp` | **P2→P2** |
| 23 | `gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26))` | 0013:512；patch 重定义 | 内部 CAS 消费 Quote | 仅 finalize | `quote`, `fee_line`, `quote_access` | `quote_isolation`, `fee_line_isolation` | 否 | 否 | 无 EXECUTE（内部）；PUBLIC REVOKE | `gcos_s1_owner` | `gcos_s1_owner` | `pg_catalog, public, pg_temp` | **P2→P2** |
| 24 | `gcos_quote_cancel(CHAR(26),CHAR(26))` | 0013:602 | 取消 Quote | `gcos_app` | `quote` | `quote_isolation` | 否 | 否 | `gcos_app`；PUBLIC REVOKE | `gcos_s1_owner` | `gcos_s1_owner` | `pg_catalog, public, pg_temp` | **P2→P2** |
| 25 | `gcos_quote_order_finalize(CHAR(26),CHAR(26),CHAR(26),TEXT,TEXT,BIGINT,TEXT,TEXT,CHAR(64),CHAR(64))` | 0013:618；patch:416 重定义 | 唯一对外消费入口；订单+绑定+消费+历史 | `gcos_app` | `quote_access`, `quote`, `product`, `customer_order`, `quote_order_binding` | `quote_isolation`, `product_isolation`, `customer_order_isolation`, `quote_order_binding_isolation` | 否（token 派生单一租户） | 否 | `gcos_app`；PUBLIC REVOKE | `gcos_s1_owner` | `gcos_s1_owner` | `pg_catalog, public, pg_temp` | **P2→P2** |
| 26 | `gcos_fee_line_build(CHAR(26),CHAR(26),TIMESTAMPTZ,CHAR(2),VARCHAR(3),CHAR(26)[])` | 0013:707 | 统一计价时间构建 FeeLine | `gcos_app` | `fee_policy_global`, `fee_policy_region`, `fee_line`, `approved_currency` | `fee_line_isolation`（其余为全局配置表） | 否 | 否 | `gcos_app`；PUBLIC REVOKE | `gcos_s1_owner` | `gcos_s1_owner` | `pg_catalog, public, pg_temp` | **P2→P2** |
| 27 | `gcos_quote_access_create(CHAR(64),CHAR(26),CHAR(26),TIMESTAMPTZ)` | patch:102 | 新建 Quote 访问凭证 | `gcos_app` | `quote_access`（无 RLS） | 无 | 否 | 否 | `gcos_app`；PUBLIC REVOKE | `gcos_s1_owner` | `gcos_s1_owner` | `pg_catalog, public, pg_temp` | **P2→P2** |
| 28 | `gcos_quote_access_revoke(CHAR(64),CHAR(26),CHAR(26))` | patch:193 | 撤销 Quote 访问凭证 | `gcos_app` | `quote_access` | 无 | 否 | 否 | `gcos_app`；PUBLIC REVOKE | `gcos_s1_owner` | `gcos_s1_owner` | `pg_catalog, public, pg_temp` | **P2→P2** |

非 DEFINER 但相关：`gcos_fee_policy_guard()` 与 `gcos_quote_column_guard()` 是触发器函数，声明中**没有** `SECURITY DEFINER`，已 `REVOKE ALL FROM PUBLIC`，不计入 26 个 DEFINER 函数。

### B.5 0014 — Cart Migration（0 个 SECURITY DEFINER 函数）

`0014_cart.sql` / `0014_cart.down.sql` 仅创建表、索引、约束、RLS 策略与 GRANT，未创建任何函数或触发器。0014a 设计也只做约束与前置断言，不引入 DEFINER 函数。

### B.6 数量核对

- 定义出现次数：`0006(1) + 0007(14) + 0009(2) + 0010(2) + 0013(7) + 0013 patch(5) + 0014(0) = 31`
- 目标运行态唯一函数：`31 - 0009 旧签名 2 - patch 重定义 3 = 26`
- 其中 `gcos_app` 可调用（含间接触发）：`0006(1) + 0007(14) + 0013及patch(9) = 24`
- 其中 `gcos_app` 可调用且当前预期 owner 为 SUPERUSER：`0006(1) + 0007(14) = 15`
- 需要 BYPASSRLS：`0007` 中 8 个（dashboard, merchants, merchant_detail, stores, products, orders, set_tenant_status, tenant_is_active）

---

## C. 函数 Owner 分配矩阵

任务书提出的单一 `gcos_platform_definer`（BYPASSRLS=true）方案**不够精细**：它会让 6 个完全不访问 RLS 表的平台函数也运行在具备绕过 RLS 能力的身份下。虽然这些函数当前不滥用该能力，但违反“不能仅因 `SECURITY DEFINER` 就默认分配 BYPASSRLS Owner”的要求。

### C.1 推荐拆分

| Owner 角色 | 属性 | 管理的函数 | 函数数 | 理由 |
|---|---|---|---:|---|
| `gcos_platform_definer_rls` | NOLOGIN / NOSUPERUSER / **BYPASSRLS** / NOCREATEDB / NOCREATEROLE / NOREPLICATION / NOINHERIT | 0007 中 8 个跨租户平台函数 | 8 | 必须跨 `app.tenant_id` 读取或更新 RLS 表；用 BYPASSRLS 替代 SUPERUSER，且限制在函数 owner 身份 |
| `gcos_platform_definer` | NOLOGIN / NOSUPERUSER / **NOBYPASSRLS** / NOCREATEDB / NOCREATEROLE / NOREPLICATION / NOINHERIT | 0007 中 6 个非 RLS 平台函数 | 6 | 仅访问无 RLS 的平台身份/会话表；不应具备 RLS 绕过能力 |
| `gcos_ops_definer` | NOLOGIN / NOSUPERUSER / NOBYPASSRLS / NOCREATEDB / NOCREATEROLE / NOREPLICATION / NOINHERIT | 0010 的 2 个 OWNER 生命周期函数 | 2 | 仅 ops 连接调用；`gcos_app` 无 EXECUTE；无需 RLS 绕过 |
| `gcos_public_index_definer` | NOLOGIN / NOSUPERUSER / NOBYPASSRLS / NOCREATEDB / NOCREATEROLE / NOREPLICATION / NOINHERIT | 0006 的 `gcos_sync_public_store_index()` | 1 | 只写非 RLS 公共索引；不涉及租户业务表 |
| `gcos_s1_owner` | 0013 已创建：NOLOGIN / NOSUPERUSER / NOBYPASSRLS / NOCREATEDB / NOCREATEROLE / NOREPLICATION / **NOINHERIT** | 0013 及 patch 的 9 个 Quote/Fee 函数 | 9 | 冻结设计已明确；函数通过凭证派生 `app.tenant_id`，在 RLS 内运行，不需要 BYPASSRLS |

合计：`8 + 6 + 2 + 1 + 9 = 26`，与 B.6 目标函数数一致。

### C.2 为什么 8 个函数需要 BYPASSRLS，其余不需要

- 需要：`gcos_platform_dashboard/merchants/merchant_detail/stores/products/orders/set_tenant_status/gcos_tenant_is_active`。它们在平台语义下必须跨租户读取数据，或在没有商户租户上下文的匿名路径读取 `tenant`。
- 不需要：`gcos_platform_resolve_session/require/audit_list/role_for_user/create_session/revoke_session` 只访问 `platform_session`、`platform_role`、`platform_audit_log`、`app_user`（均无 RLS），以 NOBYPASSRLS Owner 即可。
- 不需要：`gcos_sync_public_store_index()` 只写 `public_store_index`（非 RLS），由触发器带入 `NEW/OLD`。
- 不需要：0010 生命周期函数只访问平台身份/审计表。
- 不需要：0013 Quote/Fee 函数均在单一凭证派生租户内运行，且 `gcos_s1_owner` 是这些表的 owner；FORCE RLS 对 owner 生效，函数通过 `set_config('app.tenant_id', ..., true)` 建立上下文。

### C.3 防止应用账户成为 Owner 或 Owner 成员

1. 所有新 Owner 以 `NOLOGIN` 创建，不能作为连接角色使用。
2. 不向 `gcos_app` / `gcos_test_app` 授予任何 Owner 角色成员关系；补丁必须以目录检查 fail-closed：

   ```sql
   DO $$
   DECLARE n INT;
   BEGIN
     SELECT count(*) INTO n
       FROM pg_auth_members a
       JOIN pg_roles m ON m.oid = a.member
       JOIN pg_roles g ON g.oid = a.roleid
      WHERE m.rolname IN ('gcos_app','gcos_test_app')
        AND g.rolname IN ('gcos_platform_definer_rls','gcos_platform_definer',
                          'gcos_ops_definer','gcos_public_index_definer','gcos_s1_owner');
     IF n > 0 THEN
       RAISE EXCEPTION 'DEFINER_MEMBERSHIP_FORBIDDEN: % row(s)', n USING ERRCODE = '42501';
     END IF;
   END $$;
   ```

3. `gcos_app` 由 0001 创建为 `NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS`，因此不能 `ALTER ROLE`、不能创建角色、不能 `SET ROLE` 到未授权的 Owner。
4. `0001` 仅 `GRANT USAGE ON SCHEMA public`；`0013` 进一步 `REVOKE CREATE ON SCHEMA public FROM PUBLIC`。应用账户不能新建函数并冒充 Owner。
5. 建议（需另行授权，不在本补丁内强制）对 `gcos_app` / `gcos_test_app` 显式 `NOINHERIT`，使未来误授成员关系默认不生效。

---

## D. 角色属性与成员关系矩阵

| 角色 | LOGIN | SUPERUSER | BYPASSRLS | CREATEDB | CREATEROLE | INHERIT | 目标成员关系 | 用途 |
|---|---|---|---|---|---|---|---|---|
| `gcos_app` | 是 | 否 | 否 | 否 | 否 | 默认（建议 NOINHERIT） | 不属于任何高权限 Owner | 正式应用/集成测试连接 |
| `gcos_test_app` | 是 | 否 | 否 | 否 | 否 | 默认（建议 NOINHERIT） | 不属于任何高权限 Owner | 23 号一次性库 owner/冒烟账户 |
| `gcos_test_admin` | 是 | 是 | 是 | 是 | 是 | — | 迁移期可临时为 Owner 成员；补丁完成后应撤销 | 仅 DDL/Migration/目录验证 |
| `gcos_platform_definer_rls` | 否 | 否 | **是** | 否 | 否 | NOINHERIT | 不由应用账户持有 | 8 个跨租户平台函数 owner |
| `gcos_platform_definer` | 否 | 否 | 否 | 否 | 否 | NOINHERIT | 不由应用账户持有 | 6 个非 RLS 平台函数 owner |
| `gcos_ops_definer` | 否 | 否 | 否 | 否 | 否 | NOINHERIT | 不由应用账户持有 | 2 个 OWNER 生命周期函数 owner |
| `gcos_public_index_definer` | 否 | 否 | 否 | 否 | 否 | NOINHERIT | 不由应用账户持有 | 0006 公共索引同步触发器 owner |
| `gcos_s1_owner` | 否 | 否 | 否 | 否 | 否 | NOINHERIT | 不由应用账户持有 | 9 个 Quote/Fee 函数 owner |

`gcos_app` 与 `gcos_test_app` 对任一高权限 Owner 的 `pg_has_role(...,'MEMBER')` 与 `pg_has_role(...,'USAGE')` 必须为 false。

---

## E. EXECUTE 权限矩阵

| Owner 组 | 函数数 | PUBLIC EXECUTE（目标） | gcos_app EXECUTE（目标） | gcos_test_app EXECUTE（目标） | 其他角色 | 内部调用 |
|---|---:|---|---|---|---|---|
| `gcos_public_index_definer` | 1 | false（0006 当前默认 true，补丁修复） | 不适用（触发器间接调用） | false | 无 | 触发器 |
| `gcos_platform_definer_rls` | 8 | false（0007 已 REVOKE） | true（逐函数 GRANT） | false | 无 | 其中 7 个调用 `gcos_platform_require`（属非 BYPASS Owner，权限收窄） |
| `gcos_platform_definer` | 6 | false（0007 已 REVOKE） | true（逐函数 GRANT） | false | 无 | `gcos_platform_require` 被上层调用 |
| `gcos_ops_definer` | 2 | false（0009/0010 已 REVOKE） | false（已 REVOKE） | false | 仅 ops 管理连接 | 无 |
| `gcos_s1_owner` | 9 | false（0013/patch 已 REVOKE） | 7 个 true，2 个内部 false | false | 无 | finalize→lookup/bind/consume 同 Owner |

需要特别确认的内部函数：`gcos_quote_order_bind`、`gcos_quote_consume` 不得授予 `gcos_app` EXECUTE；`gcos_platform_require` 已授予 `gcos_app`（0007 明确 GRANT），属于既有设计，本轮不改变，但其 owner 将从 SUPERUSER 收窄为 NOBYPASSRLS。

`ALTER FUNCTION ... OWNER TO ...` **不会自动清除 ACL**。因此 0015 补丁必须在 Owner 变更后再次显式 `REVOKE ... FROM PUBLIC/gcos_app/gcos_test_app` 并按矩阵 `GRANT EXECUTE TO gcos_app`，再用 `proacl` / `has_function_privilege` 验证。

---

## F. RLS 风险矩阵

| 对象/路径 | 当前设计 | 修复后 | 风险等级 |
|---|---|---|---|
| 0007 跨租户平台函数由 SUPERUSER 拥有 | SUPERUSER 绕过全部 RLS，函数体若存在缺陷则全场爆炸半径 | BYPASSRLS-only、NOLOGIN、NOSUPERUSER Owner；固定 search_path；仅 EXECUTE | **P0→P1** |
| 0007 非 RLS 平台函数由 SUPERUSER 拥有 | 不需要 RLS 绕过却继承 SUPERUSER 身份 | NOBYPASSRLS Owner；仅平台表最小 GRANT | **P0→P2** |
| 0006 触发器由 SUPERUSER 拥有且 PUBLIC EXECUTE 默认保留 | gcos_app 写 store 间接触发 SUPERUSER 函数；PUBLIC 可执行面未收口 | NOBYPASSRLS Owner；PUBLIC REVOKE | **P0→P2** |
| 0009/0010 OWNER 生命周期由 SUPERUSER 拥有 | ops 函数高权限，但 gcos_app 无 EXECUTE | NOLOGIN NOBYPASSRLS ops Owner；无 app EXECUTE | **P1→P2** |
| 0013 Quote/Fee DEFINER | `gcos_s1_owner` 已 NOLOGIN NOBYPASSRLS；按 token 派生租户 | 保持不变，验证 GUC 与 RLS 策略 | **P2→P2** |
| `gcos_app` 直接平台表访问 | 0007/0013 未授予平台基础表 | 保持；运行态断言 `has_table_privilege=false` | **P2→P2** |
| 0011→0012 公共索引 ACL | 表名歧义曾写作 `public.website_index`；真实对象为 `public.public_website_index` | 修正验收 SQL，0012 后仅 SELECT | **P1→P2** |
| RLS 策略漂移 | 0006 使用内联 `current_setting`，0001/0013 使用 `gcos_tenant_id()` | 运行态比对策略表达式，语义等价但记录漂移 | **P2→P2** |

---

## G. 权限提升路径分析

### G.1 当前 26-A 草案中的 P0 路径

第26号草案以 `gcos_test_admin`（SUPERUSER）执行 0001–0014。冻结 SQL 中 0006/0007/0009/0010 未显式 `ALTER FUNCTION OWNER`，因此：

- 15 个 `gcos_app` 可调用或间接调用的 DEFINER 函数 owner = `gcos_test_admin` SUPERUSER；
- `gcos_app` 通过调用这些函数，使函数体以 SUPERUSER 身份运行；
- 即使函数体当前只做限定操作，SUPERUSER 身份本身构成不必要的权限提升路径（任何函数缺陷/注入/未来改动都会获得数据库最高权限）；
- 这直接违反本任务 P0 目标。

**因此：未打 0015 补丁的 26-A 草案必须判 BLOCKED，不得允许应用连接。**

### G.2 修复后路径

完成 0015 补丁后：

- `gcos_app` 可调用的 24 个 DEFINER 函数 owner 均不是 SUPERUSER；
- 8 个跨租户函数 owner 为 `gcos_platform_definer_rls`（BYPASSRLS=true，但 NOLOGIN/NOSUPERUSER）；
- 6 个非 RLS 平台函数、1 个公共索引触发器、9 个 Quote/Fee 函数 owner 均 NOBYPASSRLS；
- `gcos_app` 不是任何高权限 Owner 的成员，不能 `SET ROLE`；
- `gcos_app` 无 CREATEROLE/SUPERUSER，不能 `ALTER ROLE` 或改变函数 owner；
- `gcos_app` 无 schema CREATE，不能创建替代函数；
- 所有 DEFINER 函数 PUBLIC EXECUTE 为 false；
- 内部函数 `gcos_quote_order_bind/consume` 无 app EXECUTE；
- 调用链不存在从低权限 Owner 到 SUPERUSER Owner 的边：`gcos_platform_dashboard`（BYPASS Owner）→ `gcos_platform_require`（NOBYPASS Owner）是权限收窄；`gcos_quote_order_finalize` → lookup/bind/consume 为同 Owner；无新增提升边。

结论：**修订后目标状态不存在未解决的权限提升路径。**

### G.3 PUBLIC / 继承 / 间接调用逐项判定

| 路径 | 判定 |
|---|---|
| PUBLIC EXECUTE | 0006 当前默认 PUBLIC EXECUTE（P2），0015 修复；其余 25 个已 REVOKE，补丁再确认 |
| 角色继承 | `gcos_app` 无任何高权限 Owner 成员关系；新 Owner NOINHERIT；运行态断言 |
| `SET ROLE` | 无成员关系 + `gcos_app` 非 SUPERUSER，不能 SET ROLE 到 Owner |
| `ALTER ROLE` | `gcos_app` NOSUPERUSER NOCREATEROLE，不能改角色属性/密码/成员 |
| 间接触发器 | 0006 触发器 owner 从 SUPERUSER 改为 NOBYPASSRLS；gcos_app 仅通过 store DML 触发 |
| DEFINER 嵌套 | 全部为同 Owner 或向低权限 Owner 收窄；无向 SUPERUSER Owner 的边 |
| 函数 owner 变更 | `ALTER FUNCTION OWNER` 不重置 ACL，补丁必须显式重放 REVOKE/GRANT 并验证 |

---

## H. 必要独立修复补丁设计（仅设计，本轮不创建）

### H.1 文件建议

- `infrastructure/db/0014a_cart_guard_fix.sql` / `.down.sql`：26-A 已设计的 Cart regclass/前置断言补丁（仍待授权）。
- `infrastructure/db/0015_security_definer_owner_hardening.sql` / `.down.sql`：本报告新增的 Owner 收口补丁（待授权）。

### H.2 0015 Up 执行位置

```
0001 … 0013_quote_fee → 0013 patch → 0014a Up → 0014 Up → 0015 Up → 运行态验收 → 才允许 gcos_app 连接
```

关键：0015 必须在所有函数创建/重定义完成后执行，且必须在任何应用连接之前完成。迁移期间保持应用连接禁用。

### H.3 0015 Up 结构设计（SQL 片段为设计，不在本轮执行）

```sql
BEGIN;

-- 1. 创建 4 个新 Owner；gcos_s1_owner 由 0013 创建，不重复。
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'gcos_platform_definer_rls') THEN
    CREATE ROLE gcos_platform_definer_rls NOLOGIN NOSUPERUSER BYPASSRLS
      NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'gcos_platform_definer') THEN
    CREATE ROLE gcos_platform_definer NOLOGIN NOSUPERUSER NOBYPASSRLS
      NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'gcos_ops_definer') THEN
    CREATE ROLE gcos_ops_definer NOLOGIN NOSUPERUSER NOBYPASSRLS
      NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'gcos_public_index_definer') THEN
    CREATE ROLE gcos_public_index_definer NOLOGIN NOSUPERUSER NOBYPASSRLS
      NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO gcos_platform_definer_rls,
  gcos_platform_definer, gcos_ops_definer, gcos_public_index_definer;

-- 2. 最小表权限（省略逐表清单，按 C/D 节矩阵逐项 GRANT）。
--    平台 RLS Owner 只获取其 8 个函数所需 SELECT/UPDATE；
--    NOBYPASS Owner 只获取平台身份/会话/审计表所需权限；
--    公共索引 Owner 只获取 public_store_index 写权限。

-- 3. Owner 变更（迁移管理员执行；迁移完成后再撤销其成员关系）。
ALTER FUNCTION gcos_sync_public_store_index() OWNER TO gcos_public_index_definer;

ALTER FUNCTION gcos_platform_resolve_session(TEXT) OWNER TO gcos_platform_definer;
ALTER FUNCTION gcos_platform_require(TEXT,TEXT) OWNER TO gcos_platform_definer;
ALTER FUNCTION gcos_platform_dashboard(TEXT) OWNER TO gcos_platform_definer_rls;
ALTER FUNCTION gcos_platform_merchants(TEXT,TEXT) OWNER TO gcos_platform_definer_rls;
ALTER FUNCTION gcos_platform_merchant_detail(TEXT,CHAR(26)) OWNER TO gcos_platform_definer_rls;
ALTER FUNCTION gcos_platform_stores(TEXT) OWNER TO gcos_platform_definer_rls;
ALTER FUNCTION gcos_platform_products(TEXT) OWNER TO gcos_platform_definer_rls;
ALTER FUNCTION gcos_platform_orders(TEXT,TEXT) OWNER TO gcos_platform_definer_rls;
ALTER FUNCTION gcos_platform_set_tenant_status(TEXT,CHAR(26),TEXT,TEXT) OWNER TO gcos_platform_definer_rls;
ALTER FUNCTION gcos_platform_audit_list(TEXT,INT) OWNER TO gcos_platform_definer;
ALTER FUNCTION gcos_tenant_is_active(CHAR(26)) OWNER TO gcos_platform_definer_rls;
ALTER FUNCTION gcos_platform_role_for_user(CHAR(26)) OWNER TO gcos_platform_definer;
ALTER FUNCTION gcos_platform_create_session(CHAR(26),CHAR(26),CHAR(64),TIMESTAMPTZ) OWNER TO gcos_platform_definer;
ALTER FUNCTION gcos_platform_revoke_session(CHAR(64)) OWNER TO gcos_platform_definer;

ALTER FUNCTION gcos_platform_owner_bootstrap(CHAR(26),TEXT,TEXT,TEXT,TEXT) OWNER TO gcos_ops_definer;
ALTER FUNCTION gcos_platform_owner_revoke(CHAR(26),TEXT,TEXT) OWNER TO gcos_ops_definer;

-- 0013 / patch 的 9 个函数保持 gcos_s1_owner；补丁只断言/重放 ACL，不重复改 owner。

-- 4. ACL 重放：对所有 26 个函数 REVOKE ALL FROM PUBLIC, gcos_test_app；
--    内部函数额外 REVOKE FROM gcos_app；对外函数按 E 节 GRANT EXECUTE TO gcos_app。

-- 5. 成员关系清理：迁移管理员临时成员关系撤销；gcos_app/gcos_test_app 成员关系 fail-closed 检查。

COMMIT;
```

### H.4 0015 Down 设计

- 将所有函数 owner 还原为迁移管理员角色（隔离库为 `gcos_test_admin`）；
- 重放冻结文件中的原始 ACL；
- 仅当没有函数/表仍依赖新 Owner 时DROP OWNER/DROP ROLE；
- 0010 已写入 `OPS_CONTROLLED` 审计行时 Down 仍按冻结设计 BLOCKED，不得绕过；
- Down 不在第26号默认授权范围内，需创始人单独批准。

---

## I. PostgreSQL 16.6 运行态验收 SQL 设计（仅设计，本轮不执行）

以下 SQL 全部为**第26号执行时的验收设计**，本轮未运行。

### I.1 角色属性

```sql
SELECT rolname, rolcanlogin, rolsuper, rolbypassrls, rolcreatedb,
       rolcreaterole, rolinherit, rolnoreplication
  FROM pg_roles
 WHERE rolname IN ('gcos_app','gcos_test_app','gcos_test_admin',
                   'gcos_platform_definer_rls','gcos_platform_definer',
                   'gcos_ops_definer','gcos_public_index_definer','gcos_s1_owner')
 ORDER BY rolname;
```

期望：`gcos_app` / `gcos_test_app` 五项高权限均为 false；4 个新 Owner 与 `gcos_s1_owner` 均 `rolcanlogin=false, rolsuper=false, rolcreatedb=false, rolcreaterole=false`；仅 `gcos_platform_definer_rls` 的 `rolbypassrls=true`。

### I.2 成员关系

```sql
SELECT m.rolname AS member, g.rolname AS granted_role, a.admin_option
  FROM pg_auth_members a
  JOIN pg_roles m ON m.oid = a.member
  JOIN pg_roles g ON g.oid = a.roleid
 WHERE m.rolname IN ('gcos_app','gcos_test_app','gcos_test_admin')
   AND g.rolname IN ('gcos_platform_definer_rls','gcos_platform_definer',
                     'gcos_ops_definer','gcos_public_index_definer','gcos_s1_owner');
SELECT pg_has_role('gcos_app','gcos_platform_definer_rls','MEMBER') AS rls_member,
       pg_has_role('gcos_app','gcos_platform_definer_rls','USAGE') AS rls_usage;
```

期望：第一条查询对 `gcos_app/gcos_test_app` 返回 0 行；`gcos_test_admin` 的临时成员关系在补丁后也为 0 行；两个布尔均为 false。

### I.3 DEFINER 函数 owner / prosecdef / proconfig

```sql
SELECT p.oid::regprocedure AS func, r.rolname AS owner,
       p.prosecdef, p.proconfig,
       r.rolsuper AS owner_super, r.rolbypassrls AS owner_bypass
  FROM pg_proc p
  JOIN pg_roles r ON r.oid = p.proowner
  JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.prosecdef
 ORDER BY 1;
```

期望：26 行；`owner_super` 全为 false；`owner` 不属于 `gcos_app/gcos_test_app/gcos_test_admin`；`owner_bypass=true` 恰好 8 行且对应 B.2 的 8 个函数；`proconfig` 包含固定 search_path（`public` 或 `pg_catalog, public, pg_temp`）。

### I.4 EXECUTE ACL

```sql
SELECT p.oid::regprocedure AS func,
       has_function_privilege('gcos_app', p.oid, 'EXECUTE') AS app_exec,
       has_function_privilege('gcos_test_app', p.oid, 'EXECUTE') AS test_exec,
       has_function_privilege('public', p.oid, 'EXECUTE') AS public_exec,
       p.proacl
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.prosecdef
 ORDER BY 1;
```

期望：`public_exec=false` 全部 26 行；`test_exec=false` 全部 26 行；`app_exec=true` 21 行（0007 的 14 行 + 0013/patch 对外授权的 7 行）；`app_exec=false` 5 行（0006 触发器函数、0009/0010 两个生命周期函数、以及内部 `gcos_quote_order_bind` / `gcos_quote_consume`）。后两个内部函数只能由 `gcos_quote_order_finalize` 在同 Owner 调用链中调用，`gcos_app` 不得直接 EXECUTE。

### I.5 表权限与平台表隔离

```sql
SELECT table_schema, table_name, grantee, privilege_type
  FROM information_schema.role_table_grants
 WHERE grantee IN ('gcos_app','gcos_test_app','gcos_platform_definer_rls',
                   'gcos_platform_definer','gcos_ops_definer',
                   'gcos_public_index_definer','gcos_s1_owner')
 ORDER BY table_name, grantee, privilege_type;
```

期望：`gcos_app` 对 `platform_role/platform_session/platform_audit_log` 无任何权限；对 `public.public_website_index` 只有 SELECT；Owner 权限与 H.3 最小 GRANT 一致。

### I.6 RLS ENABLE / FORCE 与策略

```sql
SELECT n.nspname, c.relname, c.relrowsecurity, c.relforcerowsecurity
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public'
   AND c.relname IN ('tenant','membership','merchant_profile','store','product',
                     'customer_order','order_item','delivery_entitlement',
                     'quote','quote_order_binding','fee_line','cart','cart_item')
 ORDER BY c.relname;

SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
  FROM pg_policies
 WHERE schemaname = 'public'
 ORDER BY tablename, policyname;
```

期望：所有列出的租户表 `relrowsecurity=true, relforcerowsecurity=true`；策略表达式使用 `gcos_tenant_id()` 或等价 `current_setting('app.tenant_id', true)`。

### I.7 函数行为与跨租户隔离

```sql
-- 普通租户函数：在 tenant A 上下文下不得读到 tenant B 行
BEGIN;
SET LOCAL app.tenant_id = '<TENANT_A>';
SELECT count(*) FROM public.customer_order;  -- 仅 A
ROLLBACK;

-- 跨租户平台函数：必须以有效平台 token 调用，且返回白名单列
SELECT gcos_platform_dashboard('<valid_platform_token_hash>');

-- 应用账户不得直接读平台表
SELECT has_table_privilege('gcos_app','public.platform_role','SELECT') AS bad;
-- 期望 false
```

具体 fixture 与 token 由第26号任务书按 19A/25 号方案生成；本轮不创建数据、不执行调用。

### I.8 0011→0012 正确表名 ACL 验收（名称歧义纠正）

26-A 报告中曾出现 `public.website_index` 写法，属于歧义/笔误。0011/0012 的真实对象是 **schema `public` 中的表 `public_website_index`**，正确 SQL 为：

```sql
SELECT has_table_privilege('gcos_app','public.public_website_index','SELECT') AS select_ok,
       has_table_privilege('gcos_app','public.public_website_index','INSERT') AS insert_bad,
       has_table_privilege('gcos_app','public.public_website_index','UPDATE') AS update_bad,
       has_table_privilege('gcos_app','public.public_website_index','DELETE') AS delete_bad;
```

期望：`select_ok=true`，其余三项 false。

---

## J. 修订后的第26号数据库执行前置条件

原 26-A 草案必须修订为以下强制前置条件，缺一即 BLOCKED：

1. **Owner 收口补丁强制化**：创建并执行 `0015_security_definer_owner_hardening.sql`；在此之前禁止 `gcos_app` 建立任何数据库连接。
2. **0014a 补丁强制化**：先于冻结 `0014_cart.sql` 执行，提供依赖前置断言与安全约束添加。
3. **执行顺序**：`0001…0013 patch → 0014a Up → 0014 Up → 0015 Up → I 节全量验收 PASS → 才允许应用连接`。
4. **禁用 SUPERUSER Owner 终态**：I.3 查询中不得出现 `owner_super=true` 的函数；出现即 BLOCKED。
5. **成员关系门禁**：`gcos_app/gcos_test_app` 对任何高权限 Owner 的成员关系/USAGE 均为 false；`gcos_test_admin` 临时成员关系已撤销。
6. **PUBLIC EXECUTE 门禁**：26 个 DEFINER 函数 `public_exec=false`。
7. **内部函数门禁**：`gcos_quote_order_bind/consume` 对 `gcos_app` 无 EXECUTE。
8. **0011→0012 门禁**：使用正确表名 `public.public_website_index`，SELECT=true，INSERT/UPDATE/DELETE=false。
9. **0009/0010 防重放门禁**：版本账本 + 函数签名断言，旧 4 参/2 参签名不得在 0010 后存在。
10. **密码轮换安全通道**：不得用 `psql -v app_password=...` 等 argv/明文 SQL 方式；见 K.2。
11. **备份前置**：24/25/26-A/26A1 成果进入受管备份，或创始人明确书面接受风险。
12. **T8/T9 决策**：未授权新增 trigger 时按 NOT APPLICABLE，不得升级为 DB PASS。
13. **不授权事项不变**：不执行 Down、不清理容器/卷、不切换 CartModule、不触碰生产/支付域、不修改冻结文件。

---

## K. 26-A 其他问题复核

### K.1 0014a Up/Down 约束生命周期与 0014 依赖

- 0014a Up 在冻结 0014 之前执行：显式断言 `public.tenant/store/product/quote`、`public.gcos_tenant_id()`、角色 `gcos_app`；用 `oid` 变量安全添加 `product_id_store_tenant_uq`。
- 冻结 0014 Up 随后执行时，因约束已存在，其 DO guard 跳过 ALTER；`public.product` 已存在，原 `'public.product'::regclass` 不再触发解析错误。
- 0014 的 `cart_item_product_store_tenant_fk` 显式依赖 `product(id, store_id, tenant_id)` 唯一约束，即 0014a 添加的 `product_id_store_tenant_uq`。
- Down 顺序：**冻结 0014 Down 必须先删除 `cart_item/cart`**，然后 0014a Down 才能安全 DROP `product_id_store_tenant_uq`；逆序会因外键依赖失败。
- 0014a 不消除冻结 0014 在空库上的解析脆弱性，只防止再次进入该错误路径；彻底消除需另行授权替代性 0014 文件。

### K.2 密码轮换泄露面

| 方式 | 泄露面 | 判定 |
|---|---|---|
| `psql -v app_password="$APP_PASSWORD"` | 密码进入进程 argv，可被 `ps`/进程列表看到；变量展开后明文进入 SQL 文本，若 `log_statement=all` 会记录 | **禁止** |
| 命令行内联 `ALTER ROLE ... PASSWORD '明文'` | shell history + argv + server log 三重泄露 | **禁止** |
| `PGPASSWORD=...` | 不进 argv，但进入进程环境，同用户可读 `/proc/<pid>/environ` | 不推荐，仅作过渡 |
| psql `\password gcos_app`，密码经 stdin 管道传入 | 不进 argv；客户端计算 SCRAM verifier 后发送，server log 不含明文 | **推荐** |
| `PGPASSFILE` 指向 0600 文件（工作区外） | 文件需严格权限且用后清理；不进 argv | 可接受 |

`database.module.ts:13` 仍保留 `APP_DB_PASSWORD ?? 'gcos_app_dev_only'` 默认回退。轮换后必须显式设置 `APP_DB_PASSWORD`，否则应用仍会使用开发密码。源码移除该默认值属于源码修改，不在本任务授权范围内，列为 P2 后续项。

### K.3 0004 同类 regclass 风险

`0004_product.sql:18-26` 使用 `conrelid = 'public.store'::regclass`，若 0002 未先执行会同类解析失败。本任务只读记录，不修改。建议后续单独授权一个 0004 guard 修复补丁；列为 P2。

---

## L. 未解决问题与风险等级

### L.1 P0（5 项，均阻断第26号执行）

- **P0-01**：26-A 草案以 SUPERUSER 迁移账户执行后，15 个 `gcos_app` 可调用/间接调用的 DEFINER 函数 owner 为 SUPERUSER，存在权限提升路径。必须执行 0015 补丁并验收后，才允许应用连接。
- **P0-02**：`0014a_cart_guard_fix.sql/.down.sql` 尚未授权创建与执行。
- **P0-03**：`0015_security_definer_owner_hardening.sql/.down.sql` 尚未授权创建与执行。
- **P0-04**：版本账本与 0009/0010 防重放门禁尚未实现。
- **P0-05**：`gcos_app` 密码轮换安全通道与 `APP_DB_PASSWORD` 注入尚未落实；源码默认开发密码回退仍在。

### L.2 P1（6 项）

- **P1-01**：8 个跨租户函数必须使用 BYPASSRLS-only NOLOGIN Owner，不得用 SUPERUSER 替代。
- **P1-02**：0009/0010 OWNER 生命周期函数当前预期 SUPERUSER Owner，需 `gcos_ops_definer`。
- **P1-03**：0006 `public_store_index` 对 `gcos_app` 保留直接 DML 授权，应用代码必须约束写入路径。
- **P1-04**：0011→0012 ACL 门禁尚未执行；表名歧义已在本报告纠正。
- **P1-05**：24/25/26-A/26A1 成果尚未进入受管备份；滚动备份保留策略授权未决。
- **P1-06**：T8/T9 是否新增 DB trigger 未决；未授权则 NOT APPLICABLE。

### L.3 P2（5 项）

- **P2-01**：`database.module.ts` 默认密码回退 `gcos_app_dev_only` 仍在源码中，需另行授权移除。
- **P2-02**：0006 触发器函数默认 PUBLIC EXECUTE，需 0015 修复。
- **P2-03**：0004 同类 `regclass` 守卫风险仅记录，需后续独立补丁。
- **P2-04**：CartModule 仍绑定 InMemory，不得声称 PostgreSQL 持久化已上线。
- **P2-05**：0013 DEFINER 函数依赖 `set_config('app.tenant_id', ..., true)` 正确建立 RLS 上下文，需运行态验证。

---

## M. 审查文件 SHA-256 清单

| 文件 | 大小 | SHA-256 |
|---|---:|---|
| `infrastructure/db/0006_orders_delivery.sql` | 11,451 | `365d2cd457651b010144b277386de813ffd3dc17ea54107fbb98783a7f9b8627` |
| `infrastructure/db/0006_orders_delivery.down.sql` | 712 | `f69d6f4ffed0db7760575ce27e695c4af8db9b9e4bbb8506e997c019fb60e01b` |
| `infrastructure/db/0007_platform_admin.sql` | 22,858 | `75a1453a8e9aea157db1ce5775fecd5e5f7b7a99e71a03da1bdee36e059b1cb7` |
| `infrastructure/db/0007_platform_admin.down.sql` | 1,473 | `b429ab36f896f135c767db363fd930ec658878ca451d5ee4d9a0c1d3f0b54a8a` |
| `infrastructure/db/0009_platform_owner_lifecycle.sql` | 5,628 | `e2a6ef128204c5c8f56d00c06e8643d72a1ecee5a746067d8735c1e7158b4bc0` |
| `infrastructure/db/0009_platform_owner_lifecycle.down.sql` | 297 | `d42225d93c939fa92b6c3530b04427f00ec664f76037f56dbde36aec37b9eb4e` |
| `infrastructure/db/0010_platform_owner_audit_identity.sql` | 7,386 | `b6f19c05a0fa9ce7d2dcf0f452ba971945a8499045860fc5d971c617363a4e94` |
| `infrastructure/db/0010_platform_owner_audit_identity.down.sql` | 5,156 | `3e52329b74deae842161b1bd3e000266386b270ed772f0e82baa1d7e3e2a60c9` |
| `infrastructure/db/0013_quote_fee.sql` | 42,722 | `a7ef1228d135921c3e29a0c80943c4cccb227e9e21471b978cef46f87adcc0bb` |
| `infrastructure/db/0013_quote_fee.down.sql` | 2,403 | `0c8c073e11f14b363a2d94b9344bbd015ae08e31d0c75fb9d7727a7e1ef9cdb0` |
| `infrastructure/db/0013_quote_access_write.patch.sql` | 26,864 | `08f2669ee6204d9140942a4bd21c37f898fe8dd089b4ff66d4a0b95c85b8c5e4` |
| `infrastructure/db/0013_quote_access_write.patch.down.sql` | 14,635 | `a45f498a5eecee3d628367ad6396421f094b1976550d5204a4727112484c2334` |
| `infrastructure/db/0014_cart.sql` | 7,602 | `5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97` |
| `infrastructure/db/0014_cart.down.sql` | 1,473 | `16265935cceb37adb82d094e03623a95bd8c01ba8a5ba09f5ff39b518871f6e4` |
| `apps/api/src/db/database.module.ts` | 2,348 | `06c53d6e5d42f67ea1910caac73e42eba55172baad9ad1fd53db7cbc557d4bbd` |
| `apps/api/src/db/test-db.config.ts` | 7,264 | `3deee1602124593b95d93fa38ec8f26fcbb7a7b4340fb660beb396bd8f662e08` |
| `docs/recovery/post-zip-history/25_GCOS_POSTGRES_BASELINE_DEPENDENCY_AND_MIGRATION_0014_REMEDIATION_DESIGN.md` | 25,559 | `77586590ef5d8afe032f62433c311b09f8c0df4a8e15844373f7212dcc614b22` |
| `docs/recovery/post-zip-history/26A_GCOS_POSTGRES_EXECUTION_READINESS_FINALIZATION_REPORT.md` | 24,513 | `c1859f6a6b296f6dcbdf44c1977bbdfbe74ef7ea302489dadf7366ff421c2d06` |
| `GCOS_BACKUP_SYSTEM/M26_MIGRATION_SHA256.csv` | 3,631 | `1979941e52d6e5c0d33bf0c0254815f1b7e8c974b31c0cf4dd99cbee0778a587` |
| `GCOS_ALL_OUTPUTS_20261128.zip` | 44,665,767 | `230b8fca13b3067eb5d6c8aa82fdc2ea37b6b04eb197d33a1aaff8d7e7521b94` |

---

## N. 最终判定与创始人决策事项

### N.1 最终判定

**PASS — SECURITY DEFINER PRIVILEGE DESIGN COMPLETE**

严格含义：

- 26 个目标运行态 SECURITY DEFINER 函数已逐个审查；
- 15 个当前 SUPERUSER Owner 路径已给出明确收口设计；
- 5 个 Owner 的角色属性、成员关系、最小表权限与 EXECUTE ACL 已完整定义；
- 0015 独立补丁结构与运行态验收 SQL 已完整设计；
- 修订后的第26号前置条件已列出；
- 修订后目标状态不存在未解决的权限提升路径。

限制：

- 本 PASS **不代表**数据库执行获批；
- 本 PASS **不代表**补丁已创建或执行；
- 未执行 0015 补丁前，当前 26-A 草案仍为 **BLOCKED — PRIVILEGE ESCALATION PATH NOT RESOLVED**。

### N.2 建议进入第26号任务书修订

**是。** 修订必须纳入：

1. 0014a Cart guard 补丁；
2. 0015 Owner hardening 补丁；
3. I 节全部运行态验收 SQL 与 fail-closed 条件；
4. 0011→0012 正确表名 `public.public_website_index`；
5. 密码轮换非泄露通道；
6. 版本账本与 0009/0010 防重放门禁；
7. 备份前置与 T8/T9 决策。

### N.3 需要创始人批准

1. 是否授权创建 `0015_security_definer_owner_hardening.sql/.down.sql`；
2. 是否接受 5-Owner 拆分方案，而非单一 `gcos_platform_definer`；
3. 是否授权 `BYPASSRLS=true` 仅授予 `gcos_platform_definer_rls`；
4. 是否授权迁移管理员临时持有 Owner 成员关系并在补丁末尾撤销；
5. 是否授权后续移除 `database.module.ts` 的开发密码默认回退；
6. 是否授权将 0014a 与 0015 列为第26号强制前置；
7. 是否解决备份保留授权，使 24/25/26-A/26A1 进入受管备份。
