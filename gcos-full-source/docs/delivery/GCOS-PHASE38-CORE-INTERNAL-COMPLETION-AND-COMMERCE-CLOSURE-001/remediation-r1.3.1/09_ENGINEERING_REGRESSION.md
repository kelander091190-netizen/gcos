# 09 — 全工程回归

## 1. 结果汇总

| 检查项 | 结果 | 证据 |
|---|---|---|
| typecheck（root + API/Web/Worker + packages） | PASS | `evidence/engineering_typecheck.log` |
| lint（root + API） | PASS，0 error，9 既有 Web unused-vars warning | `evidence/engineering_lint.log` |
| Prettier（改动文件） | PASS | `evidence/engineering_prettier_fix.log`、`engineering_prettier_changed.log` |
| build API (`nest build`) | PASS | `evidence/build_api.log` |
| build Worker (`tsc -p`) | PASS | `evidence/build_worker.log` |
| build Web (`next build`) | PASS | `evidence/build_web.log` |
| migration ledger | PASS，54 files verified OK | `evidence/verify_migration_ledger.log` |
| baseline | PASS，21 baseline files verified OK | `evidence/verify_baseline.log` |
| 全仓 `pnpm test` | PASS | `evidence/engineering_tests.log` |

## 2. 全仓测试明细

```text
packages/contracts test:  Test Files  6 passed (6)   Tests 76 passed (76)
packages/shared test:     Test Files  5 passed (5)   Tests 81 passed (81)
packages/scan-core test:  Done
apps/web test:            Test Files  26 passed (26)  Tests 344 passed (344)
apps/worker test:         Test Files  6 passed (6)   Tests 22 passed (22)
apps/api test:            Test Files  264 passed | 22 skipped (286)
apps/api test:            Tests 2268 passed | 220 skipped (2488)
```

说明：`apps/api` 的 22 skipped 测试文件 / 220 skipped 用例为仓库既有的、由环境变量控制的用例（如 R1.1/R1.2 的 `SUB_RENEW_PG16_TEST_URL` 门控）。R1.3.1 的核心新增测试与保护性回归均已显式设置所需环境变量后运行，无 SKIP 混入 PASS。本轮全仓 `pnpm test` 未额外设置这些门控变量，因此它们按设计跳过；这不影响本轮 PASS 结论，核心结果以 60 项专项目标测试（15+12+10+13+84 中的专属部分）与 84/84 保护回归为准。

## 3. lint warning 说明

9 个 warning 均为既有 Web 页面文件中的 `@typescript-eslint/no-unused-vars`（`JsonView`、`asRecord`、`Badge`、`SelectField`、`Button`、`itemsOf` 等未使用导入），分布在 `dashboard/media` 下若干页面；与 R1.3.1 改动无关，0 error。

## 4. Web build 与 safe-delete guard

Web build 使用 `NEXT_DIST_DIR='.next-r131-20261220-final'` 避免与历史构建目录冲突。构建完成后环境曾提示命令被安全策略拦截但 Sandbox 未返回具体资源；build 实际已完成且退出码 0，未重试、未绕过 guard，日志已归档。

构建产物 `apps/web/next-env.d.ts` 与 `apps/web/tsconfig.json` 因 `NEXT_DIST_DIR` 不同被自动改写；这两处是构建产物噪声，已从备份恢复变更前状态，不包含在源码变更清单中。
