# 测试执行失败历史（原始证据保留，不删除/不隐藏）

本文件记录 F 组独立执行中出现的失败，含原始日志路径、根因、处置。所有原始日志均保留。

## HF-01 — unified-postgres integration 首次执行失败（HARNESS_ENV）
- 日志：`baseline_20261213_unified_pg_integration.log`（EXIT_CODE=1）
- 现象：`Error: UNIFIED_PG_ENV_MISSING:APP_DB_PASSWORD`，8 tests skipped；末尾 pnpm 报 `Command "vitest" not found`（次生）。
- 根因：QA 侧用 `pnpm --filter @gcos/api exec vitest` + 行内环境变量，`APP_DB_PASSWORD` 未透传到测试进程；非产品缺陷。
- 处置：保留原日志；改用 `set -a; source <envfile>; set +a; pnpm --dir apps/api exec vitest` 重试 → `baseline_20261213_unified_pg_integration_RETRY.log` EXIT_CODE=0，8/8 PASS。
- 定性：QA_HARNESS_ENV_FAILURE（已修复），不构成产品缺陷。

## HF-02 — buyer-checkout runtime 首次执行失败（FROZEN_DB_SCHEMA_DRIFT + REDIS_PORT）
- 日志：`baseline_20261213_runtime_mfa_buyer.log` 中 Buyer 段（BUYER_EXIT_CODE=1；同段 MFA 段 MFA_EXIT_CODE=0 PASS）
- 现象：
  1. `[ioredis] connect ECONNREFUSED 127.0.0.1:6379`（测试未显式设 REDIS_PORT，实际 Redis 在 16379）；
  2. `error: relation "public.product_category_policy" does not exist` at `CategoryPolicyAdminService.ensureDefaults` (onModuleInit) → 应用引导失败，4 tests skipped。
- 根因：目标库 `gcos_buyer_rt_006` 是冻结基线（s2_test + 0016，30 张表），不含 0030 迁移新增的 `product_category_policy`；而当前生产代码 `category-policy.service.ts` 在 onModuleInit 写入该表。属冻结测试库与现行代码的 schema 漂移。
- 处置：保留原日志；重试改用含 buyer_session + product_category_policy 的隔离库 `gcos_phase8_e2e_pg16_rt_001`，并设 REDIS_PORT=16379 → `baseline_20261213_buyer_runtime_RETRY.log`。
- 定性：QA_HARNESS_TARGET_DB_MISMATCH（非产品功能缺陷），但暴露一个需 B组/QA 关注的**夹具维护问题**：冻结 `gcos_buyer_rt_006` 已无法启动当前 buyer runtime 测试。建议在 Phase36 收尾时更新夹具或固化正确目标库，避免 CI 误判。

> 说明：HF-01/HF-02 均为执行环境/夹具问题，重试通过后以 PASS 计入统计；失败日志与重试日志并存，判定可追溯。
