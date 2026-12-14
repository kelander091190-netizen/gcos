# Phase36 E 组 — 可靠性报告（05_RELIABILITY_REPORT）

TASK_ID: `GCOS-P36P37-E-SEC-01`
角色: security-lead
日期: 2026-12-13
范围声明: 隔离环境只读验证。**未连接生产 DB/Redis、未调 Provider、未做故障注入到生产**。真实 Redis 故障/DB 连接失败/进程重启需集成环境，由 qa-lead #13 覆盖；本报告以 Worker 单测（隔离、含 fault hooks 静态校验）+ 静态代码审计给出可靠性结论与待测项。
证据: `evidence/08_WORKER_TESTS.log`（22 测试，SHA256 `c82f8522…8731d`）。

---

## 0. 结论

1. Worker 可靠性语义经 22/22 隔离测试通过：fenced SECURITY DEFINER claim（worker id + lease）、有限批量投递、失败重试与最大次数死信、投递异常 containment、无真实外部投递、优雅关闭全部队列。
2. 故障钩子默认惰性：60s relay 计划保持、`process fault hooks` 默认 inert、不改 claim/mark SQL 或投递语义（Phase9 fault hooks 静态测试）。
3. DB/Redis 失败路径在代码层为 fail-closed（限流缺失密钥 503、无效 outbox mode 抛错而非静默 memory、step-up 票据重启即失效），但真实故障注入 behavior 待测（§2）。
4. 备份恢复点 CURRENT 可靠性经重跑 35/35 抽样通过（见 06 报告），修复未触碰 CURRENT。

---

## 1. 实测数据（Worker 隔离测试，22/22 PASS）

| 分组 | 用例数 | 关键语义 |
|---|---|---|
| notification-relay.test.ts | 7 | 有界批量、非法 limit 钳制、可重试/终态分类、专用 relay 队列（绝不复用 payment/recovery 队列） |
| postgres-outbox-source.test.ts | 6 | PENDING-only list、fenced claim、NOOP 投递后标 SENT、失败重试+死信、异常 containment、无真实外投 |
| worker-outbox-mode.test.ts | 3 | 缺失变量默认 memory、显式 memory/postgres、非法值 fail-closed |
| phase9-relay-hook.static.test.ts | 3 | 默认 60s、fault hooks 惰性、不改 SQL/投递语义 |
| worker.behavior.test.ts | 2 | 构造三个已知队列、不启动支付恢复队列 |
| worker.test.ts | 1 | 关闭时释放全部队列 |

`apps/worker/src/main.ts`：SIGTERM/SIGINT 优雅关闭 `await worker.close()`；notification relay 默认不启动（`NOTIFICATION_RELAY_ENABLED==='true'` 才启用），无外部通知副作用。

---

## 2. 故障模式与代码层处置（静态审计）

| 故障模式 | 代码层处置 | 验证状态 |
|---|---|---|
| Redis 连接失败 | RedisRateLimitStore eval 抛错 → `failClosed` 规则 503（不静默放行）；Worker Redis `maxRetriesPerRequest:null` 由 BullMQ 管理重连 | 单测覆盖 fail-closed 分支；真实故障注入待测 #13 |
| DB 连接失败 | Pool `onApplicationShutdown` 优雅关闭；`withTenant` 事务异常 ROLLBACK + release；失败请求返回 5xx，不产生部分提交 | 静态审计确认；集成故障注入待测 #13 |
| 进程重启恢复 | Outbox 状态持久化于 PG（PENDING/SENT），claim 带 lease；重启后未 SENT 行可被重新 claim；step-up 内存票据全失效（fail-closed，需重做高风险操作） | 单测覆盖 claim/lease 语义；真实重启待测 #13 |
| 资源泄漏 | `withTenant` finally `client.release()`；`AllExceptionsFilter` 统一收口；Worker 关闭全部队列；限流 store 无连接创建（注入 ioredis client） | 静态审计 + Worker 关闭测试通过 |
| 备份不可恢复 | CURRENT 35 项三方 SHA256 抽样 35/35 PASS，修复未动 CURRENT | 已实测（06 报告） |

---

## 3. 待测项（需集成环境，交 #13）

1. Redis 故障注入：限流 fail-closed 在真实断连下的响应码与恢复。
2. DB 连接失败/慢查询：事务 ROLLBACK 正确性、连接池耗尽行为。
3. 进程重启：Outbox PENDING 行重新 claim、step-up 票据失效后高风险操作需重新认证。
4. 资源泄漏：长压测下 PG client 泄漏计数、Redis 连接数、内存增长。
5. Worker 背压：大量 PENDING 下的批量投递吞吐与死信率。

---

## 4. 边界与证据索引

- 22 Worker 测试为仓库既有测试的原始运行结果，未删测试/改断言。
- 证据：`evidence/08_WORKER_TESTS.log`；备份恢复证据见 `evidence/backup_pre_fix/`、`evidence/backup_post_fix/`。
