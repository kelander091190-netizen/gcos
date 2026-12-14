# GCOS-PHASE5-OUTBOX-PERSISTENCE-ARCHITECTURE-001

任务：`GCOS-PHASE5-COMMERCIAL-READINESS-AND-FOUNDER-DECISION-PACKAGE-001` / D-6  
性质：API → PostgreSQL Outbox 架构方案；本任务不修改 API enqueue、不执行 Migration  
基线：Phase 3 Outbox 跨进程验收；Phase 4 P0-D 安全专项 21/21 PASS

## 1. 当前架构

```mermaid
flowchart LR
    API[API 进程] -->|in-memory enqueue| MEM[(内存队列)]
    MEM -->|进程内 relay| NOOP[NOOP sink]
    W[独立 Worker 进程] -->|claim/mark| PG[(ops_outbox_entry)]
    PG -->|DEFINER claim| W
    W --> NOOP2[NOOP sink]
```

问题：API 侧通知意图在进程重启前丢失；Worker 侧持久化已验证但入口未接通。

## 2. 推荐架构

```mermaid
flowchart LR
    API[API 事务] -->|同事务 INSERT| PG[(ops_outbox_entry)]
    PG -->|SECURITY DEFINER claim| W[Worker 独立进程]
    W -->|NOOP delivery| SINK[NOOP sink]
    W -->|SECURITY DEFINER mark| PG
```

核心：业务事务与 outbox INSERT 在同一 PostgreSQL 事务中提交；Worker 通过 `gcos_ops_outbox_claim` / `gcos_ops_outbox_mark` 处理。`gcos_app` 仅 SELECT/INSERT，无 UPDATE/DELETE。

## 3. 接口变化

- 现有同步 `enqueueAndDeliver` / in-memory port 增加事务内 adapter。
- API 调用链从同步 port 改为可注入 `OutboxEnqueuePort` 的异步或事务内实现。
- 保留 NOOP sink；不接真实邮件/SMS/Webhook。
- 与 PAY-EI 0023 支付告警 Outbox 保持业务语义隔离，不合并队列。

## 4. 事务一致性

1. 业务写（如订单/退款/通知意图）与 `ops_outbox_entry` INSERT 使用同一 `PoolClient`/transaction。
2. dedupe_key 唯一约束保证幂等；重复 enqueue 需归一化返回既有 id。
3. 事务回滚时 outbox 行同时回滚，不产生孤立通知。
4. 提交后 Worker 才可见；API 不直接投递。

## 5. 去重与幂等

- dedupe_key 由业务域 + 对象 id + 事件类型 + 版本生成。
- 重复 key 捕获 unique violation 并按既有意图处理，不视为失败。
- 与 in-memory 迁移期双写时，以 dedupe_key 去重，shadow 模式只比较不投递。

## 6. Worker lease 与 fencing

- Phase 3 已验证 SKIP LOCKED、lease owner、generation 单调、`OPS_OUTBOX_MARK_FENCED`。
- Phase 4 P0-D 已验证旧 worker 不能覆盖新 worker 状态。
- `gcos_app` 无表 UPDATE 权限，所有状态变更走 DEFINER。

## 7. 失败重试与 Dead Letter

- delivery 异常记录 last_error，状态保持 PENDING。
- attempts 达到 max_attempts 后进入 DEAD_LETTER。
- 运维需建立 dead-letter 队列处理 SOP；NOOP sink 下不得声称真实送达。

## 8. 权限与安全边界

| 项 | 当前 | 结论 |
|---|---|---|
| RLS/FORCE RLS | false/false | 保持；表无 tenant_id，不伪造租户归属 |
| gcos_app 表权限 | SELECT/INSERT | 保持最小权限 |
| claim/mark | SECURITY DEFINER | 保持 |
| 直接 UPDATE | 拒绝 | 保持 |
| 跨 scope 读取 | SELECT 可见全队列表 | 残余风险；未来用 scope/principal_id DEFINER 读函数 |

## 9. 兼容迁移方案

1. **Shadow**：API 同时写 in-memory 与 PG，PG 侧只记录不投递；比较差异。
2. **Cutover**：feature flag 将 enqueue 指向 PG adapter，in-memory 停止投递但保留接口。
3. **Remove**：确认稳定后移除 in-memory 路径；保留兼容接口返回既有语义。

禁止无去重双投递；禁止把 ops 通知写入 0023 支付告警 outbox。

## 10. Migration 需求

无需新表；0031 已具备表、索引、约束、DEFINER 函数。若新增 scope 读函数或索引，必须另行授权与隔离 PG16 验证。不得修改冻结 0031 语义或历史 Ledger。

## 11. 回滚方案

通过 feature flag 回退到 in-memory enqueue；PG 中已写入的 PENDING/SENT 行保留作为审计，不删除。回退期间新事件可能仅内存存在，需在 Runbook 中明确。

## 12. 测试计划

- 单测：dedupe、事务回滚、feature flag。
- 集成：API 写 PG + Worker 独立进程领取 + mark SENT。
- 负向：无权限 UPDATE、fencing、dead-letter、重复 key。
- 迁移：shadow 差异、cutover、rollback。
- 验收：全部在隔离 PG16；不得用 Mock 替代 PG 运行态。

## 13. 风险

- API 同步 port 改 async 影响调用链与错误处理。
- 双写期重复通知。
- `gcos_app` SELECT 可跨 scope 读取通知正文；需后续范围函数设计。
- 该接线不解锁真实支付，不得与 Provider B 路径混为一谈。
