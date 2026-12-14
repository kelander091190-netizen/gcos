# 认证配置来源与加载优先级报告

## 1. 结论

```text
CONFIG SOURCE IDENTIFICATION: VERIFIED
LOADING PRIORITY: VERIFIED
PRODUCTION DEFAULTS: MISMATCH WITH ISOLATED TEST DB
TEST ENTRYPOINT: FAIL-CLOSED
SECRET VALUES: NOT READ / NOT OUTPUT
```

## 2. 应用启动配置

`apps/api/src/main.ts`：

- `loadConfig()` 只读取 `API_PORT`、`API_PREFIX`、`API_VERSION`、`NODE_ENV`。
- 不在启动阶段读取 `APP_DB_PASSWORD` 或任何数据库口令。

`apps/api/src/app.module.ts`：

- `ConfigModule.forRoot({ isGlobal: true })` 默认可加载 `.env`，但当前工作区与 `apps/api` 下均无 `.env`。
- `DatabaseModule` 与 `CartModule` 均在 AppModule 中注册。

`apps/api/src/db/database.module.ts`：

| 参数 | 环境变量 | 默认值 |
|---|---|---|
| user | `APP_DB_USER` | `gcos_app` |
| password | `APP_DB_PASSWORD` | 硬编码开发回退 |
| host | `POSTGRES_HOST` | `127.0.0.1` |
| port | `POSTGRES_PORT` | `5432` |
| database | `POSTGRES_DB` | `gcos_dev` |

判定：生产连接默认目标与隔离测试库不一致；口令缺失时不是 fail-closed，而是使用源码回退。这是配置风险，但本诊断未执行生产路径，不能把它写成已观测到的本次失败原因。

## 3. 测试配置入口

`apps/api/src/db/test-db.config.ts`：

1. 唯一入口：`TEST_DATABASE_URL`；无 `POSTGRES_DB` 回退。
2. 口令规范键：`APP_DB_PASSWORD`。
3. 别名：`APP_PASSWORD → APP_DB_PASSWORD`，仅在 `loadTestDbEnvFile()` 读取 env 文件时生效。
4. 目标库白名单：`gcos_test`、`gcos_mvp05_s2_test`。
5. 管理用户不得为 `gcos_app`。
6. app/admin 必须同 host、port、database。
7. app 连接串固定 `username = gcos_app`，`password = APP_DB_PASSWORD`。

当前进程环境：

```text
TEST_DATABASE_URL: NOT SET
APP_DB_PASSWORD: NOT SET
APP_PASSWORD: NOT SET
```

因此，如果直接用当前进程环境调用 `loadTestDbConfig()`，会在 `TEST_DATABASE_URL_REQUIRED` 处 fail-closed。

## 4. 凭证文件

只读元数据见 `evidence/ENV_METADATA.txt`：

- `C:/Users/Administrator/.gcos_pg16_env/db.env`
- 键名：`POSTGRES_PASSWORD`、`APP_PASSWORD`
- 未读取或输出值
- ACL 仅 SYSTEM / Administrators / 当前 Administrator
- 计划的 `C:/Users/Administrator/.gcos_secrets/app-db.env` 不存在

`db.env` 不能直接作为 `TEST_DB_ENV_FILE` 使用，因为缺少 `TEST_DATABASE_URL`。

## 5. Python / psycopg2 配置

上一轮 `PREFLIGHT.py` 与结构只读脚本共同使用：

```text
host=127.0.0.1
port=55432
dbname=gcos_mvp05_s2_test
admin_user=gcos_test_admin
app_user=gcos_app
sslmode=prefer
```

口令来源分别为 `POSTGRES_PASSWORD` 与 `APP_PASSWORD`，仅按键读取，未输出。psycopg2 使用关键字参数，不构造 DSN。

## 6. 一致性结论

| 链 | 目标一致性 | 口令键一致性 | sslmode | 结论 |
|---|---|---|---|---|
| 生产 DatabaseModule | `MISMATCH` | `APP_DB_PASSWORD` + 回退 | 未设置 | 需显式注入，否则默认目标错误 |
| Node 测试配置 | `VERIFIED` 当 TEST_DATABASE_URL 正确 | `APP_DB_PASSWORD` canonical / `APP_PASSWORD` alias | URL 可选 | Fail-closed，但当前进程缺 URL |
| Python psycopg2 | `VERIFIED` | `APP_PASSWORD` 直读 | `prefer` | 与隔离目标一致，认证仍 FAIL |
