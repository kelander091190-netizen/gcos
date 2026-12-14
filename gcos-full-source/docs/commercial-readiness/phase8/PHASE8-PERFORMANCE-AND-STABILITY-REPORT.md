# Phase 8 — 性能与稳定性观察报告

任务编号：`GCOS-PHASE8-INTERNAL-RUNTIME-ACTIVATION-001` / Workstream F
证据：`runtime/P8_A_OPS_RUNTIME.evidence.json`、`runtime/P8_B_LIFECYCLE_RUNTIME.evidence.json`、`runtime/P8_C_OUTBOX_E2E.evidence.json`、`runtime/P8_C_FAULT_INJECTION.evidence.json`、`runtime/regression/03-test.log`
结论：`PERFORMANCE: PASS`（仅限隔离环境小样本观察，不等于生产压测通过）

## 1. 口径

本阶段执行的是**真实进程 + 隔离 PG16 的小样本运行观察**，不是生产容量规划或负载测试。PASS 表示：在真实 API/Worker 与隔离数据库路径下，请求完成、状态一致、无卡死、无异常重试膨胀。不宣称 p95/p99、并发吞吐上限或生产 SLA。

## 2. 真实 API 耗时观察

Workstream A 七步请求耗时（ms）：

```text
POST /buyer/session          14.94
GET  /buyer/session           7.05
POST /buyer/orders           31.44
POST /buyer/ops/disputes     19.73
POST /buyer/ops/tickets      13.41
GET  /buyer/ops/disputes      4.57
GET  /buyer/ops/tickets       3.98
```

Workstream B 生命周期请求耗时（ms）：`81.76`（注册）、`9.29`（enroll）、`17.79`（confirm）、`9.91`（读当前状态）、`12.84`（export request）、`15.97`（closure request）、`11.55`（verify）、`15.47`（grace）、`13.80`（close）。并发/高负载场景未测。

## 3. Worker 与恢复稳定性

- 真实 Worker 单次 relay：`attempted=2 sent=2 pending=0 deadLettered=0`，无重复投递。
- 两 Worker 并发：只有一个 Worker 产生 relay 结果，另一 Worker 无重复副作用。
- Worker 缺席后重启：PENDING 事件被恢复处理，最终 SENT。
- 数据库重启后：API docs 200、buyer session 创建 200，outbox 聚合完整。
- API commit 后进程崩溃：已提交数据存活，重启后链路可继续。

## 4. 回归执行稳定性

```text
api test duration: 60.52s
Test Files 109 passed | 14 skipped (123)
Tests      816 passed | 171 skipped (987)
worker test: 4 files / 16 tests PASS
web test: 37 files / 220 tests PASS
shared test: 5 files / 53 tests PASS
contracts test: 6 files / 76 tests PASS
typecheck / lint / build / migration-ledger: EXIT 0 / PASS
```

## 5. 未覆盖

- 生产规模数据量、长时运行内存曲线、真实 Provider 延迟与重试。
- 真实通知投递（当前仅 NOOP sink）。
- 高并发注册/下单/退款下的限流与锁竞争。
- API 数据库连接中断窗口与事务 COMMIT 前崩溃的进程级测量。

## 6. 结论

```text
PERFORMANCE: PASS
LOAD_TEST: NOT_PERFORMED
PRODUCTION_SLA: NOT_CLAIMED
```
