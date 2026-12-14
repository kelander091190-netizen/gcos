# WG32-06 交付报告：Phase31 遗留修复（GAP-OPS-01 / GAP-ADM-006 / GAP-LEDGER-01）

> 角色：impl-ops（Agent 2+4 / WG32-06）　日期：2026-12-13
> 工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
> 边界遵守：未改冻结 guard/PAY-SM/payment.ts/webhook.ts/amount.ts；未改权威账本；未连接生产库；未执行 0043/0044；未伪造测试通过。

## A. Ops 六 Port PG Durable Adapter（GAP-OPS-01）

**做了什么**
- 新增 `apps/api/src/ops/persistence/ops-repository-resolver.ts`：`OpsRepositoryBundle` 六域 + `resolveOpsRepository(mode, memory, postgres)`。默认 memory（shadow 仍 memory 权威、PG 仅回滚投影）；postgres 仅在六 adapter 全部初始化时选择 PG bundle，否则抛 `OpsRepositoryIncompleteError`（fail-closed），无混合 bundle、无双写包装。
- 新增 `apps/api/src/ops/persistence/postgres-ops-repositories.ts`：六个真实 PG 适配器（Dispute/Ticket/Notification/Outbox/PlatformAdmin/Audit），参数化 SQL 走 0031/0032 + 0050 admin 表，append-only 仅 INSERT/SELECT，`PostgresOpsRepositoryBundle.asBundle()` 组装单一权威集。
- 新增 `ops-repository-module.ts` + `ops.module.ts` 更新：注入六 PG 适配器与 bundle，`OPS_REPOSITORY_BUNDLE` 经 resolver 解析；postgres 模式 bootstrap 时任一 adapter 缺失即失败。
- 保持 `OPS_PERSISTENCE_MODE` / `OPS_OUTBOX_MODE` 非法值 fail-closed（既有 reader 未改）。
- 测试：`ops-repository-resolver.test.ts`（8）、`postgres-ops-repositories.test.ts`（7，逐 Port SQL/事务契约）、module static 由 resolver 测试覆盖。

**限制（如实）**：同步 domain services 仍绑定 InMemory port（useExisting），postgres 模式权威写路径走既有 `OpsAtomicService`/`OPS_READ_STORE`；六 PG 适配器为新增权威路径，未把同步 service 改成 async（避免破坏冻结调用约定）。无真实 PG 运行态 e2e（仅 fake-pool SQL 契约 + 迁移隔离验证）。

## B. ADM-006 Feature Flag 持久化（GAP-ADM-006）

**做了什么**
- 新增迁移 `0050_phase32_feature_flag.sql` + `.down.sql`（3 feature-flag 表 + 2 ops admin durability 表，全部 ENABLE+FORCE RLS + fail-closed platform GUC，default_enabled 约束 FALSE，event append-only trigger，PLATFORM_SRE 角色最小权限）。
- 新增 `postgres-feature-flag.repository.ts`：`commit()` 单事务写 flag + scope + event + audit，乐观锁 `FOR UPDATE` + `(key,version)` UNIQUE；读取强制 platform GUC。
- 新增 `resolve-feature-flag-repository.ts`：默认 memory，`postgres` 需 `isDurable()` 否则 `FLAG_PERSISTENCE_UNAVAILABLE`；`ops.module.ts` 经工厂绑定 `OPS_FEATURE_FLAG_REPOSITORY`。
- 运行时消费点：`feature-flag.gate.ts`（`FeatureFlagGate`，五维匹配、fail-closed；缺失/错误一律 disabled）；`feature-flag.service.ts` create/mutate 前调用 `assertKillSwitchNotActive()` 消费 `ops.feature_flag_admin_kill` KILL_SWITCH（五维 environment/country/tenant/provider/module 匹配）。未改冻结 guard/PAY-SM；maker-checker + step-up 保持原样（`FLAG_CAPABILITY_DISABLED` 新增错误码 + HTTP 403）。
- 测试：`postgres-feature-flag.repository.test.ts`（6）、`feature-flag.gate.test.ts`（4）、`phase32-feature-flag-migration.static.test.ts`（7）；既有 `feature-flag-domain.test.ts` 仍全绿。

