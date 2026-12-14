# GCOS-MVP05-S2-POSTGRES-EXECUTION-READINESS-FINALIZATION-001 — 26-A 执行就绪复核报告

- 任务序号：26-A
- 日期：2026-11-28
- 类型：READ-ONLY EXECUTION READINESS REVIEW
- 授权性质：只读复核，不授权数据库执行
- 最终状态：**PASS — READINESS REVIEW COMPLETE / DATABASE EXECUTION STILL BLOCKED PENDING FOUNDER AUTHORIZATION**

> 本 PASS 仅表示“静态执行就绪复核完成”。它**不表示** PostgreSQL 运行态 PASS，**不表示** 0001–0013 已执行，**不表示** 0014 修复补丁已创建或执行，**不表示** T1–T12 或回归测试已运行，**不表示** CartModule 已切换。

---

## A. 本轮边界与正式依据门禁

### A.1 实际执行

- 只读复核 25 号最终报告、最新总包、`M26_MIGRATION_SHA256.csv`；
- 只读读取并比对 `0001`、`0004`、`0006`、`0007`、`0008`、`0009`、`0010`、`0010.down`、`0011`、`0012`、`0013` 相关片段、`0014` Up/Down；
- 只读重算 30 个 Migration SQL 的 SHA-256，与 `M26_MIGRATION_SHA256.csv` 逐项比对；
- 输出权限矩阵、防重放门禁、0014 独立补丁设计、R1 角色方案、密码轮换步骤、0011→0012 门禁、完整执行顺序与第26号正式任务书草案。

### A.2 明确未执行

- 未连接任何数据库；
- 未执行任何 SQL / Migration；
- 未创建、修改、删除任何 Migration、源码、冻结文件；
- 未创建 0014 修复补丁文件；
- 未执行 T1–T12 或回归测试；
- 未切换 CartModule；
- 未触碰生产、云端或真实商户数据库；
- 未清理容器、数据卷或测试数据；
- 未修改 PRD、ADR、支付治理文件。

### A.3 正式依据门禁

| 依据 | 路径 | 大小 | SHA-256 | 结果 |
|---|---|---:|---|---|
| 25 号最终报告 | `docs/recovery/post-zip-history/25_GCOS_POSTGRES_BASELINE_DEPENDENCY_AND_MIGRATION_0014_REMEDIATION_DESIGN.md` | 25,559 | `77586590ef5d8afe032f62433c311b09f8c0df4a8e15844373f7212dcc614b22` | SAME |
| 最新总包 | `GCOS_ALL_OUTPUTS_20261128.zip` | 44,665,767 | `230b8fca13b3067eb5d6c8aa82fdc2ea37b6b04eb197d33a1aaff8d7e7521b94` | SAME |
| Migration SHA 清单 | `GCOS_BACKUP_SYSTEM/M26_MIGRATION_SHA256.csv` | 3,631 | `1979941e52d6e5c0d33bf0c0254815f1b7e8c974b31c0cf4dd99cbee0778a587` | 存在 |
| 30 个 SQL 逐项复核 | `GCOS_WORKSPACE_20261127/infrastructure/db/0001*–0014*` | — | 30/30 与 CSV 一致 | PASS |

**GATE_RESULT = PASS**

---

## B. 0006 / 0007 RLS 与 SECURITY DEFINER 权限复核

### B.1 0006 `orders_delivery`

1. **租户业务表隔离成立（静态）**  
   `customer_order`、`order_item`、`delivery_entitlement` 均为 `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY`，策略使用 `tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::character(26)`。语义与 `gcos_tenant_id()` 等价，但存在两套写法并存的维护漂移风险。

2. **非 RLS 公共索引表是有意设计，但必须承认直接授权面**  
   `public_store_index` 与 `order_access` 不带 `tenant_id` RLS，分别按公开 slug / 高熵 token 查询解析租户；仅保存白名单公共字段或凭证哈希。但 0006 明确授予 `gcos_app` 对这两张表的 `SELECT, INSERT, UPDATE, DELETE`。因此 DB 层并不能阻止应用层误写公共索引；安全边界依赖服务端代码只经受控路径写入。该风险为**既有设计风险（P2）**，不属于本轮引入，也不得在 26-A 中静默扩大。

