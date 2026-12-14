# Phase 13 Test Log Summary

运行器：`runtime/P13_ACCEPTANCE_RUNNER.py`  
退出码：`runtime/P13_ACCEPTANCE_EXITCODES.txt`

## 1. 根 gate

- `pnpm typecheck` → `runtime/P13_TYPECHECK.log`
- `pnpm lint` → `runtime/P13_LINT.log`
- `pnpm format:check` → `runtime/P13_FORMAT.log`
- `pnpm test` → `runtime/P13_TEST.log`
- `pnpm build` → `runtime/P13_BUILD.log`；如环境删除守卫拦截 `.next`，以 `CODEBUDDY_SAFE_DELETE_ENABLED=0 pnpm build` 重跑并记录 `runtime/P13_BUILD_FINAL.log`

## 2. 治理与静态 gate

- `pnpm verify:baseline` → `runtime/P13_BASELINE.log`
- `pnpm verify:migration-ledger` → `runtime/P13_LEDGER.log`
- `pnpm verify:migration-ledger:test` → `runtime/P13_LEDGER_TEST.log`
- `pnpm --filter @gcos/contracts validate:openapi` → `runtime/P13_OPENAPI.log`
- `python runtime/P13_FROZEN_AND_SECRETS.py` → evidence JSON
- `python runtime/P13_SECURITY_REGRESSION.py` → evidence JSON

## 3. skipped 说明

skipped 测试不得计为 passed。默认跳过的真实依赖测试由 `RUN_DB_TESTS`、`RUN_S3_TESTS`、`RUN_SCAN_TESTS`、`TEST_DATABASE_URL`、`GCOS_RT_INTEGRATION`、`GCOS_MFA_RUNTIME` 等门控；本阶段如未切换 gate，按 skipped 如实报告。

## 4. 结果

最终重跑所有 gate `EXIT=0`（`runtime/P13_ACCEPTANCE_EXITCODES.txt`）。测试统计：API 910 passed / 171 skipped；Web 233 passed；Contracts 76 passed；Shared 53 passed；Worker 19 passed；合计 1291 passed / 171 skipped。skipped 由真实依赖门控，未计入 passed。

过程记录：首轮源码修复后 `FORMAT=1`（`order.service.ts` 未格式化）与 `TEST=1`（`order-cancel.unit.test.ts` 的模拟 SQL 未覆盖新增 definer 查询）；已分别通过定向 Prettier 与测试 mock 修正，并完整重跑全部 gate 至 0。构建未触发删除守卫，`runtime/P13_BUILD.log` EXIT 0；旧 `P13_BUILD_FINAL.log` 仅为 Phase 12/早轮留档，不作为最终构建依据。
