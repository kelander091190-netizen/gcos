# GCOS Phase36+37 统一契约

- 权威工作区：E://AI智能//2026-11-27-22-41-29//GCOS_WORKSPACE_20261127
- 本目录文件由总架构师维护；各组只可按 TaskList 中文件所有权修改源码与各自报告。
- 冻结三文件哈希不得变：session.guard.ts=ae4ce7cd…；platform.guard.ts=1f2cf6c2…；payment-state-machine.ts=b2eb4b06…
- 外部冻结：真实 Provider、真实资金、真实身份资料、生产 DB、生产部署均未授权。
- Mock/Sandbox/Synthetic 必须标注 NOT_LIVE / authoritative:false / INTERNAL_SIMULATION。

## 领域对象索引
Merchant / Tenant / Membership / AccountLifecycle；Website / Page / Block / BlockSchema / Renderer / Release / Version；Product / FileObject / Quote / Cart / Order / Payment / Refund / Fulfillment / Entitlement；Subscription / Plan / BillingPeriod / FeeRule / FeeSnapshot；Reconciliation / ProviderFact / ProviderWebhookEvent / Outbox / WorkerJob；FinancialLedger / PlatformAudit / IdentityAccessAudit。

## 约束
- 每个业务对象必须有明确状态字段、幂等键、tenant_id、审计字段与事务边界。
- 不同状态机不得互相替代；Payment 成功 ≠ Fulfillment 完成，Refund 申请 ≠ Refund 完成。
- 账务观察只读，不得创造 GCOS 可提现余额。
