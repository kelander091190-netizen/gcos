# GCOS-MVP05-S2-POSTGRES-BASELINE-DEPENDENCY-AND-MIGRATION-0014-REMEDIATION-DESIGN-001 — READ-ONLY AUDIT REPORT

- 任务序号：25
- 日期：2026-11-28
- 类型：READ-ONLY SOURCE AUDIT / REMEDIATION DESIGN
- 授权状态：本任务书标注为“待创始人批准”；本轮仅执行其中允许的只读审查与设计输出
- 审计对象：`infrastructure/db/` 下 0001–0013 全部 Up/Down SQL 与 0014 Up/Down，共 30 个文件
- 最终状态：**PASS — AUDIT AND REMEDIATION DESIGN COMPLETE**

> 本报告是静态源码审查结果，不是 PostgreSQL 运行态 PASS。本轮未连接数据库、未执行 SQL、未修改任何 Migration 或源码。

## A. 执行边界

本轮实际执行：

- 只读读取 30 个 SQL 文件；
- 计算每个文件的 SHA-256、大小与行数；
- 依据 SQL 文本提取对象、依赖、事务边界、幂等性与回滚风险；
- 设计角色映射、0014 修复方案、执行顺序与验收矩阵。

本轮未执行：

- 任何 Migration；
- 任何 SQL；
- 任何数据库连接或写入；
- 任何 Migration / 源码修改；
- 任何数据库角色、对象创建或删除；
- T1–T12；
- CartModule 切换；
- 容器、数据卷或数据库清理；
- 支付、Provider、Fee、Ledger、PRD、ADR、治理文件修改。

## B. 0001–0013 Migration 依赖图

```mermaid
flowchart TD
  M0001[0001 auth_tenant<br/>gcos_app, tenant, gcos_tenant_id] --> M0002[0002 store]
  M0001 --> M0003[0003 file_object]
  M0002 --> M0004[0004 product]
  M0003 --> M0004
  M0003 --> M0005[0005 file_scan_security]
  M0002 --> M0006[0006 orders_delivery]
  M0004 --> M0006
  M0001 --> M0007[0007 platform_admin]
  M0006 --> M0007
  M0007 --> M0008[0008 platform_owner_uniqueness]
  M0007 --> M0009[0009 platform_owner_lifecycle]
  M0008 --> M0009
  M0009 --> M0010[0010 platform_owner_audit_identity]
  M0001 --> M0011[0011 website_builder]
  M0002 --> M0011
  M0003 --> M0011
  M0011 --> M0012[0012 website_public_index_acl]
  M0011 --> M0013F[0013_quote_fee]
  M0002 --> M0013F
  M0004 --> M0013F
  M0006 --> M0013F
  M0007 --> M0013F
  M0013F --> M0013P[0013_quote_access_write.patch]
  M0004 --> M0014[0014 cart<br/>修复后]
  M0013F --> M0014
  M0013P --> M0014
```

推荐 Up 顺序：

`0001 → 0002 → 0003 → 0004 → 0005 → 0006 → 0007 → 0008 → 0009 → 0010 → 0011 → 0012 → 0013_quote_fee → 0013_quote_access_write.patch → 0014_cart(修复后)`

Down 必须逆序：

`0014.down → 0013 patch.down → 0013 quote_fee.down → 0012.down → 0011.down → 0010.down → 0009.down → 0008.down → 0007.down → 0006.down → 0005.down → 0004.down → 0003.down → 0002.down → 0001.down`

## C. 每个 Migration 的对象创建清单与风险

