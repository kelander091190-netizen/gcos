# GCOS Credgen PostgreSQL 只读环境核验 B — 最终报告

- 任务编号：`GCOS-MVP05-S2-CREDGEN-POSTGRES-READONLY-VERIFICATION-B`
- 任务性质：`AUTHORIZED READ-ONLY ENVIRONMENT VERIFICATION`
- 授权人：GCOS 创始人
- 执行目录：`docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PG_READONLY_VERIFICATION_B/`
- 工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
- 当前 HEAD：`UNAVAILABLE — 工作区及上级目录均无 .git，无法提供 commit hash`
- 工作区版本标识：`gcos-monorepo@0.1.0-m1a1`
- 最终只读连接时间：`2026-12-01T03:09:45+08:00`

## 1. 最终结论

```text
FINAL TASK STATUS: B PARTIAL
ACCEPTANCE COUNT: PASS=17 / FAIL=0 / UNKNOWN=1 / NOT TESTED=0
DATABASE CONNECTION PERFORMED: YES — READ ONLY
SQL EXECUTED: 10 explicit SELECT queries, attempt 1 stopped after 4, attempt 2 completed all 10
WRITES / DDL / MIGRATION / G12 / T1-T12: NOT EXECUTED
ADVISORY LOCK: NOT ACQUIRED
CREDENTIAL PUBLISH / ROTATE / RESUME / T-08: NOT EXECUTED
SECRET VALUE PRINTED: NO
CONNECTION CLOSED: YES
FROZEN FILE DEVIATION: NONE
C STAGE AUTHORIZATION: NOT GRANTED BY THIS TASK
```

B PASS 要求所有必要验收项都有当前有效证据。本轮唯一 UNKNOWN 为 D-21 与应用角色 `gcos_app` 的运行时四元组一致性；本任务按设计只使用 `gcos_test_admin` 管理身份，未执行 `gcos_app` 认证。因此最终状态只能是 `B PARTIAL`，不得写成 B PASS。

## 2. 执行边界

本轮完成：

- 隔离 Python 环境核验；
- 冻结文件与 A 阶段证据复核；
- 非秘密配置字段与环境变量存在性检查；
- 既有隔离测试库的只读连接；
- 数据库身份、只读事务、角色属性、权限、RLS、pg_hba、连接额度、SSL 状态核验；
- Credgen 前置条件的源码级与运行态证据整理。

本轮未执行：

- 任何 INSERT/UPDATE/DELETE/MERGE、DDL、GRANT/REVOKE、Migration Up/Down；
- Docker、Compose、容器重建、服务重启；
- 任何 advisory lock 获取或释放；
- 任何 Credgen `rotate` / `publish` / `resume` / 真实 T-08；
- 真实凭证读取输出、轮换、发布、同步；
- 生产库或云端库连接。

## 3. 环境与基线

| 项 | 结果 |
|---|---|
| Python | 3.12.10（隔离 venv） |
| venv | `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/.venvs/credgen-pg312` |
| psycopg2 | 2.9.13 (dt dec pq3 ext lo64) |
| libpq runtime int | 180004 → 18.4 |
| libpq DLL file/product version | 18.4 / 18.4 |
| wheel SHA 校验 | MATCH（分段登记，见 `ENVIRONMENT_REPORT.md`） |
| 冻结基线 | 3/3 MATCH |
| Credgen 源码冻结 | 12/12 MATCH |
| A 阶段清单 | 16/16 MATCH |
| 环境变量 | 名称扫描命中 0 个 PG/POSTGRES/DATABASE/GCOS 相关键；未读取任何值 |

## 4. 数据库目标身份

| 字段 | 当前证据 |
|---|---|
| 客户端目标 | `127.0.0.1:55432` |
| 服务器端地址 | `172.17.0.2:5432` |
| 当前数据库 | `gcos_mvp05_s2_test` |
| 数据库 OID | 16385 |
| 数据库 owner | `gcos_test_app` |
| 连接角色 | `gcos_test_admin` |
| session user | `gcos_test_admin` |
| 服务器版本 | PostgreSQL 16.6 (Debian 16.6-1.pgdg120+1) |
| server_version_num | 160006 |
| in_recovery | false |
| transaction_read_only | true |
| application_name | `gcos-pg-readonly-verify` |
| SSL | `off`；`pg_stat_ssl.ssl=false`，本地隔离非 TLS 路径 |

目标库由冻结源码常量 `GCOS_LOCK_DB`、`test-db.config.ts` 的 `FROZEN_TEST_DB_NAME`、专项 B 任务书与既有隔离环境报告共同确认；未通过猜测或历史配置自动选择数据库。

## 5. 连接安全与异常

- 连接方式：psycopg2.connect 关键字参数；口令来自 `C:/Users/Administrator/.gcos_pg16_env/db.env` 的 `POSTGRES_PASSWORD` 键，仅打印键名，不打印值；未放入命令行、日志或报告。
- 启动参数：`default_transaction_read_only=on`、`statement_timeout=15000`、`lock_timeout=5000`；连接后立即验证只读事务与目标库断言。
- 结束方式：两次连接均 `rollback()` 后 `close()`；最终连接关闭状态为 YES。
- 异常记录：第 1 次尝试执行 Q05 时因审计脚本列名写错（`user`，实际为 `user_name`）返回 `UndefinedColumn / 42703`；脚本仅输出异常类名与 pgcode，未输出异常文本；该连接已回滚并关闭，随后诊断视图列名并修正 SQL，第 2 次尝试完成全部 10 条查询。
- 无认证失败、权限错误、超时、身份不匹配、秘密泄漏或服务重启。