3. **SECURITY DEFINER 触发器**  
   `gcos_sync_public_store_index()` 声明为 `SECURITY DEFINER SET search_path = public`，由 `store` 上的 AFTER INSERT/UPDATE 触发器调用，只写非 RLS 的 `public_store_index`。冻结 SQL 未显式 `ALTER FUNCTION ... OWNER`，所以 owner 由执行迁移的连接角色决定。若按 26 号草案用 `gcos_test_admin` 执行，则 owner 为 superuser；固定 `search_path` 降低注入面，但这是高权限 definer 面，仅限一次性隔离库。

4. **backfill 权限前提**  
   0006 第 74–80 行从已 `FORCE RLS` 的 `store` 表回填 `public_store_index`。非 BYPASSRLS 角色只能看到当前 `app.tenant_id` 对应行或空集；迁移执行角色必须具备绕过 RLS 的能力，或显式逐租户设置 GUC。26 号目标必须是**全新隔离库**，干净库无数据，风险不成立；复用库则 BLOCKED。

**结论**：0006 可在“全新隔离库 + 迁移管理员具备 BYPASSRLS/superuser + 应用连接使用 `gcos_app`”前提下执行；公共索引直写权限作为 P2 残余风险保留并写入第26号任务书观察项。

### B.2 0007 `platform_admin`

1. **平台基础表不直接授予 `gcos_app`**  
   `platform_role`、`platform_session`、`platform_audit_log` 均无直接 DML GRANT 给 `gcos_app`。跨租户读取与唯一平台写入均通过 `gcos_platform_*` SECURITY DEFINER 函数完成。

2. **definer owner 必须具备跨租户能力**  
   `gcos_platform_dashboard/merchants/merchant_detail/stores/products/orders/set_tenant_status/audit_list`、`gcos_tenant_is_active` 等函数读取或更新带 `FORCE RLS` 的业务表。若函数 owner 为普通 `NOSUPERUSER NOBYPASSRLS` 角色，运行期会得到空集或更新失败。冻结 SQL 未显式设置 owner，因此 26 号必须在执行后通过 `pg_proc.proowner` 验证 owner 是迁移管理员（隔离库为 `gcos_test_admin`），且该 owner 具备 `rolbypassrls=TRUE` 或 superuser。

3. **权限收口成立（静态）**  
   0007 第 465–494 行先 `REVOKE ALL ... FROM PUBLIC`，再对 `gcos_app` 仅授予安全函数面的 EXECUTE 与必要的 TYPE USAGE；没有给平台基础表授权。这符合最小权限原则。

4. **审计追加边界**  
   `platform_audit_log` 对 `gcos_app` 无 UPDATE/DELETE/INSERT 直接授权，写入只发生在 `gcos_platform_set_tenant_status()` 内。应用侧只能调用受权限检查保护的函数。

**结论**：0007 的安全边界依赖“definer owner 为具备 RLS 绕过能力的迁移角色 + 固定 search_path + 仅 EXECUTE 授权”。隔离库可用，但不得把 `gcos_app` 或 `gcos_test_app` 设为这些函数的 owner，也不得给应用账户授予平台基础表直接权限。

---

## C. 角色 / 权限矩阵（R1 最终方案）

| 角色 | 来源 | 属性 | DDL/Migration | 业务表 DML | 平台基础表 | DEFINER 函数 owner | RLS 绕过 | 26 号用途 |
|---|---|---|---|---|---|---|---|---|
| `gcos_test_admin` | 23 号一次性环境 | LOGIN / SUPERUSER（隔离库） | 允许，且应仅用于 0001–0014 与目录验证 | 不用于应用路径 | 管理级可见，但不作为应用连接 | 0006/0007 等未显式改 owner 的函数将由它拥有 | 是 | 迁移执行与运行态验证 |
| `gcos_app` | 0001 | LOGIN / NOSUPERUSER / NOBYPASSRLS / NOCREATEDB / NOCREATEROLE | 禁止 | 允许，0001–0014 GRANT 目标 | 无直接 GRANT | 不得作为 owner | 否 | **正式运行时应用账户与集成测试连接账户** |
| `gcos_s1_owner` | 0013 | NOLOGIN / NOSUPERUSER / NOBYPASSRLS | 禁止 | 仅限 0013 明确 GRANT | 0013 明确 GRANT SELECT 有限对象 | Quote/Fee/Finalize 等函数 owner | 否 | 冻结的 SECURITY DEFINER 门面 owner |
| `gcos_test_app` | 23 号一次性环境 | LOGIN / NOSUPERUSER / NOBYPASSRLS | 禁止 | 无冻结 GRANT 目标 | 无 | 否 | 否 | 仅保留为建库/冒烟账户；R1 下**不再作为应用连接账户** |

