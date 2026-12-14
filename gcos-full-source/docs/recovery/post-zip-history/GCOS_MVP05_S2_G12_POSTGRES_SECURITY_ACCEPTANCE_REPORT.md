# GCOS MVP-05 S2 G12 PostgreSQL 安全验收报告

- 文件：`GCOS_MVP05_S2_G12_POSTGRES_SECURITY_ACCEPTANCE_REPORT.md`
- 任务编号：`GCOS-MVP05-S2-G12-POSTGRES-SECURITY-ACCEPTANCE-001`
- 授权人：GCOS 创始人
- 授权状态：**APPROVED**
- 授权原文：“批准 G12 PostgreSQL 安全验收，仅执行只读断言，不修改数据库。”
- 类型：**READ-ONLY SECURITY ACCEPTANCE**
- 目标脚本：`infrastructure/db/postgres_security_acceptance.sql`
- 最终状态：**FAIL — G12 FROZEN ASSERTION FAILED AT G12-3; DATABASE UNCHANGED**

> FAIL 表示冻结的 G12 脚本在既有隔离库中真实执行后出现了断言失败。它不表示数据库被修改，也不表示发生了写入、权限调整或对象变化。执行后核验 9/9 项证明数据库状态未改变。

---

## 一、授权和任务范围

本任务仅允许：

- 在既有隔离 PostgreSQL 测试库执行 G12 只读安全断言；
- 执行前核对容器、数据库身份、step 17 基线与 G12 文件；
- 完整静态审查 G12 是否为只读脚本；
- 执行后核验数据库状态未变化；
- 按要求生成报告和备份。

本任务明确未执行：

- T1–T12、回归测试、应用连接测试；
- CartModule 切换或任何应用源码修改；
- 任何 Migration 或 Migration Down；
- 数据库写入、GRANT/REVOKE、清理、重建或恢复；
- 生产/云端数据库连接；
- 真实支付或 Provider 操作；
- 密码轮换；
- 任何额外 SQL 验收脚本。

G12 脚本未被修改，未删除或跳过任何断言，未通过改写脚本取得 PASS。

---

## 二、数据库环境身份

证据：`A_CONTAINER_INSPECT.stdout.txt`、`A_DOCKER_SERVER.stdout.txt`、`A_DB_IDENTITY.stdout.txt`

| 项目 | 实测值 |
|---|---|
| Container | `gcos-mvp05-s2-pg16-test` |
| Container ID | `7078212b61c2e4aad78d33ab6807ae6e3ce73236500b0b1680f06bec9edf6273` |
| Image | `postgres:16.6` |
| 容器状态 | `running` |
| Docker Server | `29.9.3` |
| Database | `gcos_mvp05_s2_test` |
| 管理连接角色 / session_user | `gcos_test_admin` / `gcos_test_admin` |
| PostgreSQL | `16.6 (Debian 16.6-1.pgdg120+1)` |

结论：执行前身份与授权目标一致；未连接生产、云端或其他数据库。

---

## 三、step 17 基线与 G12 文件

证据：`A_DB_BASELINE.stdout.txt`、`A_PRECHECK_GATE.json`

### 3.1 执行前 catalog 基线

| 对象 | 基线 | 期望 |
|---|---:|---:|
| tables | 33 | 33 |
| indexes | 103 | 103 |
| constraints | 191 | 191 |
| functions | 33 | 33 |
| triggers | 9 | 9 |
| RLS tables | 21 | 21 |
| FORCE RLS tables | 21 | 21 |
| policies | 21 | 21 |

- 五个 SECURITY DEFINER Owner 均存在；
- `gcos_platform_definer_rls` 为唯一 BYPASSRLS Owner；
- 27 个 SECURITY DEFINER 函数，Owner 分布：`gcos_ops_definer=2`、`gcos_platform_definer=6`、`gcos_platform_definer_rls=8`、`gcos_public_index_definer=2`、`gcos_s1_owner=9`；
- 数据库内 `gcos_migration%` 表数：0。

### 3.2 G12 文件身份

| 项目 | 值 |
|---|---|
| 路径 | `infrastructure/db/postgres_security_acceptance.sql` |
| 大小 | 27,357 bytes |
| 行数（LF 计数） | 555 |
| SHA-256 | `335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f` |
| BOM | 无 |
| CRLF | 无 |

---

## 四、G12 SQL 完整只读审查结论

证据：`A_G12_STATIC_REVIEW.json`

审查方法不是简单关键词搜索，而是：