| Migration | Up 主要对象 | 直接依赖 | 幂等性 | 事务边界 | Down / 回滚风险 |
|---|---|---|---|---|---|
| 0001 auth_tenant | 角色 `gcos_app`；表 `app_user/app_session/tenant/membership/merchant_profile`；类型 `tenant_status/membership_role`；函数 `gcos_tenant_id/gcos_user_id`；策略 `tenant_isolation/membership_isolation/profile_isolation`；索引 `app_session_user_idx`；DML/TYPE/SCHEMA GRANT | 无 | 角色 DO guard、表 IF NOT EXISTS、类型 exception guard、函数 OR REPLACE、策略 DROP IF EXISTS | **无 BEGIN/COMMIT** | Down 无事务且保留 `gcos_app`；必须在所有依赖 Down 后最后执行 |
| 0002 store | 表 `store`；唯一索引 `store_tenant_active_uq/store_slug_active_uq`；索引 `store_tenant_idx`；策略 `store_isolation`；DML GRANT | 0001 `tenant`、`gcos_tenant_id`、`gcos_app` | IF NOT EXISTS / DROP POLICY IF EXISTS | 无显式 BEGIN/COMMIT | Down 在 0004/0006/0011 之后 |
| 0003 file_object | 表 `file_object`；策略 `file_object_isolation`；DML GRANT | 0001 `tenant`、`gcos_app`；策略用内联 cast，不依赖 `gcos_tenant_id()` | IF NOT EXISTS / guard | 无显式 BEGIN/COMMIT | Down 在 0004/0005/0011 之后 |
| 0004 product | 表 `product`；约束 `store_id_tenant_uq/product_id_tenant_uq/product_store_fk/product_cover_file_fk/product_digital_file_fk`；索引 `product_tenant_store_idx`；策略 `product_isolation`；DML GRANT | 0002 `store`、0003 `file_object`、0001 `gcos_app` | 多数 IF NOT EXISTS；但 DO guard 内 `'public.store'::regclass` 有同类缺陷 | 无显式 BEGIN/COMMIT | Down 在 0006/0013/0014 之后；guard 同样含 regclass cast |
| 0005 file_scan_security | 表 `scan_result`；索引 `file_object_final_key_uq/scan_result_tenant_file_idx`；策略 `scan_result_isolation`；DML GRANT | 0003 `file_object`、0001 | IF NOT EXISTS / guard | BEGIN/COMMIT | Down 事务完整，但仍应在依赖后执行 |
| 0006 orders_delivery | 表 `public_store_index/customer_order/order_item/delivery_entitlement/order_access`；函数 `gcos_sync_public_store_index`；触发器 `trg_store_public_index`；索引 6 项；策略 3 项；DML GRANT | 0001/0002/0004；`customer_order_store_fk` 依赖 0004 补加的 `store_id_tenant_uq` | IF NOT EXISTS / OR REPLACE；backfill 用 `ON CONFLICT DO UPDATE` | BEGIN/COMMIT | backfill 在 FORCE RLS 的 `store` 上执行，非 BYPASSRLS 角色可能只回填当前租户或空集；Down 在 0013 已应用时被 `customer_order` 外键阻断，必须先退 0013 |
| 0007 platform_admin | 表 `platform_role/platform_session/platform_audit_log`；15 个 `gcos_platform_*` / `gcos_tenant_is_active` 函数；2 索引；多项 EXECUTE GRANT | 0001；0006 为函数体软依赖 | OR REPLACE / IF NOT EXISTS；含 REVOKE FROM PUBLIC 循环 | BEGIN/COMMIT | 平台表不直接授予 gcos_app，通过 SECURITY DEFINER 门面访问；跨租户门面对 FORCE RLS 表读写，函数 owner 需超管/BYPASSRLS；Down 静默吞掉 `dependent_objects_still_exist`，可能残留枚举类型 |
| 0008 platform_owner_uniqueness | 唯一索引 `platform_role_single_active_owner_uq` | 0007 `platform_role` | IF NOT EXISTS；前置 count 守卫 | BEGIN/COMMIT | 该索引是单 active OWNER 的 DB 最终防线；Down 删除后只剩应用层 TOCTOU 预检查 |
| 0009 platform_owner_lifecycle | 函数 `gcos_platform_owner_bootstrap/gcos_platform_owner_revoke` | 0007/0008；`ON CONFLICT (email)` 依赖 0001 的 app_user.email UNIQUE | OR REPLACE；PUBLIC/gcos_app REVOKE | BEGIN/COMMIT | 在 0010 之后重放会新建 4 参/2 参旧签名并遮蔽 5 参/3 参；迁移执行器必须按版本号禁止倒序重跑；Down 只删旧签名 |
| 0010 platform_owner_audit_identity | 5 参 `gcos_platform_owner_bootstrap`、3 参 `gcos_platform_owner_revoke`；审计列/注释 | 0009 旧函数签名、0007 | **不完全幂等**：先 DROP 4 参旧签名，再 `CREATE FUNCTION` 5 参；重跑会因 5 参已存在失败 | BEGIN/COMMIT | Down 守卫要求 audit 表无 owner 记录；owner 流程一旦使用即永久阻断回滚，且 Down 会重新引入 identity spoofing |
| 0011 website_builder | 7 张 website/public index 表；2 函数；4 触发器；6 策略；12 索引；DML GRANT | 0001/0002/0003 | OR REPLACE / IF NOT EXISTS | BEGIN/COMMIT | `gcos_website_immutable_guard()` 被 0013 显式依赖；0011 Down 必须等 0013/0012 先回退，否则被 guard 探测阻断 |
| 0012 website_public_index_acl | 撤销 `gcos_app` 对 `public_website_index` 的写权限，仅保留 SELECT | 0011 | REVOKE/GRANT 天然幂等 | BEGIN/COMMIT | Down 恢复 0011 的 arwd ACL |
| 0013 quote_fee | 角色 `gcos_s1_owner`；表 `approved_currency/quote/quote_order_binding/fee_line/quote_access/fee_policy_global/fee_policy_region`；9 函数；4 触发器；3 策略；多项 GRANT/REVOKE；`quote_id_tenant_uq` | 0001/0002/0004/0006/0007/0011 guard 函数 | DO guard / IF NOT EXISTS / OR REPLACE | BEGIN/COMMIT | Up 末尾 `REVOKE CREATE ON SCHEMA public FROM PUBLIC` 不在 Down 中回退；Down 非幂等且会 REVOKE 已 DROP 角色；必须在 patch.down 之后执行 |
| 0013 quote_access_write.patch | `gcos_quote_access_create/revoke`；重定义 `gcos_quote_order_bind/consume/finalize` | 0013 quote_fee 全部 Quote 对象与 `gcos_s1_owner` | OR REPLACE；有显式 HARD PRECONDITION GUARD | BEGIN/COMMIT | Down 会移除三项金额断言并恢复旧 `finalize`；必须先于 `0013_quote_fee.down` 执行，否则会重新打开已知缺陷 |
| 0014 cart | `product_id_store_tenant_uq`；表 `cart/cart_item`；索引 `cart_active_buyer_uq/cart_lookup_idx/cart_item_cart_idx`；策略 `cart_isolation/cart_item_isolation`；DML GRANT | 0001/0002/0004/0013 quote_fee；`gcos_app`；`gcos_tenant_id` | IF NOT EXISTS，但 §0 DO guard 有 regclass 缺陷 | BEGIN/COMMIT | Down 有同类 regclass 缺陷；未创建 trigger，T8/T9 不能当 DB trigger PASS |

