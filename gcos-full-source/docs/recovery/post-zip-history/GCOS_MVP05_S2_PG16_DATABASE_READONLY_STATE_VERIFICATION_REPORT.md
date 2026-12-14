# GCOS PostgreSQL 16 数据库只读状态核验报告

- 报告文件：`docs/recovery/post-zip-history/GCOS_MVP05_S2_PG16_DATABASE_READONLY_STATE_VERIFICATION_REPORT.md`
- 任务编号：`GCOS-MVP05-S2-PG16-DATABASE-READONLY-STATE-VERIFICATION-001`
- 任务类型：AUTHORIZED READ-ONLY POSTGRESQL STATE VERIFICATION
- 授权状态：APPROVED（创始人于 2026-11-29 明确回复“批准”）
- 任务日期：2026-11-29
- 执行时间：2026-11-29 16:16:08 – 16:17:40 +0800
- 最终状态：**PASS — DATABASE READ-ONLY STATE MATCHES BASELINE**

> 本报告只证明自动 Crash Recovery 后，隔离数据库的连接身份、只读事务、Schema 计数与关键安全基线和既有 Step 15–17 冻结基线一致。不执行 G12，不证明应用集成或业务数据语义。

---

## 一、容器与数据库前置身份

| 项目 | 基线 | 实测 | 结果 |
|---|---|---|---|
| Docker Engine | 可用 | Client 29.9.3 / Server 29.9.3 / Desktop 4.99.0 | PASS |
| Container | `gcos-mvp05-s2-pg16-test` | 同名 | PASS |
| Container ID | `7078212b61c2e4aad78d33ab6807ae6e3ce73236500b0b1680f06bec9edf6273` | 一致 | PASS |
| Image | `postgres:16.6` | `postgres:16.6`，Image ID `sha256:557fea37…` | PASS |
| 容器状态 | Running / healthy | `running` / `healthy`，ExitCode 0 | PASS |
| 端口 | `127.0.0.1:55432` | `5432/tcp -> 127.0.0.1:55432` | PASS |
| Volume | `gcos-mvp05-s2-pg16-test-data` | 存在，local，挂载 `/var/lib/postgresql/data` RW | PASS |

未连接其他容器或数据库。

---

## 二、连接身份与只读事务证明

连接只使用既有受保护本地环境配置，凭证仅以 shell 变量内部引用；未输出、复制或写入明文密码、Token 或连接字符串中的敏感部分。

| 字段 | 实测 | 结果 |
|---|---|---|
| `current_database()` | `gcos_mvp05_s2_test` | PASS |
| `current_user` | `gcos_test_admin` | PASS |
| `session_user` | `gcos_test_admin` | PASS |
| `version()` | `PostgreSQL 16.6 (Debian 16.6-1.pgdg120+1) ... 64-bit` | PASS |
| `pg_is_in_recovery()` | `f` | PASS |
| `SHOW transaction_read_only` | `on` | PASS |
| 事务边界 | `BEGIN` … `COMMIT` | PASS |

所有数据库检查均在同一 `BEGIN READ ONLY;` 事务内完成；没有 DDL、DML、权限变更、`SET ROLE` 或函数调用产生写入。

---

## 三、Schema 对象计数与冻结基线对照

| 项目 | 基线 | 实测 | 结果 |
|---|---:|---:|---|
| Tables | 33 | 33 | PASS |
| Indexes | 103 | 103 | PASS |
| Constraints | 191 | 191 | PASS |
| Functions | 33 | 33 | PASS |
| Triggers | 9 | 9 | PASS |
| RLS enabled | 21 | 21 | PASS |
| FORCE RLS | 21 | 21 | PASS |
| Policies | 21 | 21 | PASS |
| 数据库内 `gcos_migration%` 表 | 0 | 0 | PASS |

完整对象名称、类型、Owner、定义摘要与约束定义已保存在 stdout 证据的 `TABLES`、`INDEXES`、`CONSTRAINTS`、`FUNCTIONS`、`TRIGGERS` 段。

关键对象抽查：

- `cart`、`cart_item` 存在且均 ENABLE + FORCE RLS；
- `cart_active_buyer_uq`、`cart_lookup_idx`、`cart_item_cart_idx` 定义存在；
- `product_id_store_tenant_uq` 约束定义为 `UNIQUE (id, store_id, tenant_id)`，backing index 定义一致；
- 21 个 RLS 表全部 `force_rls=t`；
- 21 条 policy 名称、角色、cmd、qual 与 with_check 已保留在原始证据中。

---

## 四、RLS / FORCE RLS / Policy