**R1 决策**：直接使用 `gcos_app`。不执行 `GRANT gcos_app TO gcos_test_app`。  
理由：冻结 Migration 的 GRANT 目标全部是 `gcos_app`；`database.module.ts` 默认运行时角色也是 `gcos_app`；继承方案 R2 会引入额外权限传递链，且需要创始人单独批准。

---

## D. `gcos_app` 密码隔离轮换步骤

0001 第 13–15 行在角色不存在时创建：

```sql
CREATE ROLE gcos_app LOGIN PASSWORD 'gcos_app_dev_only'
  NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
```

该 DO guard 只在首次创建时设置开发密码；若角色已存在不会轮换。因此第26号必须把轮换列为显式步骤：

1. 从 `C:/Users/Administrator/.gcos_pg16_env/db.env` 读取 `APP_PASSWORD`，**不得**写入命令行、日志、报告、ZIP 或总包。
2. 由 `gcos_test_admin` 以 `psql -v ON_ERROR_STOP=1 -v app_password="$APP_PASSWORD"` 执行：

   ```sql
   ALTER ROLE gcos_app WITH PASSWORD :'app_password';
   ```

3. 立即验证角色属性：

   ```sql
   SELECT rolname, rolcanlogin, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole
     FROM pg_roles WHERE rolname = 'gcos_app';
   ```

   期望：`rolcanlogin=true`，其余四项均为 `false`。

4. 集成测试连接串使用 `gcos_app` + 新密码；`gcos_test_app` 不参与应用鉴权。
5. 若无法在不泄露密码的前提下完成轮换，BLOCKED，不得改用硬编码开发密码继续测试。

---

## E. 0009 / 0010 顺序与防重放门禁

### E.1 风险确认

- 0009 定义旧签名：
  - `gcos_platform_owner_bootstrap(CHAR(26), TEXT, TEXT, TEXT)`（4 参）
  - `gcos_platform_owner_revoke(CHAR(26), TEXT)`（2 参）
- 0010 先 DROP 旧签名，再创建：
  - `gcos_platform_owner_bootstrap(CHAR(26), TEXT, TEXT, TEXT, TEXT)`（5 参）
  - `gcos_platform_owner_revoke(CHAR(26), TEXT, TEXT)`（3 参）
- 若在 0010 之后重放 0009，`CREATE OR REPLACE` 会重新建立 4 参/2 参旧签名，形成重载与旧式 actor 审计行为，等价于安全回退。
- 0010 Up 本身不完全幂等：重跑会在 DROP 5 参后重建；但若已有 5 参且 ledger 标记为已应用，不应重跑。
- 0010 Down 一旦出现 `actor_source='OPS_CONTROLLED'` 且 actor 为 NULL 的审计行，就会拒绝回滚；这是有意的 fail-closed，不得绕过。

### E.2 强制门禁（第26号执行器必须实现）

1. **版本账本门禁**：维护外部迁移账本（文件 + SHA + 顺序），只允许严格递增应用。若待执行版本 ≤ 已应用最大版本，立即 BLOCKED。例外仅限创始人明确授权的 Down 序列。
2. **0009 前置**：仅当账本 max < 9 且 `pg_proc` 中不存在 4 参/2 参旧签名时允许执行 0009。
3. **0010 前置**：仅当账本 max = 9 且 4 参/2 参旧签名存在、5 参/3 参新签名不存在时允许执行 0010。
4. **0010 后置断言**：
   - 5 参 bootstrap 与 3 参 revoke 各存在且仅一个；
   - 4 参 bootstrap 与 2 参 revoke **必须不存在**；
   - `platform_audit_log.actor_source` 列及 `platform_audit_actor_source_chk` 约束存在；
   - `actor_user_id` / `actor_role` 可空；
   - 两个新函数的 PUBLIC 与 `gcos_app` EXECUTE 均已 REVOKE。