1. 移除 `--` 行注释与 `/* */` 块注释；
2. 移除单引号字符串字面量，避免把 `'INSERT'`、`'UPDATE'`、`'DELETE'` 等权限名误判为 DML；
3. 在剩余 SQL 上扫描语句级写入关键字；
4. 扫描动态 SQL、文件/网络/dblink、临时对象、序列推进、`pg_sleep`、advisory lock；
5. 逐块检查 6 个 `DO $$ ... $$` 块；
6. 清点所有函数调用链；
7. 单独评估脚本内 `BEGIN/COMMIT` 与外层 `BEGIN READ ONLY` 的兼容性。

结论：

| 审查项 | 结果 |
|---|---|
| 无 `INSERT/UPDATE/DELETE/MERGE` 语句 | PASS |
| 无 `CREATE/ALTER/DROP/TRUNCATE` 语句 | PASS |
| 无 `GRANT/REVOKE` 语句 | PASS |
| 无动态 SQL / `EXECUTE ... USING` / `format()` 构造 SQL | PASS |
| 无 dblink、文件读写、外部副作用函数 | PASS |
| 无临时表、序列推进、`pg_sleep`、advisory lock | PASS |
| DO 块仅执行 catalog/ACL 查询与 `RAISE EXCEPTION/NOTICE` | PASS |
| 函数调用均为只读 catalog/ACL introspection | PASS |
| 事务控制与只读保护兼容 | PASS |

脚本内函数调用包括 `to_regprocedure`、`acldefault`、`aclexplode`、`array_position`、`bool_or`、`count`、`has_function_privilege`、`has_table_privilege`、`has_column_privilege`、`has_schema_privilege`、`pg_has_role`、`unnest` 与 `COALESCE/EXISTS` 等 SQL 构造；全部为只读目录/权限查询或控制流，不产生持久状态变化。

`INSERT`/`UPDATE`/`DELETE` 文本只作为权限名字面量出现在 `has_table_privilege` 的正反矩阵中，不是 DML 语句。

脚本含：

```sql
BEGIN;
...
COMMIT;
```

该事务控制与外层 `BEGIN READ ONLY` 兼容：

- 内层 `BEGIN` 在已有事务中仅产生 `WARNING: there is already a transaction in progress`，不改变只读属性；
- `COMMIT` 结束只读事务，不产生状态变化；
- 本次执行在 G12-3 失败，`COMMIT` 未到达，连接退出后事务回滚。

---

## 五、G12 执行方式与原始结果

证据：`B_G12_EXECUTION.log`、`B_G12_EXECUTION.stdout.txt`、`B_G12_EXECUTION.stderr.txt`、`B_G12_RESULT.json`

执行保护：

```sql
BEGIN READ ONLY;
SET LOCAL statement_timeout = '60s';
```

随后原样送入 G12 文件内容，使用 `psql -X -v ON_ERROR_STOP=1`，未修改脚本、未删除断言、未跳过检查。

### 5.1 原始 stdout

```text
BEGIN
SET
BEGIN
DO
DO
```

### 5.2 原始 stderr

```text
WARNING:  there is already a transaction in progress
ERROR:  FAIL: gcos_test_admin has MEMBER/USAGE on a high-privilege Owner
CONTEXT:  PL/pgSQL function inline_code_block line 50 at RAISE
```

### 5.3 退出码

`3`

---

## 六、每项安全断言结果

| 断言组 | 内容 | 结果 |
|---|---|---|
| G12-1 | 27 个 SECURITY DEFINER 函数集合、非 DEFINER 支撑函数、Owner 映射、非 SUPERUSER Owner | **PASS** |
| G12-2 | PUBLIC/gcos_test_app EXECUTE=0、gcos_app 21/6 正反 ACL、27 个 search_path、两项 Owner 嵌套 EXECUTE | **PASS** |
| G12-3 | 五个 Owner 属性、显式成员关系、`pg_has_role(MEMBER/USAGE)` 检查 | **FAIL** |
| G12-4 | 表权限、列级 SELECT、schema USAGE/CREATE 边界 | 未执行（ON_ERROR_STOP 在 G12-3 停止） |
| G12-5 | RLS/FORCE、policies、公开索引表无 RLS、两个索引触发器边界 | 未执行（ON_ERROR_STOP 在 G12-3 停止） |
| 最终 NOTICE | `G12 ACCEPTANCE: PASS ...` | 未执行 |

G12-3 内部细节：

- Owner 属性检查：通过；
- `pg_auth_members` 显式成员关系检查：通过（0 行）；
- `pg_has_role('gcos_test_admin', owner, 'MEMBER')` 检查：失败。

---

## 七、失败诊断

证据：`C_POST_MEMBERSHIP_DIAGNOSIS.stdout.txt`、`C_POSTCHECK_RESULT.json`

只读诊断结果：

