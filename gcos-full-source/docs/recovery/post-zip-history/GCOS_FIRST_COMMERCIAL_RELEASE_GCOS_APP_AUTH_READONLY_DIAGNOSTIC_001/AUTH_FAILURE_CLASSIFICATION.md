# 认证失败安全分类与调用链

## 1. 分类结论

```text
FAILURE LAYER: PostgreSQL authentication handshake / connection acquisition
gcos_app AUTH: FAIL
ROOT CAUSE: UNKNOWN
SQL EXECUTED IN FAILING PATH: NO
RLS / PERMISSION / CONSTRAINT PATH: NOT REACHED
```

使用安全分类而非异常原文：只记录异常类、分类标签与 pgcode，不输出异常文本、连接串、口令或 verifier。

## 2. 两条已观测失败

### 2.1 Node 历史测试链

- 证据：历史 `GCOS_MVP05_S2_CART_T1_POSTGRES_INTEGRATION_EXECUTION_003_REPORT.md`
- 位置：`withTenant()` → `pool.connect()`
- 分类：`AUTH_FAIL`
- SQLSTATE：`28P01`
- 结果：未进入 CartService 业务断言

### 2.2 Python/psycopg2 前置链

- 证据：`AUTH_ATTEMPT_CATEGORY.txt`、`PRECHECK_STOP_SUMMARY.json`
- 位置：`psycopg2.connect(user='gcos_app', ...)`
- 异常类：`OperationalError`
- 分类：`AUTH_FAIL`
- pgcode：`None`
- 结果：未获得 `gcos_app` 会话

两条链不同实现、相同层级失败，说明故障不在 CartService、RLS 策略、表权限或约束层。

## 3. 调用链分层

```text
[VERIFY] 配置读取与 fail-closed
[VERIFY] 目标库/角色名/端口参数
[VERIFY] TCP 与 PostgreSQL 服务可达
[FAIL]   SCRAM 认证握手
[NOT REACHED] RLS / 表权限 / SQL 约束 / 业务事务
```

`AUTH_FAIL` 表示认证凭据未被服务器接受或认证交换失败；本诊断不把“未比较秘密值”推断为“口令正确”，也不把管理连接成功推断为应用认证成功。

## 4. 根因候选

| 候选 | 状态 | 原因 |
|---|---|---|
| `APP_PASSWORD` 与当前 `gcos_app` verifier 不一致 | `UNKNOWN` | 禁止读取/比较秘密值与 verifier |
| `APP_DB_PASSWORD` 别名或临时 env 注入不一致 | `UNKNOWN` | 当前无 `TEST_DATABASE_URL`，历史临时文件已删除 |
| 生产默认回退与目标错配 | `VERIFIED` 源码事实；非本次已证实原因 | 生产路径未被本轮执行 |
| RLS/FORCE 阻断 | `NOT REACHED` | 认证未通过，未进入 SQL |
| 表权限不足 | `NOT REACHED` | 认证未通过 |
| 数据库/端口错误 | `NOT SUPPORTED` | Python 前置目标断言与只读证据一致 |
| PostgreSQL 服务不可用 | `NOT SUPPORTED` | 管理连接与容器就绪证据可用 |

## 5. 本任务未做的事

- 未重新执行 `gcos_app` 认证；
- 未读取凭证值；
- 未比较 `APP_PASSWORD` 与任何 verifier；
- 未重试历史失败；
- 未用管理员身份替代；
- 未执行 SQL、DDL、DML、Migration 或角色变更。
