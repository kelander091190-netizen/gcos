# Phase 15 持久化模式切换验证报告

工作包：`P1-B`  
结论：`PASS_ISOLATED`

## 1. 严格边界

```text
目标库：gcos_phase8_e2e_pg16_rt_001（隔离 PG16）
目标进程：隔离 API 3104 / 3105
默认模式：memory（未改变）
生产模式修改：否
在线 cutover：否
生产 Migration：否
非原子双写：否
真实资金/真实身份：否
```

## 2. 场景汇总

15 个场景全部 PASS：

| 分组 | 场景 |
| --- | --- |
| memory | 正常启动登录、读取、正常停止 |
| postgres | 正常启动登录、创建工单、停止 |
| 持久化 | 重启后 API 列表可见、DB 最新行与 API ID 一致 |
| 请求语义 | 重复请求、跨租户拒绝 |
| 故障 | PRE_COMMIT 信号后硬杀进程，业务行数不变 |
| 回退 | 回退 memory 并重新登录成功 |
| 数据 | schema digest 前后一致、outbox digest 变化被记录 |

原始证据：`runtime/P15_PERSISTENCE_TRANSITION.evidence.json`。

## 3. 发现并修复的真实缺陷

### 3.1 postgres 模式读取仍走内存

首次运行时 `postgres_restart_persistence` 为 `NOT_TESTED`：写入通过 `PostgresOpsStore.atomicMutation` 提交到 PG，但 `TicketService.listForOwner()` / `getForOwner()` 从内存 repository 读取，重启后不可见。

修复：

- `OpsReadStorePort` 增加 `listTicketViews()` 与 `findTicketView()`，强制服务端派生 scope 过滤。
- `TicketService` 新增 `listForOwnerRead()` / `getForOwnerRead()` / `listRead()` / `getRead()`：仅当 `readStore.mode === 'postgres'` 时走 PG 只读视图，memory/shadow 保持原路径。
- 三端 Ops controller 的工单列表/详情改走新的读路径。
- `findTicketView()` 对 ownerScope、ownerId、tenantId 做参数化过滤；平台路径使用服务端 `platform: true`，不接受客户端 tenantId。
- 新增单测：只读、参数化 scope、append-only 回复水合、无 INSERT/UPDATE/DELETE。

### 3.2 故障注入未触发

首次 PRE_COMMIT 测试未看到信号文件，因为固定 subject 触发 idempotency replay，请求直接返回旧结果而未进入写事务。改为每次使用唯一 subject 后，信号文件正常出现；进程在 COMMIT 前被 kill，工单计数 58 → 58，0 未解释业务写入。

## 4. 事务与故障语义

- 原子写边界：`PostgresOpsStore.atomicMutation()` 同事务写业务行 + audit + outbox claim。
- PRE_COMMIT hook 仅写信号并暂停，不改变 SQL、事务或提交语义。
- 进程在信号出现后被硬杀，连接中断由 PostgreSQL 回滚未完成事务；未出现部分业务写入。
- Outbox 语义为 at-least-once / NOOP sink，不声称 exactly-once。

## 5. 数据摘要

- schema digest 前后：`7f4017bb837f5223c9f8f1557d4fd565af543f6d55d0becafe06ef34ea8bf786`（一致）。
- outbox digest 因 postgres 模式写入而变化；证据同时记录 before / after_write / after，不声称无副作用。

## 6. 判定

```text
PERSISTENCE_MODE_TRANSITION: PASS_ISOLATED
DEFAULT_MODE_CHANGED: false
ONLINE_CUTOVER: false
NON_ATOMIC_DUAL_WRITE: false
```

证据：`runtime/P15_PERSISTENCE_TRANSITION.py`、`runtime/P15_PERSISTENCE_TRANSITION.evidence.json`、`apps/api/src/ops/persistence/postgres-ops-read.store.ts`、`apps/api/src/ops/ops.ticket.service.ts`、`apps/api/src/ops/persistence/postgres-ops-read.store.test.ts`。