## D. 干净 PostgreSQL 16.6 初始化可行性

静态结论：**按顺序执行 Up 文件在对象层面具备可行性，但当前文件集存在必须先处理的工程与安全问题。**

支持可行的证据：

- 0001 创建 `gcos_app`、`gcos_tenant_id()` 与基础租户表；
- 所有后续核心表均使用 `CREATE TABLE IF NOT EXISTS` 或以 DO/DROP guard 包裹；
- 0005 起多数 Up/Down 有 `BEGIN/COMMIT`；
- 0013 patch 使用显式 `to_regclass()` 前置守卫，缺失依赖时 fail closed；
- 未发现 `CREATE EXTENSION` 或外部扩展依赖。

不可直接视为“可安全执行”的原因：

1. 0001 把运行时登录角色密码硬编码为 `gcos_app_dev_only`；只适用于隔离开发库，不能进入生产或共享环境。
2. 0001–0004 Up 无显式事务，失败可能留下部分对象；需要以干净库重来或在未来任务中补强。
3. 0004 与 0014 Up/Down 的 `regclass` 守卫写法在对象不存在时会解析失败。
4. 0010 重复执行不幂等。
5. 0014 的 `cart_store_tenant_fk` 直接依赖 0004 新增的 `store_id_tenant_uq`，`cart_quote_tenant_fk` 直接依赖 0013 新增的 `quote_id_tenant_uq`；依赖图必须显式包含 0004 → 0014 与 0013 → 0014。
6. 0005 第 90–100 行对 `file_object` 执行 legacy quarantine `UPDATE`，而 `file_object` 在 0003 已 `FORCE ROW LEVEL SECURITY`；迁移执行角色必须是管理角色/superuser，或在所有租户上下文中设置 `app.tenant_id`。干净库无数据，但复用库可能只影响当前租户或被 RLS 阻挡。
7. 0003/0004/0005 的 RLS 策略使用内联 `NULLIF(current_setting(...))::character(26)`，而 0001 已定义 `gcos_tenant_id()`；语义等价但存在维护漂移风险。
8. 0001 `membership_isolation` 的 `USING/WITH CHECK` 同时允许 `user_id = gcos_user_id()`；若应用层错误设置 `app.user_id`，理论上可插入跨租户 membership，属于静态治理风险。
9. 0014 依赖 0001–0013 全部对象与 `gcos_app`；对空白库执行必然失败，24 号已取得真实运行态证据。
10. 0011 `gcos_website_immutable_guard()` 是 0013 的显式前置函数；0011 Down 必须等 0013/0012 先回退，否则 guard 探测会阻断回滚。
11. 0013 patch Down 会移除三项金额断言并恢复旧 `gcos_quote_order_finalize`；必须在 `0013_quote_fee.down` 之前执行，否则会重新打开已知缺陷。
12. 0013 quote_fee Down 非幂等，且在 DROP `gcos_s1_owner` 后仍对其 REVOKE；`REVOKE CREATE ON SCHEMA public FROM PUBLIC` 也不在 Down 中回退。
13. 0010 Down 守卫要求审计表无 owner 记录；owner 流程一旦使用，Down 将被永久阻断，且回滚本身会重新引入 identity spoofing 风险。
14. 0012 未立即应用时，0011 后的 `public_website_index` 对 `gcos_app` 仍保留 arwd 直接写权限，属于不安全中间态；生产初始化不应在该状态停留。
15. 0006 的 `public_store_index` backfill 在已 FORCE RLS 的 `store` 表上运行；非 BYPASSRLS 迁移角色可能只回填当前租户或空集，干净库无数据但复用库有风险。
16. 0007 的跨租户 `SECURITY DEFINER` 平台函数读写 FORCE RLS 表，函数 owner 必须是 superuser 或具备 BYPASSRLS，否则运行期会得到空集或更新失败。
17. 0009 若在 0010 之后被迁移执行器重放，会新建 4 参/2 参旧签名函数并遮蔽 5 参/3 参新签名，恢复旧式 actor 审计行为；必须按版本号禁止倒序重跑。
18. 0006 Down 在 0013 已应用时会被 `customer_order` 相关外键阻断；0007 Down 会静默吞掉 `dependent_objects_still_exist`，可能残留 `platform_role_name` 类型。
19. 本轮没有真实执行，因此不能给出运行态 PASS。

