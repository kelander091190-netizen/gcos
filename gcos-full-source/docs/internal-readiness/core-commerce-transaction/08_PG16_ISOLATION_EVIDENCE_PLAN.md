# 08 隔离 PG16 门控测试与跨租户负向补跑计划
## GCOS-CORE-COMMERCE-TRANSACTION-SYSTEM-COMPLETION — Task #72（db-lead，**只规划不执行**）

- 性质：**计划文档**。本文件不实际运行任何测试、不连生产、不改源码/Migration/配置、不执行迁移。
- 执行需先获 DR-DB-07（见 `07_DECISION_REQUESTS.md`）验证授权；未授权前下列命令均为模板，套件保持 SKIP，不计 PASS。
- 隔离环境唯一来源：本地 scratch PG16 容器 `gcos-phaseE-remediation-pg16`（127.0.0.1:55435，postgres 16.6，migadmin/migadmin_dev_only），Redis `gcos-phaseE-remediation-redis`（127.0.0.1:16381）；均为已就绪的干净隔离库（57/57 UP）。**不得连接生产或真实 Provider**。
- 证据目录（建议，仅命名规范，本轮不创建）：`docs/internal-readiness/core-commerce-transaction/evidence/`。

---

## 1. 现有隔离库与门控开关清单（已就绪，源码实证）

| 库名 | 用途 | 就绪状态 | 相关门控 env |
|---|---|---|---|
| `gcos_test` | RUN_DB_TESTS=1 gated 套件；allowlist `TEST_DB_NAME`（`test-db.config.ts:25`） | 57/57 UP，gcos_app 授权抽查通过 | `RUN_DB_TESTS=1`、`TEST_DATABASE_URL`、`APP_DB_PASSWORD` |
| `gcos_fee_snapshot_rls_verify_002` | FEE_SNAPSHOT_PG_RUNTIME=1 RLS 套件（实测 fee_snapshot FORCE + 双 GUC fail-closed） | 57/57 UP | `FEE_SNAPSHOT_PG_RUNTIME=1`、`FEE_SNAPSHOT_PERSISTENCE_MODE=postgres`、`FEE_SNAPSHOT_PG_DATABASE`（默认 `gcos_phase8_e2e_pg16_rt_001`）、`FEE_SNAPSHOT_PG_PORT`（默认 55432 → 本环境改 55435） |
| `gcos_phase8_e2e_pg16_rt_001` | `unified-postgres.integration.test.ts:28` 硬编码 TARGET_DB；已 seed 恰好 2 行 tenant | 57/57 UP，tenant 2 行 | `UNIFIED_PG_RUNTIME=1`、`UNIFIED_PG_HOST`、`UNIFIED_PG_PORT`（默认 55432 → 改 55435） |
| `gcos_chain_verify_003` | 真实 API/Web 链路 A/B/D 与浏览器夹具写入（避免污染 RLS 库） | 57/57 UP，137 表 | 由 qa-lead 链路使用 |

> 注意：`loadTestDbConfig` 有显式 allowlist（`test-db.config.ts:57-66`），`gcos_fee_snapshot_rls_verify_002`/`gcos_phase8_e2e_pg16_rt_001`/`gcos_chain_verify_003` **不在**该 allowlist；它们的门控套件走各自的 TARGET_DB/env（不经 `TEST_DATABASE_URL` allowlist）。RUN_DB_TESTS 套件只用 `gcos_test`。

---

## 2. 需补跑的门控测试矩阵（按 §13.2 八边界）

