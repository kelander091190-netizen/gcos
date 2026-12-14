# GCOS 26H — 0015 安全补丁独立只读复核报告

- 文件：`26H_0015_INDEPENDENT_READONLY_AUDIT_REPORT.md`
- 任务：`GCOS-MVP05-S2-POSTGRES-0015-INDEPENDENT-READONLY-AUDIT-002` / 26H
- 审计对象：26G 修复后的 `0015` Up/Down、`postgres_security_acceptance.sql`（G12）、`postgres_migration_ledger_control.sql`、26E 最终矩阵及勘误、26F/26G 历史报告、迁移基线
- 类型：INDEPENDENT READ-ONLY CROSS AUDIT / FILE CREATION ONLY
- 最终判定：**PASS — INDEPENDENT STATIC AUDIT PASSED / FILE-LEVEL READY FOR STAGED-EXECUTION REVIEW**

> 本判定只表示：被审计文件在静态、只读、逐文件复核层面达到进入 PostgreSQL 分阶段执行审查的文件级要求。它不表示数据库执行授权，不表示 SQL/Migration/G12/T1–T12 已执行，不表示运行态 PostgreSQL PASS，也不表示 CartModule 已切换。

---

## 1. 审计目标与授权边界

### 1.1 审计目标

独立判断 26G 修复后的以下对象是否达到进入 PostgreSQL 分阶段执行审查的文件级要求：

1. `0015_security_definer_owner_hardening.sql`（Up）；
2. `0015_security_definer_owner_hardening.down.sql`（Down）；
3. `postgres_security_acceptance.sql`（G12）；
4. `postgres_migration_ledger_control.sql`（Migration 账本）；
5. `26E_27_DEFINER_FINAL_MATRIX_001.md`；
6. `26E_REPORT_CORRECTION_001.md`；
7. 26F 独立审计报告、26G 修复报告及 26G SHA 清单；
8. `M26_MIGRATION_SHA256.csv` 冻结迁移基线与 `0014a_cart_guard_fix.sql`。

### 1.2 本轮允许事项

- 只读读取真实工作区文件；
- 独立计算 SHA-256、文件大小、行数；
- 独立重建 27 函数、21/6 ACL、五个 Owner、列权限/RLS、34 条账本注册；
- 新增本报告与 `GCOS_BACKUP_SYSTEM/26H_AUDIT_SHA256.csv`。

### 1.3 本轮禁止事项与实际遵守情况

| 禁止事项 | 实际状态 |
|---|---|
| 连接 PostgreSQL 或任何数据库 | 未执行 |
| 执行 SQL、Migration、G12、T1–T12、Cart/Quote 回归 | 未执行 |
| 修改被审计源文件 | 未执行 |
| 切换 CartModule 到 PostgreSQL Repository | 未执行 |
| 修改冻结文件、密码、运行环境、备份策略 | 未执行 |
| 伪造数据库、测试、Git 或聊天结果 | 未执行 |

本轮只新增两份 26H 审计交付文件；未对任何被审计文件做写入、重命名或覆盖。

---

## 2. 独立审计方法与证据口径

本轮不把 26G 报告的结论当作证明。审计结论来自以下独立证据：

1. 直接读取当前磁盘上的真实 SQL、Markdown、CSV 文件；
2. 重新计算文件 SHA-256、大小和行数；
3. 从 `0015` Up、G12、五个 Owner 角色定义与 27 函数 `ALTER FUNCTION` 语句独立重建目标矩阵；
4. 从 Migration 账本 `VALUES` 注册区逐行重建 34 条记录，并逐条读取实际迁移文件重算 SHA；
5. 从 0001–0015 迁移源码与 G12 静态断言交叉核对 RLS、列级 SELECT、索引表权限和嵌套 EXECUTE；
6. 对 26G SHA 清单 17 行逐行重算 SHA/SIZE；
7. 对脚本启发式输出与实际 SQL 语义不一致处进行人工逐行复核，不把脚本误判写成文件缺陷。

证据等级：

- **E1 直接证据**：当前真实文件、SQL 文本、CSV 内容、SHA 重算结果；
- **E2 历史证据**：26E/26F/26G 报告、26E 勘误、26G SHA 清单；
- **E3 推导证据**：由 E1 静态解析得到的矩阵、集合、计数、连续性检查；
- **未验证**：任何需要 PostgreSQL 运行态才能证明的 ACL 生效、RLS 生效、触发器行为、迁移执行结果。

---

## 3. 审计对象 SHA-256、大小与行数

以下为本轮独立重算结果。

