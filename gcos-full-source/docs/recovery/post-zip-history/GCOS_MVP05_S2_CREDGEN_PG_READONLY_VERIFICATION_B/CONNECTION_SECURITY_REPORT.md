# 连接安全报告

- 任务：`GCOS-MVP05-S2-CREDGEN-POSTGRES-READONLY-VERIFICATION-B`
- 连接时间：`2026-12-01T03:09:01+08:00`（第一次，失败停止）与 `2026-12-01T03:09:45+08:00`（第二次，完成）

## 1. 连接构造

- 使用隔离 venv 的 Python 3.12.10 与 psycopg2 2.9.13。
- 使用 `psycopg2.connect(host=..., port=..., dbname=..., user=..., password=..., application_name=...)` 关键字参数。
- 口令源：`C:/Users/Administrator/.gcos_pg16_env/db.env` 的 `POSTGRES_PASSWORD` 键；仅读取键名与值用于连接，不打印值。
- 未使用 DSN 字符串、命令行口令、环境变量值输出或进程列表可见口令。
- 连接超时 10 秒；启动参数包含 `default_transaction_read_only=on`、`statement_timeout=15000`、`lock_timeout=5000`。
- `sslmode=prefer`；实际 SSL 状态为 off（见数据库身份报告）。

## 2. 只读性

连接后立即执行：

```sql
SELECT current_setting('transaction_read_only')::boolean, current_database()
```

返回：

```text
transaction_read_only=true
current_database=gcos_mvp05_s2_test
```

任一断言失败均应停止并关闭连接。两次连接均通过。

## 3. pg_hba 路径（Q05）

pg_hba 规则解析无 error。规则摘要：

```text
117 local all all trust
119 host all all 127.0.0.1/32 trust
121 host all all ::1/128 trust
124 local replication all trust
125 host replication all 127.0.0.1/32 trust
126 host replication all ::1/128 trust
128 host all all all scram-sha-256
```

当前连接的 `inet_client_addr()` 为 `172.17.0.1/32`。按顺序，首条匹配当前 host 路径的规则是第 128 行，认证方法为 `scram-sha-256`。更早的 trust 规则只覆盖 local、127.0.0.1、::1，不覆盖本次观察到的客户端地址，因此不构成本路径的遮挡。

判定：R-43 PASS（针对当前 credgen 主机经本机端口映射进入隔离 PostgreSQL 的路径）。

## 4. SSL 状态

```text
current_setting('ssl') = off
pg_stat_ssl.ssl = false
```

判定：SSL 状态有当前运行态证据。该隔离测试环境未启用 TLS；本项不是生产 TLS 合规证明，也不代表 C 阶段已获授权。

## 5. 异常与关闭

- 第一次尝试：Q05 SQL 列名写错，`UndefinedColumn / 42703`；未输出异常文本；事务 `ROLLBACK`，连接 `CLOSE`。
- 第二次尝试：10/10 查询完成，事务 `ROLLBACK`，连接 `CLOSE`。
- 最终连接关闭状态：`YES`。
- 未留下长期会话；未调用 `pg_terminate_backend` 或 `pg_cancel_backend`。

## 6. 秘密泄漏检查

```text
PASSWORD VALUE PRINTED: NO
DSN PRINTED: NO
CONNECTION STRING PRINTED: NO
VERIFIER QUERIED: NO
SECRET SCAN RESULT: 见 SECRET_SCAN_RESULT.txt
```
