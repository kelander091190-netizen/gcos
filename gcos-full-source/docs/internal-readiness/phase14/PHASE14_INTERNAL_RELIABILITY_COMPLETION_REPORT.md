# Phase 14 内部可靠性完成报告

任务：GCOS Phase 14 P0-A/P0-B（IN-04 等）
基线：Phase 13 `PASS_WITH_GAPS`；Phase 14 实施前备份 `GCOS_BACKUP_20261207_162601`（CRC PASS，12/12 恢复样本）

## 1. 实施范围（内部，非商业发布）

本阶段集中完成 Ops 非 create 写路径的数据库级原子性、幂等性与事务可靠性，补齐报表全量聚合与 MFA 恢复租户隔离。没有改动 PAY-SM、Checkout、Refund R2、FeeLine、Financial Ledger 的冻结语义，没有改冻结 Guard，没有在线 cutover，没有真实资金/Provider/生产部署。

## 2. 代码实施

1. **Ops 原子写（P0-A）**
   - `postgres-ops-store.ts` 新增 `AtomicMutationOperation`（6 类非 create 操作）与 `atomicMutation()`：业务写 + 审计 + outbox intent 在**同一个 PoolClient 事务**内提交；幂等 claim 与业务写同事务（回滚即撤销 claim）；replay 返回 prior result_ref 且无二次副作用。
   - 6 个方法：`appendDisputeEvidence`、`replyTicket`、`reopenTicket`、`markNotificationRead`、`transitionDispute`、`transitionTicket`，含 FOR UPDATE 行锁、状态校验、所有权校验（越权拦截）。
   - 与 create 路径一致，加入 preCommit/postCommit 故障注入钩子（3 条原子写路径各 1 组）。
   - `ops-atomic.service.ts` 新增 6 个面向 controller 的方法；三端 controller（buyer/merchant/platform）在 `OPS_PERSISTENCE_MODE=postgres` 下走权威原子路径，其余模式保持原语义。
   - 新增 Ops 错误码（8 个）并在 `api-error.ts` / `ops.http.ts` 完整接线（含 HTTP 状态映射）。

2. **报表全量聚合（P1-C）**
   - 0040 DEFINER 聚合函数 + `reporting.service.ts`/`reporting-sql.ts`/`reporting.types.ts` 改造，详见 `PHASE14_REPORTING_DATA_INTEGRITY_REPORT.md`。

3. **MFA 恢复租户隔离（P1-D）**
   - 0041 + `account-security.service.ts` 三处修正，详见 `PHASE14_SECURITY_COMPLETION_REPORT.md`。

## 3. 验证结果

| 维度 | 结果 |
|---|---|
| 全量测试 | 922 passed / 171 skipped / 0 failed（apps/api，125 files） |
| 新增原子写单测 | 12/12 PASS |
| Typecheck / Format | PASS |
| 0040/0041 隔离库 Up→Down→Up | PASS（before==after_down） |
| MFA 跨租户负向 | 5/5 PASS |
| Migration 账本 | 52/52 PASS |
| M0 baseline / 冻结守卫 | 21/21 PASS；3 个冻结哈希未变 |

详见 `PHASE14_DUAL_GATE_TEST_REPORT.md`。

## 4. 实施中修复的真实缺陷

见 `PHASE14_MIGRATION_RECONCILIATION_REPORT.md` 第 1 节：0040 SQL 语法、0041 tenant 派生、0041 Down FORCE RLS 残留、0040 趋势重复点、Phase 9 fault-hook 静态断言。这些均经重新计算哈希并同步账本。

## 5. 判定
`INTERNAL_RELIABILITY: PASS`。Ops 写路径在 postgres 模式具备数据库级原子性与幂等，报表聚合完整，MFA 恢复租户隔离闭合；冻结边界未破。
保留缺口：ops 写路径默认模式仍为 memory（在线 cutover 需新授权）；V2 控制表仅登记至 0026；external delivery 仍 NOOP（SENT 不代表真实外发）。
`COMMERCIAL_RELEASE: NOT_READY`。
