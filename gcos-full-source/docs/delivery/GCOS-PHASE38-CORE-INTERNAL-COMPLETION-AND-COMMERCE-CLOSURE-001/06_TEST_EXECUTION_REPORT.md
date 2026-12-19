# 测试执行报告（本轮真实重跑）

所有测试均在权威工作区 `<AUTHORITY_WORKSPACE>` 真实执行，日志为原始终端输出（RUN 行绝对路径已脱敏为 `<AUTHORITY_WORKSPACE>`，统计数字逐字保留）。

## API 全量回归
- 命令：`node_modules/.bin/vitest run`（CWD=apps/api）
- 时间：EXEC_START 2026-12-19T11:42:44+0800；EXEC_END 11:46:18+0800；Duration 212.65s
- 结果：**Test Files 250 passed | 23 skipped (273)；Tests 2124 passed | 221 skipped (2345)；failed 0；VITEST_EXIT_CODE=0**
- 与基线对比：passed 数字不变（250 files / 2124 tests）；skipped 各 +1（file+test）= 本轮新增 env-gated PG16 续费测试在未设 URL 时如实 SKIP。
- SKIP 未计入 PASS。日志：`evidence/api-full-phase38-20261219.log`

## 工程检查
- `pnpm typecheck`（递归 build:packages + 6 项目 typecheck）：ROOT_TYPECHECK_EXIT=0
- api typecheck：0；api build：0；web typecheck：0；worker typecheck：0
- 注：日志中首行 `tsc --noEmit -p tsconfig.json` 报 TS5058 是误用的错误命令（根目录无 tsconfig），随后已用正确命令 `pnpm typecheck` 重跑并全绿；保留该记录以示透明。
- 日志：`evidence/phase38_engineering_checks.log`

## 真实 PG16 集成（本轮新增，env-gated）
- 目标：隔离 scratch 库 gcos_sub_persist_verify_audit，0001..0071 共 73 迁移 UP_FAIL=0，临时超级用户角色。
- 命令：`SUB_RENEW_PG16_TEST_URL=<scratch> vitest run src/unified/subscription-renewal-pg16.integration.test.ts --reporter=verbose`
- 结果：修复前 1 failed（billingPeriodKey=undefined）；修复后 **1 passed / 0 failed，VITEST_EXIT_CODE=0**。
- 临时库与角色已删除（role_cnt=0, db_cnt=0）。
- 日志：`evidence/subscription_renewal_idempotency_pg16.log`、`evidence/subscription_renewal_idempotency_BEFORE_FIX_reproduction.txt`

## 未执行（如实标注）
- Web / Worker 单元测试：本轮未单独重跑（沿用上一轮结果）；typecheck 已重跑通过。
- Lint：本轮未执行。
- 浏览器/W1-W3 截图验收：本轮未执行（沿用 Phase30 历史证据）。
- 生产迁移、生产 DB、真实 Provider：未执行（授权红线）。
- 上述未执行项**不计为 PASS**，在最终报告标注为 PASS_WITH_GAPS。
