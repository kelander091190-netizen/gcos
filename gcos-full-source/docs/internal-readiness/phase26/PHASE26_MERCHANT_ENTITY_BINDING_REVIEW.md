# 模块 G：MerchantEntityBinding 与 0043 只读审查

## 现状

- `MerchantEntityBindingPort` 有内存实现与 `PostgresMerchantEntityBinding`（依赖 0043 的 `public.merchant_entity_binding`）。
- 默认模式仍为 memory，视图明确标注 `INTERNAL_SIMULATION` / `NON_PERSISTENT_MOCK`，本轮未升级为 VERIFIED。

## 0043 只读审查

`infrastructure/db/0043_phase20_core_persistence_and_buyer_commerce.sql` 创建：

- `service_profile`、`service_order`、`service_order_event`（均 FORCE RLS，GRANT SELECT/INSERT/UPDATE 给 gcos_app，event 只 SELECT/INSERT）；
- `merchant_entity_binding`（FORCE RLS，GRANT SELECT/INSERT/UPDATE/DELETE 给 gcos_app）；
- DEFINER 函数 `gcos_buyer_order_resolve_internal(TEXT,TEXT,TEXT)`、`gcos_buyer_fulfillment_view(TEXT,TEXT,TEXT)`，均 GRANT EXECUTE 给 gcos_app。

风险点：0043 依赖 0028 的 `identity_entity` 等前置结构，当前隔离库缺该表；执行前需隔离库备份、前置校验、权限与 search_path 复核、两函数 DEFINER reader 验证与账本登记。

## 本轮动作

- 未执行 0043 Up/Down。
- 未创建临时表、未手工插 `merchant_entity_binding`、未用内存模拟冒充 PG 持久化。
- 建议迁移 `0047` 只放在 Phase26 交付目录，未进入 `infrastructure/db`，未改账本。

```text
MERCHANT_ENTITY_BINDING: BLOCKED_AUTH（只读审查完成，执行需单独授权）
```