| # | 边界 | 测试文件 | 门控方式 | 当前证据状态 | 本计划目标 |
|---|---|---|---|---|---|
| 1 | Quote+Order | `buyer/buyer-checkout.runtime.integration.test.ts` | 需专用 runtime DB（旧 `gcos_buyer_rt_006`） | A_DATABASE PG16 PASS=61（D7 catalog 已补） | 复验首次建单无 42P01 + finalize 原子 |
| 2 | Order+PaymentIntent | `payment-intake/payment-intake.service.test.ts`、`integration/order-expected-evidence.provider.test.ts` | RUN_DB_TESTS=1（部分 gated） | L2/gated | 在 `gcos_test` 打开 gated 用例验证本地 intent 同事务 |
| 3 | PaymentEvent+State+Audit | `payment-intake/postgres-payment-intake.store.test.ts`（若存在）；`payment-event-intake-migrations.static.test.ts` | RUN_DB_TESTS=1 | P6/P8 辅助（L3） | 验证 inbox+state+audit 同事务与 UNKNOWN COMMIT 镜像 |
| 4 | Payment成功+OrderPaid | `financial-ledger/tests/order-settlement-transaction.test.ts` | RUN_DB_TESTS=1 / gated | test:179/:272/:317 已有断言（L2） | 在 PG16 实跑同事务提交 + bridge 缺失回滚 |
| 5 | OrderPaid+Fulfillment | `fulfillment/fulfillment.test.ts`；bridge 由边界4 测试覆盖 | memory 默认（切换需 DR-DB-02） | bridge FORCE RLS L1；worker 缺失 | 若 DR 批准，补 worker 幂等 + bridge 跨租户负向 |
| 6 | RefundCase+额度锁 | `refund/tests/`、`P0_A_REFUND_E2E_PG16` 证据 | 隔离退款 E2E | L3 辅助 | 复验行锁 + 累计退款上限 + 重放幂等 |
| 7 | Refund结果+Ledger Reversal | `refund/tests/refund-ledger-integration.test.ts` | unit（无真实资金） | OBSERVED_ONLY（L2） | 仅 synthetic 验证 reversal 边界，**不跑真实资金** |
| 8 | Dispute+Audit+Outbox | `ops/outbox/postgres-outbox-writer.test.ts`、`ops/persistence/ops-atomic.service.test.ts`、`phase14-ops-atomic-mutation.test.ts` | RUN_DB_TESTS=1 + OPS mode | P6_A/P7_A PASS（L1/L3） | 复验 business+audit+outbox 同事务 + claim fencing |

---

## 3. 跨租户负向与 fail-closed 用例矩阵（含 definer-only 表）

> 全部在隔离 scratch DB 用 synthetic 数据；`SET LOCAL app.tenant_id` 在 withTenant 事务内绑定，tenant A/B 用不同 ULID。

| 用例 ID | 目标对象 | 断言 | 现状证据等级 | 需补跑原因 |
|---|---|---|---|---|
| NEG-01 | `product`/`cart`/`quote_line`/`checkout_attempt`/`customer_order`/`order_fulfillment_bridge` (FORCE RLS) | tenant A 会话 SELECT/UPDATE tenant B 行 = 0 行或拒绝 | L1（A_DATABASE PASS=61 部分覆盖） | 全核心表统一负向复核 |
| NEG-02 | `payment_state`/`provider_event_inbox`/`payment_state_transition_audit` | 跨 tenant 读 0 行；无 GUC fail-closed（0 行） | L2 | 边界3 隔离负向未逐表记录 |
| NEG-03 | `fee_snapshot`（双 GUC） | 无 GUC→0；scope-only→0；actor-only→0；双 GUC→可见；tenant 分支跨租户 0 行 | L1（已实测，需归档为正式证据） | 双 GUC fail-closed 固化 |
| NEG-04 | `provider_webhook_audit`（append-only） | 无/单 GUC→0；tenant 分支跨租户 0；重放 2 审计行/业务 1 行；UPDATE/DELETE 被 guard 拒绝 | L1（A_DATABASE 已覆盖） | 归档正式证据 |
| NEG-05 | **definer-only 表**：`quote_access`、`financial_event`、`journal`、`journal_line`、`financial_reversal_state`、`refund_request`、`refund_evidence_identity` | gcos_app 直连 SELECT/INSERT 均被拒（L1 已实测 f/f/f）；经授权 SECURITY DEFINER 函数仅能访问授权范围；跨租户 definer 调用不得越权 | L2 + L1 权限抽查 | **本工作包要求显式覆盖 definer-only 表跨租户负向** |
| NEG-06 | `ops_dispute`/`ops_audit_entry`/`ops_outbox_entry`（非 FORCE / platform exception） | 平台作用域 claim/mark 正常；无 platform GUC 时普通 gcos_app 无法越权改 outbox；dedupe 重放不重复 | L2（P6/P7 辅助） | 平台例外安全边界复验 |
| NEG-07 | `0055` account_lifecycle 双 GUC | 单缺 GUC fail-closed；双 GUC 可见；legacy platform_context 0 行；rollback 无残留 | L1（A_DATABASE 已覆盖） | 归档正式证据 |
| NEG-08 | 事务回滚 | 各边界在 pre-commit 注入失败 → 全部写入回滚（无残留行） | L2（test 断言） | PG16 实跑 rollback 断言 |

---

## 4. 命令模板（**仅模板，未执行**）

> 以下均为 bash + psql/vitest 模板；`<...>` 为占位。执行前需 DR-DB-07 授权；不得指向生产。