| 文件 | 角色 | 大小(bytes) | 行数 | SHA-256 |
|---|---|---:|---:|---|
| `GCOS_WORKSPACE_20261127/infrastructure/db/0015_security_definer_owner_hardening.sql` | 审计主对象 | 39,780 | 687 | `9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7` |
| `GCOS_WORKSPACE_20261127/infrastructure/db/0015_security_definer_owner_hardening.down.sql` | 审计主对象 | 972 | 27 | `0f6f07ac9bb429491ce9814ea3ccb5eed23434358c10b54789cba9da18920699` |
| `GCOS_WORKSPACE_20261127/infrastructure/db/postgres_security_acceptance.sql` | G12 审计主对象 | 27,357 | 555 | `335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f` |
| `GCOS_WORKSPACE_20261127/infrastructure/db/postgres_migration_ledger_control.sql` | 账本审计主对象 | 26,706 | 585 | `1e9f4409a743c5f77eb888338056f6e39c69d96c086cb8904d66bc32958aff2d` |
| `GCOS_WORKSPACE_20261127/infrastructure/db/0014a_cart_guard_fix.sql` | 依赖补丁 | 7,457 | 213 | `d53008555c4407aace9dc221ed6486bee95be19ee32877aad3d4004b75d8d4a9` |
| `GCOS_WORKSPACE_20261127/docs/recovery/post-zip-history/26E_27_DEFINER_FINAL_MATRIX_001.md` | 最终矩阵 | 10,255 | 190 | `1cce012d8260453803744ce4bddc12af1e1d1138fbc0af05940045951513464b` |
| `GCOS_WORKSPACE_20261127/docs/recovery/post-zip-history/26E_REPORT_CORRECTION_001.md` | 勘误 | 2,887 | 73 | `a12ff7a2ec2b700aedc3e4c4f8a7bff983a6069bb0d3787cd24b9fd859d706e5` |
| `GCOS_WORKSPACE_20261127/docs/recovery/post-zip-history/26E_SECURITY_PATCH_FINALIZATION_REPORT.md` | 原始 26E 报告 | 9,784 | 243 | `ba481d24a69e877452dc96ef683fa8839e760497e0fa3e8ff83fc5fe8ce30139` |
| `GCOS_WORKSPACE_20261127/docs/recovery/post-zip-history/26F_0015_INDEPENDENT_READONLY_AUDIT_REPORT.md` | 26F 审计报告 | 21,909 | 312 | `0fdc0838782f1507996ef25a6141f1cf7908634c9f312d75471477783de30e49` |
| `GCOS_WORKSPACE_20261127/docs/recovery/post-zip-history/26G_SECURITY_REMEDIATION_REPORT.md` | 26G 修复报告 | 38,202 | 549 | `b8ed304db281a2ccbf5197be4f8a6ce3d4cf9adb95513ded8808f4697f93ae30` |
| `GCOS_BACKUP_SYSTEM/26E_SECURITY_PATCH_SHA256.csv` | 26E 清单 | 1,266 | 7 | `742a81ebc22cc6485450543866d58eeca57bcd6e32220be99fd8f1129a2792e0` |
| `GCOS_BACKUP_SYSTEM/26F_AUDIT_SHA256.csv` | 26F 清单 | 5,107 | 26 | `24f65af9cc63e4f725a8a51800a52a53a869cbab7ac4a911d31ecaa90b07d6ab` |
| `GCOS_BACKUP_SYSTEM/26G_SECURITY_REMEDIATION_SHA256.csv` | 26G 清单 | 4,613 | 18 | `004750bcfd2d185f540d071981f9fc6c514609810ff72b865097f09bfd9b90db` |
| `GCOS_BACKUP_SYSTEM/M26_MIGRATION_SHA256.csv` | 冻结迁移基线 | 3,631 | 31 | `1979941e52d6e5c0d33bf0c0254815f1b7e8c974b31c0cf4dd99cbee0778a587` |

核对结果：

- 上述当前 SHA 与 26G SHA 清单中记录的目标 SHA 一致；
- `26G_SECURITY_REMEDIATION_SHA256.csv` 共 17 条可校验记录，逐条重算 SHA 与 SIZE 全部 `OK`；
- 26G CSV 中自引用行按既有规则故意留空 SHA/SIZE，未计为异常；
- `M26_MIGRATION_SHA256.csv` 仍为冻结迁移基线，0001–0014 Up/Down 30/30 保持 SAME。

---

## 4. P0 ACL 断言方向独立复核

### 4.1 26F 原始问题

26F 指出：26E 时点的 `0015` Up 与 G12 把 `app_exec=true` 放入失败谓词，与 21 个已批准的 `gcos_app EXECUTE` 授权冲突，属于 P0 语义缺陷。

### 4.2 26G 修复后的真实文件检查

本轮直接检索当前文件，结论如下：

| 检查项 | 0015 Up | G12 | 结论 |
|---|---|---|---|
| 错误谓词 `public_exec OR app_exec OR test_exec` 是否仍存在 | 否 | 否 | 已清除 |
| 修复谓词 `public_exec OR test_exec` 是否存在 | 是 | 是 | 与批准矩阵一致 |
| `app_exec` 是否只作为诊断值 | 是 | 是 | 不再作为失败条件 |
| `COALESCE(p.proacl, acldefault('f'::"char", p.proowner))` | 存在 | 存在 | 正确处理 `proacl IS NULL` 默认 EXECUTE 语义 |
| `aclexplode(...)` 展开 ACL | 存在 | 存在 | 正确枚举 grantee/privilege |
| `grantee=0` 判定 PUBLIC | 存在 | 存在 | 避免把 PUBLIC 当真实角色查询 |
| 显式 `GRANT EXECUTE ... TO PUBLIC` | 0 条 | 不适用 | 未发现 |
| 显式 `GRANT EXECUTE ... TO gcos_test_app` | 0 条 | 不适用 | 未发现 |

关键语义：

- 失败条件为：`public_exec OR test_exec`；
- `gcos_app` 的 21 个有效 EXECUTE 由逐函数允许断言单独证明；
- `gcos_app` 的 6 个禁止函数由逐函数否定断言单独证明；
- 这消除了“总数为 21 但具体函数错位”的漏检风险。

结论：**26F-P0 已在当前文件中修复，未发现残留 P0 ACL 断言方向缺陷。**

---

## 5. 27 个 SECURITY DEFINER 函数独立矩阵

### 5.1 重建口径

本轮从以下真实来源独立重建，不直接采用 26G 报告表格：

- `0015_security_definer_owner_hardening.sql` 的 27 个 `to_regprocedure` 签名清单；
- 同文件 27 条 `ALTER FUNCTION ... OWNER TO ...`；
- 同文件 27 条 `ALTER FUNCTION ... SET search_path = ...`；
- `postgres_security_acceptance.sql` 的 SECURITY DEFINER 数量、Owner、search_path、ACL 断言；
- 26E 最终矩阵作为交叉对照，不作为唯一依据。

### 5.2 独立矩阵

