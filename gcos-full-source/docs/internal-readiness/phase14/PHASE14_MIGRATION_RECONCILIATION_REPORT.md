# Phase 14 Migration 对账报告

任务：GCOS Phase 14 P0-B（DAT-05/DAT-06）
边界：仅隔离 PG16（`gcos_phase8_e2e_pg16_rt_001`）；无生产 Migration；不擅自回填历史控制表。

## 1. 文件级账本

`docs/MIGRATION_EXECUTION_LEDGER.md` 现登记 52 个迁移文件（UP/DOWN 各 26 组）。
`node scripts/verify-migration-ledger.mjs` → `[verify-migration-ledger] PASS: 52 migration files verified OK`。

本阶段新增并登记：
| 迁移 | UP SHA-256 | DOWN SHA-256 |
|---|---|---|
| 0040_phase14_ops_mutation_idempotency | `816e396f154ffff96b870727592e7b8a2ee6662cd2fd00084e3bd6c2746b6757` | `12c77ac794c76d6e07c30c6b88cad43bd56dbdeeddd1ea03f53b66bc53ceed7e` |
| 0041_phase14_mfa_recovery_tenant_isolation | `1e1aeedf84f03a765464148b0d110eaa7bed67c541977e1e51621d78fe581a7e` | `023853a7cdc2cab09122b09e1a210370ca273294750cbf3d266029eda2537543` |

实施过程中发现的真实缺陷并修复（均重新计算哈希、同步账本）：
1. 0040 `jsonb_build_object` 键分隔符误用冒号（3 处）→ 改为逗号；否则 PostgreSQL 语法错误。
2. 0041 回填假设 `app_user.tenant_id` 存在 → 该列不存在，改从 `membership` 派生。
3. 0041 Down 缺 `NO FORCE ROW LEVEL SECURITY` → 回滚后 FORCE 标志残留，补齐。
4. 0040 daily_series 原按 status 分组导致同日同币种重复点 → 改为按 `utc_day+currency` 分组并带 `sum(amount_minor)`。

## 2. 隔离库 V2 控制表对账

| 项 | 状态 |
|---|---|
| 控制表 `gcos_migration_registry_v2` | 56 行，`max(migration_id)=0026_commercial_v1_operations` |
| `gcos_migration_current_v2` | 登记至 0026（含 0014a patch、0025 generation=23） |
| 文件账本 vs 控制表差异 | 0027–0039（Phase 11–13）及 0040–0041（本阶段）未登记 |
| 性质 | Phase 13 已知保留缺口，非本阶段引入 |

处置：本阶段**不擅自回填** 0027–0041 到 V2 控制表。理由：
- Phase 13 已明确该差异为保留缺口，回填超出本任务书范围且需要独立的控制表写入授权；
- 0040/0041 的迁移正确性通过隔离库直接 DDL 的 Up→Down→Up 生命周期验证（见下），不依赖控制表登记。

## 3. 生命周期验证

`runtime/P14_MIGRATION_40_41_LIFECYCLE.evidence.json`：
- 探针格式：`aggregate_fn|mfa_tenant_col|mfa_rls_policy|helper_fn|rls+forcerls`
- before: `false|0|0|false|falsefalse`
- after_up1: `true|1|1|true|truetrue`
- after_down: `false|0|0|false|falsefalse`（与 before 完全一致）
- after_up2: `true|1|1|true|truetrue`
- 执行前在容器内 `pg_dump -Fc` 逻辑备份：`/tmp/p14_pre_40_41_lifecycle.dump`
- 结果：PASS

## 4. 判定
`DATABASE_CONSISTENCY: PASS_WITH_GAPS`。
- 文件账本 52/52 PASS；0040/0041 隔离库 Up→Down→Up PASS、回滚幂等。
- 保留缺口：V2 控制表仍仅登记至 0026（0027–0041 未登记），沿用 Phase 13 基线；不经控制表执行路径的 Migration 需后续独立授权后回填。
`COMMERCIAL_RELEASE: NOT_READY`。
