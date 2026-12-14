# 真实应用认证报告

## 1. 结论

```text
gcos_app REAL AUTHENTICATION: FAIL
EVIDENCE CATEGORY: RUNTIME CONNECTION ATTEMPT
STOP CONDITION: TRIGGERED
RETRY AFTER DIAGNOSIS: 0
```

本轮未获得任何 `gcos_app` 成功会话证据。按任务书第 6 节，认证失败后立即停止，不进入 Cart 测试。

## 2. 目标与配置

| 项 | 值 |
|---|---|
| 主机 | `127.0.0.1` |
| 端口 | `55432` |
| 数据库 | `gcos_mvp05_s2_test` |
| 应用用户 | `gcos_app` |
| 管理用户 | `gcos_test_admin` |
| sslmode | `prefer` |
| 凭证来源 | `C:/Users/Administrator/.gcos_pg16_env/db.env` 键 `POSTGRES_PASSWORD` / `APP_PASSWORD` |
| 明文输出 | 无 |
| 连接串输出 | 无 |

五项客户端配置在尝试中固定为：

```text
host=127.0.0.1
port=55432
dbname=gcos_mvp05_s2_test
user=gcos_app
sslmode=prefer
```

这不表示 E13 已关闭；E13 仍 `UNKNOWN / NOT CLOSED`。

## 3. 尝试记录

### 3.1 正式前置检查

- 入口：`PREFLIGHT.py` → `app_auth_check()`
- 结果：`FAIL`
- 异常类别：`OperationalError`
- 分类：`AUTH_FAIL`
- pgcode：`None`
- 原始异常文本：未输出
- 口令/verifier：未读取、未输出

### 3.2 失败后分类诊断

- 目的：在不打印秘密或异常文本的前提下区分认证失败、连接拒绝、超时、SSL 错误等类别。
- 结果：`FAIL`
- 异常类别：`OperationalError`
- 分类：`AUTH_FAIL`
- pgcode：`None`
- 诊断后进一步重试：`0`

诊断不是绕过停止条件，也不是成功认证证据。

## 4. 管理连接边界

管理连接诊断成功，服务器版本 PostgreSQL 16.6。它只证明管理角色可连接，**不能**替代 `gcos_app` 认证，不能用于运行 CartService，不能证明运行时四元组一致。

## 5. 禁止事项复核

| 项目 | 状态 |
|---|---|
| 静默回退到管理员身份 | 未发生 |
| 失败后切换凭证源重试 | 未发生 |
| 修改角色口令或 verifier | 未发生 |
| 查询 `pg_authid` 或秘密字段 | 未发生 |
| 输出连接串、口令、traceback | 未发生 |
| 生产库连接 | 未发生 |
| 真实凭证发布/轮换 | 未发生 |

## 6. 裁决输入

需创始人另行授权后才能进行以下任一事项：

1. 对 `gcos_app` 凭证来源与注入链路做独立只读诊断；
2. 安全轮换并同步 `gcos_app` 凭证；
3. 在新授权下重新执行本集成验收。