| # | 函数 | Owner | PUBLIC EXECUTE | gcos_app EXECUTE | gcos_test_app EXECUTE | search_path |
|---:|---|---|---|---|---|---|
| 1 | `gcos_sync_public_store_index()` | `gcos_public_index_definer` | false | false | false | `public` |
| 2 | `gcos_sync_public_website_index()` | `gcos_public_index_definer` | false | false | false | `public` |
| 3 | `gcos_platform_resolve_session(TEXT)` | `gcos_platform_definer` | false | true | false | `public` |
| 4 | `gcos_platform_require(TEXT,TEXT)` | `gcos_platform_definer` | false | true | false | `public` |
| 5 | `gcos_platform_dashboard(TEXT)` | `gcos_platform_definer_rls` | false | true | false | `public` |
| 6 | `gcos_platform_merchants(TEXT,TEXT)` | `gcos_platform_definer_rls` | false | true | false | `public` |
| 7 | `gcos_platform_merchant_detail(TEXT,CHAR(26))` | `gcos_platform_definer_rls` | false | true | false | `public` |
| 8 | `gcos_platform_stores(TEXT)` | `gcos_platform_definer_rls` | false | true | false | `public` |
| 9 | `gcos_platform_products(TEXT)` | `gcos_platform_definer_rls` | false | true | false | `public` |
| 10 | `gcos_platform_orders(TEXT,TEXT)` | `gcos_platform_definer_rls` | false | true | false | `public` |
| 11 | `gcos_platform_set_tenant_status(TEXT,CHAR(26),TEXT,TEXT)` | `gcos_platform_definer_rls` | false | true | false | `public` |
| 12 | `gcos_platform_audit_list(TEXT,INT)` | `gcos_platform_definer` | false | true | false | `public` |
| 13 | `gcos_tenant_is_active(CHAR(26))` | `gcos_platform_definer_rls` | false | true | false | `public` |
| 14 | `gcos_platform_role_for_user(CHAR(26))` | `gcos_platform_definer` | false | true | false | `public` |
| 15 | `gcos_platform_create_session(CHAR(26),CHAR(26),CHAR(64),TIMESTAMPTZ)` | `gcos_platform_definer` | false | true | false | `public` |
| 16 | `gcos_platform_revoke_session(CHAR(64))` | `gcos_platform_definer` | false | true | false | `public` |
| 17 | `gcos_platform_owner_bootstrap(CHAR(26),TEXT,TEXT,TEXT,TEXT)` | `gcos_ops_definer` | false | false | false | `public` |
| 18 | `gcos_platform_owner_revoke(CHAR(26),TEXT,TEXT)` | `gcos_ops_definer` | false | false | false | `public` |
| 19 | `gcos_fee_policy_require(TEXT,TEXT)` | `gcos_s1_owner` | false | true | false | `pg_catalog, public, pg_temp` |
| 20 | `gcos_quote_access_lookup(CHAR(64),CHAR(26),TEXT)` | `gcos_s1_owner` | false | true | false | `pg_catalog, public, pg_temp` |
| 21 | `gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26))` | `gcos_s1_owner` | false | false | false | `pg_catalog, public, pg_temp` |
| 22 | `gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26))` | `gcos_s1_owner` | false | false | false | `pg_catalog, public, pg_temp` |
| 23 | `gcos_quote_cancel(CHAR(26),CHAR(26))` | `gcos_s1_owner` | false | true | false | `pg_catalog, public, pg_temp` |
| 24 | `gcos_quote_order_finalize(CHAR(26),CHAR(26),CHAR(26),TEXT,TEXT,BIGINT,TEXT,TEXT,CHAR(64),CHAR(64))` | `gcos_s1_owner` | false | true | false | `pg_catalog, public, pg_temp` |
| 25 | `gcos_fee_line_build(CHAR(26),CHAR(26),TIMESTAMPTZ,CHAR(2),VARCHAR(3),CHAR(26)[])` | `gcos_s1_owner` | false | true | false | `pg_catalog, public, pg_temp` |
| 26 | `gcos_quote_access_create(CHAR(64),CHAR(26),CHAR(26),TIMESTAMPTZ)` | `gcos_s1_owner` | false | true | false | `pg_catalog, public, pg_temp` |
| 27 | `gcos_quote_access_revoke(CHAR(64),CHAR(26),CHAR(26))` | `gcos_s1_owner` | false | true | false | `pg_catalog, public, pg_temp` |

集合统计：

- 函数总数：27；
- `gcos_app EXECUTE=true`：21；
- `gcos_app EXECUTE=false`：6，分别为 #1、#2、#17、#18、#21、#22；
- PUBLIC EXECUTE=true：0；
- `gcos_test_app EXECUTE=true`：0；
- Owner 分布：`gcos_platform_definer_rls` 8，`gcos_platform_definer` 6，`gcos_ops_definer` 2，`gcos_public_index_definer` 2，`gcos_s1_owner` 9；
- `0015` Up、G12、26E 最终矩阵三者的函数集合、Owner、search_path 静态一致。

非 SECURITY DEFINER 支撑函数 `gcos_platform_role_permissions(platform_role_name)` 不计入 27 个，但保留为 `gcos_platform_definer` 的嵌套 EXECUTE 依赖。

---

## 6. 21/6 ACL 逐项复核

### 6.1 21 个允许 `gcos_app` EXECUTE 的函数

