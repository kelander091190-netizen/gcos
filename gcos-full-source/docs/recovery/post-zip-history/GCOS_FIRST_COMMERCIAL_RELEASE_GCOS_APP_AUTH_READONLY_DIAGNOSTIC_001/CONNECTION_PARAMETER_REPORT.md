# 非秘密连接参数报告

## 1. 结论

```text
NON_SECRET PARAMETER COLLECTION: VERIFIED
ISOLATED TARGET CONSISTENCY: VERIFIED
PRODUCTION DEFAULT CONSISTENCY: MISMATCH
SSL CLIENT/SERVER RELATIONSHIP: VERIFIED
```

## 2. 当前隔离测试目标

| 参数 | 值 |
|---|---|
| host | `127.0.0.1` |
| host port | `55432` |
| container port | `5432` |
| database | `gcos_mvp05_s2_test` |
| application role | `gcos_app` |
| admin role used in prior readonly tasks | `gcos_test_admin` |
| PostgreSQL | 16.6 |
| client sslmode used by Python scripts | `prefer` |
| effective session ssl from prior readonly evidence | `off` |
| server address from prior readonly evidence | `172.17.0.2/32` |
| client address from prior readonly evidence | `172.17.0.1/32` |

`sslmode=prefer` 是客户端参数；会话 `ssl=off` 与服务器 `ssl=off` 一致，不能据此关闭 E13 或证明应用五元组一致。

## 3. 参数矩阵

完整矩阵见 `evidence/PARAMETER_MATRIX.csv`。摘要：

| 链 | 目标 | 结论 |
|---|---|---|
| production `DatabaseModule` | 默认 `127.0.0.1:5432/gcos_dev` | `MISMATCH`；需显式注入隔离参数 |
| Node `loadTestDbConfig` | 来自 `TEST_DATABASE_URL`，库白名单受控 | `PARTIAL`；当前进程未设置 URL |
| Python/psycopg2 | 固定 `127.0.0.1:55432/gcos_mvp05_s2_test` | `VERIFIED`；认证失败不影响目标一致性 |
| PostgreSQL 容器 | host `55432` → container `5432` | `VERIFIED` |

## 4. 环境变量名存在性

### 当前进程

```text
TEST_DATABASE_URL: NOT SET
APP_DB_PASSWORD: NOT SET
APP_PASSWORD: NOT SET
POSTGRES_HOST: NOT SET
POSTGRES_PORT: NOT SET
POSTGRES_DB: NOT SET
APP_DB_USER: NOT SET
```

### 容器（仅键名）

```text
APP_PASSWORD, GOSU_VERSION, LANG, PATH, PGDATA, PG_MAJOR, PG_VERSION,
POSTGRES_DB, POSTGRES_PASSWORD, POSTGRES_USER, TZ
```

容器不含 `APP_DB_PASSWORD`、`TEST_DATABASE_URL`、`APP_DB_USER`、`POSTGRES_HOST`、`POSTGRES_PORT`。

## 5. 未输出内容

未输出：

- 口令值；
- 连接串；
- verifier；
- 秘密环境变量值；
- 凭证文件哈希；
- 敏感异常文本。

文件元数据、键名、ACL 与所有者信息不属于凭证内容，已按授权记录。
