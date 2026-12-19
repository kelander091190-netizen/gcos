# 09 — 测试执行报告

所有退出码均为本轮真实执行结果。SKIP 未计入 PASS。

## 工程检查

| 项目 | 命令 | 退出码 | 结果 | 日志 |
|---|---|---:|---|---|
| API typecheck | `pnpm --filter @gcos/api typecheck` | 0 | PASS | `evidence/typecheck.log` |
| Root typecheck | `pnpm typecheck` | 0 | PASS | `evidence/root_typecheck.log` |
| Web typecheck | root typecheck 内 `apps/web typecheck` | 0 | PASS | `evidence/root_typecheck.log` |
| Worker typecheck | root typecheck 内 `apps/worker typecheck` | 0 | PASS | `evidence/root_typecheck.log` |
| API build | `pnpm --filter @gcos/api build` | 0 | PASS | `evidence/api_build.log` |
| Worker build | `pnpm --filter @gcos/worker build` | 0 | PASS | `evidence/worker_build.log` |
| Root build | `pnpm build` | 1 | BLOCKED | `evidence/root_build.log` |
| Root lint | `pnpm lint` | 0 | PASS（9 个既有 warning，0 error） | `evidence/root_lint.log` |
| 改动文件格式 | `prettier --check <R1 files>` | 0 | PASS | `evidence/changed_files_format_check.log` |
| 全仓格式检查 | `pnpm format:check` | 1 | FAIL（仓库既有 17,100 文件格式漂移） | `evidence/root_format_check.log` |
| Baseline | `node scripts/verify-baseline.mjs` | 0 | PASS | `evidence/verify_baseline.log` |
| Migration ledger | `node scripts/verify-migration-ledger.mjs` | 0 | PASS | `evidence/verify_migration_ledger.log` |

`root build` 失败原因不是 TypeScript 或 R1 源码，而是当前执行环境的批量删除保护在 `next build` 清理 `apps/web/.next/static/chunks/...` 时拦截 `unlink`：

```text
[safe-delete][SAFE_DELETE_BULK_CONFIRM_REQUIRED] count=50 threshold=50
```

未绕过保护，未手工清理 `.next`。Web 源码类型检查与 Web 测试均通过；Web production build 需在有构建清理权限的环境复验。

## 测试

| 项目 | 命令 | 退出码 | 结果 | 日志 |
|---|---|---:|---|---|
| 20 项 SaaS E2E | `pnpm exec vitest run src/unified/phase38-r1-e2e.test.ts` | 0 | 20 passed / 0 skipped | `evidence/phase38-r1-e2e.log` |
| PG16 setup | `bash gcos_r1_pg16_setup.sh` | 0 | PG16_READY，73 migrations | `evidence/pg16_setup.log` |
| R1 PG16 集成 | `SUB_RENEW_PG16_TEST_URL=... vitest run src/unified/phase38-r1-pg16.integration.test.ts` | 0 | 2 passed | `evidence/pg16_integration.log` |
| RLS 跨租户 | `bash gcos_r1_rls_test.sh` | 0 | PASS | `evidence/rls_pg16.log` |
| 定向回归 | `vitest run subscription-renewal-pg16... unified-persistence.test.ts` | 0 | 21 passed | `evidence/targeted_regression.log` |
| 全仓测试 | `SUB_RENEW_PG16_TEST_URL=... pnpm test` | 0 | 253 files passed, 2147 API tests passed；Web 344 passed；Worker 22 passed | `evidence/root_test.log` |

全仓测试中的 22 个 skipped test files / 220 个 skipped tests 保持原有跳过状态，不计入 PASS；本轮 R1 要求的 20 项 E2E、PG16 与 RLS 均已单独真实执行并通过。

## 备份与恢复

| 项目 | 退出码 | 结果 | 日志 |
|---|---:|---|---|
| CURRENT 只读 verify | 1 | FAIL，作为不可靠恢复点记录 | `evidence/backup_verify_CURRENT_READONLY.log` |
| 安全备份 bootstrap D | 0 | PASS | `evidence/backup_safety_bootstrap_D.log` |
| 安全备份独立 verify D | 0 | PASS | `evidence/backup_safety_verify_D.log` |
| 隔离恢复演练 | 0 | 40/40 PASS | `evidence/restore_drill.log` |
| 临时恢复目录清理 | 0 | DONE | `evidence/restore_drill_cleanup.log` |

## 结论

- 本轮新增/改造相关测试全部真实执行且通过。
- 工程回归中 API/Web/Worker typecheck、API/Worker build、lint、测试均通过。
- 存在的工程缺口：root build 因执行环境 safe-delete 保护未能完成 Web production build；全仓 format:check 因既有格式漂移失败。两者均已保留真实日志，未伪造通过。
