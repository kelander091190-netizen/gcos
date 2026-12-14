# 底层业务可用性与持久化审计

口径：权威源 / Repository / 是否持久化 / 重启保留 / 是否双数据源 / API 与页面是否真实 / 错误成功提示。

| 模块 | 权威源 | Repository | 持久化 | 重启保留 | 双数据源 | 页面真实 | 处理 |
|---|---|---|---|---|---|---|---|
| Identity | PG 0028（未注册/未执行） | PostgresIdentityRepository 绑定但未切换 | 否（当前） | 否 | 潜在 | 明确 | 需决策请求：0028 切换授权 |
| Merchant/Tenant/RBAC | PG | merchant.service/platform.service 直查 | 是 | 是 | 否 | 是 | 无缺口 |
| Store/Website | PG | store/website.service | 是 | 是 | 否 | 是 | 无缺口 |
| Product/File | PG + MinIO | product/file.service | 是 | 是 | 否 | 是 | 无缺口 |
| Cart/Quote/Checkout | PG | cart/quote/checkout modules | 是 | 是 | 否 | 是 | 无缺口 |
| Order/Payment Mock | PG | order.service + payment intake | 是 | 是 | 否 | 是（Mock 标注） | 无缺口 |
| Fulfillment | 内存 Map | InMemoryFulfillmentRepository | 否 | 否 | 否 | 页面标"内部-only" | 需决策：新表+migration |
| Entitlement | 随订单交付 | PG | 是 | 是 | 否 | 是 | 无缺口 |
| Refund | PG | refund.module | 是 | 是 | 否 | 是 | 无缺口 |
| Financial Ledger | PG 0024/0042 | financial-ledger.module | 是 | 是 | 否 | 是 | 无缺口 |
| Reconciliation | PG 函数（失败关闭） | postgres-reconciliation-read.adapter | 是 | 是 | 否 | fact-mode 标签 | 无缺口 |
| Settlement Observation | PG + 内存 observation rows | observation 非权威 | 部分 | 部分 | 观察层 | 标 OBSERVATION_ONLY | 已如实标注 |
| Ops Ticket/Dispute | 默认内存；postgres 模式 PG | InMemory*/PostgresOpsStore | 默认否 | 默认否 | shadow 非双写权威 | INTERNAL_SIMULATION 标注 | 在线 cutover 需授权 |
| Notification/Outbox | 默认内存；NOOP sink | InMemory* / NOOP | 默认否 | 默认否 | 否 | SENT≠真实外发 | 已修 worker 非法值 fail-closed |
| AccountLifecycle | 默认内存 + PG 实现 | facade 单路由 | 默认否 | 默认否 | 否（非双写） | — | 切换需授权；permanentDeleteAllowed=false |
| Audit/Legal Hold | PG 0033 | — | 是 | 是 | 否 | 是 | 无缺口 |
| Step-up/MFA | 服务层 + 审计 | StepUpService | 票据单次消费 | 重启失效 | 否 | 是 | 生产 enforce 未授权 |

## 本次授权内修复

1. `apps/worker/src/worker.ts`：新增 `readWorkerOutboxPersistence()`，未设置→memory，`postgres`→PG，`postgress`/`true` 等非法值抛 `OPS_OUTBOX_PERSISTENCE_INVALID`（fail-closed，不再静默伪装为持久化）。单测 3/3 PASS。
2. `.env.example`：四个模式开关默认值统一改为 `memory`，与代码 absent 默认一致；补注"PG 值是显式示例，非默认"，消除文档误导。

## 需决策请求（本次未实施，见 03 文档）

- Fulfillment / MerchantEntityBinding 持久化（新表+新 migration）。
- Identity 0028 切换（PG 实现已存在但未注册/执行）。
- 真实通知外发替代 NOOP（需 Provider/渠道授权）。
- Ops 在线 cutover（memory→postgres）需单独授权，shadow 非双写权威。
- 生产 MFA enforce 需授权。
