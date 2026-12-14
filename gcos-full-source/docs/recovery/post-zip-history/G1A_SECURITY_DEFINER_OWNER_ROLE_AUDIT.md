# G1A — SECURITY DEFINER Owner 角色与成员关系只读审计报告

- 文件：`G1A_SECURITY_DEFINER_OWNER_ROLE_AUDIT.md`
- 任务：`GCOS-MVP05-S2-G1A-SECURITY-DEFINER-OWNER-ROLE-READINESS-AUDIT-001`
- 日期：2026-11-28
- 前置任务：G1 — READ-ONLY POSTGRES ENVIRONMENT INSPECTION
- 类型：READ-ONLY POSTGRESQL ROLE AND MEMBERSHIP AUDIT
- 授权状态：本任务范围内只读检查
- 目标：补充核验当前 PostgreSQL 实例中 0015 所涉及的五个 SECURITY DEFINER Owner 角色及其成员关系，为后续 B 阶段授权提供完整角色状态证据。
- 最终状态：**PASS — OWNER ROLE STATE VERIFIED**

> 本 PASS 仅表示当前实例级角色状态核验完成。它不表示 Migration 已通过，不表示 B 阶段已获授权，不表示 G12/T1–T12 已执行。

---

## 一、授权范围与遵守情况

### 1.1 允许事项

- 使用 G1 已确认的隔离 PostgreSQL 测试容器和数据库；
- 使用现有 `gcos_test_admin` 连接配置进行只读角色目录检查；
- 查询 `pg_roles`、`pg_auth_members`、`pg_shdepend` 等系统目录；
- 只读检查五个指定 Owner 角色及属性；
- 只读检查角色成员关系、继承关系及管理员选项；
- 只读读取 0015 Up、26E 最终矩阵、26H 审计报告；
- 生成本轮审计报告及 SHA-256 清单。

### 1.2 只读会话验证

数据库会话已设置并验证：

```text
SET default_transaction_read_only = on;
SELECT current_setting('default_transaction_read_only');
```

结果：

```text
READ_ONLY_SESSION|on
```

所有 SQL 均为目录只读查询。

### 1.3 禁止事项遵守

| 禁止事项 | 本轮状态 |
|---|---|
| SQL 写操作或 DDL | 未执行 |
| Migration 0001–0015 | 未执行 |
| G12 / T1–T12 | 未执行 |
| CREATE/ALTER/DROP ROLE | 未执行 |
| GRANT / REVOKE | 未执行 |
| SET ROLE | 未执行 |
| 修改密码、环境变量、连接配置 | 未执行 |
| 启动/停止/重启/重建容器 | 未执行 |
| 修改数据卷 | 未执行 |
| 切换 CartModule | 未执行 |
| 修改源码、Migration、账本、历史报告 | 未执行 |
| 修改/删除/清理备份 | 未执行 |
| 输出明文密码 | 未执行 |

---

## 二、检查时间与目标实例标识

| 项目 | 值 |
|---|---|
| 首次只读审计开始 | `2026-11-28T07:45:07Z` |
| 修正后审计开始 | `2026-11-28T07:45:15Z` |
| `pg_shdepend` 补充查询 | `2026-11-28T07:45:23Z` — `2026-11-28T07:45:24Z` |
| 目标容器 | `gcos-mvp05-s2-pg16-test` |
| 目标数据库 | `gcos_mvp05_s2_test` |
| 连接角色 | `gcos_test_admin` |
| 凭证来源 | 容器内 `/docker-entrypoint-initdb.d/db.env`，来自只读 bind mount |
| PostgreSQL 版本 | `PostgreSQL 16.6 (Debian 16.6-1.pgdg120+1) on x86_64-pc-linux-gnu, compiled by gcc (Debian 12.2.0-14) 12.2.0, 64-bit` |
| 作用域 | PostgreSQL 实例级角色目录，不限当前数据库 schema |

---

## 三、五个 Owner 完整属性表

当前实例中五个指定 Owner 均不存在。角色不存在是本阶段预期状态，因为 G1 已确认 `public` schema 为空且 0001–0015 Migration 均未执行。

