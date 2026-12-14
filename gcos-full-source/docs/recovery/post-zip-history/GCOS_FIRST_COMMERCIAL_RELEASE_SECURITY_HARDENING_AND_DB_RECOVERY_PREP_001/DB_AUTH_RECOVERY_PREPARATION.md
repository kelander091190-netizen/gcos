# 数据库认证恢复准备报告

任务：`GCOS-FIRST-COMMERCIAL-RELEASE-SECURITY-HARDENING-AND-DB-RECOVERY-PREP-001`

> 本报告只准备下一阶段 `gcos_app` 认证验证方案。本轮未连接数据库、未执行 SQL、未执行认证重试、未修改口令、未查询 verifier、未读取或输出秘密值。

## 1. 最终定位

| 项目 | 结论 | 状态 |
|---|---|---|
| DB 配置修复源码是否仍为最新基线 | 是 | VERIFIED |
| DB 配置权威清单 | `SHA256SUMS_V4.txt` 21/21 MATCH | VERIFIED |
| 独立复核裁决 | `INDEPENDENT REVIEW PASS WITH NON-BLOCKING FINDINGS` | VERIFIED |
| 当前认证失败层 | PostgreSQL 认证握手 / 连接获取 | VERIFIED |
| 具体根因 | UNKNOWN | UNKNOWN |
| E13 | UNKNOWN / NOT CLOSED | VERIFIED |
| 本轮真实 `gcos_app` 认证 | 未执行 | NOT RUN |
| Cart PostgreSQL 集成 | BLOCKED / NOT RUN | VERIFIED |
| 商业发布就绪 | BLOCKED | VERIFIED |

上一轮 Cart 集成验收的最终状态是 `STOP — PRECHECK FAILED`；`gcos_app` 认证分类为 `AUTH_FAIL`（Node 历史 `SQLSTATE 28P01`；psycopg2 `OperationalError`、pgcode `None`）。诊断后重试次数为 0。管理连接、静态 RLS 证据、Fake Pool 与历史离线测试均不能替代真实应用认证。

## 2. 最新源码与独立复核核对

本轮安全硬化前后均执行了静态核验：

- `apps/api/src/db/**` 未修改；
- DB 配置修复权威清单 21/21 MATCH；
- 独立复核三项非阻塞发现仍在：
  1. 进程环境同时存在 `APP_DB_PASSWORD` 与旧 `APP_PASSWORD` 时不抛错，规范键优先；
  2. env-file 中两键同时存在时不抛错，规范键优先；
  3. env-file 格式错误行被跳过。
- 三项发现与已声明优先级一致，本任务未自行修改其解析契约；下一阶段认证方案必须显式注入规范键，避免依赖隐式别名。

## 3. 唯一连接配置来源

### 3.1 生产/开发运行时池

唯一入口：

```ts
loadRuntimeDatabaseConfig(env = process.env)
```

调用链：

```text
DatabaseModule
  -> buildConnectionString()
  -> loadRuntimeDatabaseConfig()
  -> new Pool({ connectionString })
```

源码证据：`apps/api/src/db/database.module.ts:15-17, 27-33`；`apps/api/src/db/database.config.ts:172-215`。

Fail-closed 事实：

- `GCOS_DB_PROFILE` 必填，只允许 `production` / `development`；
- `isolated-test` 进入运行时池直接拒绝；
- `POSTGRES_HOST` / `POSTGRES_PORT` / `POSTGRES_DB` / `APP_DB_USER` 无默认值；
- 口令只能来自进程 `APP_DB_PASSWORD`；
- `production` 禁止 `gcos_test`、`gcos_mvp05_s2_test`、`gcos_dev`；
- `development` 禁止 `gcos_test`、`gcos_mvp05_s2_test`；
- `sslmode` 若设置必须为合法 libpq 值。

### 3.2 隔离测试配置

唯一入口：

```ts
loadIsolatedTestDatabaseConfig(env = process.env)
loadTestDbConfig(env = process.env)
```

源码证据：`apps/api/src/db/database.config.ts:217-264`；`apps/api/src/db/test-db.config.ts:8-25, 186-300`。

约束：

- `TEST_DATABASE_URL` 是唯一测试库入口；
- 数据库白名单：`gcos_test`（legacy）、`gcos_mvp05_s2_test`（frozen）；
- App Pool 用户固定为 `gcos_app`；
- App 口令只来自 `APP_DB_PASSWORD`；
- Admin 用户不得为 `gcos_app`；
- App / Admin 必须指向同一 host、port、database；
- `APP_PASSWORD` 只在受控 env-file 解析器中映射一次，不能作为进程口令别名。

## 4. 下一阶段目标参数（非秘密）

