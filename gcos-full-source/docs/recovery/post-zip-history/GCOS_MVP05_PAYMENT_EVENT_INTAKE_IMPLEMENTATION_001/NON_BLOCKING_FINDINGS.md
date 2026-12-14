# PAY-EI 非阻断发现

| # | 发现 | 影响 | 建议 |
|---|---|---|---|
| N-01 | `InMemoryPaymentIntakeStore` 不持久，进程退出后状态丢失 | 无法作为真实商业支付事件账本 | 批准 `DECISION_REQUEST_PAYMENT_EVENT_PERSISTENCE.md` 后实现 Postgres adapter |
| N-02 | `operation_id` 由服务内 `seq` 生成，多实例会冲突 | 真实 Worker 集群下 operation identity 不唯一 | 真实实现改用数据库唯一身份或 ULID，并保持与 audit/outbox/task 关联 |
| N-03 | 测试 settlement port 的业务键为 `(tenantId, paymentIntentId)` | 不足以证明真实幂等 | 真实端口必须包含 `externalEventId` 或等价稳定业务键 |
| N-04 | 未模拟“SENDING 且 attempts 已达上限后 relay 崩溃” | 该特定死信转换路径未运行时覆盖 | 在真实 DB outbox 测试中加入该场景 |
| N-05 | 未执行真实 PG16 并发/权限/原子性测试 | 不能证明数据库层 fencing、RLS、23505 分类 | 持久化获批后执行 24 项 PG16 矩阵 |
| N-06 | 未验证 Provider 事件 ID 全局/账户作用域 | 唯一键方案仍需 Sandbox 收口 | 在 Provider Sandbox 授权后验证 |
| N-07 | 告警 transport 可能重复投递 | 外部通知非 exactly-once | 接收方支持幂等键；文档中已明确边界 |
| N-08 | 当前未接入真实 HTTP webhook 路由与验签 | 事件只能由内部入口注入 | 后续 T0 Ingress 实施时接入，禁止把当前 service 称为完整 webhook endpoint |

以上发现不改变本轮 `PAY-EI IMPLEMENTATION ACCEPTANCE (MOCK/SANDBOX SCOPE): PASS` 结论，但阻止真实商业发布。