| Owner | 是否存在 | LOGIN | SUPERUSER | CREATEDB | CREATEROLE | REPLICATION | BYPASSRLS | INHERIT | CONNECTION LIMIT | VALID UNTIL |
|---|---|---|---|---|---|---|---|---|---|---|
| `gcos_platform_definer_rls` | false | N/A | N/A | N/A | N/A | N/A | N/A | N/A | N/A | N/A |
| `gcos_platform_definer` | false | N/A | N/A | N/A | N/A | N/A | N/A | N/A | N/A | N/A |
| `gcos_ops_definer` | false | N/A | N/A | N/A | N/A | N/A | N/A | N/A | N/A | N/A |
| `gcos_public_index_definer` | false | N/A | N/A | N/A | N/A | N/A | N/A | N/A | N/A | N/A |
| `gcos_s1_owner` | false | N/A | N/A | N/A | N/A | N/A | N/A | N/A | N/A | N/A |

判定：

- 未发现任何 Owner 以错误属性存在；
- 未发现任何 Owner 已被创建为 LOGIN、SUPERUSER、CREATEDB、CREATEROLE、REPLICATION 或错误 BYPASSRLS 状态；
- 由于角色不存在，当前没有可核验的属性偏差；
- 不得为了让检查通过而创建这些角色。

---

## 四、角色成员关系明细

### 4.1 `pg_auth_members` 查询结果

| role | member | admin | inherit | set | 判定 |
|---|---|---|---|---|---|
| `pg_read_all_settings` | `pg_monitor` | false | true | true | PostgreSQL 内置默认关系 |
| `pg_read_all_stats` | `pg_monitor` | false | true | true | PostgreSQL 内置默认关系 |
| `pg_stat_scan_tables` | `pg_monitor` | false | true | true | PostgreSQL 内置默认关系 |

### 4.2 GCOS Owner 相关成员关系

| 检查项 | 结果 |
|---|---|
| 五个 Owner 是否被任何 LOGIN 角色直接或间接继承 | 未发现 |
| 是否存在 `gcos_app` 成为 Owner 成员 | 未发现；`gcos_app` 角色当前不存在 |
| 是否存在 `gcos_test_app` 成为 Owner 成员 | 未发现 |
| 是否存在 `gcos_test_admin` 成为 Owner 成员 | 未发现 |
| 是否存在 Owner 之间未经设计批准的成员关系 | 未发现；Owner 当前均不存在 |
| 是否存在 Owner 拥有其他角色 | 未发现 |
| 是否存在临时 GRANT/REVOKE/SET ROLE 痕迹 | 本轮未执行，目录中也未发现相关 Owner 成员关系 |

### 4.3 `pg_shdepend` 角色依赖

| role | deptype | count | 判定 |
|---|---|---:|---|
| `gcos_test_app` | `o` | 1 | 与 23 号报告一致：`gcos_mvp05_s2_test` 数据库 owner 为 `gcos_test_app` |
| 五个 Owner 相关引用 | — | 0 | 未发现 Owner 对象依赖 |

---

## 五、实例级 SUPERUSER、BYPASSRLS 与 GCOS 相关登录角色

### 5.1 SUPERUSER 角色

| 角色 | LOGIN | BYPASSRLS | 判定 |
|---|---|---|---|
| `gcos_test_admin` | true | true | 已知迁移/DBA 管理角色；来自隔离测试环境设计，不是 0015 Owner，也不是运行时应用角色 |

未发现其他 SUPERUSER 角色。

### 5.2 BYPASSRLS 角色

| 角色 | LOGIN | SUPERUSER | 判定 |
|---|---|---|---|
| `gcos_test_admin` | true | true | 已知迁移/DBA 管理角色；其 BYPASSRLS 不用于 GCOS 运行时应用连接 |

未发现其他显式 `rolbypassrls=true` 角色。

说明：

- 冻结设计允许 `gcos_platform_definer_rls` 在 0015 执行后成为唯一 BYPASSRLS Owner；
- 当前该 Owner 尚未创建；
- `gcos_test_admin` 是迁移/DBA 管理身份，不是冻结 Owner 矩阵成员；
- 其存在与 26A/23/24 号历史设计一致，不构成意外权限提升。

### 5.3 GCOS 相关登录角色

| 角色 | 是否存在 | LOGIN | SUPERUSER | BYPASSRLS | CREATEROLE | 判定 |
|---|---|---|---|---|---|---|
| `gcos_test_admin` | true | true | true | true | true | 已知迁移/DBA 管理角色 |
| `gcos_test_app` | true | true | false | false | false | 23 号环境测试库 owner/引擎测试账户 |
| `gcos_app` | false | N/A | N/A | N/A | N/A | 预期：0001 尚未执行，0015 前置要求尚未满足 |

未发现其他名称以 `gcos` 开头的可登录角色。

---

## 六、与 0015 Up、26E 矩阵、26H 报告的逐项对照

### 6.1 冻结设计基准