## E. `gcos_app` 角色来源与权限设计

### E.1 正式角色来源

- `gcos_app` 在 `0001_auth_tenant.sql` 第 11–19 行创建：
  - `LOGIN`
  - `NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`
  - `GRANT USAGE ON SCHEMA public`
- 后续所有业务表 DML 与函数 EXECUTE 基本都授予 `gcos_app`。
- `gcos_s1_owner` 在 `0013_quote_fee.sql` 第 63 行创建：
  - `NOLOGIN NOSUPERUSER NOBYPASSRLS`
  - 拥有 Quote / Access / Fee 相关 `SECURITY DEFINER` 函数。

结论：`gcos_app` 是正式运行时应用角色；`gcos_s1_owner` 是门面函数 owner；二者都不是迁移管理员。

### E.2 测试环境角色

`gcos_test_app` 与 `gcos_test_admin` 不来自任何 Migration，而是 23 号任务的一次性测试环境产物：

- `gcos_test_admin`：容器初始化管理/迁移账户，当前为 superuser；只允许用于 DDL、Migration、系统目录检查。
- `gcos_test_app`：本机应用连接账户，`NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`。

### E.3 最小权限映射建议

推荐保持冻结 Migration 不变，并采用“补建/直接使用 `gcos_app`”为主方案：