| 项目 | 值 |
|---|---|
| 显式 `pg_auth_members` 相关行 | 0 |
| `gcos_test_admin.rolsuper` | true |
| `pg_has_role('gcos_test_admin','gcos_s1_owner','MEMBER')` | true |
| `pg_has_role('gcos_test_admin','gcos_s1_owner','USAGE')` | true |
| `pg_has_role('gcos_test_app','gcos_s1_owner','MEMBER')` | false |
| `pg_has_role('gcos_app','gcos_s1_owner','MEMBER')` | false |

结论：

- 数据库中没有向 `gcos_test_admin` 显式 GRANT 任何 Owner 成员关系；
- PostgreSQL 对 SUPERUSER 在 `pg_has_role(..., 'MEMBER'/'USAGE')` 中返回 true，属于超级用户隐式语义；
- `gcos_test_admin` 是预期的迁移管理员/SUPERUSER，不是应用运行时账户；
- 冻结 G12 脚本对 `gcos_test_admin` 写了字面 false 期望，因此脚本在真实 SUPERUSER 管理账户下失败；
- 本任务未被授权修改 G12、降低 `gcos_test_admin` 权限、创建替代账户或改写断言，因此如实报告 FAIL，等待创始人决策。

---

## 八、执行前后 catalog 对比与数据库未变更证据

证据：`A_DB_BASELINE.stdout.txt`、`C_POST_BASELINE.stdout.txt`、`C_POST_DEFINER_MATRIX.stdout.txt`、`C_POSTCHECK_RESULT.json`

| 项目 | 执行前 | 执行后 | 结果 |
|---|---:|---:|---|
| tables | 33 | 33 | 未变 |
| indexes | 103 | 103 | 未变 |
| constraints | 191 | 191 | 未变 |
| functions | 33 | 33 | 未变 |
| triggers | 9 | 9 | 未变 |
| RLS tables | 21 | 21 | 未变 |
| FORCE RLS tables | 21 | 21 | 未变 |
| policies | 21 | 21 | 未变 |
| `gcos_migration%` tables | 0 | 0 | 未变 |

执行后核验 9/9 PASS：

- 数据库身份未变；
- catalog 计数未变；
- 五个 Owner 属性未变；
- 27 个 DEFINER 函数数量与 Owner 分布未变；
- 27 个函数 Owner/ACL/search_path 完整矩阵未变；
- 显式 Owner 成员关系仍为 0；
- RLS/FORCE 与 policy 未变；
- 未新增 Migration 记录或对象；
- 未发生数据写入或权限修改。

---

## 九、全部失败与异常

1. **G12-3 冻结断言失败**
   - 错误：`FAIL: gcos_test_admin has MEMBER/USAGE on a high-privilege Owner`
   - 退出码：3；
   - 原始日志：`B_G12_EXECUTION.stderr.txt`；
   - 诊断：`C_POST_MEMBERSHIP_DIAGNOSIS.stdout.txt`；
   - 处置：未改脚本、未改数据库、未重试、未跳过断言。

2. **阶段 A 静态审查比较器误判**
   - 初版把 `BEGIN;` / `COMMIT;` 与已去分号的期望值直接比较，导致一次 false FAIL；
   - 原始误判：`A_PRECHECK_GATE_INITIAL_FALSE_FAIL.json`；
   - 处置：修正比较器后阶段 A PASS；脚本本身未被修改。

除上述两项外，本任务没有数据库执行错误、没有写入异常、没有对象变化。

---

## 十、证据索引

证据目录：

`GCOS_BACKUP_SYSTEM/GCOS_MVP05_S2_G12_POSTGRES_SECURITY_ACCEPTANCE_001/`

包含：

- `A_*`：执行前身份、基线、G12 文件信息、静态只读审查；
- `B_G12_EXECUTION.*`：完整 G12 原始 stdout/stderr/退出码/日志；
- `C_*`：执行后未变更核验、成员关系诊断、完整函数矩阵；
- 初版静态比较器 false-fail 原始文件。

本任务 SHA 清单：`GCOS_BACKUP_SYSTEM/GCOS_MVP05_S2_G12_POSTGRES_SECURITY_ACCEPTANCE_SHA256.csv`

---

## 十一、最终状态

**FAIL — G12 FROZEN ASSERTION FAILED AT G12-3; DATABASE UNCHANGED**

含义：

- G12 已在只读事务保护下真实执行；
- G12-1、G12-2 PASS；G12-3 因 `gcos_test_admin` 超管隐式成员语义失败；G12-4/G12-5 未执行；
- 没有修改数据库、没有权限变更、没有对象变化；
- 未通过改写脚本或跳过断言取得 PASS；
- 需要创始人决定如何处置冻结 G12 对 SUPERUSER 管理账户的期望，本任务不擅自修改脚本或数据库。

完成后立即停止，等待创始人下一阶段指令。