| 参数 | 目标值 / 约束 | 状态 |
|---|---|---|
| host | `127.0.0.1` | VERIFIED |
| host port | `55432` | VERIFIED |
| container port | `5432` | VERIFIED |
| database | `gcos_mvp05_s2_test` | VERIFIED |
| application role | `gcos_app` | VERIFIED |
| prior readonly admin role | `gcos_test_admin` | VERIFIED |
| PostgreSQL | 16.6 | VERIFIED |
| app/admin password key | `APP_DB_PASSWORD`（进程） | VERIFIED |
| legacy env-file alias | `APP_PASSWORD`（仅映射一次） | VERIFIED |
| client sslmode | 必须五元组逐字一致；候选值待创始人确认 | FOUNDER DECISION REQUIRED |
| server ssl | 既有只读证据为 `off`；不得替代客户端配置 | VERIFIED |
| 连接串 / 口令 / verifier | 不输出 | NOT APPLICABLE |

`sslmode=prefer` 是历史 Python 前置链使用的客户端参数；`sslmode=disable` 也可与服务器 `ssl=off` 相容，但会改变五元组。下一阶段必须先确认唯一值，禁止两条链各用各的。

## 5. 执行前置检查清单

以下为下一阶段授权后必须逐项通过的门禁：

1. **基线门禁**：重算 DB 配置修复权威清单 21/21、本轮安全硬化 `SHA256SUMS.txt` 全项 MATCH；任一失败 STOP。
2. **范围门禁**：确认未执行 Migration、未改角色、未读秘密、未查 verifier。
3. **环境变量门禁**：只检查键是否存在与规范键来源；不输出值。`APP_DB_PASSWORD` 必须显式注入；不得依赖 `APP_PASSWORD`。
4. **目标门禁**：调用非秘密参数解析，断言 database 在 allowlist、host/port 与冻结目标一致、app user 为 `gcos_app`、admin user 非 `gcos_app`。
5. **五元组门禁**：`host` / `port` / `dbname` / `user` / `sslmode` 在 Node 链与独立验证链逐字一致。
6. **直连门禁**：使用独立进程、直连、非池化连接；不得复用共享 `DATABASE_POOL`。
7. **只读断言**：连接后立即断言 `current_database()`、`current_user`、`inet_server_addr()`、`inet_server_port()`、`ssl`（或等价非秘密会话事实）；不做写操作。
8. **失败门禁**：认证失败即 STOP；同一授权/同一 op 内重试次数必须为 0。
9. **输出门禁**：只输出允许的非秘密字段；不输出 DSN、口令、verifier、异常文本、`repr(conn)`、traceback。
10. **关闭门禁**：会话 close；确认未开启任何事务、未取 advisory lock、未进入 Credgen / T-08 / 凭证发布。

## 6. 认证失败立即停止条件

出现以下任一情况立即停止并记录 `AUTH_FAIL` 或 `CONFIG_MISMATCH`：

- `pool.connect()` / `psycopg2.connect()` 抛出任何认证异常；
- SQLSTATE `28P01` 或等价认证失败；
- `OperationalError` 且未获得会话；
- `current_database()` / `current_user` / host / port / sslmode 与五元组不一致；
- 需要读取秘密值、查询 `pg_authid.rolpassword`、比较 verifier 或改角色口令才能继续；
- 需要使用管理员身份替代 `gcos_app`；
- 需要执行任何 SQL 写操作、DDL、Migration、GRANT/REVOKE 或 advisory lock；
- 需要重试同一失败请求或扩大授权范围。

再次尝试必须重新取得创始人授权并新建 op；不得在同一授权内自动重试。

## 7. E13 关闭证据要求

E13 只有同时满足以下条件才可标记为 CLOSED：

1. 五项配置（host / port / dbname / user / sslmode）逐字一致；
2. 一次真实、独立进程、非池化、直连的 `gcos_app` 认证成功；
3. 运行态库身份断言通过；
4. 允许列表输出仅包含非秘密字段；
5. 失败重试次数为 0；
6. 无写操作、无 lock、无发布、无 T-08；
7. 会话已关闭；
8. 证据可由独立复核者重放。

本轮以上全部为 `NOT TESTED`；E13 保持 `UNKNOWN`。

## 8. 下一阶段最小授权建议

建议只批准一项：

```text
GCOS-FIRST-COMMERCIAL-RELEASE-GCOS-APP-AUTH-VERIFICATION-001
```

范围：

- 仅执行 `gcos_app` 真实独立认证与五元组核验；
- 不执行 CART-T1～T12；
- 不执行 Credgen resume / T-08 / 正式凭证发布；
- 不改密码、不查 verifier、不写数据库、不执行 Migration；
- 认证失败即 STOP，重试 0；
- 认证成功后也只关闭 E13 的认证层，不自动恢复 Cart 集成或商业发布状态。

需创始人先确认：`sslmode` 的唯一目标值，以及是否接受“重放不返回 access token”的订单幂等策略（见 `ORDER_IDEMPOTENCY_DESIGN.md`）。

## 9. 状态分层

- VERIFIED：配置源码、非秘密参数、权威清单、失败层、既有管理连接证据。
- UNKNOWN：根因、`sslmode` 最终选择、`gcos_app` 当前凭证是否与角色 verifier 一致。
- NOT TESTED：真实 `gcos_app` 认证、五元组运行态断言、独立进程直连、E13 关闭、Cart 集成 T1–T12。
- NOT RUN：数据库连接、SQL、认证重试、Migration、角色变更、凭证发布。