1. `gcos_app` 是 0001 创建的正式运行时角色，也是 `database.module.ts` 默认连接用户；0001–0014 的 GRANT 目标都是它，不能把 `gcos_test_app` 替换成 GRANT 目标。
2. 在隔离库执行 0001 后，`gcos_app` 自然存在；下一阶段应直接用 `gcos_app` 作为应用连接角色，而不是用 `gcos_test_app` 代替。
3. `gcos_test_app` 继续作为 23 号任务创建的一次性库 owner / 宿主连接冒烟账户，保留 `NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`。
4. 若创始人坚持由 `gcos_test_app` 承载应用连接，则采用备选方案 R2：`GRANT gcos_app TO gcos_test_app;`，让 `gcos_test_app` 继承全部冻结 GRANT；该方案仍需创始人明确批准，且不得修改任何 GRANT 目标。
5. `gcos_test_admin` 只做迁移、DDL 与系统目录查询，不得用于应用层 RLS 测试。
6. `gcos_s1_owner` 保持 `NOLOGIN`，继续拥有 SECURITY DEFINER 函数。
7. `gcos_app` 的硬编码开发密码是隔离库启动前安全加固项，必须由创始人决定处理方式；本轮不修改。

## F. 0014 `regclass` 缺陷定位

### F.1 Up 缺陷

`0014_cart.sql` 第 27–39 行：

```sql
IF to_regclass('public.product') IS NOT NULL
   AND NOT EXISTS (
     SELECT 1 FROM pg_constraint
     WHERE conname = 'product_id_store_tenant_uq'
       AND conrelid = 'public.product'::regclass
   ) THEN
```

问题：`'public.product'::regclass` 在 PL/pgSQL 语句解析阶段就要求 `public.product` 存在；`to_regclass(...) IS NOT NULL` 的短路保护不足以避免解析错误。24 号任务真实执行得到：

```text
ERROR:  relation "public.product" does not exist
```

### F.2 Down 同类缺陷

`0014_cart.down.sql` 第 27–39 行使用相同模式：

```sql
IF to_regclass('public.product') IS NOT NULL
   AND EXISTS (
     SELECT 1 FROM pg_constraint
     WHERE conname = 'product_id_store_tenant_uq'
       AND conrelid = 'public.product'::regclass
   ) THEN
```

### F.3 0004 同类缺陷

`0004_product.sql` 第 18–26 行也使用：

```sql
conrelid = 'public.store'::regclass
```

若 0002 未先执行，0004 会以同样方式解析失败。

### F.4 建议修复结构（设计建议，本轮不修改文件）

Up 建议：

```sql
DO $$
DECLARE
  v_product_oid oid := to_regclass('public.product');
BEGIN
  IF v_product_oid IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: public.product missing'
      USING ERRCODE = '55000';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'product_id_store_tenant_uq'
      AND conrelid = v_product_oid
  ) THEN
    ALTER TABLE public.product
      ADD CONSTRAINT product_id_store_tenant_uq UNIQUE (id, store_id, tenant_id);
  END IF;
END
$$;
```

Down 建议把条件改为 `v_product_oid IS NOT NULL` 且 `conrelid = v_product_oid`。

同时建议在所有依赖检查前增加显式前置守卫：

- `gcos_app` 角色存在；
- `public.tenant`、`public.store`、`public.quote`、`public.product` 存在；
- `public.gcos_tenant_id()` 存在；
- 缺失时 `RAISE EXCEPTION ... ERRCODE = '55000'`，不得用模糊的 `regclass` 解析错误代替。

