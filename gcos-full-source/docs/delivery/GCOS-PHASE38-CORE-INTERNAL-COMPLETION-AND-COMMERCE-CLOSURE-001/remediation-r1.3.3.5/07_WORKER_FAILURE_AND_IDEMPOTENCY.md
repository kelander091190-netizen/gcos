# 07 Worker 失败处理与幂等

证据：`evidence/04`（真实 PG16 definer 层 5 项）、`evidence/06/07/08`（R1.3.3.4 已通过回归重跑）。

## 真实 PG16 definer 层（本轮新增证据）

| 用例 | 场景 | 实测 |
|---|---|---|
| WI-01 | claim_v3 租约 | PENDING 行租给单一 owner，generation≥1，PASS |
| WI-02 | stale owner completion | FENCED，row 保持原 owner 且非 SENT，PASS |
| WI-03 | 正确 owner 完成 + 重放 | 首次置 SENT；重放 FENCED，状态仍 SENT，PASS |
| WI-04 | fail_v3 失败释放 | status=PENDING、lease_owner 清空，可重领，PASS |
| WI-05 | 超最大尝试次数 | fail_v3 转 DEAD_LETTER，无无限重试，PASS |

## 应用层（保留 R1.3.3.4 已通过能力，本轮重跑）

- MediaDistributionWorker 16 项 E2E（evidence/08）：跨租户领取、幂等计量、失败重试，PASS。
- QuotaExpiryWorker 15 项（evidence/07）：过期幂等、并发不重复、失败不崩溃，PASS。
- OutboxWorkerService 单测 24 项（R1.3.3.4 已归档，本轮未改源码未重跑）：backoff、fencing、UNKNOWN reconcile、审计失败不静默、并发 guard。
- HTTP 授权 13 项（evidence/06）：Controller→Guard→Service→Repo→Pool→RLS 全链路，PASS。

## 失败路径设计原则（源码核验）

- 所有 worker 的 `tick()`/`runOnce()` 用 `inFlight`/`ticking`/`running` 防重叠。
- 异常被捕获并记录（last_error / logger），不静默、不崩溃进程。
- Outbox 审计写入失败显式抛错（audit_failures），不伪装成功。
- SLA alert enqueue 失败计数暴露，不静默。
- 定时器 `unref()`，不阻止进程退出；enable flag 关闭时不启动（WA-08）。

## 结论

失败、重试、超时、重复执行在数据库层（CAS/fencing/lease）与应用层（防重叠/计数/日志）均安全。未发现需要新增迁移或权限调整的缺口。