| Owner | 冻结属性 | 当前实际 | 对照结论 |
|---|---|---|---|
| `gcos_platform_definer_rls` | NOLOGIN / NOSUPERUSER / BYPASSRLS / NOINHERIT / NOCREATEDB / NOCREATEROLE / NOREPLICATION | 不存在 | 预期：0015 Up 尚未执行；0015 将创建该角色 |
| `gcos_platform_definer` | NOLOGIN / NOSUPERUSER / NOBYPASSRLS / NOINHERIT / NOCREATEDB / NOCREATEROLE / NOREPLICATION | 不存在 | 预期：0015 Up 尚未执行；0015 将创建该角色 |
| `gcos_ops_definer` | NOLOGIN / NOSUPERUSER / NOBYPASSRLS / NOINHERIT / NOCREATEDB / NOCREATEROLE / NOREPLICATION | 不存在 | 预期：0015 Up 尚未执行；0015 将创建该角色 |
| `gcos_public_index_definer` | NOLOGIN / NOSUPERUSER / NOBYPASSRLS / NOINHERIT / NOCREATEDB / NOCREATEROLE / NOREPLICATION | 不存在 | 预期：0015 Up 尚未执行；0015 将创建该角色 |
| `gcos_s1_owner` | NOLOGIN / NOSUPERUSER / NOBYPASSRLS / NOINHERIT / NOCREATEDB / NOCREATEROLE / NOREPLICATION | 不存在 | 预期：必须由 0013 创建；当前 0013 未执行 |

### 6.2 0015 Up 前置条件对照

0015 Up 第 30–94 行规定：

- 若 `gcos_platform_definer_rls` 不存在，则 0015 创建 BYPASSRLS Owner；
- 若 `gcos_platform_definer`、`gcos_ops_definer`、`gcos_public_index_definer` 不存在，则 0015 以 NOBYPASSRLS 创建；
- 若 `gcos_s1_owner` 不存在，则 0015 抛出前置失败，要求其必须由 0013 创建；
- 若 `gcos_app` 不存在，则 0015 抛出前置失败；
- 若 `gcos_test_app` 不存在，则 0015 抛出前置失败；
- 角色属性不符时 fail-closed。

当前实际：

| 前置 | 当前状态 | 影响 |
|---|---|---|
| 四个可由 0015 创建的 Owner | 不存在 | 正常；0015 可创建 |
| `gcos_s1_owner` 由 0013 创建 | 不存在 | 正常；B 阶段必须先执行 0013 |
| `gcos_app` 由 0001 创建 | 不存在 | 正常；B 阶段必须先执行 0001 |
| `gcos_test_app` 已存在 | true | 满足 |
| Owner 属性无意外偏差 | 未发现 | 满足当前阶段要求 |

### 6.3 与 G1 结论的关系

G1 已确认：

- public schema 为空；
- 0 张业务表、0 个函数、0 个约束、0 个索引；
- `gcos_app` 不存在；
- 未发现 Migration 执行记录；
- 未发现 24 号失败残留。

G1A 从实例级角色目录补充确认：

- 五个 Owner 不存在；
- 没有 Owner 成员关系异常；
- 没有意外 BYPASSRLS Owner；
- 只有已知 `gcos_test_admin` 具备 SUPERUSER/BYPASSRLS；
- 当前状态与“0001–0015 尚未执行”一致。

---

## 七、异常、限制与未核验项目

### 7.1 只读查询执行中的错误

本轮首次查询出现两处只读 SQL 语法/类型错误，均未改变数据库状态：

| 日志 | 错误 | 处理 |
|---|---|---|
| `G1A_READ_ONLY_OWNER_ROLE_AUDIT.log` | `missing FROM-clause entry for table "r"` | 记录为失败尝试；修正别名后重跑 |
| `G1A_READ_ONLY_OWNER_ROLE_AUDIT_FINAL.log` | `operator is not unique: text || "char"` | 记录为失败尝试；对 `deptype` 显式 `::text` 后补充查询成功 |

两处错误均发生在 `SET default_transaction_read_only = on` 后的只读会话中，未执行任何写操作、DDL、GRANT、REVOKE 或角色变更。

### 7.2 角色不存在清单

| 角色 | 状态 | 判定 |
|---|---|---|
| `gcos_platform_definer_rls` | 不存在 | 预期；0015 执行前 |
| `gcos_platform_definer` | 不存在 | 预期；0015 执行前 |
| `gcos_ops_definer` | 不存在 | 预期；0015 执行前 |
| `gcos_public_index_definer` | 不存在 | 预期；0015 执行前 |
| `gcos_s1_owner` | 不存在 | 预期；0013 执行前 |
| `gcos_app` | 不存在 | 预期；0001 执行前 |