## G. 0014 Up/Down 风险审查

| 项目 | Up | Down |
|---|---|---|
| 事务 | BEGIN/COMMIT，整体回滚 | BEGIN/COMMIT，整体回滚 |
| 幂等 | 表/索引 IF NOT EXISTS；策略 DROP+CREATE；GRANT 幂等 | DROP IF EXISTS；约束 DO guard；幂等但 guard 有缺陷 |
| 依赖 | tenant/store/quote/product/gcos_tenant_id/gcos_app | 仅依赖 product 约束与自身表 |
| 安全 | RLS ENABLE+FORCE，策略 strict tenant；无 BYPASSRLS 授予 | 删除策略随表删除；保留 gcos_app/gcos_s1_owner |
| 主要缺陷 | §0 regclass 守卫；对空库给出误导性错误 | §3 regclass 守卫；若 product 不存在会在清理阶段失败 |
| 触发器 | 未创建；T8/T9 不能声称 DB trigger PASS | 无 trigger 需删除 |
| 建议 | 修复守卫后重新执行；不得覆盖冻结原件 | 修复守卫后按授权执行；当前任务不授权 |

## H. 完整执行顺序与验收测试矩阵

### H.1 执行顺序

1. **G0 环境门禁**：确认一次性库、端口、容器、版本、数据库身份、无生产连接。
2. **G1 基础迁移**：按 B 节顺序执行 0001–0013 Up。
3. **G2 角色映射**：0001 后执行 `GRANT gcos_app TO gcos_test_app`；确认无 SUPERUSER/BYPASSRLS。
4. **G3 0014 修复**：先由创始人授权新的修复文件/补丁，不覆盖冻结 0014。
5. **G4 0014 Up**：在基础对象齐全后执行。
6. **G5 运行态对象验收**：表、索引、约束、RLS、策略、GRANT。
7. **G6 fixture**：两个租户、两个 store、product/quote 快照、buyer。
8. **G7 T1–T12**：按 19A 逐项执行；T8/T9 按未授权 trigger 的 NOT APPLICABLE 处理。
9. **G8 回归与清理**：执行回归测试；按授权决定是否清理测试数据或执行 Down。

### H.2 验收矩阵

| 阶段 | 验收项 | PASS 条件 | 当前状态 |
|---|---|---|---|
| G0 | 数据库身份 | 16.6 / 一次性库 / 应用账户非 superuser 无 bypassrls | 24 号已证明 |
| G1 | 0001–0013 Up | 全部退出码 0，对象清单存在 | NOT RUN |
| G2 | 角色映射 | gcos_test_app 继承 gcos_app 权限，仍无 bypassrls | NOT RUN |
| G3 | 0014 修复 | 新补丁经授权且 SHA 固定 | NOT RUN |
| G4 | 0014 Up | 退出码 0，cart/cart_item 存在 | NOT RUN |
| G5 | RLS/权限 | ENABLE+FORCE、策略、USING/WITH CHECK、GRANT 正确 | NOT RUN |
| G6 | Fixture | 仅测试租户/store/product/quote 数据 | NOT RUN |
| G7 | T1–T12 | 12 项逐项真实执行；T8/T9 按计划分层 | NOT RUN |
| G8 | 回归与清理 | 9 类回归实际执行；清理按授权 | NOT RUN |

## I. 每项文件原始 SHA-256

完整机器可读清单：`GCOS_BACKUP_SYSTEM/M26_MIGRATION_SHA256.csv`。

