# OUTBOX-PERSISTENCE-ARCHITECTURE

任务：`GCOS-PHASE5-COMMERCIAL-READINESS-AND-FOUNDER-DECISION-PACKAGE-001`  
决策：D-6  
Work ID：W-P5-006  
性质：API → PostgreSQL Outbox 架构方案；本任务不修改 API enqueue、不执行 Migration。  
基线：Phase 3 Outbox 跨进程验收；Phase 4 P0-D 安全专项 21/21 PASS。

## 1. 当前架构

```mermaid
flowchart LR
    API[API 进程] -->|in-memory enqueue| MEM[(内存队列)]
    MEM -->|进程内 relay| NOOP[NOOP sink]
    W[独立 Worker 进程] -->|claim/mark| PG[(ops_outbox_entry)]
    PG -->|DEFINER claim| W
    W --> NOOP2[NOOP sink]
```

事实：API 侧通知意图在进程重启前可能丢失；Worker 侧 PostgreSQL OutboxSource 已具备 claim/mark、fencing、dead-letter、去重和重启恢复能力，但 API 入口未接通。

## 2. 推荐架构

```mermaid
flowchart LR
    API[API 事务] -->|同事务 INSERT| PG[(ops_outbox_entry)]
    PG -->|SECURITY DEFINER claim| W[Worker 独立进程]
    W -->|NOOP delivery| SINK[NOOP sink]
    W -->|SECURITY DEFINER mark| PG
```

核心：业务事务与 outbox INSERT 在同一 PostgreSQL 事务中提交；Worker 通过 `gcos_ops_outbox_claim` / `gcos_ops_outbox_mark` 处理。`gcos_app` 仅 SELECT/INSERT，无 UPDATE/DELETE。

## 3. 0031 数据库结构与函数边界

| 项 | 当前事实 | 结论 |
|---|---|---|
| `ops_outbox_entry` | 无 `tenant_id` | 不伪造租户归属 |
| RLS/FORCE RLS | false/false | 保持；以最小权限+DEFINER补偿 |
| `gcos_app` 表权限 | SELECT/INSERT | 保持最小权限 |
| 直接 UPDATE | 拒绝 | 保持 |
| `gcos_ops_outbox_claim` | SECURITY DEFINER + SKIP LOCKED | 保持 |
| `gcos_ops_outbox_mark` | SECURITY DEFINER + lease_owner fencing | 保持 |
| dedupe | unique key | 保持 |
| dead-letter | max attempts 后进入 DEAD_LETTER | 保持 |

## 4. claim、lease、fencing、retry、dead-letter

- claim：Worker 通过 DEFINER 函数领取，使用 `FOR UPDATE SKIP LOCKED` 避免并发重复。
- lease：领取记录 lease owner 和过期时间；过期后可重新领取。
- fencing：`gcos_ops_outbox_mark` 校验 `lease_owner`，旧 worker 不能覆盖新 worker，违反时 `OPS_OUTBOX_MARK_FENCED`。
- retry：delivery 失败记录 last_error，attempts 增加，未达上限保持 PENDING。
- dead-letter：达到 max_attempts 后进入 DEAD_LETTER，必须建立人工 SOP。

## 5. 幂等与去重

- dedupe_key 由业务域 + 对象 id + 事件类型 + 版本生成。
- 重复 key 捕获 unique violation 并按既有意图处理，不视为失败。
- shadow 模式只比较，不投递。
- 禁止无去重双写；禁止把 ops 通知写入 0023 支付告警 outbox。

## 6. API 事务与 Outbox 事务一致性

1. 业务写（订单/退款/通知意图）与 `ops_outbox_entry` INSERT 使用同一 `PoolClient`/transaction。
2. 事务回滚时 outbox 行同时回滚，不产生孤立通知。
3. 提交后 Worker 才可见；API 不直接投递。
4. 同步 `enqueueAndDeliver` port 改为可注入 `OutboxEnqueuePort` 的事务内 adapter。
5. NOOP sink 保留；不接真实邮件/SMS/Webhook。

## 7. 进程崩溃与重启恢复

- API 崩溃前未提交事务：业务与 outbox 同回滚。
- API 提交后崩溃：outbox 行已持久化，Worker 重启后按 lease 规则领取。
- Worker 崩溃：lease 过期后其他 worker 重领；mark 受 fencing 保护。
- delivery 成功但 mark 失败：依赖 dedupe 与 sink 幂等，Runbook 必须说明人工核验路径。

## 8. 并发与重复消费

- Phase 3 已验证多 worker 并发 SKIP LOCKED 无重复领取。
- fencing 已验证旧 owner 不能标记新 owner 的 entry。
- 同一 dedupe_key 重复入队归一化为既有 entry。
- NOOP sink 下不得声称真实送达幂等。

## 9. 多租户安全边界

- 表无 tenant_id，不伪造租户归属。
- `gcos_app` SELECT 可见全队列表是残余风险；未来可用 scope/principal_id 的 DEFINER 读函数收口。
- 本阶段不改 0031 冻结语义，不引入形式 RLS，不把 principal_id 改名为 tenant_id。

## 10. 运维监控与异常告警

必须监控：

- PENDING 积压量与 oldest pending age。
- attempts 分布与 DEAD_LETTER 数量。
- claim 冲突与 fencing 次数。
- lease 过期重领频率。
- shadow 差异数量。
- NOOP sink 处理量，明确不是真实送达。

告警必须基于真实状态，不用 skipped 假阳性；异常时暂停 cutover 并回退 shadow。

## 11. 迁移与兼容顺序

1. Shadow：API 同时写 in-memory 与 PG；PG 只记录不投递；比较差异。
2. Cutover：feature flag 将 enqueue 指向 PG adapter；in-memory 停止投递但保留接口。
3. Remove：稳定后移除 in-memory 路径；保留兼容接口返回既有语义。

## 12. Migration 需求

无需新表；0031 已具备表、索引、约束和 DEFINER 函数。若新增 scope 读函数或索引，必须另行授权与隔离 PG16 验证。不得修改冻结 0031 语义或历史 Ledger。

## 13. 回滚方案

通过 feature flag 回退到 in-memory enqueue；PG 中已写入的 PENDING/SENT 行保留作为审计，不删除。回退期间新事件可能仅内存存在，需在 Runbook 中明确。

## 14. 测试标准

- 单测：dedupe、事务回滚、feature flag、错误归一化。
- 集成：API 写 PG + Worker 独立进程领取 + mark SENT。
- 负向：无权限 UPDATE、fencing、dead-letter、重复 key、lease 过期。
- 迁移：shadow 差异、cutover、rollback。
- 验收：全部在隔离 PG16；不得用 Mock 替代 PG 运行态。

## 15. 风险

- API 同步 port 改 async 影响调用链与错误处理。
- 双写期重复通知。
- `gcos_app` SELECT 可跨 scope 读取通知正文。
- 该接线不解锁真实支付，不得与 Provider B 路径混为一谈。