角色不存在未自动判定为缺陷；按 0015 Up 前置设计和 G1 的空库状态判断，这是当前阶段的正常前置状态。

### 7.3 属性或成员关系异常清单

- Owner 属性异常：未发现；
- Owner 成员关系异常：未发现；
- 应用角色继承 Owner：未发现；
- Owner 之间未经设计批准成员关系：未发现；
- 意外 BYPASSRLS Owner：未发现；
- 意外 SUPERUSER Owner：未发现。

### 7.4 未核验项目

| 项目 | 状态 | 原因 |
|---|---|---|
| 明文密码值 | NOT INSPECTED | 授权禁止 |
| 0015 执行后 Owner 实际属性 | NOT RUN | Migration 未授权 |
| 0015 执行后成员关系 | NOT RUN | Migration 未授权 |
| `gcos_app` 连接能力 | NOT VERIFIABLE | `gcos_app` 当前不存在；属于 G5 |
| 应用源码默认密码回退状态 | NOT INSPECTED | 本任务范围是实例级角色审计 |
| 其他数据库或实例 | NOT INSPECTED | 授权仅限指定隔离测试环境 |

---

## 八、对 B 阶段执行准备的影响

从角色状态角度看，当前环境具备进入 B 阶段的准备条件：

- 没有 Owner 被提前创建为错误权限角色；
- 没有应用角色继承 Owner；
- 没有意外 BYPASSRLS/SUPERUSER Owner；
- 没有 Owner 间未批准成员关系；
- 没有需要先修复的角色异常；
- 当前空库状态与完整 17 步 UP 执行前状态一致。

若创始人批准 B：

- 必须按账本 step_order 1–17 执行；
- 0001 将创建 `gcos_app`；
- 0013 将创建 `gcos_s1_owner`；
- 0015 将创建其余四个 Owner 并校核全部五个 Owner 属性；
- 不得在 B 前手动创建任何 Owner；
- 不得通过临时 GRANT/REVOKE 修饰角色状态。

本结论不构成 B 阶段授权。

---

## 九、证据日志与 SHA-256

| 文件 | 大小(bytes) | 行数 | SHA-256 |
|---|---:|---:|---|
| `GCOS_BACKUP_SYSTEM/G1A_READ_ONLY_OWNER_ROLE_AUDIT.log` | 714 | 15 | `14d026a4fe856d184502a4880db15ed9edec99efeda6f607e9c7612346403f27` |
| `GCOS_BACKUP_SYSTEM/G1A_READ_ONLY_OWNER_ROLE_AUDIT_FINAL.log` | 1,700 | 30 | `adbc3d5842a41db28575701e19d37a97b76dd473eb22a3662fcdee5687001607` |
| `GCOS_BACKUP_SYSTEM/G1A_READ_ONLY_OWNER_ROLE_AUDIT_SHDEP.log` | 382 | 10 | `fa187685c07d9600dfdf3bc3938448ea5d1ebf9494b01f6a8ac8af7d4dd3a689` |

新增交付：

1. `docs/recovery/post-zip-history/G1A_SECURITY_DEFINER_OWNER_ROLE_AUDIT.md`
2. `GCOS_BACKUP_SYSTEM/G1A_SECURITY_DEFINER_OWNER_ROLE_SHA256.csv`

新增文件 SHA-256 以 CSV 为准；CSV 自引用按既有规则留空。

---

## 十、最终状态

**PASS — OWNER ROLE STATE VERIFIED**

该状态仅表示：

- 五个 Owner 角色当前状态已按实例级目录核验；
- 成员关系、SUPERUSER/BYPASSRLS、GCOS 相关登录角色已核验；
- 与 0015 Up、26E 矩阵、26H 冻结设计逐项对照完成；
- 未发现阻断 B 阶段准备的意外角色属性或成员关系。

该状态不表示：

- Migration 已执行；
- G12 已通过；
- T1–T12 已通过；
- B 阶段已授权；
- 应用连接已验证；
- CartModule 已切换。

---

## 十一、最终停止条件

完成本任务后立即停止。

- 不执行 Migration；
- 不执行 G12 或 T1–T12；
- 不修改数据库角色或任何其他数据库状态；
- 不修改密码、环境变量或连接配置；
- 不操作容器、数据卷或备份；
- 等待创始人下一步授权。

**AUTHORIZATION: READ-ONLY OWNER ROLE AUDIT ONLY. NO DATABASE WRITE OR MIGRATION EXECUTION AUTHORIZED.**
