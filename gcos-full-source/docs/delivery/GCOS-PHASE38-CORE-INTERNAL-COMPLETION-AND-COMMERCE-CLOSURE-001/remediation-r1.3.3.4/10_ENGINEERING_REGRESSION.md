# 10 工程回归

## 执行结果

| 检查 | 命令 | 结果 | 日志 |
|---|---|---|---|
| 全仓测试 | `pnpm test` | EXIT 0；2846 PASS / 0 FAIL / 273 SKIP | `evidence/09c_root_full_test_final.log` |
| 全仓类型检查 | `pnpm typecheck` | EXIT 0 | `evidence/14_root_typecheck.log` |
| 全仓 lint | `pnpm lint` | EXIT 0（9 个既有 warning，0 error） | `evidence/16_root_lint.log` |
| 迁移账本 | `pnpm verify:migration-ledger` | EXIT 0；54 个迁移文件 OK | `evidence/12_migration_ledger_check.log` |
| 敏感信息扫描 | 变更文件 regex scan | EXIT 0；41 文件，0 hits | `evidence/13_sensitive_scan.log` |
| API 构建 | `pnpm --filter @gcos/api build` | EXIT 0 | `evidence/17_api_build.log` |
| Worker 构建 | `pnpm --filter @gcos/worker build` | EXIT 0 | `evidence/18_worker_build.log` |
| 根构建 | `pnpm build` | EXIT 1（Web 构建被环境 safe-delete guard 阻断） | `evidence/15_root_build.log` |

## Web 构建阻断说明

`pnpm build` 在 `apps/web` 的 `next build` 阶段失败，错误为：

```text
[safe-delete][SAFE_DELETE_BULK_CONFIRM_REQUIRED] {"count":50,"threshold":50,...}
```

这是本地运行环境的批量删除安全护栏事件，不是 TypeScript 编译或业务代码失败。根构建因此不能标 PASS；独立 Web 构建在本轮标为 BLOCKED_EXTERNAL/环境阻塞，未伪装成代码通过。

## 结论

除 Web 构建受本地安全护栏阻断外，本轮需要的内部工程回归均通过。Web 构建状态在最终 Gate 中按阻塞处理，不把 SKIP 或环境失败计入 PASS。