**限制（如实）**：`FEATURE_FLAG_CHANGE` 专用幂等 operation 未建（既有 `idempotencyKey` 进 event evidence_ref，但 0035/0040 CHECK 未扩展）——列为 BLOCKED；生产 durable 需 0050 经授权执行后由 ops 模式启用，本阶段仅隔离验证。

## C. 权威账本 + 交付一致性（GAP-LEDGER-01，技术准备）

- 新增 `LEDGER_REGISTRATION_PREP.md`：7 项登记前置清单（目标库裁决、逐库核验、哈希固化、baseline 断言、UP/DOWN 成对、UNKNOWN/ATTEMPTING 清零、独立审批）+ 本次哈希 + 0050 隔离验证事实。
- **BLOCKED_AUTH**：未修改权威控制文件，未伪造 APPLIED，未静默补登，未连接生产库。

## 迁移哈希（SHA-256）

- `0050_phase32_feature_flag.sql` = `317b7cf5aa82e3a5c3314bd25316a410236ebbd1dc7c165275f666d95c4f65a1`
- `0050_phase32_feature_flag.down.sql` = `f3307b759ee1b844d6d12cba033b6e5128374e70f48ede7b262573f248b72354`

## 隔离验证结果（gcos-migverify-pg16 / gcos_full_mig_verify_008，真实执行）

- 0050 UP ✓ / DOWN ✓ / Re-Up ✓；5 表 RLS ENABLE+FORCE ✓；platform 默认不可见 + GUC 生效 ✓；default_enabled CHECK ✓；event append-only ✓；乐观锁/历史版本 ✓；SRE 权限位 ✓；跨租户 fail-closed ✓；无 DELETE 授权 ✓。
- 0043/0044/0046-0049：未执行（BLOCKED）。
- 验证后已通过 DOWN 清理隔离库新增表。
- **原始 psql 日志（可追溯）**：`docs/internal-readiness/phase32/evidence/P32_0050_ISOLATED_MIGRATION.log`（真实 tee 捕获；复跑脚本 `scripts/p32_0050_isolated_verify.sh`）。日志含 UP/DOWN/Re-Up 退出码、5 表 relforcerowsecurity、GUC fail-closed（仅 scope GUC 被 RLS 拒绝、双 GUC 才 INSERT 成功）、跨租户 tenant_A=1/tenant_B=0、default_enabled=TRUE 被 CHECK 拒绝、append-only UPDATE 抛 `PHASE1_APPEND_ONLY_VIOLATION`、gcos_app 无 DELETE 授权、PLATFORM_SRE 最小权限；结束态 flag 表数=0（隔离库已清理）。

## typecheck / test

- `pnpm --filter @gcos/api typecheck`：**PASS**（0 error）。
- `pnpm --filter @gcos/api test`：**PASS** — 156 files passed / 17 skipped；1121 tests passed / 196 skipped（基线 151 passed / 1089 passed，新增 5 文件 32 测试）。未修改既有测试制造 PASS。

## BLOCKED 清单

1. **BLOCKED_AUTH** — 权威 V2 账本补登 0050 及 0043/0044/0046-0049：需独立书面授权 + 7 项前置清单。
2. **BLOCKED** — 0043/0044/0046-0049 历史 DB 执行状态裁决与结构核验（跨库分叉，禁止推定 APPLIED）。
3. **BLOCKED** — `FEATURE_FLAG_CHANGE` 专用幂等 operation（0035/0040 CHECK 扩展需新迁移 + 授权）。
4. **NOT_READY** — 生产启用 postgres 六 Port 权威 / feature flag durable 的 cutover：需 0050 授权执行 + 运行态 e2e。
5. 未改任何冻结文件；未连接生产库。
