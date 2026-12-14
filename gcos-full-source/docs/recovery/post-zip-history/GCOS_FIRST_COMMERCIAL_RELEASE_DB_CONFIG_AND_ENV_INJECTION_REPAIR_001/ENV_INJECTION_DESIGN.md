# 环境注入设计

## 1. 目标

为 `gcos_app` 后续真实认证建立明确、可审计、无隐式回退的配置入口。本设计只规定进程启动时应注入哪些键及其边界，不生成、发布、同步或读取任何秘密值。

## 2. 配置边界

| 配置域 | 选择键 | 允许的 profile | 目标库限制 | 应用口令键 |
|---|---|---|---|---|
| 生产运行时 | `GCOS_DB_PROFILE=production` | `production` | 禁止 `gcos_dev`、`gcos_test`、`gcos_mvp05_s2_test` | `APP_DB_PASSWORD` |
| 开发运行时 | `GCOS_DB_PROFILE=development` | `development` | 禁止 `gcos_test`、`gcos_mvp05_s2_test` | `APP_DB_PASSWORD` |
| 隔离测试 | 独立入口 `loadIsolatedTestDatabaseConfig()` | `isolated-test` | 只允许 `gcos_test`、`gcos_mvp05_s2_test` | `APP_DB_PASSWORD` |

运行时池不接受 `isolated-test` profile。这样可防止把隔离测试库误当成生产/开发连接目标。

## 3. 注入契约

```text
GCOS_DB_PROFILE     # 必填，production 或 development（运行时）
APP_DB_USER         # 必填，非秘密参数
POSTGRES_HOST       # 必填，非秘密参数
POSTGRES_PORT       # 必填，非秘密参数
POSTGRES_DB         # 必填，非秘密参数
APP_DB_SSLMODE      # 可选，合法 libpq sslmode
APP_DB_PASSWORD     # 必填，唯一应用口令规范键
```

隔离测试注入：

```text
TEST_DATABASE_URL   # 必填，管理连接来源
APP_DB_PASSWORD     # 必填，应用口令规范键
```

## 4. APP_PASSWORD 处理

```text
APP_PASSWORD in process.env       -> IGNORED BY RUNTIME AND ISOLATED ENTRY
APP_PASSWORD in controlled env file -> MAPPED ONCE TO APP_DB_PASSWORD
APP_DB_PASSWORD in same env file     -> CANONICAL; WINS OVER ALIAS
```

这样既保留历史 `db.env` 键名的兼容路径，又避免把容器中可能属于其他角色的 `APP_PASSWORD` 静默当成 `gcos_app` 口令。

## 5. 失败行为

任何缺失、格式错误、profile 与目标库不匹配、参数越界都会抛出带稳定错误码的异常，不返回部分配置、不建立连接、不重试。

详见 `FAIL_CLOSED_BEHAVIOR_REPORT.md`。

## 6. 不在本设计内

- 不指定实际秘密存储位置；
- 不修改或轮换 `gcos_app` 口令；
- 不执行真实认证；
- 不恢复 Cart 集成测试；
- 不改变数据库角色、权限、RLS 或结构；
- 不修改冻结决策与业务逻辑。

## 7. 审计性

代码只记录键名、错误码和非秘密目标参数。连接串虽由配置函数返回给 `pg.Pool`，但所有报告、测试与静态检查均不输出真实口令值。