| 核验项 | 结果 |
|---|---|
| RLS enabled 表数 | 21，与基线一致 |
| FORCE RLS 表数 | 21，与基线一致 |
| Policy 数 | 21，与基线一致 |
| 每个 RLS 表是否 FORCE | 全部为 true |
| 关键 isolation policy | `cart_isolation`、`cart_item_isolation`、`tenant_isolation`、`website_isolation` 等均存在 |

详细列表见 stdout `RLS_TABLES` 与 `POLICIES` 段。

---

## 五、Owner 与角色属性

| 角色 | SUPERUSER | BYPASSRLS | INHERIT | LOGIN | 结果 |
|---|---|---|---|---|---|
| `gcos_platform_definer_rls` | f | **t** | f | f | PASS |
| `gcos_platform_definer` | f | f | f | f | PASS |
| `gcos_ops_definer` | f | f | f | f | PASS |
| `gcos_public_index_definer` | f | f | f | f | PASS |
| `gcos_s1_owner` | f | f | f | f | PASS |
| `gcos_app` | f | f | t | t | PASS |
| `gcos_test_app` | f | f | t | t | PASS |
| `gcos_test_admin` | t | t | t | t | PASS — 迁移管理员基线 |

`gcos_test_admin` 的 SUPERUSER/BYPASSRLS 是迁移管理员基线，不作为应用运行时角色验收。

---

## 六、SECURITY DEFINER 函数 Owner 分布

| Owner | 基线 | 实测 | 结果 |
|---|---:|---:|---|
| `gcos_ops_definer` | 2 | 2 | PASS |
| `gcos_platform_definer` | 6 | 6 | PASS |
| `gcos_platform_definer_rls` | 8 | 8 | PASS |
| `gcos_public_index_definer` | 2 | 2 | PASS |
| `gcos_s1_owner` | 9 | 9 | PASS |
| 合计 | 27 | 27 | PASS |

---

## 七、成员关系与权限核验

### 7.1 角色成员关系

`pg_auth_members` 仅返回 3 条 PostgreSQL 内置默认关系：

- `pg_monitor -> pg_read_all_settings`
- `pg_monitor -> pg_read_all_stats`
- `pg_monitor -> pg_stat_scan_tables`

未发现 GCOS Owner 成员关系，未发现 `gcos_app` / `gcos_test_app` / `gcos_test_admin` 到 Owner 的显式成员关系。与 Step 15–17 基线“Owner 成员关系为 0”一致。

### 7.2 EXECUTE ACL

| 项目 | 基线 | 实测 | 结果 |
|---|---:|---:|---|
| SECDEF 函数数 | 27 | 27 | PASS |
| `gcos_app EXECUTE=true` | 21 | 21 | PASS |
| `gcos_app EXECUTE=false` | 6 | 6 | PASS |
| PUBLIC EXECUTE=true | 0 | 0 | PASS |
| `gcos_test_app EXECUTE=true` | 0 | 0 | PASS |

6 个 `gcos_app EXECUTE=false` 的函数为：

- `gcos_sync_public_store_index()`
- `gcos_sync_public_website_index()`
- `gcos_platform_owner_bootstrap(...)`
- `gcos_platform_owner_revoke(...)`
- `gcos_quote_order_bind(...)`
- `gcos_quote_consume(...)`

与既有基线一致。

### 7.3 列级 SELECT 权限

`gcos_public_index_definer` 的列级 SELECT 精确为：

- `public.website`：`id`、`slug`、`tenant_id`、`deleted_at`
- `public.website_publish`：`website_id`、`current_release_id`、`status`

共 7 列，与基线一致。

---

## 八、外部冻结账本与数据库 Catalog 区分

| 项目 | 实测 / 结论 |
|---|---|
| 外部 `postgres_migration_ledger_control.sql` SHA-256 | `c336f18a275dcdd24eac679100c7b2c4a5881f605f08b43ce3efb9f15d066dfa`，与 Step 15–17 报告一致 |
| `0014a_cart_guard_fix.sql` SHA-256 | `adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed`，一致 |
| `0014_cart.sql` SHA-256 | `5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97`，一致 |
| `0015_security_definer_owner_hardening.sql` SHA-256 | `9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7`，一致 |
| 数据库内 `gcos_migration%` 表数 | 0 |

外部冻结账本不是数据库内同名账本表；二者已分别报告，未混淆。

---

## 九、差异矩阵

