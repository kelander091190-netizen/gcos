# 09 — 全量工程回归

## 1. 结果总览

| 项目 | 结果 | 证据 |
|---|---|---|
| Root typecheck | PASS | `evidence/engineering_typecheck.log` |
| Root lint | PASS（9 个既有 web warning，0 error） | `evidence/engineering_lint.log` |
| R1.3 改动文件 Prettier | PASS | `evidence/engineering_prettier_changed.log` |
| API build | PASS | `evidence/build_api.log` |
| Web build | PASS | `evidence/build_web.log` |
| Worker build | PASS | `evidence/build_worker.log` |
| 全仓测试 | PASS | `evidence/engineering_tests.log` |
| 迁移账本核验 | PASS | `evidence/verify_migration_ledger.log` |
| 基线核验 | PASS | `evidence/verify_baseline.log` |

## 2. typecheck 发现并修复的问题

第一次 typecheck 暴露 7 个真实缺陷：

1. `phase38-r1-3-database-permission-attack.integration.test.ts` 中 `sqlState` 未使用。
2. 同文件中 `message` 未使用。
3. `asApp()` 回调声明为 `Promise<void>`，但传入 `client.query()` 返回 `Promise<QueryResult>`。
4. 第 02 项查询回调同上。
5. 第 03 项查询回调同上。
6. 第 05 项 UPDATE 回调同上。
7. `quota-expiry.worker.ts` required 参数跟在 optional 参数后（TS1016）。

修复：删除未使用辅助函数；回调类型改为 `Promise<unknown>`；`QuotaExpiryWorkerService` 构造函数改为 repo-first；测试中直接实例化同步更新。修复后 typecheck PASS。

## 3. 测试结果

| 包 | 文件 | 测试 |
|---|---:|---:|
| shared | 5 passed | 81 passed |
| contracts | 6 passed | 76 passed |
| scan-core | 无测试文件 | 0 |
| web | 26 passed | 344 passed |
| worker | 6 passed | 22 passed |
| api | 261 passed / 22 skipped | 2231 passed / 220 skipped |

R1.3 目标测试在全仓运行中均通过：

- media worker E2E：16/16
- quota expiry worker：5/5
- database permission attack：13/13

API 的 SKIP 是仓库既有、由各自环境变量守卫的测试，不计入 R1.3 PASS。本轮未把任何目标测试标记为 SKIP 或 NOT_RUN。

## 4. Web build 环境说明

Web build 使用全新 `NEXT_DIST_DIR=.next-r13-20261220-final`，避免清理既有 `.next*` 目录触发 safe-delete guard。日志显示 `Compiled successfully` 与 `Generating static pages (92/92)`。执行工具层返回过一次 safe-delete 策略提示；未关闭 guard、未重试、未删除历史构建目录，构建产物本身已完整生成。

## 5. 结论

工程回归 PASS（含上述环境说明）。未通过关闭安全策略或绕过 guard 换取通过。