## 6. 验收项汇总

完整逐项证据见 `CREDGEN_PREREQUISITE_MATRIX.md` 与 `VERIFICATION_EXPECTATIONS_V2.csv`。摘要：

```text
PASS      17
FAIL       0
UNKNOWN    1
NOT TESTED 0
```

唯一 UNKNOWN：

```text
E13: D-21 runtime four-tuple with application role
原因: B 阶段按设计使用 gcos_test_admin；gcos_app 认证、应用侧精确 sslmode
      与四元组端到端一致性必须由后续 C 阶段真实独立认证验证。
```

不得将该 UNKNOWN 写成 PASS。

## 7. 关键运行态结论

- `gcos_app` 存在，OID 16390；`canlogin=true`，`super=false`，`bypassrls=false`，`connlimit=-1`，`validuntil=NULL`；未查询 `pg_authid` 或 verifier。
- `gcos_app` 对目标库具备 CONNECT/TEMPORARY，对 public schema 具备 USAGE。
- pg_hba 解析无错误；当前客户端地址 `172.17.0.1` 首条匹配规则为第 128 行 `scram-sha-256`；更早的 trust 规则仅覆盖 local、127.0.0.1、::1，不覆盖当前客户端地址。
- `gcos_app rolconnlimit=-1`，当前连接数 0，至少 1 个空余连接。
- 13 张必需隔离表全部 `relrowsecurity=true` 且 `relforcerowsecurity=true`；`public_store_index`、`public_website_index` 无 RLS。
- GCOS 相关角色成员关系查询返回 0 行，符合“应用/测试/管理员不拥有 Owner 成员关系”的冻结要求。
- `gcos_app` 对 `public_website_index` 仅 SELECT，无 INSERT/UPDATE/DELETE；对 `public_store_index` 的 DML 权限为 0006/0015 设计允许，不作为违规。

## 8. 未解决阻塞与决策边界

```text
B PARTIAL — 可进入创始人审阅，不构成 C 阶段授权。
```

未解决项仅一项：D-21 要求预检连接与应用使用完全一致的 host/port/dbname/user/sslmode；B 阶段的管理连接不等于应用连接，故运行时四元组保持 UNKNOWN。

B PARTIAL 不代表：

- 已完成 PostgreSQL 写入验证；
- 已完成真实 T-08；
- 已完成真实 `gcos_app` 认证；
- 已完成正式发布；
- 已达到生产可用状态；
- 已批准 C 阶段。

## 9. 交付文件

`FINAL_REPORT.md`、`DATABASE_IDENTITY_REPORT.md`、`ROLE_PERMISSION_REPORT.md`、`RLS_SECURITY_REPORT.md`、`CONNECTION_SECURITY_REPORT.md`、`CREDGEN_PREREQUISITE_MATRIX.md`、`QUERY_AUDIT.md`、`ENVIRONMENT_REPORT.md`、`SHA256SUMS.txt`、`ROLLBACK_AND_CLEANUP.md`，以及本目录内 `artifacts` 证据脚本与原始结果文件。

## 10. 收尾备份

已按 `GCOS-PERMANENT-BACKUP-POLICY-001` 执行 `NON_DESTRUCTIVE (--no-prune)` 完整备份。

```text
BACKUP ID: GCOS_BACKUP_20261201_032028
BACKUP PATH: I:/GCOS/GCOS_BACKUP_20261201_032028
MODE: NON_DESTRUCTIVE (--no-prune; prune skipped)
FILES: 8509
TOTAL BYTES: 886683038
ZIP COUNT: 22
SHA-256 MANIFEST: 8509/8509 PASS
ZIP CRC / testzip: 22/22 PASS
RESTORE SAMPLE: 12/12 PASS
INDEPENDENT VERIFY: PASS
B STAGE DIR IN SNAPSHOT: 44/44 SOURCE/SNAPSHOT SHA MATCH (both project_workspace and implementation_reports copies)
BACKUP DATA VERIFICATION: PASS
AUDIT LOG APPEND: INCOMPLETE — backup_log.ndjson PermissionError
FINAL BACKUP STATUS: BACKUP DATA VERIFICATION PASS — AUDIT LOG APPEND INCOMPLETE
```

为规避当前会话 `jsonl` 在复制与哈希复核之间继续追加的竞态，先把四个 conversation 源目录复制到短路径稳定快照 `I:/.gcos_conv_snap_B_20261201_031932`（940 文件 / 512,296,589 字节），临时配置只替换四个会话 `path` 与 `staging_root=I:/.s1` 后调用官方 `gcos_backup.py backup --no-prune`。官方 `config.json` 与备份程序未修改；异常暂存目录未清理；未删除任何历史备份。

备份报告按文件名规则把 `CONFIG_NON_SECRET_FIELDS.txt` 标为凭证类 HIGH。该文件内容已脱敏，最终秘密扫描为 20 个目标、0 命中；该标记属于保守的文件名规则，不代表发现明文口令或凭证材料。

备份发布后 `I:\GCOS\_backup_system\backup_log.ndjson` 追加仍因 `PermissionError` 失败。未重试、未删旧备份、未修改账本；`index.json`、快照报告、清单与生成文件 sidecar 均已登记并通过独立 `verify`。

本节文字、工作日志与长期记忆的 B 阶段收尾记录均在快照发布后追加，因此不在该快照内；B 阶段 44 个既有证据文件已完整入包，并已逐文件核对。