| 核验项 | 基线 | 实测 | 差异 |
|---|---|---|---|
| 容器身份 | 目标 ID / 镜像 / 卷 | 一致 | 无 |
| 连接身份 | `gcos_test_admin` / `gcos_mvp05_s2_test` / PG16.6 | 一致 | 无 |
| 只读事务 | `on` | `on` | 无 |
| 33/103/191/33/9 | 一致 | 一致 | 无 |
| RLS/FORCE/Policy 21/21/21 | 一致 | 一致 | 无 |
| Owner 属性 | 一致 | 一致 | 无 |
| SECDEF Owner 分布 | 2/6/8/2/9 | 一致 | 无 |
| GCOS 显式成员关系 | 0 | 0 | 无 |
| EXECUTE ACL 21/6、PUBLIC/test 0 | 一致 | 一致 | 无 |
| 列级 SELECT 7 列 | 一致 | 一致 | 无 |
| 外部账本 SHA | 一致 | 一致 | 无 |
| 数据库内账本表 | 0 | 0 | 无 |

无数据库状态差异。

---

## 十、查询作者错误与处置

最终成功查询前发生三次只读查询作者错误，均由 `ON_ERROR_STOP=1` 终止在只读事务内，未写入数据库、未改变状态：

1. `column c.reltable does not exist`：索引所属表应通过 `pg_index.indrelid` 获取；
2. `column k.conowner does not exist`：约束 Owner 应使用表 Owner `t.relowner`；
3. `column "signature" does not exist`：`ORDER BY signature::text` 应改为 `ORDER BY p.oid::regprocedure::text`。

三次原始 stderr 均已保留为独立证据文件。修正后的最终查询退出码 0，stderr 为空。这些是查询作者错误，不是数据库基线不一致。

---

## 十一、实际执行与未执行操作

### 已执行

- 容器/Engine/卷只读前置核验；
- 使用既有本地环境配置建立数据库连接；
- `BEGIN READ ONLY;` 内执行 SELECT / Catalog / `SHOW` 只读查询；
- 外部冻结账本与 Migration 文件 SHA-256 只读计算；
- 保存 stdout、stderr、作者错误和脱敏证据。

### 未执行

- Migration Up/Down；
- G12、T1–T12、应用集成测试；
- INSERT/UPDATE/DELETE/TRUNCATE、CREATE/ALTER/DROP、GRANT/REVOKE；
- 角色、密码、权限、Owner 或配置修改；
- `SET ROLE` 或任何临时提权；
- 容器重启、停止、重建或数据卷修改；
- 生产数据库连接；
- 明文凭证输出。

---

## 十二、风险分析

1. 数据库已可连接且不在恢复状态，但本报告不证明业务数据语义正确。
2. `gcos_test_admin` 为 SUPERUSER/BYPASSRLS 是迁移管理员设计；不能作为应用运行时安全基线。
3. 查询作者错误已保留，不影响最终只读结果；最终查询在只读事务中成功完成。
4. 后续 G12、T1–T12、CartModule 切换、应用源码修改、数据库写入、Migration 均需另行授权。

---

## 十三、证据文件与 SHA-256 清单

| 类型 | 路径 |
|---|---|
| 本报告 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_PG16_DATABASE_READONLY_STATE_VERIFICATION_REPORT.md` |
| 只读 SQL 脚本 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_PG16_DATABASE_READONLY_STATE_VERIFICATION.sql` |
| 最终 stdout | `docs/recovery/post-zip-history/GCOS_MVP05_S2_PG16_DATABASE_READONLY_STATE_VERIFICATION.stdout.txt` |
| 最终 stderr | `docs/recovery/post-zip-history/GCOS_MVP05_S2_PG16_DATABASE_READONLY_STATE_VERIFICATION.stderr.txt` |
| 作者错误 1 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_PG16_DATABASE_READONLY_STATE_VERIFICATION_AUTHOR_ERROR.stderr.txt` |
| 作者错误 2 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_PG16_DATABASE_READONLY_STATE_VERIFICATION_AUTHOR_ERROR_2.stderr.txt` |
| 作者错误 3 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_PG16_DATABASE_READONLY_STATE_VERIFICATION_AUTHOR_ERROR_3.stderr.txt` |
| 外部账本 SHA 证据 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_PG16_DATABASE_READONLY_STATE_VERIFICATION_EXTERNAL_SHA256.txt` |
| SHA-256 清单 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_PG16_DATABASE_READONLY_STATE_VERIFICATION_SHA256.csv` |

---

最终状态：**PASS — DATABASE READ-ONLY STATE MATCHES BASELINE**

完成后立即停止。本任务不自动授权 G12、T1–T12、CartModule 切换、应用源码修改、数据库写入、Migration 或任何支付/Provider 操作。
