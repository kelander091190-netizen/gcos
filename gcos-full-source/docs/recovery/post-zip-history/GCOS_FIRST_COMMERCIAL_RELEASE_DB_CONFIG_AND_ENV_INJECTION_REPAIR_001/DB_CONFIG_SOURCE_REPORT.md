# 数据库配置来源报告

## 1. 结论

```text
CONFIG SOURCE IDENTIFICATION: VERIFIED
RUNTIME ENTRY: loadRuntimeDatabaseConfig()
ISOLATED TEST ENTRY: loadIsolatedTestDatabaseConfig()
PASSWORD CANONICAL KEY: APP_DB_PASSWORD
LEGACY KEY HANDLING: env-file alias only
SECRET VALUES READ: NO
```

## 2. 修改前来源

修改前 `database.module.ts` 直接读取：

| 参数 | 来源 | 问题 |
|---|---|---|
| user | `APP_DB_USER`，默认 `gcos_app` | 隐式默认值 |
| password | `APP_DB_PASSWORD`，硬编码开发回退 | Fail Open |
| host | `POSTGRES_HOST`，默认 `127.0.0.1` | 隐式默认值 |
| port | `POSTGRES_PORT`，默认 `5432` | 与隔离库实际端口不一致 |
| database | `POSTGRES_DB`，默认 `gcos_dev` | 与隔离库目标不一致 |

测试侧 `test-db.config.ts` 已是 fail-closed，但 `APP_PASSWORD → APP_DB_PASSWORD` 的映射分散在测试文件内，生产侧没有统一键契约。

## 3. 修改后：生产 / 开发运行时

唯一入口：`loadRuntimeDatabaseConfig(env = process.env)`。

配置优先级为“显式进程变量优先，源码无默认值”：

1. `GCOS_DB_PROFILE`：必须显式为 `production` 或 `development`。
2. `APP_DB_USER`：必须显式设置。
3. `POSTGRES_HOST`：必须显式设置。
4. `POSTGRES_PORT`：必须显式设置。
5. `POSTGRES_DB`：必须显式设置。
6. `APP_DB_PASSWORD`：必须显式设置，且是唯一应用口令规范键。
7. `APP_DB_SSLMODE`：可选；如设置，必须是允许的 libpq 值。

`process.env.APP_PASSWORD` 不被读取。即便它存在，也不会成为 `gcos_app` 的应用口令。

## 4. 修改后：隔离测试

唯一入口：`loadIsolatedTestDatabaseConfig(env = process.env)`。

它复用既有 `loadTestDbConfig()`：

1. `TEST_DATABASE_URL` 必须显式设置。
2. `APP_DB_PASSWORD` 必须显式设置。
3. 目标库必须在显式白名单：`gcos_test`、`gcos_mvp05_s2_test`。
4. 管理用户不得为 `gcos_app`。
5. app/admin 必须同 host、port、database。
6. `APP_DB_SSLMODE` 不适用；URL 中可选的 `sslmode` 会被校验但不是必需。

`APP_PASSWORD` 仅在 `loadTestDbEnvFile()` 解析显式 env 文件时映射到 `APP_DB_PASSWORD`，且规范键优先。该映射通过 `mapAppPasswordEnvKey()` 集中实现。

## 5. 键契约

```text
CANONICAL: APP_DB_PASSWORD
LEGACY FILE ALIAS: APP_PASSWORD
MAPPED BY: mapAppPasswordEnvKey()
PROCESS ENV ALIAS: NOT ACCEPTED
```

## 6. 错误消息边界

配置错误消息只包含键名或错误类别，不包含：

- 口令值；
- 完整连接串；
- verifier；
- 异常 traceback；
- 环境变量值。

## 7. 文件级证据

- 修改前 SHA、字节数、行数：`evidence/BASELINE_BEFORE.txt`
- 修改后 SHA、字节数、行数：`evidence/BASELINE_AFTER.txt`
- 完整源码差异：`evidence/SOURCE_DIFF_V2.diff`
- 静态边界检查：`evidence/STATIC_VALIDATION_RESULT.txt`
