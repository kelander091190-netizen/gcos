# Phase 20 测试结果

日期：2026-12-09  
证据：`docs/internal-readiness/phase20/evidence/P20_FINAL_GATES.log`

## 1. 全量测试

| 范围 | Passed | Failed | Skipped | 说明 |
|---|---:|---:|---:|---|
| apps/api | 970 | 0 | 171 | 132 test files passed，14 skipped |
| apps/web | 264 | 0 | 0 | 46 test files passed |
| 合计 | 1,234 | 0 | 171 | 不含 packages 单独计数 |

## 2. Phase20 定向测试

### API（33 passed / 6 files）

- `src/buyer/phase20-buyer-services.test.ts` — 7 tests
- `src/phase20-persistence.test.ts` — 3 tests
- `src/phase20-http-contracts.test.ts` — 3 tests
- `src/buyer/buyer-scoped-cart.test.ts` — 12 tests
- `src/refund/tests/refund-controller.test.ts` — 4 tests
- `src/website/public-website.controller.test.ts` — 4 tests

### Web（18 passed / 3 files）

- `src/lib/phase20-buyer-static.test.ts` — 4 tests
- `src/lib/buyer-cart-api.test.ts` — 8 tests
- `src/lib/buyer-cart-page.static.test.ts` — 6 tests

### Ops / Outbox / AccountLifecycle 适配器包（62 passed / 10 files）

- phase14-ops-atomic-mutation 12
- postgres-ops-store 7
- outbox-platform 8
- postgres-ops-read.store 8
- ops-atomic.service 6
- account-lifecycle 7
- account-lifecycle.facade 4
- identity-migration.protection 3
- outbox-mode-routing 3
- account-lifecycle.safety 4

## 3. 静态与工程门禁

| 门禁 | 结果 |
|---|---|
| apps/api typecheck | PASS |
| apps/web typecheck | PASS |
| apps/api ESLint | PASS |
| apps/web ESLint | PASS |
| Prettier check | PASS |
| verify-baseline | PASS 21/21 |
| verify-migration-ledger | PASS 54/54 |
| verify-definer-baseline | READ-ONLY COMPLETE |
| frozen hashes | PASS 3/3 |
| packages build | PASS |
| API nest build | PASS |
| Web next build | PASS，97 static pages |

## 4. 已知非失败提示

- Vite CJS Node API deprecation：工具链提示。
- Next.js ESLint plugin not detected：既有工作区 ESLint 配置提示。
- Rate-limit store unavailable：负向 guard 测试中的预期日志。
- 0043 未执行：本任务明确不授权 Migration Up/Down，不计为失败。

## 5. 未运行项

- Migration 0043 Up/Down 隔离 PG16 生命周期。
- 0043 新增 DEFINER 函数的权限 / RLS 负向运行态测试。
- 真实浏览器 authenticated E2E（缺隔离虚构凭据授权与 seed 数据）。
- 真实 Provider / 真实资金 / 生产 DB / 生产部署相关测试。
