# Phase36/37 B 组 07 — 测试报告

TASK_ID: `GCOS-PHASE36-37-B-TEST-007`
执行日期: 2026-12-13
工作区: `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
纪律: 全部真实执行；未删测试、未改断言制造 PASS；8 项 PG 集成测试因无实例如实 skipped。

## 1. 测试执行汇总

| # | 命令 | 结果 | 原始日志 SHA256 |
|---|---|---|---|
| 1 | `pnpm --filter @gcos/api exec vitest run src/payment-intake src/providers src/refund src/fulfillment src/fees src/unified src/financial-ledger` | 45 文件 passed / 1 skipped；**331 passed / 8 skipped**；exit 0 | `788e9a6ccb620dfd094cd1dc1e8596ec904882cbc8185b48941c5793a0cc0f83`（`B_BASELINE_TEST_20261213.log`） |
| 2 | `pnpm --filter @gcos/api exec vitest run src/payment-intake/phase36-async-closure.test.ts` | 1 文件；**6 passed**；exit 0 | `70edb781075f48f68c5d34f32e0e38d6c35a7483f020cb5b3089eb46da0b9903`（`B_PHASE36_ASYNC_CLOSURE_TEST.log`） |
| 3 | `pnpm --filter @gcos/api exec tsc --noEmit -p tsconfig.json` | **TSC_EXIT=0**（0 error，含新增测试） | `6980133004d1f0c90425b26bbcc9c22cb0964278c8666cf836456ec2f567ea7c`（`B_TYPECHECK.log`） |

## 2. 新增回归测试明细（6 项，全 PASS）

文件：`apps/api/src/payment-intake/phase36-async-closure.test.ts`（SHA256 `1fb87a2958b6c472dfb78d80dd7d0de816eb57b8bd19ab401ed912cd2e0dd644`）

| # | 场景 | 关键断言 |
|---|---|---|
| 1 | 唯一履约出口 | intent→processing 0 结算；success→succeeded+CANDIDATE 恰好 1 次结算 |
| 2 | 重复投递 | 同 id 重放 DUPLICATE_NOOP，结算仍 1 次 |
| 3 | 迟到消息 | succeeded 后迟到成功/失败 REJECTED_ILLEGAL，终态与结算不变 |
| 4 | 证据隔离 | 金额不一致 → unknown_review，fulfillmentSignal=NONE，0 结算 |
| 5 | 重试/死信 | 失败→RETRY_SCHEDULED，恢复→SENT 恰 1 次；超上限→DEAD_LETTER 且移出队列 |
| 6 | 崩溃恢复/顺序 | T-reap 新 generation 回收，ghost completion 被拒；reap→tick→relay |

## 3. 既有闭环测试覆盖（基线全绿，节选）

| 域 | 测试文件 | 测试数 | 覆盖 |
|---|---|---|---|
| 支付核心 | `payment-core-phase33.test.ts` | 16 | 创建/重复/冲突/成功/失败/迟到/不一致/超时/fact.to 唯一出口 |
| 摄取服务 | `payment-intake.service.test.ts` | 10 | 幂等、EVENT_ID_CONFLICT、并发单次结算、迟到隔离 |
| Postgres store | `postgres-payment-intake.store.test.ts` | 15 | L1 去重、真实 pkey 冲突、锁顺序、generation fencing、DEFINER 函数 |
| 告警/Worker | `alert-outbox-worker.test.ts` | 5 | 重试、dedupe、死信、T-reap 栅栏、UNKNOWN 恢复 |
| 恢复运行时 | `recovery-runtime.test.ts` | 7 | generation 栅栏、handler 失败、NOOP 外部 IO、固定顺序、token gate |
| 退款 | `refund/tests/*.test.ts`（10 文件） | 全通过 | 状态机、未知隔离、策略 B、额度、账本冲销、证据 |
| 订阅 | `subscription-lifecycle.test.ts` | 11 | 续费 6 类场景、降级回收、服务层幂等 |
| Webhook 安全 | `provider-webhook-security.test.ts` | 4 | 验签失败审计、重放去重、迟到记录、租户解析 |
| 对账观察 | `reconciliation-difference.test.ts` 等 | 全通过 | OBSERVATION_ONLY、只读 |

## 4. Skipped 说明（如实披露 + 已补跑）

- `unified-postgres.integration.test.ts`（8 tests）：基线运行时因无隔离 PG16 实例而 skipped（未伪造 PASS）。
- **已在隔离 PG16 补跑并 8/8 PASS**（见 §4.1），此前 skipped 仅为默认环境无 DB，非测试失败。

### 4.1 隔离 PG16 集成测试补跑（team-lead 授权方案 A）

| 项 | 值 |
|---|---|
| 授权 | team-lead 方案 A（仅 55433 隔离实例 gcos-migverify-pg16，不碰 55432/生产/历史迁移/测试代码） |
| 目标库 | `gcos_phase8_e2e_pg16_rt_001`（以 `gcos_full_mig_verify_008` 为 TEMPLATE 克隆；测试硬编码库名，无法用 env 覆盖） |
| 合成 fixture | 合成 `app_user` + `tenant`（SYNTHETIC/NOT_LIVE，占位 password_hash 非真实凭证），使 tenant 达 2 个以满足 RLS 隔离证明 |
| RLS 前置核验 | `gcos_app` rolbypassrls=false；租户 A/B 经 `app.tenant_id` GUC 各只可见本租户，跨租户读被拒（CROSS_TENANT_READ_DENIED=true） |
| 运行门控 | `UNIFIED_PG_RUNTIME=1 UNIFIED_PG_PORT=55433 UNIFIED_PG_ADMIN_USER=migadmin UNIFIED_PG_ADMIN_PASSWORD=* APP_DB_PASSWORD=*` |
| 结果 | `Tests 8 passed (8)`，`TEST_EXIT=0` |
| 库保留 | 目标隔离库未 DROP，供 qa-lead 独立复跑（TARGET_DB_RETAINED=true） |
| 原始日志 | `evidence/B_PG16_CLONE_AND_FIXTURE.log`（SHA256 `9fbd50cb…153a0bd`，含克隆/fixture/RLS 全命令）；`evidence/B_PG16_UNIFIED_8TESTS.log`（SHA256 `ffe7291c…78c7d15c`） |

8 项明细（均 PASS）：subscription CREATE+审计行、状态转换原子性、stale 转换拒绝、FORCE RLS 读隔离、跨租户写 WITH CHECK 拒绝、usage DB 层幂等、incident 状态+SLA 跨连接池持久化、非法 incident 跳转拒绝。

纪律：未改任何测试代码/断言、未改历史迁移、未连生产库、未伪造 PASS；合成 fixture 全程标注 SYNTHETIC/NOT_LIVE。

## 5. 冻结边界

冻结三文件实测哈希与基线一致（payment-state-machine / session.guard / platform.guard），见 06 报告 §4。新增测试仅引用冻结 PAY-SM 语义，未改动。

## 6. 结论

Phase36 B 组业务状态机与异步闭环收敛：**PASS（带 B-01/B-02 跨组待落地项）**。核心闭环（fact.to 唯一出口、幂等、迟到隔离、重试死信、崩溃恢复、固定顺序）全部有真实测试与原始日志证据。冻结边界未变，无真实 Provider/资金/钱包。
