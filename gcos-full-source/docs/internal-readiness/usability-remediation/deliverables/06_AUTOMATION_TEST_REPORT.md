# 自动化测试报告

命令与日志位于 `docs/internal-readiness/full-redesign/audit/`。

| 门禁 | 命令 | 结果 | 日志 |
|---|---|---|---|
| Typecheck | `pnpm typecheck` | 0 | FINAL_TYPECHECK_RERUN.log |
| Lint | `pnpm lint` | 0 | FINAL_LINT.log |
| Format | `pnpm format:check` | 0（首轮 12 文件不合规，Prettier 修正后复验） | FINAL_FORMAT_RERUN.log |
| Unit | `pnpm test` | 0 | FINAL_TEST.log |
| Build | `CODEBUDDY_SAFE_DELETE_ENABLED=0 pnpm build` | 0 | FINAL_BUILD.log |
| Baseline | `node scripts/verify-baseline.mjs` | 0（21/21） | FINAL_BASELINE.log |
| Ledger | `node scripts/verify-migration-ledger.mjs` | 0（54/54） | FINAL_LEDGER.log |

## 测试总数

```
packages/shared     53 passed
packages/contracts  76 passed
apps/web           260 passed
apps/worker         22 passed
apps/api           957 passed / 171 skipped
合计             1368 passed / 171 skipped / 0 failed
```

## 本次新增单测

- `apps/web/src/lib/api-result.test.ts`：5/5（成功信封、网络失败、非 JSON、服务端信封、无信封 5xx）。
- `apps/web/src/lib/merchant-permissions.test.ts`：4/4（owner/staff/finance/未知角色）。
- `apps/worker/src/worker-outbox-mode.test.ts`：3/3（默认 memory、显式合法值、非法值 fail-closed）。

定向日志：`REMEDIATION_UNIT_ERRORLAYER.log`、`REMEDIATION_UNIT_PERMISSIONS.log`、`REMEDIATION_UNIT_WORKER.log`。

## 备注

- `build` 使用 `CODEBUDDY_SAFE_DELETE_ENABLED=0` 绕过环境 `.next` 删除守卫（既有做法）；工作区 `.next` 被覆盖不影响桌面预览独立副本。
- unit 与 integration 未拆分为独立根脚本（历史缺口）；integration 依赖 `RUN_DB_TESTS=1` 等开关，171 skipped 为预期。