5. **失败重试**：0010 有 `BEGIN/COMMIT`，非零退出应整体回滚，账本不推进；可在诊断后在 max=9 状态重试一次。不得在账本 max=10 时重跑。
6. **禁止静默修复**：不得通过删除旧审计行、手工 DROP 新函数或修改冻结 SQL 来让门禁通过。

**结论**：防重放门禁为第26号的 P0 执行前置条件；未实现则不得执行 0009/0010。

---

## F. 0014 独立修复补丁设计（仅设计，本轮不创建）

### F.1 缺陷回顾

冻结文件中存在同类解析期缺陷：

```sql
IF to_regclass('public.product') IS NOT NULL
   AND NOT EXISTS (
     SELECT 1 FROM pg_constraint
     WHERE conname = 'product_id_store_tenant_uq'
       AND conrelid = 'public.product'::regclass
   ) THEN
```

`'public.product'::regclass` 在 PL/pgSQL 计划阶段要求对象存在，`to_regclass(...) IS NOT NULL` 不能阻止解析错误。24 号真实执行得到 `ERROR: relation "public.product" does not exist`。Down 文件第 27–39 行有同样写法；0004 第 18–26 行也存在同类模式。

### F.2 不覆盖冻结原件的补丁方案

新增独立文件，建议命名：

- `infrastructure/db/0014a_cart_guard_fix.sql`
- `infrastructure/db/0014a_cart_guard_fix.down.sql`

**Up 职责（在冻结 `0014_cart.sql` 之前执行）**：

1. 显式前置校验：`public.tenant`、`public.store`、`public.product`、`public.quote`、`public.gcos_tenant_id()`、角色 `gcos_app` 必须存在；缺失时 `RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: ...' USING ERRCODE='55000'`。
2. 使用 `oid` 变量规避解析期错误：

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
   END $$;
   ```

3. 补丁成功后，冻结 `0014_cart.sql` 的 DO guard 因约束已存在而跳过 ALTER；此时 `public.product` 已存在，原 regclass cast 不再触发解析错误。

**Down 职责（在冻结 `0014_cart.down.sql` 之后执行）**：

- 同样使用 `v_product_oid`，仅在约束存在时 `DROP CONSTRAINT product_id_store_tenant_uq`；
- 不触碰 `0004` 的 `store_id_tenant_uq`，不触碰 `gcos_app` / `gcos_s1_owner`。

### F.3 残余风险（必须写入第26号）

- 该补丁**不修改**冻结 0014 的文本，因此没有消除原文件在完全空库上的解析脆弱性；它通过在进入 0014 前建立不可绕过的依赖断言来防止再次走到该错误路径。
- 若创始人要求“彻底消除解析期缺陷”，需要另行授权一个替代性 0014 文件；本轮不得擅自覆盖冻结原件。
- 0004 同类 `regclass` 风险本次仅记录，不在未授权情况下改动。

---

## G. 0011 → 0012 门禁

0011 创建 `public_website_index` 并授予 `gcos_app` `SELECT, INSERT, UPDATE, DELETE`；0012 撤销直接写权限，仅保留 SELECT。0013 显式依赖 0011 的 `gcos_website_immutable_guard()`，因此必须：

1. 执行 0011 Up，退出码 0；
2. **立即**执行 0012 Up，不允许在 0011 与 0012 之间执行 0013 或任何业务写入；
3. 0012 后断言：

   ```sql
   SELECT has_table_privilege('gcos_app','public.website_index','SELECT');
   SELECT has_table_privilege('gcos_app','public_website_index','INSERT');
   ```

   期望：`SELECT=true`、`INSERT=false`、`UPDATE=false`、`DELETE=false`。
4. 0012 失败则 BLOCKED，不得继续 0013/0014；不得通过手工 GRANT 掩盖失败。
5. 回滚顺序必须保持：`0013 patch.down → 0013 quote_fee.down → 0012.down → 0011.down`。0012.down 会恢复 arwd，因此不得单独回滚。

---

## H. 完整数据库初始化执行顺序（草案，待第26号授权）

```text
G0  环境门禁
    - 容器 gcos-mvp05-s2-pg16-test healthy
    - 127.0.0.1:55432 -> 5432，非公网
    - PostgreSQL 16.6，目标库 gcos_mvp05_s2_test
    - 迁移账户 gcos_test_admin，应用账户将使用 gcos_app
    - 30 个 SQL SHA = M26_MIGRATION_SHA256.csv
    - 外部迁移账本存在且起始版本为 0

