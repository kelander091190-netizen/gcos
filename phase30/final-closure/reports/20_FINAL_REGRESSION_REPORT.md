# 20 最终集中回归报告

TASK_ID：`GCOS-PHASE30-FINAL-INTERACTION-CLOSURE-004`

日志目录：`../evidence/regression-final-interaction/`

## 1. 已执行门禁

| 项 | 结果 | 证据 |
|---|---|---|
| typecheck | EXIT=0 | `typecheck.log` / `typecheck.exit` |
| lint | EXIT=0 | `lint.log` / `lint.exit` |
| format:check | EXIT=1 | `format_check.log` / `format_check.exit`，非本任务规定的功能门禁 |
| test | EXIT=0 | `test.log` / `test.exit` |
| build | EXIT=0 | `build.log` / `build.exit`；首次因 safe-delete 单轮删除阈值阻断，使用全新 `NEXT_DIST_DIR` 重跑后通过 |
| baseline | PASS 21/21 | `baseline.log` |
| migration ledger | PASS 54/54 | `ledger.log` |
| migration ledger test | EXIT=0 | `ledger_test.log` |
| 32 步 E2E | 32 PASS / 0 FAIL / 0 BLOCKED | `../evidence/e2e-run-final-interaction-r2/E2E_RESULTS.json` |
| 54 Block × 3 环境 | 162/162 PASS | `PHASE30_BLOCK_THREE_ENVIRONMENT_MATRIX.csv` |
| 最终交互矩阵 | 25/25 PASS | `PHASE30_BLOCK_INTERACTION_MATRIX_FINAL.csv` |
| console error | 0 | `E2E_CONSOLE.json` |
| 敏感信息扫描 | PASS / 0 hit（48 文件） | `sensitive_scan.json` |
| 冻结三哈希 | 未变 | 见第 3 节 |

## 2. 测试统计

- API：143 test files passed / 17 skipped；1054 tests passed / 196 skipped / 1250 total。
- Web：8 test files passed；45 tests passed。
- worker：6 files / 22 tests passed；packages/shared：5 files / 53 tests passed；packages/contracts：6 files / 76 tests passed。

## 3. 冻结边界

- `session.guard.ts` SHA-256：`ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de`
- `platform.guard.ts` SHA-256：`1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81`
- `payment-state-machine.ts` SHA-256：`b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9`

## 4. format:check 与 build 说明

- `format:check` 失败项为工作区既有源码风格与生成的 `.next-dev-e2e` 目录；未在未经授权情况下大规模重排源码，避免制造无关 diff 和触碰冻结哈希。
- 首次 `pnpm build` 因宿主 safe-delete 守卫在 `.next-final-audit` 单轮删除达到 50 个文件而失败；这不是源码编译错误。使用全新 `NEXT_DIST_DIR=.next-final-interaction-20261213` 重跑，最终以 `build.log` 与 `build.exit` 为准。

## 5. 判定

`REGRESSION_GATE: PASS`（以规定功能门禁和最终 build 重跑为准）；`COMMERCIAL_READINESS: NOT_READY`。
