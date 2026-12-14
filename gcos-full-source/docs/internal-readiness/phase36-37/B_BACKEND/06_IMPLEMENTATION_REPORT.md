# Phase36/37 B 组 06 — 实现报告

TASK_ID: `GCOS-PHASE36-37-B-IMPLEMENTATION-006`
执行日期: 2026-12-13
性质: Phase36 业务闭环收敛实施。

## 1. 本轮改动清单（唯一源码改动 = 1 个新增测试文件）

| 文件 | 类型 | 用途 |
|---|---|---|
| `apps/api/src/payment-intake/phase36-async-closure.test.ts` | 新增（测试） | 固化 fact.to 唯一履约出口、迟到/重复/隔离消息、Outbox 重试死信、Worker 崩溃恢复栅栏与固定顺序，6 个真实断言 |

SHA256：`1fb87a2958b6c472dfb78d80dd7d0de816eb57b8bd19ab401ed912cd2e0dd644`

**未改任何生产源码**：Phase32/33 已建成的支付/退款/履约/订阅/费用/对账/Webhook/Outbox/Worker 实现经基线验证健壮，无需改造。冻结三文件实测未变（见 §4）。

## 2. 三项前置问题处理

- **B-01（订阅 DB 约束）**：已闭环（CLOSED）。db-lead 回执：无需新增 Phase36 migration，现存 `0053_phase33_subscription_lifecycle.sql` 已覆盖 8 状态 + 14 事件 + 续费幂等字段，隔离 PG16 §12b 逐值 PASS。我只保留领域层现有实现，未改历史迁移；交叉引用 `A_DATABASE/08_B01_SUBSCRIPTION_AND_D10_SUPPORT.md`。
- **B-02（Webhook 审计 PG 持久化）**：已闭环（CLOSED）。db-lead 实装 0054 append-only 表 + `PostgresWebhookAuditStore` adapter + `readWebhookAuditPersistenceMode` 并在 `providers.module.ts` 接线；按我的更正已移除 `(provider_id,provider_event_id)` UNIQUE 与 ON CONFLICT，改非唯一索引。我完成只读复核（同 event 审计多行、业务事件只处理一次、gcos_app RLS/append-only 均成立，详见 04 §5.1），未改写入点源码、未碰 DI factory。切 PG 仍需在线 cutover 授权，本轮不切换。
- **B-03（对账 controller 接线）**：实测确认已在 `financial-observation.module.ts:27` 注册且 module 已在 app.module 导入，ALREADY_RESOLVED，无需改动。

## 3. 跨组协作记录

- 向 db-lead 发出 B-01/B-02 精确接口需求（含一次关键更正：审计表去重语义）。
- 向 team-lead 报告 B-03 已解决、闭环启动、冻结边界不变。

## 4. 冻结边界与硬边界复核

冻结三文件 sha256 实测与基线一致：
- `packages/contracts/src/payment-state-machine.ts` = `b2eb4b06…b09b5d9`
- `apps/api/src/auth/session.guard.ts` = `ae4ce7cd…34d7de`
- `apps/api/src/platform/platform.guard.ts` = `1f2cf6c2…a2b81`

硬边界：无真实 Provider LIVE、无真实扣款/退款/结算/提现、无钱包、无二清；所有产物 authoritative=false / NOT_LIVE / INTERNAL_SIMULATION / OBSERVATION_ONLY / MOCK_ONLY。

## 5. 测试证据

| 日志 | SHA256 | 结果 |
|---|---|---|
| `B_PHASE36_ASYNC_CLOSURE_TEST.log` | `70edb781…da0b9903` | 新增 6 测试 6/6 PASS |
| `B_BASELINE_TEST_20261213.log` | `788e9a6c…8c0f83` | 45 文件 331 passed / 8 skipped |
| `B_TYPECHECK.log` | `69801330…567ea7c` | 全量 tsc --noEmit，TSC_EXIT=0 |

## 6. 回滚方案

删除 `apps/api/src/payment-intake/phase36-async-closure.test.ts` 即可，无任何生产代码/数据库/配置改动，零数据影响。本轮无 Migration、无冻结文件改动。

## 7. 遗留与收敛状态（2026-12-13 更新）

- B-01：已收敛。现存 0053 迁移覆盖订阅新状态/事件/幂等字段，隔离 PG16 逐值验证 PASS，无需新增 migration。
- B-02：adapter + migration + DI 接线均已落地并经我只读复核（04 §5.1）；仅剩"在线 cutover 授权"属运维决策，默认 memory 不变，我不擅自切换。
- 8 项 PG 集成测试：已从 skipped 转为 8/8 PASS。在 55433 隔离实例克隆库 + 合成第二 tenant（gcos_app NOBYPASSRLS 已验证）后补跑，原始日志 `B_PG16_UNIFIED_8TESTS.log`（TEST_EXIT=0），qa-lead 已用同一隔离库独立复跑一致 PASS（evidence/09）。克隆与 fixture SQL 日志 `B_PG16_CLONE_AND_FIXTURE.log`。
- DEF-003（buyer checkout 400）：team-lead 最终裁决为夹具缺口（白名单库 `gcos_buyer_rt_006` 缺 0018 `quote_line`，42P01 被包成 INTERNAL_ERROR→400），非 BuyerCheckoutService 产品缺陷，采用方案 A 由 qa-lead 补 schema 重跑。backend 仅保留只读诊断结论，未改 buyer/order 源码、未改测试/夹具；临时诊断代码与文件已全部还原/删除（`buyer-checkout.service.ts` SHA256 复原为 `f62cafa4…b741d39`）。