### 4.1 目录/RLS 快照（psql，隔离库）
```bash
C=gcos-phaseE-remediation-pg16; AP=migadmin_dev_only
docker exec -e PGPASSWORD=$AP $C psql -U migadmin -d <DB> \
  -c "SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity,
        has_table_privilege('gcos_app',c.oid,'SELECT') sel,
        has_table_privilege('gcos_app',c.oid,'INSERT') ins,
        has_table_privilege('gcos_app',c.oid,'UPDATE') upd
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relkind='r' ORDER BY c.relname;" \
  > docs/internal-readiness/core-commerce-transaction/evidence/<EVID>_catalog.txt 2>&1
```
- `<DB>` ∈ {`gcos_test`, `gcos_fee_snapshot_rls_verify_002`, `gcos_phase8_e2e_pg16_rt_001`, `gcos_chain_verify_003`}；`<EVID>` 命名见 §5。

### 4.2 跨租户负向（聚合 SQL 模板，synthetic）
```bash
docker exec -e PGPASSWORD=$AP $C psql -U migadmin -d <DB> -v ON_ERROR_STOP=0 \
  -c "BEGIN;
      SELECT set_config('app.tenant_id','<TENANT_A>',true);
      SELECT count(*) FROM public.<TABLE> WHERE tenant_id='<TENANT_B>';  -- 期望 0
      COMMIT;" > .../evidence/<EVID>_neg_<TABLE>.txt 2>&1
```

### 4.3 gated Vitest 套件模板（隔离库，非生产）
```bash
# RUN_DB_TESTS gated（allowlist 仅 gcos_test）
RUN_DB_TESTS=1 \
TEST_DATABASE_URL='postgresql://migadmin:migadmin_dev_only@127.0.0.1:55435/gcos_test' \
APP_DB_PASSWORD=migadmin_dev_only \
pnpm --filter @gcos/api test -- <test-file> \
  > .../evidence/<EVID>_vitest.log 2>&1

# UNIFIED_PG_RUNTIME（TARGET_DB 硬编码 gcos_phase8_e2e_pg16_rt_001）
UNIFIED_PG_RUNTIME=1 UNIFIED_PG_HOST=127.0.0.1 UNIFIED_PG_PORT=55435 \
pnpm --filter @gcos/api test -- unified-postgres.integration.test.ts \
  > .../evidence/<EVID>_unified.log 2>&1

# FEE_SNAPSHOT_PG_RUNTIME（RLS 库）
FEE_SNAPSHOT_PG_RUNTIME=1 FEE_SNAPSHOT_PERSISTENCE_MODE=postgres \
FEE_SNAPSHOT_PG_DATABASE=gcos_fee_snapshot_rls_verify_002 \
FEE_SNAPSHOT_PG_HOST=127.0.0.1 FEE_SNAPSHOT_PG_PORT=55435 \
pnpm --filter @gcos/api test -- fee-snapshot-persistence.test.ts \
  > .../evidence/<EVID>_fee_rls.log 2>&1
```
> 门控关闭（未设 env）时这些套件 `describe.skip`，输出必须记 SKIP，**不得计入 PASS**。

---

## 5. 证据命名与判定规范

- 命名：`CC-E<NN>_<boundary|NEG|module>_<db| catalog>_<UTC时间戳>.<ext>`，例如：
  - `CC-E01_boundary4_order-settlement_gcos_test_20261216T010000Z.log`
  - `CC-E02_NEG-05_definer-only_gcos_test_20261216T010500Z.txt`
  - `CC-E03_fee_rls_gcos_fee_snapshot_rls_verify_002_20261216T011000Z.log`
- 每份证据须含：命令原文、环境/DB 名、原始输出、退出码、`server_version`、`PASS/FAIL/SKIP` 逐用例结论。
- 判定：只有隔离库原始输出中的 PASS 才计 PASS；SKIP/gated/INTERNAL_SIMULATION/MOCK_ONLY/OBSERVATION_ONLY 一律不计真实商业能力。
- 目录证据（`catalog.txt`）需覆盖 §3.1 全部 25 张关键表及 §4 的 RLS/FORCE/GRANT 值。

## 6. 前置条件与纪律
- 需 DR-DB-07 验证授权；未授权不执行。
- 仅隔离 PG16/Redis，不连生产、不连真实 Provider/资金/身份资料。
- 不修改任何源码/Migration/配置；本计划不创建文件、不跑测试。
- 跨租户负向必须真实用两租户 ULID + `SET LOCAL`，不得以"策略存在"替代负向结果。
- 与 `07_DECISION_REQUESTS.md`、`02_DATABASE_RLS_LEDGER_MAP.md`、`05_TEST_AND_E2E_PLAN.md` 口径一致。
