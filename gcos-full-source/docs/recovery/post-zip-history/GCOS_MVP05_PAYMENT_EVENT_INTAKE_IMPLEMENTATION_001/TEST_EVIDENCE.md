# PAY-EI 测试证据

## 1. 执行命令与结果

### 1.1 API 类型检查

```text
pnpm --dir <workspace> --filter @gcos/api typecheck
EXIT=0
```

### 1.2 PAY-EI 定向测试

```text
vitest run src/payment-intake --root <workspace>/apps/api

✓ src/payment-intake/payment-intake.service.test.ts (10 tests)
✓ src/payment-intake/alert-outbox-worker.test.ts (5 tests)

Test Files  2 passed (2)
Tests       15 passed (15)
EXIT=0
```

### 1.3 契约包测试

```text
pnpm build:packages
pnpm --filter @gcos/contracts test

Test Files  6 passed (6)
Tests       76 passed (76)
EXIT=0
```

### 1.4 API 全量测试

```text
pnpm --filter @gcos/api test

Test Files  35 passed | 12 skipped (47)
Tests       365 passed | 159 skipped (524)
EXIT=0
```

测试日志中出现的 RateLimitGuard ERROR 为既有负向测试打印，不影响退出码或测试结果。

## 2. 日志索引

| 文件 | 内容 |
|---|---|
| `01_TYPECHECK.log` | API TypeScript 类型检查 |
| `02_PAY_EI_TESTS.log` | PAY-EI 15 项定向测试 |
| `03_CONTRACTS_TESTS.log` | 契约包构建与 76 项测试 |
| `04_API_FULL_TESTS.log` | API 全量 524 项测试统计 |
| `05_FROZEN_SHA.log` | 冻结文件 SHA-256 |

## 3. 测试边界声明

- 上述测试均为 Node/Vitest 离线测试；
- 使用 `InMemoryPaymentIntakeStore`；
- 未连接 PostgreSQL、Redis 或 Provider；
- 不能替代真实 PG16 行锁、约束、RLS、权限与原子性验证；
- 不能替代真实 Provider Sandbox 验签、事件 ID 作用域、重试与乱序验证。