| 序号 | 函数 |
|---:|---|
| 1 | `gcos_platform_resolve_session(TEXT)` |
| 2 | `gcos_platform_require(TEXT,TEXT)` |
| 3 | `gcos_platform_dashboard(TEXT)` |
| 4 | `gcos_platform_merchants(TEXT,TEXT)` |
| 5 | `gcos_platform_merchant_detail(TEXT,CHAR(26))` |
| 6 | `gcos_platform_stores(TEXT)` |
| 7 | `gcos_platform_products(TEXT)` |
| 8 | `gcos_platform_orders(TEXT,TEXT)` |
| 9 | `gcos_platform_set_tenant_status(TEXT,CHAR(26),TEXT,TEXT)` |
| 10 | `gcos_platform_audit_list(TEXT,INT)` |
| 11 | `gcos_tenant_is_active(CHAR(26))` |
| 12 | `gcos_platform_role_for_user(CHAR(26))` |
| 13 | `gcos_platform_create_session(CHAR(26),CHAR(26),CHAR(64),TIMESTAMPTZ)` |
| 14 | `gcos_platform_revoke_session(CHAR(64))` |
| 15 | `gcos_fee_policy_require(TEXT,TEXT)` |
| 16 | `gcos_quote_access_lookup(CHAR(64),CHAR(26),TEXT)` |
| 17 | `gcos_quote_cancel(CHAR(26),CHAR(26))` |
| 18 | `gcos_quote_order_finalize(CHAR(26),CHAR(26),CHAR(26),TEXT,TEXT,BIGINT,TEXT,TEXT,CHAR(64),CHAR(64))` |
| 19 | `gcos_fee_line_build(CHAR(26),CHAR(26),TIMESTAMPTZ,CHAR(2),VARCHAR(3),CHAR(26)[])` |
| 20 | `gcos_quote_access_create(CHAR(64),CHAR(26),CHAR(26),TIMESTAMPTZ)` |
| 21 | `gcos_quote_access_revoke(CHAR(64),CHAR(26),CHAR(26))` |

### 6.2 6 个禁止 `gcos_app` EXECUTE 的函数

| 序号 | 函数 | 静态结论 |
|---:|---|---|
| 1 | `gcos_sync_public_store_index()` | 必须为 false |
| 2 | `gcos_sync_public_website_index()` | 必须为 false |
| 3 | `gcos_platform_owner_bootstrap(CHAR(26),TEXT,TEXT,TEXT,TEXT)` | 必须为 false |
| 4 | `gcos_platform_owner_revoke(CHAR(26),TEXT,TEXT)` | 必须为 false |
| 5 | `gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26))` | 必须为 false |
| 6 | `gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26))` | 必须为 false |

### 6.3 逐项断言存在性

| 检查对象 | 允许函数逐项正向断言 | 禁止函数逐项反向断言 | 结论 |
|---|---|---|---|
| `0015` Up | 存在 | 存在 | 迁移内 fail-closed |
| G12 | 存在 | 存在 | 验收内 fail-closed |
| 集合一致性 | 21 | 6 | 与 27 函数矩阵一致 |

### 6.4 脚本启发式差异说明

静态脚本以 `"expected 0"` 文案检索 `gcos_test_app` 断言时给出 False；人工读取 `0015` Up 第 547–554 行确认该断言存在，实际文案为 `gcos_test_app still has EXECUTE on SECURITY DEFINER functions`。语义正确，不构成缺陷。

---

## 7. 五个 Owner 属性与成员关系矩阵

| Owner | NOLOGIN | NOSUPERUSER | BYPASSRLS | NOINHERIT | 管理函数数 | 静态结论 |
|---|---|---|---|---|---:|---|
| `gcos_platform_definer_rls` | 是 | 是 | 是 | 是 | 8 | 仅该 Owner 允许 BYPASSRLS |
| `gcos_platform_definer` | 是 | 是 | 否 | 是 | 6 | 符合 |
| `gcos_ops_definer` | 是 | 是 | 否 | 是 | 2 | 符合 |
| `gcos_public_index_definer` | 是 | 是 | 否 | 是 | 2 | 符合 |
| `gcos_s1_owner` | 是 | 是 | 否 | 是 | 9 | 符合 |

`0015` Up 与 G12 均静态检查：

- `rolsuper=false`；
- `rolcanlogin=false`；
- `rolcreatedb=false`；
- `rolcreaterole=false`；
- `rolreplication=false`；
- `rolinherit=false`；
- `rolbypassrls` 仅 `gcos_platform_definer_rls=true`，其余 false；
- `gcos_app`、`gcos_test_app`、`gcos_test_admin` 对五个 Owner 的 MEMBER/USAGE 必须为 false。

> 成员关系与角色属性在文件中已有 fail-closed 断言，但本轮未连接数据库，不能把静态断言等同于运行态结果。

---

## 8. 嵌套 EXECUTE 与支撑函数边界

| 被调函数 | 被授予角色 | 用途 | 静态结论 |
|---|---|---|---|
| `public.gcos_platform_require(TEXT,TEXT)` | `gcos_platform_definer_rls` | 平台 Owner 内部权限门禁调用 | 存在于 `0015` 与 G12 断言 |
| `public.gcos_platform_role_permissions(platform_role_name)` | `gcos_platform_definer` | 平台 Owner 内部角色权限查询 | 存在于 `0015` 与 G12 断言 |

边界澄清：

1. `gcos_platform_require(TEXT,TEXT)` 对 `gcos_app` 的 EXECUTE 属于 21 个已批准函数权限，不是泄露；
2. `gcos_platform_definer_rls` 的嵌套 GRANT 是 Owner 内部调用授权，不得授予 PUBLIC 或 `gcos_test_app`；
3. `gcos_platform_role_permissions(platform_role_name)` 是 INVOKER 支撑函数，不计入 27 个；
4. 26E 矩阵 §4.1 已明确上述三类边界，26H 独立核验未发现措辞与 SQL 设计冲突。

---

## 9. 最小表权限、列级 SELECT 与 RLS

### 9.1 Owner 表权限

| Owner | 表/对象 | 权限 | 静态结论 |
|---|---|---|---|
| `gcos_platform_definer_rls` | `tenant`, `store`, `product`, `customer_order`, `merchant_profile`, `membership`, `app_user`, `delivery_entitlement`, `platform_role` | SELECT | 符合矩阵 |
| `gcos_platform_definer_rls` | `platform_audit_log` | INSERT | 符合矩阵 |
| `gcos_platform_definer_rls` | `tenant` | UPDATE | 符合矩阵 |
| `gcos_platform_definer` | `platform_session`, `platform_role`, `app_user`, `platform_audit_log` | SELECT | 符合矩阵 |
| `gcos_platform_definer` | `platform_session` | INSERT, UPDATE | 符合矩阵 |
| `gcos_ops_definer` | `app_user`, `platform_role` | SELECT | 符合矩阵 |
| `gcos_ops_definer` | `app_user`, `platform_role`, `platform_audit_log` | INSERT | 符合矩阵 |
| `gcos_ops_definer` | `platform_role`, `platform_session` | UPDATE | 符合矩阵 |
| `gcos_public_index_definer` | `public_store_index` | SELECT, INSERT, UPDATE, DELETE | 符合矩阵 |
| `gcos_public_index_definer` | `public_website_index` | SELECT, INSERT, DELETE | 未授予 UPDATE，符合 |
| `gcos_s1_owner` | `customer_order` | SELECT, INSERT | 符合矩阵 |
| `gcos_s1_owner` | `product`, `platform_session`, `platform_role`, `app_user` | SELECT | 符合矩阵 |

