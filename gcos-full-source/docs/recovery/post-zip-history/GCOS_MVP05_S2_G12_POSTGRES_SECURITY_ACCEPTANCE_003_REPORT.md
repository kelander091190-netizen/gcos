# GCOS MVP-05 S2 G12 PostgreSQL 安全验收报告（G12-003）

- 报告文件：`docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_POSTGRES_SECURITY_ACCEPTANCE_003_REPORT.md`
- 任务编号：`GCOS-MVP05-S2-G12-POSTGRES-SECURITY-ACCEPTANCE-003`
- 任务类型：AUTHORIZED FULL G12 EXECUTION — READ-ONLY ASSERTION SUITE
- 授权状态：APPROVED（创始人正式批准执行 G12-003）
- 执行日期：2026-11-29
- 执行时间：2026-11-29 16:36:51 – 16:36:52 +0800（1 秒）
- 最终状态：**PASS — G12-1 至 G12-5 全部通过；执行前后数据库状态一致**

> 本报告只证明在创始人批准的隔离 PostgreSQL 16.6 环境中，冻结版 G12 安全验收脚本完整执行一次并通过，且执行前后 Catalog 状态无差异。不授权、不执行 T1–T12、CartModule 切换、应用源码修改、Migration、数据库写入或生产连接。

---

## 一、执行前容器与数据库身份核验

| 项目 | 基线 / 预期 | 实测 | 结果 |
|---|---|---|---|
| Docker 容器 | `gcos-mvp05-s2-pg16-test` | 同名 | PASS |
| Container ID | `7078212b61c2e4aad78d33ab6807ae6e3ce73236500b0b1680f06bec9edf6273` | 一致 | PASS |
| 容器状态 | running / healthy / ExitCode 0 | `running` / `healthy` / `0` | PASS |
| 镜像 | `postgres:16.6` | `postgres:16.6`，Image ID `sha256:557fea37a744…` | PASS |
| 镜像 Digest | `postgres@sha256:557fea37…` | 一致 | PASS |
| 端口 | `127.0.0.1:55432` | `5432/tcp -> 127.0.0.1:55432` | PASS |
| 数据卷 | `gcos-mvp05-s2-pg16-test-data` | local，RW 挂载 `/var/lib/postgresql/data` | PASS |
| 环境绑定 | `/docker-entrypoint-initdb.d` | 只读绑定，未修改 | PASS |

执行前连接身份：

| 字段 | 实测 | 结果 |
|---|---|---|
| `current_database()` | `gcos_mvp05_s2_test` | PASS |
| `current_user` | `gcos_test_admin` | PASS |
| `session_user` | `gcos_test_admin` | PASS |
| `version()` | `PostgreSQL 16.6 (Debian 16.6-1.pgdg120+1) ... 64-bit` | PASS |
| `pg_is_in_recovery()` | `f` | PASS |

强制只读会话验证：在 psql 会话设置 `PGOPTIONS=-c default_transaction_read_only=on` 后，`SHOW transaction_read_only` 返回 `on`；`BEGIN; SHOW transaction_read_only; COMMIT;` 中也返回 `on`。因此 G12 脚本内的普通 `BEGIN;` 在数据库层被强制为只读事务。

---

## 二、G12 冻结文件 SHA 与静态审查

| 项目 | 结果 |
|---|---|
| 文件 | `infrastructure/db/postgres_security_acceptance.sql` |
| SHA-256 | `aed3710037d70d5a4e280c0224512b0f1c45c02264ce16fac046191b4d61e344` |
| 冻结基线 | 一致 |
| 大小 | 34,963 字节 |
| 行数 | 770 行 |
| 章节 | G12-1、G12-2、G12-3、G12-4、G12-5 全部存在 |

静态审查在剥离 `--` 注释和字符串字面量后进行：

| 检查项 | 结果 |
|---|---|
| `DO $$` 块 | 6（5 个验收块 + 1 个最终 PASS NOTICE 块） |
| `BEGIN;` / `COMMIT;` | 各 1 |
| `RAISE EXCEPTION` | 42 |
| `RAISE NOTICE` | 1 |
| INSERT / UPDATE / DELETE / TRUNCATE | 0 |
| CREATE / ALTER / DROP | 0 |
| GRANT / REVOKE | 0 |
| COPY / VACUUM / ANALYZE / CLUSTER / REINDEX / REFRESH | 0 |
| SET ROLE / LOCK TABLE / COMMENT ON / SECURITY LABEL | 0 |

结论：正式 G12 文件仍是只读断言脚本，未包含 DDL、DML、权限变更或角色切换语句。

---