| 文件 | SHA-256 | 大小 | 行数 |
|---|---|---:|---:|
| 0001_auth_tenant.down.sql | `66a16bb0e6f2f2aa713ffeff9f6f828c05596222cde77255ca97de871165cab2` | 538 | 12 |
| 0001_auth_tenant.sql | `fd4dbfb266618d08f238768fd93e2a5a3085a9daccd44870766d54763ddaa87d` | 6239 | 130 |
| 0002_store.down.sql | `d5aebc5ad1d657ab66afa85413b37ab39fbab39bdcbcc51c7cfc84f4b3625498` | 156 | 3 |
| 0002_store.sql | `2994cefbdca18b46d3ce67832467650b0477e8c88ec9cb9fa603bb67a30513fa` | 2318 | 49 |
| 0003_file_object.down.sql | `92789014b13e5c62fb4a7995d6f96cdcaff9a62a47a12b252bc597c913bd483f` | 94 | 2 |
| 0003_file_object.sql | `23a787ba88f583462a000dcafffd73ba23ee346ffd2258eebecd2e9c2195d3e4` | 2224 | 46 |
| 0004_product.down.sql | `0b109ff7236116ac1c7e409293a7c05d8de15ff301402e4c2cf2013bcd176a2f` | 146 | 3 |
| 0004_product.sql | `2596fa964faf4b0fb5edcd04f336cf8ed51b5c6371d9c956343032578e4f88b9` | 3244 | 72 |
| 0005_file_scan_security.down.sql | `9263cd42a69347db774dfd248a0c759c31ac34ba317a616c425fb279a635adb9` | 2014 | 47 |
| 0005_file_scan_security.sql | `b0efde0d4096140202e0b2422e87217f592e142fec4adf91d3f358d481b74a87` | 5074 | 102 |
| 0006_orders_delivery.down.sql | `f69d6f4ffed0db7760575ce27e695c4af8db9b9e4bbb8506e997c019fb60e01b` | 712 | 20 |
| 0006_orders_delivery.sql | `365d2cd457651b010144b277386de813ffd3dc17ea54107fbb98783a7f9b8627` | 11451 | 215 |
| 0007_platform_admin.down.sql | `b429ab36f896f135c767db363fd930ec658878ca451d5ee4d9a0c1d3f0b54a8a` | 1473 | 32 |
| 0007_platform_admin.sql | `75a1453a8e9aea157db1ce5775fecd5e5f7b7a99e71a03da1bdee36e059b1cb7` | 22858 | 496 |
| 0008_platform_owner_uniqueness.down.sql | `c57fe146fd920981aa76cd8c804cdc99acde5489c49999d5a45122877e32cb35` | 258 | 9 |
| 0008_platform_owner_uniqueness.sql | `d9c9cb2e04bb38c0ad444811486764077257195dbe42929e11b5c1b60abfbd3c` | 2321 | 52 |
| 0009_platform_owner_lifecycle.down.sql | `d42225d93c939fa92b6c3530b04427f00ec664f76037f56dbde36aec37b9eb4e` | 297 | 9 |
| 0009_platform_owner_lifecycle.sql | `e2a6ef128204c5c8f56d00c06e8643d72a1ecee5a746067d8735c1e7158b4bc0` | 5628 | 134 |
| 0010_platform_owner_audit_identity.down.sql | `3e52329b74deae842161b1bd3e000266386b270ed772f0e82baa1d7e3e2a60c9` | 5156 | 111 |
| 0010_platform_owner_audit_identity.sql | `b6f19c05a0fa9ce7d2dcf0f452ba971945a8499045860fc5d971c617363a4e94` | 7386 | 164 |
| 0011_website_builder.down.sql | `25e944d7cb42fb4b40cee1f57bfee4a115789d628785c3322e8257f49c18ce3c` | 815 | 22 |
| 0011_website_builder.sql | `fd61bcbdbc18ead55020ab8b138b2903cb347d6b1e4bda97e52d012f3ce0404d` | 15890 | 333 |
| 0012_website_public_index_acl.down.sql | `a099b2d237982a388d60f1ade97c02bfea8f99274332a58873eb1a0c9f702069` | 750 | 16 |
| 0012_website_public_index_acl.sql | `4d650c99122e12cf93d68b5980f55e90bf8ded4344a3fb09f7588b9ff29e8e51` | 1765 | 36 |
| 0013_quote_access_write.patch.down.sql | `a45f498a5eecee3d628367ad6396421f094b1976550d5204a4727112484c2334` | 14635 | 293 |
| 0013_quote_access_write.patch.sql | `08f2669ee6204d9140942a4bd21c37f898fe8dd089b4ff66d4a0b95c85b8c5e4` | 26864 | 512 |
| 0013_quote_fee.down.sql | `0c8c073e11f14b363a2d94b9344bbd015ae08e31d0c75fb9d7727a7e1ef9cdb0` | 2403 | 48 |
| 0013_quote_fee.sql | `a7ef1228d135921c3e29a0c80943c4cccb227e9e21471b978cef46f87adcc0bb` | 42722 | 844 |
| 0014_cart.down.sql | `16265935cceb37adb82d094e03623a95bd8c01ba8a5ba09f5ff39b518871f6e4` | 1473 | 41 |
| 0014_cart.sql | `5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97` | 7602 | 151 |