### 9.2 源表列级 SELECT

| 表 | 批准列 | 整表 SELECT | 静态结论 |
|---|---|---|---|
| `public.website` | `id`, `slug`, `tenant_id`, `deleted_at` | 禁止 | `0015` 与 G12 均按列级授权和拒绝整表 SELECT |
| `public.website_publish` | `website_id`, `current_release_id`, `status` | 禁止 | `0015` 与 G12 均按列级授权和拒绝整表 SELECT |

G12 进一步检查 `information_schema.columns`，对未批准列存在 `has_column_privilege(...)` 的情况直接 FAIL，防止“批准 4 列但实际多授权 1 列”的漏检。

### 9.3 触发器函数所需列与权限一致性

- `gcos_sync_public_store_index()`：函数体需要 `public_store_index` 的读取、删除、插入和更新，矩阵授予 SELECT/INSERT/UPDATE/DELETE 一致。
- `gcos_sync_public_website_index()`：函数体 `INSERT ... SELECT` 读取 `website(id, slug, tenant_id, deleted_at)` 与 `website_publish(website_id, current_release_id, status)`；矩阵列级授权恰好覆盖。该函数不执行 `public_website_index` 的 UPDATE，故未授予 UPDATE 正确。

脚本曾因只查找限定字符串 `public_store_index.store_id` 而启发式输出 False；人工读取 `0006_orders_delivery.sql` 第 51–67 行确认权限需求匹配，不构成缺陷。

### 9.4 RLS 与公开索引表边界

G12 静态断言 13 张业务表必须 `ENABLE ROW LEVEL SECURITY` 且 `FORCE ROW LEVEL SECURITY`：

`tenant`, `store`, `product`, `customer_order`, `order_item`, `delivery_entitlement`, `quote`, `quote_order_binding`, `fee_line`, `cart`, `cart_item`, `website`, `website_publish`。

G12 同时断言：

- 上述 13 张表对应租户隔离策略存在；
- `public_store_index`、`public_website_index` 不得启用 RLS；
- 两个索引触发器函数保持 SECURITY DEFINER、`search_path=public`、Owner 为 `gcos_public_index_definer`；
- `gcos_public_index_definer` 为 NOBYPASSRLS，不能绕过 FORCE RLS。

结论：文件级设计一致；运行态 FORCE RLS 下触发器实际行为仍待数据库执行阶段验证。

---

## 10. Migration 账本 34 条注册独立核对

### 10.1 总体检查

| 检查项 | 结果 |
|---|---:|
| 注册记录数 | 34 |
| 重复 migration_key | 0 |
| `migration_key = migration_id:direction` | 34/34 通过 |
| 注册文件路径存在 | 34/34 通过 |
| 注册 SHA 与实际文件 SHA 一致 | 34/34 通过 |
| UP step_order | 1–17 连续且唯一 |
| DOWN step_order | 983–999 连续且唯一 |
| `UNIQUE (direction, step_order)` | 存在 |
| `CHECK (migration_key = migration_id || ':' || direction)` | 存在 |
| `0010 UP` 依赖 `0009 UP` 门禁 | 存在 |
| 0015 Up/Down 注册 | 已注册 |
| 26G SHA 清单 17 行重算 | 全部 OK |

### 10.2 34 条逐项核对表