## 三、执行前数据库状态快照

复用已冻结的只读核验脚本：

`docs/recovery/post-zip-history/GCOS_MVP05_S2_PG16_DATABASE_READONLY_STATE_VERIFICATION.sql`

| 项目 | 结果 |
|---|---|
| 事务 | `BEGIN READ ONLY;` … `COMMIT;` |
| `transaction_read_only` | `on` |
| stdout 行数 | 515 |
| stderr | 空 |
| 退出码 | 0 |
| 对象计数 | Tables 33；Indexes 103；Constraints 191；Functions 33；Triggers 9 |
| RLS 计数 | RLS enabled 21；FORCE RLS 21；Policies 21 |
| 数据库内 `gcos_migration%` 表 | 0 |

该快照已保存为执行前基线证据。

---

## 四、G12 完整执行结果

执行命令经脱敏记录于 `GCOS_MVP05_S2_G12_POSTGRES_SECURITY_ACCEPTANCE_003_G12.meta.txt`；凭证只从容器内既有 `db.env` 读取并使用 shell 变量传递，未输出明文密码或连接串。

| 项目 | 结果 |
|---|---|
| 执行次数 | 1 次成功执行 |
| 开始时间 | 2026-11-29 16:36:51 +0800 |
| 结束时间 | 2026-11-29 16:36:52 +0800 |
| 耗时 | 1 秒 |
| 退出码 | 0 |
| stdout | `BEGIN`、6 × `DO`、`COMMIT` |
| stderr | `NOTICE: G12 ACCEPTANCE: PASS — 27 DEFINER functions, 5 Owners, column-level SELECT and RLS boundaries verified` |
| G12-1 | PASS — 27 个 SECURITY DEFINER 函数集合与 Owner 映射 |
| G12-2 | PASS — ACL、有效 EXECUTE、proconfig 与嵌套授权 |
| G12-3 | PASS — Owner 属性、admin SUPERUSER、runtime 属性、递归显式成员路径 |
| G12-4 | PASS — 表权限、列权限、schema 权限边界 |
| G12-5 | PASS — RLS、policies、public index trigger 边界 |

无 `FAIL:` 异常，无 SQLSTATE `55000`，无 psql 错误输出。

---

## 五、执行后数据库状态对照

| 项目 | 结果 |
|---|---|
| 执行后快照退出码 | 0 |
| 执行后 stdout | 515 行 |
| 执行后 stderr | 空 |
| `diff -u` 退出码 | 0 |
| 差异内容 | 0 行 |

执行前后快照完全一致，证明 G12 执行未改变数据库 Catalog 状态。

执行后容器只读复核：

| 项目 | 实测 |
|---|---|
| Container ID | `7078212b61c2e4aad78d33ab6807ae6e3ce73236500b0b1680f06bec9edf6273` |
| 状态 | `running` |
| Health | `healthy` |
| ExitCode | `0` |

---

## 六、作者错误与处置

首次尝试执行 G12 时，shell 输入重定向路径误写为 `../../infrastructure/db/postgres_security_acceptance.sql`。从 `docs/recovery/post-zip-history` 出发正确路径应为 `../../../infrastructure/db/postgres_security_acceptance.sql`。

Bash 在启动 `docker exec` / `psql` 之前即因无法打开输入文件而失败，因此该次尝试**没有建立数据库连接，也没有执行任何 G12 断言，更没有改变数据库状态**。作者错误原始 stderr 与说明已保存为 `GCOS_MVP05_S2_G12_POSTGRES_SECURITY_ACCEPTANCE_003_G12_AUTHOR_ERROR.txt`。

随后仅以正确路径重新执行一次成功 G12，即第四节记录的执行。该错误是命令路径作者错误，不是 G12 断言失败。

---

## 七、实际执行与未执行操作

### 已执行

- 容器、镜像、数据卷、端口和数据库身份只读核验；
- G12 SHA-256、字节数、行数与静态只读断言审查；
- 会话级 `default_transaction_read_only=on` 强制只读验证；
- 执行前 `BEGIN READ ONLY` 数据库状态快照；
- 冻结版 G12-1 至 G12-5 完整执行一次；
- 执行后只读快照与逐行 diff；
- 执行后容器状态只读复核；
- 证据文件、SHA-256 清单、报告与非破坏性备份。

### 未执行

- T1–T12 PostgreSQL 集成测试；
- CartModule 切换、应用源码修改、应用发布；
- Migration Up/Down；
- INSERT/UPDATE/DELETE/TRUNCATE、CREATE/ALTER/DROP、GRANT/REVOKE；
- 角色、密码、权限、Owner 或配置修改；
- 容器重启、停止、重建或数据卷修改；
- 生产数据库连接；
- 明文凭证输出。

