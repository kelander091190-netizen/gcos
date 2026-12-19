# 09 — 工程回归与真实退出码

## 1. 统计口径

- 只记录真实命令与真实退出码。
- `SKIP` 不计入 `PASS`。
- 失败项不隐藏，分别标记为本轮修复、环境限制或历史遗留。
- 格式化后已重跑全部关键检查。

## 2. 格式化后静态检查

| 项目 | 命令 | 退出码 | 结果 |
|---|---|---:|---|
| root typecheck | `pnpm typecheck` | 0 | PASS |
| API typecheck | `pnpm --filter @gcos/api typecheck` | 0 | PASS |
| Web typecheck | `pnpm --filter @gcos/web typecheck` | 0 | PASS |
| Worker typecheck | `pnpm --filter @gcos/worker typecheck` | 0 | PASS |
| API build | `pnpm --filter @gcos/api build` | 0 | PASS |
| Worker build | `pnpm --filter @gcos/worker build` | 0 | PASS |
| root lint | `pnpm lint` | 0 | PASS |
| API lint | `pnpm --filter @gcos/api lint` | 0 | PASS |
| baseline 校验 | `pnpm verify:baseline` | 0 | PASS |
| migration ledger | `pnpm verify:migration-ledger` | 0 | PASS |
| R1.1 改动文件格式 | `prettier --check <R1.1 changed files>` | 0 | PASS |
| 全仓格式 | `pnpm format:check` | 1 | 历史遗留，见 13 |

日志：`evidence/typecheck_after_format.log`、`api_typecheck_after_format.log`、`web_typecheck_after_format.log`、`worker_typecheck_after_format.log`、`api_build_after_format.log`、`worker_build_after_format.log`、`root_lint_after_format.log`、`api_lint_after_format.log`、`format_check_after_format.log`、`changed_files_format_check.log`、`verify_baseline_after_format.log`、`verify_migration_ledger_after_format.log`。

## 3. Web / root build

| 项目 | 命令/方式 | 退出码 | 结果 |
|---|---|---:|---|
| Web 默认目录 build | `pnpm --filter @gcos/web build` | 1 | safe-delete 保护拦截 |
| Web 旧隔离目录 build | `NEXT_DIST_DIR=.next-r11-isolated pnpm build` | 1 | 残留 manifest 导致 `/icon.svg` invariant |
| root 旧隔离目录 build | `NEXT_DIST_DIR=.next-r11-isolated pnpm build` | 1 | safe-delete 保护拦截 |
| Web 全新隔离目录 build | `NEXT_DIST_DIR=.next-r11-clean-20261219C pnpm build` | 0 | PASS，92 静态页全部生成 |

未关闭 safe-delete，未强制删除任何 `.next` 目录。构建后 `apps/web/tsconfig.json` 已按字节恢复为基线；未留下自动插入的 include。详见 13 与 `evidence/web_build_clean_dist.log`。

root 全量 build 的真实退出码仍为 1，不计 PASS。

## 4. 数据库与业务测试（格式化后）

| 项目 | 命令 | 退出码 | 统计 |
|---|---|---:|---|
| PG16 setup | 初始化脚本应用全部 `[0-9][0-9][0-9][0-9]*.sql` | 0 | 74 migrations |
| DB 配额并发 | `vitest run src/unified/phase38-r1-1-db-quota.integration.test.ts` | 0 | 10 passed |
| 真实模块集成 | `vitest run src/unified/phase38-r1-1-real-module.integration.test.ts` | 0 | 12 passed |
| PG16 全套 | 5 个 PG16/persistence 测试文件 | 0 | 45 passed |
| R1 E2E 回归 | `vitest run src/unified/phase38-r1-e2e.test.ts` | 0 | 20 passed |
| RLS | `bash /tmp/gcos_r1_rls_test.sh` | 0 | `RLS_ALL_CHECKS_PASS cross_insert_rejected_exit=3` |
| root test | `pnpm test` | 0 | 见下表 |

日志：`evidence/pg16_setup.log`、`db_quota_concurrency_after_format.log`、`real_module_integration_after_format.log`、`pg16_all_after_format.log`、`phase38-r1-e2e-regression-after-format.log`、`rls_pg16_after_format.log`、`root_test_after_format.log`。

## 5. root test 明细

| 包 | 测试文件 | 测试数 |
|---|---|---:|
| apps/api | 255 passed / 22 skipped | 2169 passed / 220 skipped |
| apps/web | 26 passed | 344 passed |
| apps/worker | 6 passed | 22 passed |
| packages/contracts | 6 passed | 76 passed |
| packages/shared | 5 passed | 81 passed |

合计：298 个测试文件 PASS，2692 个测试 PASS；API 22 个文件与 220 个测试 SKIP，未计入 PASS。root test 真实退出码 0。

## 6. 结论

**ENGINEERING：PASS_WITH_GAPS**

PASS 部分：所有类型检查、API/Worker/Web build、lint、格式（改动文件）、baseline、migration ledger、PG16、并发、RLS、E2E、root test。  
GAP 部分：root 全量 build 被 safe-delete 拦截；全仓格式检查存在历史遗留失败。两项均不以任何方式伪装为 PASS。
