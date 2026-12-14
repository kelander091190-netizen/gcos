# GCOS Commercial V1 Phase 3.1 E — PG16 Runtime Acceptance Report

任务：`GCOS-COMMERCIAL-V1-PHASE3-1-E-IMPLEMENTATION-AUTHORIZATION-001`  
验收包：`GCOS-COMMERCIAL-V1-PHASE3-1-E-SOURCE-MIGRATION-PG16-ACCEPTANCE-001`  
目标数据库：`gcos_phase3_1_e_mock_binding_pg16_rt_001`  
基线数据库：`gcos_commercial_v1_pg16_rt_001`  
隔离实例：Docker 容器 `gcos-mvp05-s2-pg16-test`，PostgreSQL 16.6  
执行时间：2026-12-04（Asia/Shanghai）  
主证据：`evidence/E0027_PG16_FINAL_EXECUTION.log`

## 1. 执行范围与身份

本次运行验收仅在隔离 PG16 测试库执行。未连接生产数据库，未使用真实 Provider、真实资金、真实退款、钱包、余额或 payout，未处理真实 KYC/KYB 身份文件。

完整流程从 Phase 2 基线库重新克隆目标库，注册 0027 到 V2 Migration Registry，开启 UP attempt，执行 0027 Up，运行运行时验收矩阵，再执行 Down fail-closed、Down 成功与最终 UP 恢复。

## 2. 0027 Registry 与身份

| 项目 | 值 |
|---|---|
| Migration ID | `0027_mock_order_binding` |
| UP SHA-256 | `67eb053b567d025cf3c39c2b2c64ed09379a45e0b4f4d49bdb663bf2c30820cb` |
| DOWN SHA-256 | `6cc8259224d1c57a8db34602f7e1c89dce1c8db1ad164fbccecb4c75d6659ca9` |
| Registry 文件 | `evidence/0027_REGISTRY_EXTENSION_V2.sql` |
| Registry step_order | 29 |
| 注册后首次 UP | attempt 37，generation 1 |

## 3. 运行时验收矩阵

验收 SQL：`evidence/E0027_PG16_RUNTIME_ACCEPTANCE.sql`

| 编号 | 项目 | 结果 |
|---|---|---|
| E0027-00 | identity and migration state | PASS |
| E0027-01 | structure、RLS、owner 与 ACL | PASS |
| E0027-02 | authoritative chain fixtures | PASS |
| E0027-03 | Binding 写入、无 Journal | PASS |
| E0027-04 | 重复 Binding no-op | PASS |
| E0027-05 | 错误 payment digest fail-closed | PASS |
| E0027-06 | 跨租户 fail-closed | PASS |
| E0027-07 | refund context v2 Binding-only | PASS |
| E0027-08 | 无 Binding 订单保持非权威 | PASS |
| E0027-09 | 平台 Binding verifier | PASS |
| E0027-10 | v2 退款落库与 Binding 持久化 | PASS |
| E0027-11 | Binding append-only immutability | PASS |

矩阵结果：**12/12 PASS，0 FAIL，0 BLOCKED，0 NOT EXECUTED**。

## 4. Migration Up/Down 生命周期

| Attempt | 方向 | 结果 | 事务结果 | 说明 |
|---|---|---|---|---|
| 37 | UP | SUCCEEDED | COMMITTED | 干净基线库首次应用 0027 |
| 38 | DOWN | FAILED | ROLLED_BACK | SQLSTATE `22023`，`ORDER_BINDING_DOWN_BLOCKED_ACTIVE_BINDINGS`，证明有活跃 Binding 时 fail-closed |
| 39 | DOWN | SUCCEEDED | COMMITTED | 清理验收夹具后成功 Down；表不存在，owner 角色被移除 |
| 40 | UP | SUCCEEDED | COMMITTED | 最终恢复；generation 3 |

最终账本状态：

```text
FINAL_STATE:UP:3:67eb053b567d025cf3c39c2b2c64ed09379a45e0b4f4d49bdb663bf2c30820cb
ATTEMPT_COUNTS:39:0
FINAL_STRUCTURE:order_settlement_evidence_binding:original_journal_nullable=YES:owner=EXISTS
```

## 5. 执行脚本错误及如实披露

本次最终执行日志中保留了一处验收脚本自身的 SQL 错误：Down 成功后的 `DOWN_STATE` 汇总查询漏写 `FROM public.gcos_migration_current_v2`，因此该 SQL 块在 `ON_ERROR_STOP=1` 下中止，导致原本应在同一块中开启的 attempt 40 未开启；而后续独立的 UP SQL 已执行成功。

处理如下：

1. 日志原文未删除、未改写。
2. 增加 `HARNESS ERROR RECONCILIATION` 段落，说明错误边界。
3. 重新开启 attempt 40，对已经成功落地的 UP 状态执行 `gcos_migration_mark_applied_v2()` 与 `gcos_migration_attempt_finish_v2()`。
4. 最终核对账本与运行态一致：当前 UP、generation 3、表存在、`original_journal_id` 可空、owner 存在、39 次 attempt、0 个 ATTEMPTING。

该错误属于验收脚本编排错误，不是 E 源码或 0027 Migration 的运行失败；但不得隐藏。

## 6. 边界确认

- 0027 Down 在存在活跃 Binding 时正确阻断；旧订单不回填，不伪造历史事实。
- `refund_request.original_journal_id` 在 Up 后可空，用于 Binding-only 退款；Down 在清理相关行后恢复 NOT NULL。
- Binding 表 owner 为 `gcos_order_binding_owner`，RLS/FORCE RLS、约束、DEFINER、ACL 均通过验收。
- 未执行 Production Migration，未执行真实资金或 Provider 操作。

## 7. 结论

```text
E0027 PG16 RUNTIME MATRIX: 12/12 PASS
E0027 UP/DOWN LIFECYCLE: PASS
FINAL MIGRATION STATE: UP:3
UNRESOLVED ATTEMPTS: 0
PG16 RUNTIME ACCEPTANCE: PASS_WITH_DISCLOSED_HARNESS_ERROR
COMMERCIAL RELEASE STATUS: NOT READY
```
