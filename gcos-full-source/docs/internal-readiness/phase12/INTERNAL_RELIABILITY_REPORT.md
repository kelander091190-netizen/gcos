# GCOS Phase 12 · 内部可靠性报告

## 1. 判定

`INTERNAL_RELIABILITY: PASS_WITH_GAPS`  
`DATABASE_PERSISTENCE: PASS_WITH_GAPS`

## 2. 运行态验证

已在隔离环境启动：

- PostgreSQL 16 容器 `gcos-mvp05-s2-pg16-test`，数据库 `gcos_phase8_e2e_pg16_rt_001`；
- Redis `gcos-rt-redis`；
- API：`OPS_PERSISTENCE_MODE=postgres`、`OPS_OUTBOX_MODE=postgres`、`OPS_OUTBOX_PERSISTENCE=postgres`、`ACCOUNT_LIFECYCLE_PERSISTENCE_MODE=postgres`、`MFA_ENFORCEMENT_MODE=shadow`；
- Worker：`NOTIFICATION_RELAY_ENABLED=true`，Postgres Outbox relay + NOOP delivery。

API 日志显示 `Nest application successfully started` 与 `API listening on port 3102 under /api/v1`；Worker 日志显示三类队列启动。验证完成后进程已停止，3102 无 LISTENING。

## 3. 运行态冒烟结果

`P12_RUNTIME_SMOKE.evidence.json` 记录：

- `/health/live`、`/health/ready`：200 / ok=true；
- 公开店铺 `phase3-runtime-store`：200；
- 公开商品列表：2 条；
- `?category=phase3-restricted`：1 条，分类集合准确；
- `?q=restricted`：命中对应商品；
- 全程无真实 Provider、真实资金、生产 DB 或生产凭证。

## 4. 持久化与协同

- 商品、店铺、订单、购物车、退款、Ops、生命周期与建站核心数据已有 PostgreSQL 路径与迁移证据。
- 0031 Outbox 与 Webhook/业务写入同事务；Worker 以 fenced claim/mark 读取 PENDING，NOOP delivery 不发送真实消息。
- 幂等使用唯一约束 + 同事务 claim；恢复码/幂等请求只存 SHA-256。
- 核心业务默认 memory 模式仍存在：Ops、Lifecycle、Provider binding。`.env.example` 已显式列出开关与边界，本阶段不翻转默认值，避免未经授权的在线 cutover。

## 5. 可靠性缺口

- 文件上传安全扫描、通知外发、Provider retrieve 补偿仍受本地 NOOP/Mock 或外部凭证限制。
- 默认 NOOP 投递下，Outbox `SENT` 只代表 relay 处理完成，不代表外部送达。
- 没有生产级监控、告警、备份恢复演练或故障注入全量复跑。
- 完整真实集成 gate 默认关闭，需单独授权与配置。

## 6. 证据

- `runtime/P12_API_RUNTIME.log`
- `runtime/P12_WORKER_RUNTIME.log`
- `runtime/P12_RUNTIME_SMOKE.evidence.json`
- `runtime/P12_SECURITY_REGRESSION.evidence.json`
- `runtime/P12_LEDGER.log`
- `.env.example`
