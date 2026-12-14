# Internal Persistence, Outbox and Task Governance Report

任务：GCOS Phase 13 P1-C  
目标：减少内存态/NOOP 盲区，建立只读治理视图，不擅自切换默认模式。

## 1. 实施

- 新增 `PostgresOpsReadStore`（`apps/api/src/ops/persistence/postgres-ops-read.store.ts`）从 0032 表读取争议、工单、通知；`OpsModule` 在 `OPS_PERSISTENCE_MODE=postgres` 时绑定 `OPS_READ_STORE`，memory/shadow 仍走内存读。
- 新增 `GET /api/v1/platform/ops/governance`，只读展示 mode/factMode、outbox 状态、任务运行态与失败原因。
- 0038 `reporting_metric_snapshot` 提供唯一键防重复、真实 tenant_key 与 RLS，gcos_app 仅 SELECT/INSERT。
- 报告端点统一标注 NOOP/MOCK 边界，不提供外部投递执行。

## 2. 边界

- 写路径、Ops 状态流转、通知 enqueue 与 outbox retry/relay 保持现状；未声称完整持久化。
- NOOP `SENT` 仅表示内部 relay 处理完成，不代表真实邮件/短信/HTTP 外发。
- 默认模式未切换；非原子双写禁止；不丢失业务事件与审计记录。
- 平台趋势受 0007 DEFINER recent orders 400 行上限、商户列表 200 行上限约束。

## 3. 测试

`postgres-ops-read.store.test.ts` 覆盖 memory/postgres 路由；`reporting-migrations.static.test.ts` 覆盖 RLS/grants/唯一键；定向 API 测试全通过。

## 4. 判定

`INTERNAL_PERSISTENCE_OUTBOX_GOVERNANCE: PASS_WITH_GAPS`。`PostgresOpsReadStore` 在 `OPS_PERSISTENCE_MODE=postgres` 下由 0032 表读取争议/工单/通知；运行态修复 `OpsModule` 未注册该 provider 的 DI 缺口后，API 在 postgres 模式成功启动。Worker 以 Postgres relay + NOOP delivery 启动并产生 relay 批次日志。缺口：写路径仍是 memory/NOOP 混合；默认模式未切换；未做在线 cutover；`SENT` 不代表真实外发。