## J. 需要创始人决策的事项

1. 是否授权在一次性隔离库中按顺序执行 0001–0013 Up，以补齐 0014 前置对象。
2. 角色映射采用哪一种：
   - 方案 R1：直接以 `gcos_app` 作为应用连接角色（本报告推荐）；
   - 方案 R2：保留 `gcos_test_app` 登录，并 `GRANT gcos_app TO gcos_test_app`。
3. 是否授权新增一个独立的 0014 修复文件/补丁，而不是覆盖冻结的 `0014_cart.sql`。
4. 是否授权修复 0004 中同类 `regclass` 守卫，或仅记录风险、不在本阶段处理。
5. T8/T9 是否授权新增 DB trigger；若否，按 19A 标为 NOT APPLICABLE，不得升级为 DB PASS。
6. 是否授权对 `gcos_app` 硬编码开发密码做隔离库启动前安全加固。
7. 是否授权在 0011 之后立即应用 0012，避免 `gcos_app` 对 `public_website_index` 的 arwd 直接写权限形成不安全中间态。
8. 是否接受“0013 patch Down → 0013 quote_fee Down → 0012 Down → 0011 Down”的强制回滚顺序，并确认不使用 0013 patch Down 后停留在弱化版 finalize。
9. 是否要求迁移执行器按版本号禁止倒序重跑，特别是阻止 0009 在 0010 之后重放导致函数遮蔽。
10. 是否授权在下一阶段清理本轮测试数据、执行 Down、或保留一次性库作为证据；若执行 Down，需明确接受 0010 使用后的不可回滚性与 0013 Down 的非幂等风险。

## K. 后续执行任务书草案（任务 26）

- 编号建议：`GCOS-MVP05-S2-POSTGRES-BASELINE-PROVISIONING-AND-0014-REMEDIATION-EXECUTION-001`
- 性质：FOUNDER-AUTHORIZED ISOLATED DATABASE BASELINE PROVISIONING
- 前置：创始人逐项批准 J 节决策；重新核对 25 号报告 SHA 与 30 个 SQL 文件 SHA。
- 授权范围：
  - 仅在 `gcos_mvp05_s2_test` 执行 0001–0013 Up；
  - 按批准方案配置 `gcos_app` / `gcos_test_app`；
  - 应用经批准的 0014 修复补丁；
  - 执行 0014 Up 与 G5 对象验收；
  - 按 19A 执行 T1–T12 与回归测试。
- 明确不授权：生产/云端数据库；修改支付/Provider/Fee/Ledger；CartModule 切换；容器/卷清理；Down；修改冻结 PRD/ADR。
- 停止条件：任一 Up 失败、SHA 不一致、无法证明隔离、RLS/角色不达标、T1–T12 任一项 BLOCKED。
- 交付：26 号执行报告、全部命令与退出码、对象清单、T1–T12 结果、回归结果、数据清理记录与 SHA 清单。

## L. 最终状态

**PASS — AUDIT AND REMEDIATION DESIGN COMPLETE**

该 PASS 只表示只读审查与修复设计完成。它不表示 PostgreSQL 运行态 PASS，不表示 Migration 0014 已成功，也不表示 T1–T12 已通过。完成后立即停止，等待创始人审查与下一阶段授权。
