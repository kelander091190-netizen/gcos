# 源码变更清单

## 1. 真实来源

逐文件 SHA-256、字节数与行数只保留一份真实来源：

- `evidence/BASELINE_BEFORE.json` / `evidence/BASELINE_BEFORE.txt`
- `evidence/BASELINE_AFTER.json` / `evidence/BASELINE_AFTER.txt`

完整统一差异：

- `evidence/SOURCE_DIFF_V2.diff` — 正式差异证据，655 行。
- `evidence/SOURCE_DIFF.diff` — 本地重定向失败留下的空/锁定残留，不作为证据，不删除。

## 2. 新增文件

| 文件 | 行数（修改后） | 用途 |
|---|---:|---|
| `apps/api/src/db/db-env-keys.ts` | 75 | 共享环境键契约、规范口令键、历史别名映射、稳定错误 |
| `apps/api/src/db/database.config.ts` | 264 | 运行时与隔离测试统一配置入口、profile 边界、参数校验 |
| `apps/api/src/db/database.config.test.ts` | 198 | 17 项不含真实凭证的配置加载单测 |

## 3. 修改文件

| 文件 | 修改前行数 | 修改后行数 | 变更摘要 |
|---|---:|---:|---|
| `apps/api/src/db/database.module.ts` | 75 | 74 | 移除硬编码开发口令与所有隐式默认；委托 `loadRuntimeDatabaseConfig()` |
| `apps/api/src/db/test-db.config.ts` | 301 | 300 | 使用共享键契约与集中别名映射；不读取进程 `APP_PASSWORD` |

## 4. 未修改文件（冻结边界证明）

以下文件修改前后 SHA 完全一致：

- `apps/api/src/db/test-db.config.test.ts`
- `apps/api/src/app.module.ts`
- `apps/api/src/main.ts`
- `apps/api/src/config.ts`
- `apps/api/src/cart/cart.module.ts`
- `apps/api/src/cart/cart.postgres.ts`
- `apps/api/src/cart/cart.postgres.integration.harness.ts`
- `apps/api/package.json`

因此本轮未修改 Cart 业务逻辑/PostgreSQL 适配器、应用启动入口或依赖清单。

## 5. 静态验证

```text
STATIC VALIDATION CHECKS: 19
PASSED: 19
FAILED: 0
NO_HARDCODED_DEV_PASSWORD: PASS
NO_PROCESS_ENV_APP_PASSWORD_READ: PASS
NO_NULLISH_PASSWORD_FALLBACK: PASS
NO_CONSOLE_LOGGING_IN_CONFIG: PASS
UNCHANGED_FROZEN_FILES: PASS
```

详见 `evidence/STATIC_VALIDATION_RESULT.txt`。

## 6. 差异范围结论

```text
AUTHORIZED_FILES_CHANGED: 2
AUTHORIZED_FILES_ADDED: 3
UNAUTHORIZED_FILES_CHANGED: 0
DATABASE_OBJECTS_CHANGED: 0
CREDENTIALS_GENERATED: 0
```
