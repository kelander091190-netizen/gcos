# 数据库身份报告

- 任务：`GCOS-MVP05-S2-CREDGEN-POSTGRES-READONLY-VERIFICATION-B`
- 只读连接时间：`2026-12-01T03:09:45+08:00`

## 1. 目标声明

| 项 | 值 |
|---|---|
| 客户端目标 host | `127.0.0.1` |
| 客户端目标 port | `55432` |
| 目标数据库 | `gcos_mvp05_s2_test` |
| 连接角色 | `gcos_test_admin` |
| 依据 | 冻结源码 `GCOS_LOCK_DB`；`test-db.config.ts` 的 `FROZEN_TEST_DB_NAME`；专项 B 任务书；隔离环境既有报告 |
| 是否生产库 | 否。库名、host、端口均为本地隔离测试路径；连接后再次以 `current_database()` 断言 |

未通过猜测或历史配置自动选择数据库。未自动切换数据库，未尝试备用账号。

## 2. 当前连接身份

| 字段 | 当前值 |
|---|---|
| `current_database()` | `gcos_mvp05_s2_test` |
| `current_user` | `gcos_test_admin` |
| `session_user` | `gcos_test_admin` |
| `version()` | `PostgreSQL 16.6 (Debian 16.6-1.pgdg120+1) on x86_64-pc-linux-gnu, compiled by gcc (Debian 12.2.0-14) 12.2.0, 64-bit` |
| `server_version_num` | `160006` |
| `pg_is_in_recovery()` | `false` |
| `inet_server_addr()` | `172.17.0.2/32` |
| `inet_server_port()` | `5432` |
| `inet_client_addr()` | `172.17.0.1/32` |
| `inet_client_port()` | `33504` |
| `application_name` | `gcos-pg-readonly-verify` |
| `transaction_read_only` | `true` |
| `current_setting('ssl')` | `off` |

## 3. 数据库对象身份（Q02）

```text
oid=16385
datname=gcos_mvp05_s2_test
owner=gcos_test_app
datallowconn=true
datconnlimit=-1
```

恰好一行，目标库存在且允许连接。`datconnlimit=-1` 表示数据库级连接数不受限。

## 4. 身份判定

```text
DATABASE IDENTITY STATUS: PASS
TARGET IS ISOLATED TEST DATABASE: YES
PRODUCTION MISCONNECTION: NONE
READONLY ASSERTION: PASS
CURRENT ROLE IDENTITY: gcos_test_admin
VERSION BASELINE: 160006 / PostgreSQL 16.6
```

## 5. 边界说明

- 本项只证明当前管理连接的库、角色与服务器身份；不等同于 `gcos_app` 真实认证成功。
- SSL 当前为 OFF；这是本地隔离非 TLS 路径的运行态证据，不是生产 TLS 合规证明。
- 未查询 `pg_authid.rolpassword`、认证 verifier、口令或完整 DSN。
