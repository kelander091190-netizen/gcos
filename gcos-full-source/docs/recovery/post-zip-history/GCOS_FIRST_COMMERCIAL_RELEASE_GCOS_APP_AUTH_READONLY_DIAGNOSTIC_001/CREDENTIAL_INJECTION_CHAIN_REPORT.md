# 凭证注入链报告

## 1. 结论

```text
INJECTION CHAIN STATUS: PARTIAL / BROKEN
CURRENT SOURCE REGISTER: VERIFIED
TARGET STATE SRC-5: NOT IMPLEMENTED
SECRET COMPARISON: NOT PERFORMED
ROOT CAUSE: UNKNOWN
```

## 2. 当前来源登记

依据 `CREDENTIAL_SOURCE_MAP_V2.txt` 与只读元数据：

| 来源 | 位置 | 键名 | 绑定 | 当前状态 |
|---|---|---|---|---|
| SRC-1 | `.gcos_pg16_env/db.env` | `POSTGRES_PASSWORD` | `gcos_test_admin` | 存在 |
| SRC-2 | `.gcos_pg16_env/db.env` | `APP_PASSWORD` | 容器初始化用 `gcos_test_app` | 存在 |
| SRC-3 | `0001_auth_tenant.sql` | 字面量（已脱敏记录） | `gcos_app`，仅角色不存在时创建 | 静态来源 |
| SRC-4 | 临时 `TEST_DB_ENV_FILE` | `TEST_DATABASE_URL` / `APP_DB_PASSWORD` | appPool | 当前进程/目录未见 |
| SRC-5 | 计划中的 `app-db.env` | `APP_DB_PASSWORD` | `gcos_app` | 不存在 |
| SRC-6 | `database.module.ts` | `APP_DB_PASSWORD` + 回退 | 生产 DatabaseModule | 存在 |

## 3. 两条实际注入路径

### 3.1 Node 测试路径

```text
TEST_DB_ENV_FILE
  -> loadTestDbEnvFile()
  -> APP_PASSWORD alias -> APP_DB_PASSWORD
  -> loadTestDbConfig()
  -> appUrl.username = gcos_app
  -> new Pool(appConnectionString)
  -> withTenant() -> pool.connect()
  -> PostgreSQL SCRAM
```

断点：

- `TEST_DATABASE_URL` 是唯一入口，当前未设置；
- `db.env` 只有 `APP_PASSWORD`，没有 `TEST_DATABASE_URL`；
- `APP_PASSWORD` 与 `gcos_app` verifier 是否一致无法在不比较秘密的前提下判定。

### 3.2 Python/psycopg2 路径

```text
db.env key APP_PASSWORD
  -> psycopg2.connect(user='gcos_app', ...)
  -> libpq SCRAM
  -> PostgreSQL
```

断点：

- 认证失败已观测；
- 具体失败是口令值漂移、角色 verifier 变化，还是其他同层原因，未验证。

## 4. 生产路径风险

生产 `DatabaseModule` 使用 `APP_DB_PASSWORD`，口令缺失时回退到源码内开发默认值；同时默认数据库是 `gcos_dev`、端口 `5432`。这与隔离测试库不同。若未显式注入 `APP_DB_PASSWORD`、`POSTGRES_HOST/PORT/DB`，生产路径不会连到本轮隔离库。

该风险已 `VERIFIED` 为源码事实，但未被写成“本次认证失败的已证实原因”。

## 5. 计划目标状态

`ERRATA_SRC5_LIFECYCLE_DESIGN.md` 规划 `C:/Users/Administrator/.gcos_secrets/app-db.env`，单键 `APP_DB_PASSWORD`，用于 `gcos_app`。实际检查：

```text
C:/Users/Administrator/.gcos_secrets: NOT EXISTS
C:/Users/Administrator/.gcos_secrets/app-db.env: NOT EXISTS
```

因此目标状态尚未实施。

## 6. 未执行事项

- 未读取、复制、比较或输出任何口令值；
- 未查询 verifier；
- 未 `ALTER ROLE`；
- 未生成、发布、同步或恢复凭证；
- 未执行 Credgen resume、T-08 或正式发布；
- 未用管理员身份代替 `gcos_app` 做应用验收。
