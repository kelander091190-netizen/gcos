# Phase 20 数据库与持久化报告

## 1. Migration 0043 状态

- Up：`infrastructure/db/0043_phase20_core_persistence_and_buyer_commerce.sql`
- Down：`infrastructure/db/0043_phase20_core_persistence_and_buyer_commerce.down.sql`
- 状态：**FILE_ONLY_NOT_EXECUTED**
- 未连接生产/隔离数据库，未执行 Up/Down，未写入权威 ledger 控制表，未写入 V2 控制表。

## 2. 新增结构

| 对象 | 用途 | 安全属性 |
|---|---|---|
| `public.service_profile` | 内部服务档案 | RLS + FORCE，tenant policy，gcos_app SELECT/INSERT/UPDATE |
| `public.service_order` | 服务履约单 | RLS + FORCE，tenant policy，`(tenant_id, order_no)` 唯一 |
| `public.service_order_event` | 服务履约事件 | RLS + FORCE，append-only grant（SELECT/INSERT） |
| `public.merchant_entity_binding` | 商户主体绑定 | RLS + FORCE，tenant 唯一，gcos_app SELECT/INSERT/UPDATE/DELETE |
| `gcos_buyer_order_resolve_internal` | 展示订单号 → internal orderId | SECURITY DEFINER，输入正则校验，仅 gcos_app EXECUTE |
| `gcos_buyer_fulfillment_view` | 权威履约 JSONB 视图 | SECURITY DEFINER，trust anchor 绑定，仅 gcos_app EXECUTE |

两个 DEFINER 函数均设置 `search_path = pg_catalog, public, pg_temp`，并 revoke PUBLIC / gcos_test_app。

## 3. 运行模式

| 能力 | 环境变量 | 合法值 | 默认 | 当前结论 |
|---|---|---|---|---|
| Fulfillment Repository | `FULFILLMENT_PERSISTENCE_MODE` | memory / postgres | memory | PG adapter 已实现，未切流 |
| MerchantEntityBinding | `MERCHANT_ENTITY_BINDING_PERSISTENCE_MODE` | memory / postgres | memory | PG adapter 已实现，未切流 |
| Ops | `OPS_PERSISTENCE_MODE` | memory / shadow / postgres | memory | 本阶段仅验证，未改默认 |
| Outbox | `OPS_OUTBOX_MODE` | memory / shadow / postgres | memory | 本阶段仅验证，未改默认 |
| AccountLifecycle | `ACCOUNT_LIFECYCLE_PERSISTENCE_MODE` | memory / postgres | memory | 本阶段仅验证，未改默认 |

非法值均 fail-closed。未实现任何非原子双写冒充原子性的路径。

## 4. 五层证据分层

| 层级 | 状态 |
|---|---|
| SQL Migration 文件存在 | PASS（0043 Up/Down 已创建） |
| Repository / Adapter 源码存在 | PASS（Fulfillment + MerchantEntityBinding） |
| 单测 / fake-pool 契约验证 | PASS（Phase20 persistence 3 tests；含 set_config RLS 绑定断言） |
| 隔离 PG16 Up/Down + 运行态 | NOT_EXECUTED_NO_AUTHORIZATION（本任务未授权执行） |
| 默认运行模式切流 / 生产在线 cutover | NOT_AUTHORIZED_NOT_EXECUTED |

## 5. 适配器验证包

10 个定向测试文件、62/62 PASS：

- Ops：phase14-ops-atomic-mutation 12、postgres-ops-store 7、postgres-ops-read.store 8、ops-atomic.service 6。
- Outbox：outbox-mode-routing 3、outbox-platform 8。
- AccountLifecycle：account-lifecycle 7、facade 4、safety 4、identity-migration.protection 3。

这些测试验证源码能力与 fail-closed 行为，不等价于在线 cutover，也不等价于生产持久化声明。

## 6. 未闭合风险

- 0043 未在隔离 PG16 做 Up/Down 与 RLS 负向测试。
- `gcos_s1_owner` / 表 owner 假设需在隔离库执行前复核。
- V2 控制表未登记 0043；不自动写控制表。
- service fulfillment 的 `FulfillmentOrderAuthority` 仍为 `MOCK_ONLY`；PG Repository 不等于可处理真实资金或真实履约。
