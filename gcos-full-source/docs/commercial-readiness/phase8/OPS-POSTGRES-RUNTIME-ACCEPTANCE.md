# Phase 8 — Ops PostgreSQL 运行模式真实 API 验收

任务编号：`GCOS-PHASE8-INTERNAL-RUNTIME-ACTIVATION-001` / Workstream A
证据：`runtime/P8_A_OPS_RUNTIME.evidence.json`、`runtime/P8_A_OPS_RUNTIME.py`、`runtime/P8_API_RUNTIME_A8.log`
结论：`OPS_POSTGRES_RUNTIME: PASS`

## 1. 运行配置

| 项 | 值 |
|---|---|
| API 进程 | `node apps/api/dist/main.js`，隔离 HTTP `http://127.0.0.1:3101` |
| PG16 库 | `gcos_phase8_e2e_pg16_rt_001` |
| `OPS_PERSISTENCE_MODE` | `postgres` |
| `OPS_OUTBOX_MODE` | `postgres` |
| `ACCOUNT_LIFECYCLE_PERSISTENCE_MODE` | `postgres` |
| 业务写入方式 | 全部通过真实 HTTP API；SQL 仅只读核验 |

## 2. 真实 API 调用链

| 步骤 | 请求 | 状态 | 耗时 |
|---|---|---|---|
| 1 | `POST /buyer/session` | 200 | 14.94 ms |
| 2 | `GET /buyer/session` | 200 | 7.05 ms |
| 3 | `POST /buyer/orders` | 201 | 31.44 ms |
| 4 | `POST /buyer/ops/disputes` | 201 | 19.73 ms |
| 5 | `POST /buyer/ops/tickets` | 201 | 13.41 ms |
| 6 | `GET /buyer/ops/disputes` | 200 | 4.57 ms |
| 7 | `GET /buyer/ops/tickets` | 200 | 3.98 ms |

Buyer session 使用 `gcos_buyer_session` + `gcos_buyer_csrf` cookie、`x-csrf-token` header、同源 Origin/Referer；order trust anchor 由真实 API `/buyer/orders` 创建。没有用 SQL 写入代替业务调用。

业务标识：
- order：`GC-20261206-6FD73F71`
- dispute：`opsdisp_mxc1y5jl_66da6ce1c2f40965`
- ticket：`opstkt_mxc1y5k2_66fb04c25edee766`

## 3. 只读数据库证据

```text
dispute_rows = 1
ticket_rows  = 1
audit_rows   = 2
outbox:
  01M962RCCMWS43T5Z9GB3KMB9V | PENDING | DISPUTE_CREATED | opsdisp_mxc1y5jl_66da6ce1c2f40965 | attempts=0
  01M962RCD4GG9JG86DX7545SCP | PENDING | TICKET_EVENT    | opstkt_mxc1y5k2_66fb04c25edee766 | attempts=0
```

业务行、audit 行、outbox 行来自同一请求链；`PostgresOpsStore` 在单 `PoolClient` 单事务内提交，失败时 fail-closed 回滚。Phase 7 的 34 步 PG16 原子性证据继续有效，本阶段用真实进程与真实 HTTP 入口补上"调用点已接线"的运行证据。

## 4. 观察项（不改变 PASS 结论）

`GET /buyer/ops/disputes` 与 `GET /buyer/ops/tickets` 在该 guest buyer 会话下返回空数组，但只读 DB 查询确认对应业务行存在。这说明列表接口的可见性/归属过滤与创建路径的查询口径需要单独产品化复核；本阶段不把它解释成"持久化失败"，也不把它写成"列表能力已验收通过"。登记为低优先级观察项 `W-P8-008`。

## 5. 边界

- 只在隔离 API 进程启用；默认 `OPS_PERSISTENCE_MODE` 未改，线上灰度需新授权。
- 未做 merchant/platform Ops 写调用点的覆盖扩展（承接 Phase 7 W-P7-003）。
- 未连接生产、真实 Provider、真实资金或真实身份资料。

## 6. 结论

```text
OPS_POSTGRES_RUNTIME: PASS
BUSINESS_WRITES_VIA_REAL_API: PASS
OUTBOX_IN_SAME_TRANSACTION: PASS
```
