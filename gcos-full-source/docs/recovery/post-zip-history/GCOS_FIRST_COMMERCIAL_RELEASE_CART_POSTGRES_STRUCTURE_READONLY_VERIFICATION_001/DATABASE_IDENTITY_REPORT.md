# 数据库身份报告

- 任务编号：`GCOS-FIRST-COMMERCIAL-RELEASE-CART-POSTGRES-STRUCTURE-READONLY-VERIFICATION-001`
- 证据来源：`DB_RAW_STRUCTURE_RESULTS_V3.json` Q01/Q02、`DB_CONNECTION_META_V3.txt`
- 查询开始：`2026-12-01T13:29:18+08:00`；查询结束：`2026-12-01T13:29:18+08:00`

| 项目 | 当前值 | 说明 | 结论 |
|---|---|---|---|
| current_user | gcos_test_admin | 目标管理角色 | VERIFIED |
| session_user | gcos_test_admin | 与 current_user 一致 | VERIFIED |
| current_database | gcos_mvp05_s2_test | gcos_mvp05_s2_test | VERIFIED |
| database_oid | 16385 | 当前库 OID=16385；历史 OID 未记录 | VERIFIED / UNKNOWN（历史） |
| server_version | PostgreSQL 16.6 (Debian 16.6-1.pgdg120+1) on x86_64-pc-linux-gnu, compiled by gcc (Debian 12.2.0-14) 12.2.0, 64-bit | PostgreSQL 16.6 | VERIFIED |
| server_version_num | 160006 | 160006 | VERIFIED |
| in_recovery | False | False，非恢复态 | VERIFIED |
| transaction_read_only | True | True，启动参数强制只读 | VERIFIED |
| server_addr | 172.17.0.2/32:5432 | 容器内服务器地址与端口 | VERIFIED |
| client_addr | 172.17.0.1/32:49690 | 本机客户端地址与临时端口 | VERIFIED |
| application_name | gcos-cart-structure-readonly | gcos-cart-structure-readonly | VERIFIED |
| ssl_setting | off | off，本连接未启用 SSL | VERIFIED |
| database_owner | gcos_test_app | gcos_test_app | VERIFIED |
| datallowconn | True | True | VERIFIED |
| datconnlimit | -1 | -1，无连接数上限 | VERIFIED |

## 强制断言

[VERIFIED] 连接后立即断言 `current_database=gcos_mvp05_s2_test`、`current_user=gcos_test_admin`、`transaction_read_only=true`、`in_recovery=false`，全部通过。

[VERIFIED] 数据库 OID 在下一条查询中读到 16385，与当前 B 阶段只读报告登记值一致；该值只证明当前库身份。

[UNKNOWN] 历史 `C_STEP_16_RESULT.json` / `C_STEP_17_RESULT.json` 未保存数值 OID；历史 OID 连续性不得由库名一致推断，保持 UNKNOWN。

## 安全边界

[VERIFIED] 启动参数：`default_transaction_read_only=on`、`statement_timeout=15000`、`lock_timeout=5000`。

[VERIFIED] 未获取 advisory lock；未查询 `pg_authid`、口令 verifier 或任何秘密字段；未输出连接串、口令、异常文本或 traceback。

[VERIFIED] 全部查询结束后 `rollback` 并 `close`；未执行 DML、DDL、GRANT、REVOKE、Migration、Docker 或服务重启。

## 查询尝试记录

[VERIFIED] 首次尝试 Q07 使用不存在的列名触发 `UndefinedColumn / 42703`，连接已 rollback/close；原始证据保留在 `DB_CONNECTION_META_ATTEMPT1.txt` 与 `DB_RAW_STRUCTURE_RESULTS_ATTEMPT1.json`。

[VERIFIED] 第二次尝试修正后查询已完成，但本地证据文件写入遇到权限错误；数据库会话已 rollback/close，未产生新的正式原始证据文件。

[VERIFIED] 最终尝试使用 `STRUCTURE_READONLY_QUERY.py` 的 V3 输出，16 条 SELECT 全部 PASS，作为本轮正式证据。