| migration_key | direction | step_order | file_rel | expected_sha256 | 文件核对 |
|---|---|---:|---|---|---|
| `0001_auth_tenant:UP` | UP | 1 | `infrastructure/db/0001_auth_tenant.sql` | `fd4dbfb266618d08f238768fd93e2a5a3085a9daccd44870766d54763ddaa87d` | OK |
| `0002_store:UP` | UP | 2 | `infrastructure/db/0002_store.sql` | `2994cefbdca18b46d3ce67832467650b0477e8c88ec9cb9fa603bb67a30513fa` | OK |
| `0003_file_object:UP` | UP | 3 | `infrastructure/db/0003_file_object.sql` | `23a787ba88f583462a000dcafffd73ba23ee346ffd2258eebecd2e9c2195d3e4` | OK |
| `0004_product:UP` | UP | 4 | `infrastructure/db/0004_product.sql` | `2596fa964faf4b0fb5edcd04f336cf8ed51b5c6371d9c956343032578e4f88b9` | OK |
| `0005_file_scan_security:UP` | UP | 5 | `infrastructure/db/0005_file_scan_security.sql` | `b0efde0d4096140202e0b2422e87217f592e142fec4adf91d3f358d481b74a87` | OK |
| `0006_orders_delivery:UP` | UP | 6 | `infrastructure/db/0006_orders_delivery.sql` | `365d2cd457651b010144b277386de813ffd3dc17ea54107fbb98783a7f9b8627` | OK |
| `0007_platform_admin:UP` | UP | 7 | `infrastructure/db/0007_platform_admin.sql` | `75a1453a8e9aea157db1ce5775fecd5e5f7b7a99e71a03da1bdee36e059b1cb7` | OK |
| `0008_platform_owner_uniqueness:UP` | UP | 8 | `infrastructure/db/0008_platform_owner_uniqueness.sql` | `d9c9cb2e04bb38c0ad444811486764077257195dbe42929e11b5c1b60abfbd3c` | OK |
| `0009_platform_owner_lifecycle:UP` | UP | 9 | `infrastructure/db/0009_platform_owner_lifecycle.sql` | `e2a6ef128204c5c8f56d00c06e8643d72a1ecee5a746067d8735c1e7158b4bc0` | OK |
| `0010_platform_owner_audit_identity:UP` | UP | 10 | `infrastructure/db/0010_platform_owner_audit_identity.sql` | `b6f19c05a0fa9ce7d2dcf0f452ba971945a8499045860fc5d971c617363a4e94` | OK |
| `0011_website_builder:UP` | UP | 11 | `infrastructure/db/0011_website_builder.sql` | `fd61bcbdbc18ead55020ab8b138b2903cb347d6b1e4bda97e52d012f3ce0404d` | OK |
| `0012_website_public_index_acl:UP` | UP | 12 | `infrastructure/db/0012_website_public_index_acl.sql` | `4d650c99122e12cf93d68b5980f55e90bf8ded4344a3fb09f7588b9ff29e8e51` | OK |
| `0013_quote_fee:UP` | UP | 13 | `infrastructure/db/0013_quote_fee.sql` | `a7ef1228d135921c3e29a0c80943c4cccb227e9e21471b978cef46f87adcc0bb` | OK |
| `0013_quote_access_write.patch:UP` | UP | 14 | `infrastructure/db/0013_quote_access_write.patch.sql` | `08f2669ee6204d9140942a4bd21c37f898fe8dd089b4ff66d4a0b95c85b8c5e4` | OK |
| `0014a_cart_guard_fix:UP` | UP | 15 | `infrastructure/db/0014a_cart_guard_fix.sql` | `d53008555c4407aace9dc221ed6486bee95be19ee32877aad3d4004b75d8d4a9` | OK |
| `0014_cart:UP` | UP | 16 | `infrastructure/db/0014_cart.sql` | `5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97` | OK |
| `0015_security_definer_owner_hardening:UP` | UP | 17 | `infrastructure/db/0015_security_definer_owner_hardening.sql` | `9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7` | OK |
| `0015_security_definer_owner_hardening:DOWN` | DOWN | 983 | `infrastructure/db/0015_security_definer_owner_hardening.down.sql` | `0f6f07ac9bb429491ce9814ea3ccb5eed23434358c10b54789cba9da18920699` | OK |
| `0014_cart:DOWN` | DOWN | 984 | `infrastructure/db/0014_cart.down.sql` | `16265935cceb37adb82d094e03623a95bd8c01ba8a5ba09f5ff39b518871f6e4` | OK |
| `0014a_cart_guard_fix:DOWN` | DOWN | 985 | `infrastructure/db/0014a_cart_guard_fix.down.sql` | `101d71f3e476ed7561280288ff877b170ed1057c9a7a823a014b9c45e71b8107` | OK |
| `0013_quote_access_write.patch:DOWN` | DOWN | 986 | `infrastructure/db/0013_quote_access_write.patch.down.sql` | `a45f498a5eecee3d628367ad6396421f094b1976550d5204a4727112484c2334` | OK |
| `0013_quote_fee:DOWN` | DOWN | 987 | `infrastructure/db/0013_quote_fee.down.sql` | `0c8c073e11f14b363a2d94b9344bbd015ae08e31d0c75fb9d7727a7e1ef9cdb0` | OK |
| `0012_website_public_index_acl:DOWN` | DOWN | 988 | `infrastructure/db/0012_website_public_index_acl.down.sql` | `a099b2d237982a388d60f1ade97c02bfea8f99274332a58873eb1a0c9f702069` | OK |
| `0011_website_builder:DOWN` | DOWN | 989 | `infrastructure/db/0011_website_builder.down.sql` | `25e944d7cb42fb4b40cee1f57bfee4a115789d628785c3322e8257f49c18ce3c` | OK |
| `0010_platform_owner_audit_identity:DOWN` | DOWN | 990 | `infrastructure/db/0010_platform_owner_audit_identity.down.sql` | `3e52329b74deae842161b1bd3e000266386b270ed772f0e82baa1d7e3e2a60c9` | OK |
| `0009_platform_owner_lifecycle:DOWN` | DOWN | 991 | `infrastructure/db/0009_platform_owner_lifecycle.down.sql` | `d42225d93c939fa92b6c3530b04427f00ec664f76037f56dbde36aec37b9eb4e` | OK |
| `0008_platform_owner_uniqueness:DOWN` | DOWN | 992 | `infrastructure/db/0008_platform_owner_uniqueness.down.sql` | `c57fe146fd920981aa76cd8c804cdc99acde5489c49999d5a45122877e32cb35` | OK |
| `0007_platform_admin:DOWN` | DOWN | 993 | `infrastructure/db/0007_platform_admin.down.sql` | `b429ab36f896f135c767db363fd930ec658878ca451d5ee4d9a0c1d3f0b54a8a` | OK |
| `0006_orders_delivery:DOWN` | DOWN | 994 | `infrastructure/db/0006_orders_delivery.down.sql` | `f69d6f4ffed0db7760575ce27e695c4af8db9b9e4bbb8506e997c019fb60e01b` | OK |
| `0005_file_scan_security:DOWN` | DOWN | 995 | `infrastructure/db/0005_file_scan_security.down.sql` | `9263cd42a69347db774dfd248a0c759c31ac34ba317a616c425fb279a635adb9` | OK |
| `0004_product:DOWN` | DOWN | 996 | `infrastructure/db/0004_product.down.sql` | `0b109ff7236116ac1c7e409293a7c05d8de15ff301402e4c2cf2013bcd176a2f` | OK |
| `0003_file_object:DOWN` | DOWN | 997 | `infrastructure/db/0003_file_object.down.sql` | `92789014b13e5c62fb4a7995d6f96cdcaff9a62a47a12b252bc597c913bd483f` | OK |
| `0002_store:DOWN` | DOWN | 998 | `infrastructure/db/0002_store.down.sql` | `d5aebc5ad1d657ab66afa85413b37ab39fbab39bdcbcc51c7cfc84f4b3625498` | OK |
| `0001_auth_tenant:DOWN` | DOWN | 999 | `infrastructure/db/0001_auth_tenant.down.sql` | `66a16bb0e6f2f2aa713ffeff9f6f828c05596222cde77255ca97de871165cab2` | OK |

