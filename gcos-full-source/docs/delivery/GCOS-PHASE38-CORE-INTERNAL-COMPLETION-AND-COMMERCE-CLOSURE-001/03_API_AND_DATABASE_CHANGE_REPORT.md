# API 与数据库变更报告

## API 变更
本轮**无新增/删除 API 端点、无路由或 DTO 契约变更**。

唯一行为变化（内部持久化修复，对客户端不可见）：
- `SubscriptionService.renew()` 现在把 `dto.eventKey` 作为审计事件记录的一部分持久化到 PG 的 `merchant_subscription_event.event_key`。
- 响应体、错误码、状态机行为均不变。

## 数据库变更
**本轮未改动任何迁移文件，未执行任何生产 DDL。**

依赖的是冻结迁移 0053（`0053_phase33_subscription_lifecycle.sql`）已存在且已授权的列与约束：
- `merchant_subscription.billing_period_key TEXT`
- `merchant_subscription.applied_renewal_keys JSONB NOT NULL DEFAULT '[]'`
- `merchant_subscription_event.event_key TEXT` + `UNIQUE(tenant_id, event_key)`

隔离 PG16 scratch 库应用 0001..0071 共 73 个迁移，UP_FAIL=0；上述列与约束实测存在。

## 修复前后对比
| 方面 | 修复前 | 修复后 |
|---|---|---|
| PG `get()` 读回 billingPeriodKey | undefined（丢失） | 正确恢复 |
| PG `get()` 读回 appliedRenewalKeys | 空（丢失） | 正确恢复 |
| PG 写事件携带 event_key | 从不写（NULL） | 写入 dto.eventKey |
| DB 级 UNIQUE(tenant_id,event_key) | 从未被触发（死约束） | 生效 |
| 新仓库实例重放同一续费事件 | 检测不到 DUPLICATE（幂等失效） | 返回 DUPLICATE_EVENT，无副作用 |

## 租户/RLS 不变性
所有订阅查询仍在 `withTenant()` 内以 `SET LOCAL app.tenant_id` 执行，两条表均为 FORCE RLS，隔离策略未改。本轮 SQL 只是在既有参数化语句中增加列与绑定参数，未引入跨租户读取路径。