G1  0001 auth_tenant Up
G2  gcos_app 密码轮换 + 角色属性断言（R1）
G3  0002 → 0003 → 0004 → 0005 → 0006 → 0007 Up
G4  0008 Up
G5  0009 Up（版本门禁）
G6  0010 Up（函数签名与 actor_source 后置断言）
G7  0011 → 0012 Up（立即门禁 + ACL 断言）
G8  0013_quote_fee → 0013_quote_access_write.patch Up
G9  0014a_cart_guard_fix Up（新建补丁，需授权）
G10 冻结 0014_cart Up
G11 G5 运行态对象验收：表/索引/约束/RLS/策略/GRANT/函数 owner/proconfig
G12 Fixture：两个租户、两个 store、product/quote 快照、buyer
G13 T1–T12（按 19A；T8/T9 trigger 决策未授权则标 NOT APPLICABLE）
G14 回归测试、必要清理、26 号报告、总包重建、永久备份
```

**Down 逆序**：
`0014.down → 0014a fix.down → 0013 patch.down → 0013 quote_fee.down → 0012.down → 0011.down → 0010.down → 0009.down → 0008.down → 0007.down → 0006.down → 0005.down → 0004.down → 0003.down → 0002.down → 0001.down`

说明：0010 一旦写入 `OPS_CONTROLLED` 审计行，Down 将按设计 BLOCKED；不得绕过。

---

## I. 第26号正式数据库执行任务书草案

- **建议编号**：`GCOS-MVP05-S2-POSTGRES-BASELINE-PROVISIONING-AND-0014-REMEDIATION-EXECUTION-001`
- **性质**：FOUNDER-AUTHORIZED ISOLATED DATABASE BASELINE PROVISIONING
- **前置条件**：
  1. 创始人逐项批准 25 号 J 节与本报告 L 节决策；
  2. 正式依据 SHA 全部复核通过；
  3. 24/25/26-A 成果已进入受管备份，或创始人明确接受暂不备份继续执行的风险；
  4. 0014 独立补丁文件获得明确授权后创建；
  5. T8/T9 是否新增 DB trigger 获得明确决定。

- **授权范围（拟）**：
  - 仅在既有 `gcos_mvp05_s2_test` 一次性隔离库执行；
  - 按 H 节顺序执行 0001–0013 Up；
  - 执行 `gcos_app` 密码隔离轮换（不泄露明文）；
  - 创建并执行 0014a 独立修复补丁；
  - 执行冻结 `0014_cart.sql` Up；
  - 执行 G11 运行态验收；
  - 创建一次性测试数据；
  - 按 19A 执行 T1–T12 与回归测试；
  - 生成 26 号执行报告与完整证据。

- **明确不授权（拟）**：
  - 生产、云端、共享或真实商户数据库；
  - 修改 PRD、ADR、支付治理文件；
  - 支付、Provider、Fee、Ledger 业务操作；
  - CartModule 切换到 PostgreSQL Repository；
  - 容器、数据卷或数据库清理；
  - 修改任何冻结 Migration、冻结源码；
  - 绕过安全策略、权限策略、RLS 或审计门禁；
  - 在任何报告/ZIP 中写入数据库密码明文。

- **强制停止条件**：
  - 任一文件 SHA 不一致；
  - 任一 Migration 退出码非 0（0014 在 24 号已有先例：失败即停止）；
  - 无法证明数据库隔离身份；
  - 版本账本或 0009/0010 防重放门禁失败；
  - `gcos_app` 具备 SUPERUSER / BYPASSRLS / CREATEROLE / CREATEDB；
  - 0011→0012 ACL 断言失败；
  - 0014 RLS/GRANT/约束验收失败；
  - T1–T12 任一项 BLOCKED；
  - 需要删除旧受管备份但未获授权。

- **交付物（拟）**：
  - 26 号正式执行报告；
  - 全量命令、退出码、stdout/stderr；
  - 迁移账本与 SHA 清单；
  - 运行态对象清单与权限矩阵验证结果；
  - T1–T12 逐项结果；
  - 回归测试结果；
  - 数据清理记录（如获授权）；
  - 重建后的总包与永久备份证据。

---

## J. 引用文件 SHA-256

### J.1 正式依据与关键报告

| 文件 | 大小 | SHA-256 |
|---|---:|---|
| `GCOS_ALL_OUTPUTS_20261128.zip` | 44,665,767 | `230b8fca13b3067eb5d6c8aa82fdc2ea37b6b04eb197d33a1aaff8d7e7521b94` |
| `docs/recovery/post-zip-history/25_GCOS_POSTGRES_BASELINE_DEPENDENCY_AND_MIGRATION_0014_REMEDIATION_DESIGN.md` | 25,559 | `77586590ef5d8afe032f62433c311b09f8c0df4a8e15844373f7212dcc614b22` |
| `docs/recovery/post-zip-history/24_GCOS_MVP05_S2_CART_POSTGRES_MIGRATION_0014_AND_INTEGRATION_VERIFICATION_REPORT.md` | 13,407 | `ccb452457fd9d576ad673c94ec7511b86dbe9e043d2171be2a97bf57040546cd` |
| `docs/recovery/post-zip-history/23_GCOS_POSTGRES_16_6_ISOLATED_TEST_ENVIRONMENT_PROVISIONING_REPORT.md` | 15,113 | `fa65ca77ba4206e9587024a3b2e1076f6e22e9d2969f90e2876f896960da2c2a` |
| `GCOS_BACKUP_SYSTEM/M26_MIGRATION_SHA256.csv` | 3,631 | `1979941e52d6e5c0d33bf0c0254815f1b7e8c974b31c0cf4dd99cbee0778a587` |
| `GCOS_BACKUP_SYSTEM/M26_READONLY_AUDIT_LOG.md` | 2,683 | `44ed639f4bd93ffe62c98616160e2ddfff86de7fa1244a47c9fdba45da0e6aee` |
| `GCOS_BACKUP_SYSTEM/M25_PREFLIGHT.json` | 2,901 | `89ac40fcdd7a7eda11fcd932430605403c1f5ed9c51500e85809c5984cc03727` |
| `GCOS_BACKUP_SYSTEM/M25_MIGRATION_UP.log` | 849 | `d90f22e3b761e58fe72b124a1f0218f84e9b79b8c598a29ca1f680181a7175e0` |

### J.2 本轮重点复核的冻结 SQL

| 文件 | SHA-256 |
|---|---|
| `infrastructure/db/0001_auth_tenant.sql` | `fd4dbfb266618d08f238768fd93e2a5a3085a9daccd44870766d54763ddaa87d` |
| `infrastructure/db/0004_product.sql` | `2596fa964faf4b0fb5edcd04f336cf8ed51b5c6371d9c956343032578e4f88b9` |
| `infrastructure/db/0006_orders_delivery.sql` | `365d2cd457651b010144b277386de813ffd3dc17ea54107fbb98783a7f9b8627` |
| `infrastructure/db/0007_platform_admin.sql` | `75a1453a8e9aea157db1ce5775fecd5e5f7b7a99e71a03da1bdee36e059b1cb7` |
| `infrastructure/db/0008_platform_owner_uniqueness.sql` | `d9c9cb2e04bb38c0ad444811486764077257195dbe42929e11b5c1b60abfbd3c` |
| `infrastructure/db/0009_platform_owner_lifecycle.sql` | `e2a6ef128204c5c8f56d00c06e8643d72a1ecee5a746067d8735c1e7158b4bc0` |
| `infrastructure/db/0010_platform_owner_audit_identity.sql` | `b6f19c05a0fa9ce7d2dcf0f452ba971945a8499045860fc5d971c617363a4e94` |
| `infrastructure/db/0010_platform_owner_audit_identity.down.sql` | `3e52329b74deae842161b1bd3e000266386b270ed772f0e82baa1d7e3e2a60c9` |
| `infrastructure/db/0011_website_builder.sql` | `fd61bcbdbc18ead55020ab8b138b2903cb347d6b1e4bda97e52d012f3ce0404d` |
| `infrastructure/db/0012_website_public_index_acl.sql` | `4d650c99122e12cf93d68b5980f55e90bf8ded4344a3fb09f7588b9ff29e8e51` |
| `infrastructure/db/0013_quote_fee.sql` | `a7ef1228d135921c3e29a0c80943c4cccb227e9e21471b978cef46f87adcc0bb` |
| `infrastructure/db/0013_quote_access_write.patch.sql` | `08f2669ee6204d9140942a4bd21c37f898fe8dd089b4ff66d4a0b95c85b8c5e4` |
| `infrastructure/db/0014_cart.sql` | `5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97` |
| `infrastructure/db/0014_cart.down.sql` | `16265935cceb37adb82d094e03623a95bd8c01ba8a5ba09f5ff39b518871f6e4` |

全部 30 个 Up/Down SQL 文件的机器可读 SHA-256、大小与行数见 `GCOS_BACKUP_SYSTEM/M26_MIGRATION_SHA256.csv`；本轮已 30/30 重算一致。

---

## K. 未解决问题与阻断等级

| 等级 | 问题 | 阻断内容 | 当前状态 |
|---|---|---|---|
| P0 | 创始人尚未授权第26号数据库执行 | 0001–0013 Up、0014 修复、0014 Up、T1–T12、回归测试 | BLOCKED |
| P0 | 0014 独立补丁尚未授权创建 | 无法执行 F 节修复方案 | BLOCKED |
| P0 | `gcos_app` 密码轮换尚未执行 | 不得使用硬编码开发密码继续应用连接测试 | BLOCKED |
| P0 | 版本账本 / 0009–0010 防重放门禁尚未实现 | 不得执行 0009/0010 | BLOCKED |
| P1 | 24/25/26-A 成果尚未确认进入受管备份 | 第26号执行前备份前置未满足 | BLOCKED / 待授权 |
| P1 | T8/T9 DB trigger 授权未决 | T8/T9 不得升级为 DB PASS | 待决策 |
| P1 | 0004 同类 regclass 风险仅记录 | 未来复用库或倒序重放仍可能解析失败 | 接受风险或另行授权 |
| P1 | 0007 definer owner 为高权限迁移账户 | 仅限一次性隔离库；生产需专用非登录迁移 owner | 隔离库条件接受 |
| P2 | 0006 公共索引表对 `gcos_app` 有直接 DML 授权 | 应用层必须约束写入路径 | 既有风险，观察 |
| P2 | CartModule 仍绑定 InMemory | 不得声称 PostgreSQL 持久化已上线 | 未授权切换 |
| P2 | 最新总包尚未包含 26-A 报告 | 报告生成后需按制度重建总包与备份 | 待执行 |

---

## L. 需要创始人逐项决策

1. 是否批准第26号任务书并授权在既有隔离库执行 0001–0013 Up？
2. 是否确认 R1：直接用 `gcos_app`，不执行 `GRANT gcos_app TO gcos_test_app`？
3. 是否授权创建独立 `0014a_cart_guard_fix.sql` / `.down.sql`，且不覆盖冻结 0014？
4. 是否授权执行 `gcos_app` 密码轮换，凭证仅从 `.gcos_pg16_env/db.env` 读取？
5. 是否要求实现版本账本和 0009/0010 防重放门禁后才允许执行？
6. 是否授权在 0011 之后立即执行 0012，并接受 0012 Down 的逆序约束？
7. T8/T9 是否授权新增 DB trigger；若否，接受 NOT APPLICABLE？
8. 是否授权备份系统删除最旧受管备份以纳入 24/25/26-A 成果；或明确接受暂不备份继续执行？
9. 是否接受 0004 同类 regclass 风险本阶段仅记录、不修改？
10. 是否确认第26号不执行 Down、不清理容器/卷、不切换 CartModule、不触碰生产与支付域？

---

## M. 最终状态

**PASS — READINESS REVIEW COMPLETE**

含义严格限定为：

- 正式依据 SHA 门禁通过；
- 30 个 Migration 文件 SHA 与清单一致；
- 0006/0007 权限前提、0009/0010 防重放、0014 独立补丁、R1 角色、密码轮换、0011→0012 门禁均已完成只读复核并形成可执行设计；
- 第26号正式任务书草案已输出。

不代表任何数据库执行已经发生。未获得创始人逐项授权前，数据库侧继续保持 **BLOCKED**。