注：上表按本轮脚本解析顺序呈现。账本文件源码中 `DOWN` 注册先列于 `UP`，但 `step_order` 已明确方向顺序，且 34 条 key 无重复；静态层面不构成冲突。

### 10.3 防重放与顺序结论

- `0013_quote_fee` 与 `0013_quote_access_write.patch` 分别占用 step 13/14，顺序固定；
- `0014a_cart_guard_fix` 必须先于 `0014_cart`，顺序为 15→16；
- `0015` 为 17，晚于 0014；
- `0010 UP` 对 `0009 UP` 的前置门禁已写入账本控制函数；
- 注册 SHA 冲突使用 `MIGRATION_REGISTRY_SHA_CONFLICT` fail-closed；
- 空库初始化顺序与已有库升级顺序均由 `step_order` 明确，不依赖文件名排序。

---

## 11. 0015 Up、Down 与 G12 结构复核

### 11.1 0015 Up

静态检查结论：

| 检查项 | 结果 |
|---|---|
| 事务包裹 | `BEGIN` / `COMMIT` 存在 |
| 角色预检 | 5 个 Owner + `gcos_app` + `gcos_test_app` |
| 目标函数预检 | 27 个 `to_regprocedure` |
| 目标表预检 | 24 张对象表/索引表 |
| `website`/`website_publish` RLS 预检 | ENABLE + FORCE |
| Schema USAGE | 授予 5 个 Owner，未授予 CREATE |
| 表权限先 REVOKE 再精确 GRANT | 存在 |
| 27 个 Owner 赋值 | 存在 |
| 27 个 search_path 赋值 | 存在 |
| 21/6 ACL 逐项断言 | 存在 |
| PUBLIC/gcos_test_app 全局禁止断言 | 存在且谓词方向正确 |
| 嵌套 GRANT 断言 | 2 项存在 |
| 失败 SQLSTATE | `55000` |

### 11.2 0015 Down

| 检查项 | 结果 |
|---|---|
| 当前 SHA | `0f6f07ac9bb429491ce9814ea3ccb5eed23434358c10b54789cba9da18920699` |
| 与 26E/26G 记录一致 | 是，未修改 |
| 自动 DDL 回滚 | 无 |
| fail-closed 异常 | `SECURITY_DOWN_AUTOMATIC_ROLLBACK_FORBIDDEN` |
| SQLSTATE | `42501` |
| 人工恢复要求 | 文件头明确需单独创始人授权、DBA 完整证据与重跑 G12 |

结论：Down 保持 fail-closed no-op，未发现自动恢复 SUPERUSER Owner、自动重开 PUBLIC EXECUTE 或自动 DROP OWNER/ROLE 的危险 DDL。

### 11.3 G12

| 检查项 | 结果 |
|---|---|
| 当前 SHA | `335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f` |
| `RAISE EXCEPTION 'FAIL...'` 数量 | 29 |
| 26E 时点 FAIL 数量 | 27，已由 26E 勘误说明 |
| 新增 FAIL 数量 | 2，来自 21/6 逐函数 ACL 循环体 |
| PUBLIC ACL 判定 | `acldefault` + `aclexplode` + `grantee=0` |
| 21 个允许函数逐项断言 | 存在 |
| 6 个禁止函数逐项断言 | 存在 |
| Owner/search_path 断言 | 27 项 |
| 角色属性与成员关系断言 | 存在 |
| 列级 SELECT 与整表 SELECT 否定断言 | 存在 |
| RLS 表数量 | 13 |
| 公开索引表 RLS 否定 | 存在 |

结论：G12 已从“总数检查”增强为“逐函数 ACL + 逐 Owner + 逐列权限”的 fail-closed 验收脚本。

---

## 12. 26G 修改前后 SHA 对照

| 文件 | 26G 前 SHA | 26G 后/当前 SHA | 状态 |
|---|---|---|---|
| `0015_security_definer_owner_hardening.sql` | `3355498e90ef04d408a9a1b0c6b109c59e6d730a97dcff3319f86dc246b75d46` | `9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7` | 已修复 |
| `0015_security_definer_owner_hardening.down.sql` | `0f6f07ac9bb429491ce9814ea3ccb5eed23434358c10b54789cba9da18920699` | `0f6f07ac9bb429491ce9814ea3ccb5eed23434358c10b54789cba9da18920699` | 未修改 |
| `postgres_security_acceptance.sql` | `683c6da00383dc4c843f5a8005533c321efb84ec609ba87ef436f53fd4d9fbd6` | `335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f` | 已修复 |
| `postgres_migration_ledger_control.sql` | `0512b2a8b502c7f11ec158715464148b0cc816d87f384f70f67a8c4f0884cf47` | `1e9f4409a743c5f77eb888338056f6e39c69d96c086cb8904d66bc32958aff2d` | 已修复 |
| `26E_27_DEFINER_FINAL_MATRIX_001.md` | `f723700df24fe667b7342a769afa937ff96db7f73bcccd682f6b6e4e08ed1fec` | `1cce012d8260453803744ce4bddc12af1e1d1138fbc0af05940045951513464b` | 已澄清边界 |
| `26E_REPORT_CORRECTION_001.md` | 无 | `a12ff7a2ec2b700aedc3e4c4f8a7bff983a6069bb0d3787cd24b9fd859d706e5` | 新增勘误 |
| `26G_SECURITY_REMEDIATION_REPORT.md` | 无 | `b8ed304db281a2ccbf5197be4f8a6ce3d4cf9adb95513ded8808f4697f93ae30` | 新增报告 |
| `26G_SECURITY_REMEDIATION_SHA256.csv` | 无 | `004750bcfd2d185f540d071981f9fc6c514609810ff72b865097f09bfd9b90db` | 新增清单 |