---

## 八、风险与边界

1. 本次 PASS 仅适用于隔离库 `gcos_mvp05_s2_test`、容器 `gcos-mvp05-s2-pg16-test` 与冻结 SHA `aed371…` 的 G12 脚本。
2. `gcos_test_admin` 为 SUPERUSER 是迁移管理员基线；G12-3 的 runtime 安全断言只针对 `gcos_app` 与 `gcos_test_app`。
3. 2026-11-29 的容器曾因 Docker Desktop/Engine 重启退出一次，已完成启动恢复、Crash Recovery、只读状态核验和本轮 G12；本报告不扩展到生产环境。
4. G12 PASS 不等于应用集成 PASS，也不自动授权 T1–T12 或任何写操作。后续阶段必须另行提交并获得创始人批准。

---

## 九、收尾永久备份

按 `GCOS-PERMANENT-BACKUP-POLICY-001`，以 `RUN_BACKUP.cmd` 的等价命令执行非破坏性全量备份（`--no-prune`）：

| 项目 | 结果 |
|---|---|
| Backup ID | `GCOS_BACKUP_20261129_163807` |
| 路径 | `<BACKUP_ROOT>\GCOS_BACKUP_20261129_163807` |
| 文件数 | 3,591 |
| 总字节 | 250,045,314 |
| ZIP 数 | 13 |
| CRC | PASS |
| 恢复抽样 | 12/12 验证通过，无 mismatch |
| 缺失文件 | 0 |
| Prune | SKIPPED / NON_DESTRUCTIVE，deleted 0 |
| 备份后 verify | PASS — checked 3,591，mismatches 0，generated_checked 7，generated_mismatches 0，关键文件全部存在 |

未删除任何历史备份；`<BACKUP_ROOT>` 中非本备份系统创建的文件未改动。

---

## 十、证据文件与 SHA-256 清单

| 类型 | 路径 |
|---|---|
| 本报告 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_POSTGRES_SECURITY_ACCEPTANCE_003_REPORT.md` |
| 执行前身份证据 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_POSTGRES_SECURITY_ACCEPTANCE_003_PREFLIGHT_IDENTITY.txt` |
| 静态审查证据 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_POSTGRES_SECURITY_ACCEPTANCE_003_STATIC_REVIEW.txt` |
| 执行前快照 stdout | `docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_POSTGRES_SECURITY_ACCEPTANCE_003_PRE_SNAPSHOT.stdout.txt` |
| 执行前快照 stderr | `docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_POSTGRES_SECURITY_ACCEPTANCE_003_PRE_SNAPSHOT.stderr.txt` |
| 执行前快照 exit | `docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_POSTGRES_SECURITY_ACCEPTANCE_003_PRE_SNAPSHOT.exit` |
| G12 stdout | `docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_POSTGRES_SECURITY_ACCEPTANCE_003_G12.stdout.txt` |
| G12 stderr | `docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_POSTGRES_SECURITY_ACCEPTANCE_003_G12.stderr.txt` |
| G12 meta | `docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_POSTGRES_SECURITY_ACCEPTANCE_003_G12.meta.txt` |
| 作者错误证据 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_POSTGRES_SECURITY_ACCEPTANCE_003_G12_AUTHOR_ERROR.txt` |
| 执行后快照 stdout | `docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_POSTGRES_SECURITY_ACCEPTANCE_003_POST_SNAPSHOT.stdout.txt` |
| 执行后快照 stderr | `docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_POSTGRES_SECURITY_ACCEPTANCE_003_POST_SNAPSHOT.stderr.txt` |
| 执行后快照 exit | `docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_POSTGRES_SECURITY_ACCEPTANCE_003_POST_SNAPSHOT.exit` |
| 快照差异 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_POSTGRES_SECURITY_ACCEPTANCE_003_SNAPSHOT_DIFF.txt` |
| 执行后容器状态 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_POSTGRES_SECURITY_ACCEPTANCE_003_POST_CONTAINER.txt` |
| 收尾备份证据 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_POSTGRES_SECURITY_ACCEPTANCE_003_BACKUP.txt` |
| SHA-256 清单 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_POSTGRES_SECURITY_ACCEPTANCE_003_SHA256.csv` |

---

最终状态：**PASS — G12-1 至 G12-5 全部通过；数据库状态未变化**

完成后立即停止。本任务不自动授权 T1–T12、CartModule 切换、应用源码修改、数据库写入、Migration 或任何支付/Provider 操作。
