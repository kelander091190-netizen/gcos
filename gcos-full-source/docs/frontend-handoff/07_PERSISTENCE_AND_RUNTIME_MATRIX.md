# 07 持久化与运行状态矩阵

证据来源：源码中的 `*persistence-mode.ts` / adapter，Phase24 E2E 与重启证据 `docs/internal-readiness/phase24/runtime/`，以及 Phase23 数据库只读证据。

## 1. 分级定义

- `POSTGRES_PERSISTED_VERIFIED`：真实 PG16 读写并有重启后读取证据。
- `PG16_RUNTIME_PASS`：真实 PG16 读写，但重启逐字段证据不完整。
- `REPOSITORY_IMPLEMENTED_UNVERIFIED`：Repository/Adapter 源码存在，未做运行态验证。
- `MEMORY_DEFAULT`：默认模式为内存，源码存在不代表持久化。
- `MOCK_ONLY` / `NOOP`：隔离模拟或未执行。
- `BLOCKED_MIGRATION_0043`：被未授权 Migration 阻塞。
- `BLOCKED_EXTERNAL`：外部服务/合同/环境缺失。
- `NOT_IMPLEMENTED`：源码或路径不存在。

## 2. 模块矩阵

| 模块 | 当前默认 | Phase24 隔离运行态 | 证据等级 | 前端可见约束 |
| --- | --- | --- | --- | --- |
| Merchant / Store / Product | PostgreSQL | 店铺、商品、公开目录真实读写 | `PG16_RUNTIME_PASS` | 公开状态取服务端投影 |
| Order / OrderItem / OrderAccess | PostgreSQL | 订单创建、Mock 支付、查询 201/200 | `PG16_RUNTIME_PASS` | 不显示内部 order id |
| Payment Intake | PostgreSQL | Mock payment fact；无真实 Provider | `MOCK_ONLY` | 不得称为真实资金 |
| Refund | PostgreSQL | 创建请求 422（权威证据缺失） | `PG16_RUNTIME_PASS`（读）/ `BLOCKED`（申请链） | 冻结语义，不放宽 |
| Delivery Entitlement / Download | PostgreSQL | entitlement active、download URL 可读 | `PG16_RUNTIME_PASS` | 下载凭据有时效 |
| Fulfillment（服务订单） | `FULFILLMENT_PERSISTENCE_MODE=memory` | 买家视图返回 `BLOCKED_MIGRATION_0043` | `BLOCKED_MIGRATION_0043` | 空数组不等于完成 |
| MerchantEntityBinding | `MERCHANT_ENTITY_BINDING_PERSISTENCE_MODE=memory` | 未 cutover | `MEMORY_DEFAULT` / `BLOCKED_MIGRATION_0043` | 不显示真实主体绑定 |
| Ops Ticket | `OPS_PERSISTENCE_MODE=memory` | create/list 200；重启读取链路 200 但返回空 | `MEMORY_DEFAULT`（Phase24） | 完整状态机未验证 |
| Dispute | `OPS_PERSISTENCE_MODE=memory` | create/list 200；重启读取链路 200 但返回空 | `MEMORY_DEFAULT`（Phase24） | 完整状态机未验证 |
| Outbox | `OPS_OUTBOX_MODE=memory`（源码默认） | Phase24 隔离 API 设置 `postgres` | `PG16_RUNTIME_PASS`（隔离）/ `MEMORY_DEFAULT`（默认） | 投递多为 NOOP，不当成真实送达 |
| AccountLifecycle | `ACCOUNT_LIFECYCLE_PERSISTENCE_MODE=memory` | 未 cutover | `MEMORY_DEFAULT` | 导出/关闭不是真实全量数据删除 |
| TeamInvitation | 新增事件持久化 | CREATE/ACCEPT 后重启 invitations/members 200 | `POSTGRES_PERSISTED_VERIFIED` | 通知 `SUPPRESSED`，非真实邮件 |
| FinanceApproval / PeriodLock | 新增事件持久化 | create/decide/lock/read + 重启 approval/period_state 200 | `POSTGRES_PERSISTED_VERIFIED` | 无 Ledger 写入、无资金移动 |
| W3 Template Center | PostgreSQL `website_template` | gallery/detail/public page 200 | `PG16_RUNTIME_PASS` | 公开投影不含内部 ID |
| Website / Page / Block / Release | PostgreSQL | Phase23 保存草稿/发布/公开访问 PASS，Phase24 读取 200 | `PG16_RUNTIME_PASS` | 只用统一内核 |
| Notification | Outbox + ops_notification | 隔离投递多为 NOOP | `NOOP` / `MOCK_ONLY` | 不显示真实送达成功 |
| ClamAV / File Scan | 表结构存在 | 无 clamdscan/clamscan/mc、无 Worker | `BLOCKED_EXTERNAL` | 不得把 Mock 扫描显示为 clean |
| Provider / ProviderTransaction | 适配器与表存在 | 无真实 Provider 合同/Sandbox | `BLOCKED_EXTERNAL` | 不显示真实支付/结算能力 |
| RiskEvent / SLA | 领域函数存在 | 无公开 API 持久化路径 | `NOT_IMPLEMENTED`（持久化） | 只展示 API 返回事实 |

## 3. 关键默认常量

```text
OPS_PERSISTENCE_MODE=memory|shadow|postgres        default memory
OPS_OUTBOX_MODE=memory|shadow|postgres             default memory
ACCOUNT_LIFECYCLE_PERSISTENCE_MODE=memory|postgres default memory
FULFILLMENT_PERSISTENCE_MODE=memory|postgres       default memory
MERCHANT_ENTITY_BINDING_PERSISTENCE_MODE=...       default memory
MFA_ENFORCEMENT_MODE=off|shadow|enforce            prod/preprod default enforce, else shadow
```

非法值一律 fail-closed，不静默回退 memory。禁止非原子双写冒充原子；在线 cutover 需单独授权。

## 4. Migration 依赖

- 0028 / 0042 / 0043 在 V2 Registry / Current / Attempt 均为 0 行。
- `public.identity_entity`、`gcos_buyer_order_resolve_internal`、`gcos_buyer_fulfillment_view` 缺失。
- 0043 文件哈希 `fec919d2f43b8d409dcdd304412e72b2fa79d71cceb7f3ea8b6e024699f61fac`，未修改。
- 本交接任务未执行任何 Migration Up/Down。

## 5. 重启证据

`runtime/P24_RESTART_PERSISTENCE.json`：invitations / members / approval / period_state 均 200 且保留关键事实；tickets / disputes 读取链路 200 但空数组，不升级为 PASS。
