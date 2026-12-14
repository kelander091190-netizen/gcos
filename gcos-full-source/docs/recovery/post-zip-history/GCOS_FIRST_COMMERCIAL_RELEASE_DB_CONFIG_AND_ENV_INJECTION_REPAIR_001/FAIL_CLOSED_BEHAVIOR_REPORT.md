# Fail Closed 行为报告

## 1. 结论

```text
FAIL_CLOSED ENTRY POINTS: VERIFIED
SOURCE DEFAULTS FOR PASSWORD/HOST/PORT/DB: NONE
IMPLICIT APP_PASSWORD PROCESS ALIAS: NONE
AUTOMATIC RETRY: NONE
NETWORK ACTION ON CONFIG ERROR: NONE
```

## 2. 稳定错误码

| 错误码 | 触发条件 | 行为 |
|---|---|---|
| `APP_DB_PASSWORD_REQUIRED` | 进程环境缺少 `APP_DB_PASSWORD` | 抛出配置错误；不读取 `APP_PASSWORD` |
| `DB_PROFILE_REQUIRED` | 缺少 `GCOS_DB_PROFILE` | 抛出配置错误 |
| `DB_PROFILE_INVALID` | profile 不在允许集合 | 抛出配置错误 |
| `DB_ENV_VALUE_REQUIRED` | user/host/port/database 缺失 | 抛出配置错误 |
| `DB_ENV_VALUE_INVALID` | host/port/user/database/sslmode 格式非法 | 抛出配置错误 |
| `DB_NAME_FORBIDDEN_FOR_PROFILE` | profile 与目标库边界冲突 | 抛出配置错误 |
| `ISOLATED_TEST_PROFILE_NOT_SUPPORTED_BY_RUNTIME_POOL` | 运行时池误选 `isolated-test` | 抛出配置错误并指向测试入口 |
| `ISOLATED_TEST_CONFIG_INVALID` | 隔离测试入口二次断言失败 | 抛出配置错误 |

测试侧既有错误码保持不变：`TEST_DATABASE_URL_REQUIRED`、`APP_DB_PASSWORD_REQUIRED`、`CONNECTION_STRING_INVALID`、`DANGEROUS_DB_TARGET`、`TEST_DB_NAME_NOT_ALLOWED`、`ADMIN_USER_NOT_ALLOWED`、`POOL_TARGET_MISMATCH`、`TEST_DB_ENV_FILE_UNREADABLE`。

## 3. 参数校验

| 参数 | 校验 |
|---|---|
| user | 非空；仅允许字母、数字、`_`、`.`、`-` |
| host | 非空；普通主机名/IP 或方括号 IPv6 |
| port | 1–65535 的十进制整数字符串 |
| database | 非空；仅允许字母、数字、`_`、`.`、`-` |
| sslmode | `disable` / `allow` / `prefer` / `require` / `verify-ca` / `verify-full` |
| password | 仅要求非空；不读取、验证、输出或记录内容 |

## 4. 错误消息安全

所有新错误消息只含键名与错误类别。单测明确断言：

```text
FAKE_APP_PASSWORD not in error message
```

测试使用明显占位值：`UNIT_TEST_APP_PLACEHOLDER_NOT_A_SECRET`、`UNIT_TEST_ADMIN_PLACEHOLDER_NOT_A_SECRET`。这些不是真实凭证，也未用于任何数据库连接。

## 5. 失败后的动作

```text
NO DEFAULT FALLBACK
NO APP_PASSWORD PROCESS ALIAS
NO CONNECTION ATTEMPT
NO RETRY
NO ROLE CHANGE
NO MIGRATION
NO CART INTEGRATION RESUMPTION
```

## 6. 验证证据

- `CONFIG_TEST_RESULTS.csv`
- `evidence/TESTS_AFTER_raw.txt`
- `evidence/STATIC_VALIDATION_RESULT.txt`
- `evidence/SOURCE_DIFF_V2.diff`