---

## 13. 问题分级与处置结论

### 13.1 P0

未发现残留 P0 文件级缺陷。

- 26F-P0 ACL 断言方向错误已在 `0015` Up 与 G12 中修复；
- `app_exec` 不再作为失败条件；
- 21/6 逐函数有效 EXECUTE 断言已补齐；
- PUBLIC/gcos_test_app 失败谓词方向正确。

### 13.2 P1

未发现残留 P1 文件级缺陷。

- 0015 Up/Down 已注册；
- `UNIQUE (direction, step_order)` 已加入；
- `0010 ← 0009` 前置门禁已加入；
- 27 函数矩阵、Owner、search_path 三方一致；
- 源表列级 SELECT 与整表 SELECT 否定断言已写入 G12。

### 13.3 P2 — 非阻断待决事项

| 编号 | 事项 | 是否阻断文件级审查 | 后续要求 |
|---|---|---|---|
| 26H-P2-01 | G12/0015 为运行态 catalog 断言，本轮未连接数据库验证 | 否 | 后续阶段在隔离库中真实执行后才能得到运行态 PASS |
| 26H-P2-02 | 0015 Down 为 fail-closed no-op，人工恢复需单独授权 | 否 | 创始人需在下阶段决定是否接受该恢复策略 |
| 26H-P2-03 | `gcos_app` 密码轮换、`APP_DB_PASSWORD` 注入、默认回退移除未执行 | 否 | 属于数据库执行与应用连接门禁，需单独授权 |
| 26H-P2-04 | T8/T9 是否新增 DB trigger 尚未决策 | 否 | 不属 0015/G12 文件级缺陷 |

### 13.4 P3 — 审计工具启发式差异

| 编号 | 事项 | 结论 |
|---|---|---|
| 26H-P3-01 | 脚本按 `"expected 0"` 文案查找 `gcos_test_app` 断言得到 False | 人工读取 0015 第 547–554 行确认语义存在，非缺陷 |
| 26H-P3-02 | 脚本按限定名 `public_store_index.store_id` 查找触发器列使用得到 False | 人工读取 0006 第 51–67 行确认权限需求匹配，非缺陷 |
| 26H-P3-03 | 26E 报告原记 G12 FAIL 为 28，而 26E 时点实际为 27 | 已由 26E 勘误解释；当前 26G 后为 29，非当前文件缺陷 |

---

## 14. 未验证事项

以下事项本轮未执行，不能从本报告推断为 PASS：

1. PostgreSQL 实例中 0001–0015 的真实执行结果；
2. `0015` Up 在运行态对 27 个函数的 Owner、ACL、proconfig 修改是否全部成功；
3. G12 在真实 catalog 中 29 个 FAIL 断言是否全部通过；
4. 13 张业务表的 FORCE RLS 与策略在运行态是否真实生效；
5. `gcos_public_index_definer` 在 FORCE RLS 下触发公开索引写入的实际行为；
6. `gcos_app` 应用连接密码、连接门禁与默认回退移除；
7. T1–T12、Cart/Quote 回归、Cart Repository 数据库验证；
8. 容器、卷、测试库、测试数据的清理；
9. 永久备份滚动保留策略调整与旧备份删除授权。

---

## 15. 与 26G 报告的关系

本轮结论不依赖 26G 自称 PASS，而是独立重算和重建。核验结果：

- 26G 声称修复的 P0/P1/P2 在当前真实文件中均存在对应修复；
- 26G SHA 清单 17 行全部与当前文件一致；
- 26G 后 G12 FAIL 断言数由 27 增至 29，与勘误和报告说明一致；
- 26G 未修改 0015 Down，Down 仍保持 fail-closed；
- 26G 未修改冻结 0001–0014 文件，`M26_MIGRATION_SHA256.csv` 基线仍有效。

---

## 16. 最终结论

### 16.1 判定

**PASS — INDEPENDENT STATIC AUDIT PASSED / FILE-LEVEL READY FOR STAGED-EXECUTION REVIEW**

### 16.2 判定含义

本判定表示：

1. 26G 修复后的 0015 Up、G12、Migration 账本、26E 矩阵及勘误在静态层面相互一致；
2. 26F 指出的 P0 ACL 断言方向缺陷已真实修复；
3. 27 函数、21/6 ACL、五个 Owner、列级 SELECT、RLS 表、34 条账本注册均已独立重建并匹配；
4. 未发现残留 P0/P1 文件级阻断项；
5. 这些文件已达到进入 PostgreSQL 分阶段执行审查的文件级要求。

本判定不表示：

1. 数据库执行已授权；
2. 迁移或 G12 已运行；
3. 运行态 ACL/RLS/触发器行为已验证；
4. T1–T12 已通过；
5. CartModule 已切换；
6. 备份已滚动更新。

### 16.3 下一阶段建议

在不超出当前授权的前提下，建议创始人另行授权下一阶段任务时明确：

- 是否批准在隔离库执行 0001–0017 的完整顺序；
- 是否批准执行 G12；
- 是否接受 0015 Down fail-closed no-op 与人工恢复策略；
- 是否批准 `gcos_app` 密码轮换和应用连接门禁；
- 是否批准执行 T1–T12、Cart/Quote 回归与 Cart Repository 数据库验证；
- 是否批准备份保留策略调整或删除最旧受管备份。

---

## 17. 边界声明

- 本报告为 26H 独立只读审计交付物；
- 本轮未连接数据库，未执行 SQL、Migration、G12 或测试；
- 本轮未修改任何被审计源文件；
- 本轮新增文件仅为本报告和 `GCOS_BACKUP_SYSTEM/26H_AUDIT_SHA256.csv`；
- SHA 清单自引用行按既有规则不写入自身 SHA，避免循环引用；
- 完成后停止，等待创始人审阅和下一阶段授权。
