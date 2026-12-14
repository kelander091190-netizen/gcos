# Phase 24 Migration 依赖与授权审计

任务：`GCOS-PHASE24-COMMERCIAL-CLOSURE-AND-PERSISTENCE-001` · 第八节

## 结果

`MIGRATION_AUDIT: PASS_WITH_GAPS` · `MIGRATION_EXECUTION: NOT_EXECUTED`

## 只读核查对象

- `infrastructure/db/0028_identity_persistence.sql` / `.down.sql`
- `infrastructure/db/0042_phase17_buyer_cart_access.sql` / `.down.sql`
- `infrastructure/db/0043_phase20_core_persistence_and_buyer_commerce.sql` / `.down.sql`
- `gcos_migration_registry_v2`
- `gcos_migration_current_v2`
- `gcos_migration_attempt_v2`
- V2 Migration Ledger
- 隔离 PG16 实际对象

## 权威只读证据

Phase23 隔离只读证据 `runtime/P23_MIGRATION_RLS_READONLY.log` 被继承并在 Phase24 基线核对中复核：

| 检查项 | 结果 |
| --- | --- |
| 0028 / 0042 / 0043 in Registry V2 | 0 行 |
| 0028 / 0042 / 0043 in Current V2 | 0 行 |
| 0028 / 0042 / 0043 in Attempt V2 | 0 行 |
| `to_regclass('public.identity_entity')` | 空 |
| `gcos_buyer_order_resolve_internal` | 不存在 |
| `gcos_buyer_fulfillment_view` | 不存在 |
| `node scripts/verify-migration-ledger.mjs` | PASS，54/54 |

Phase24 再次计算 `0043` 文件哈希：

```text
fec919d2f43b8d409dcdd304412e72b2fa79d71cceb7f3ea8b6e024699f61fac
```

与前置基线一致；未修改任何 Migration 文件。

## 依赖闭包

- 0043 新增 Service Profile / Service Order / Service Order Event / Merchant Entity Binding 等表，并提供 B-02/B-03 原设计中的两个 DEFINER reader。
- 0043 的商户主体绑定依赖 `public.identity_entity(tenant_id, id)`，该对象由 0028 方向提供；当前隔离库缺失。
- 0042 涉及买家购物车访问能力，属于 0043 前置依赖链的一部分。
- 因 Registry/Current/Attempt 均无记录，不能声称任何一步已执行。

静态建议顺序（**未授权、未验证、不得执行**）：

```text
0028 → 0042 → 0043
```

真实顺序、回滚风险与数据回填必须在单独授权中以隔离 PG16 可恢复备份为前提重新验证。

## Phase24 对阻塞的处理

- B-02 不再依赖 0043 的 `gcos_buyer_order_resolve_internal`，改用既有 `gcos_guest_order_trust_anchor_lookup` + `withTenant()` 读取权威表。
- B-03 不再依赖 0043 的 `gcos_buyer_fulfillment_view`，改用信任锚点 + `withTenant()` 读取 `customer_order`、`delivery_entitlement`、`order_fulfillment_bridge`，退款事实走 `gcos_refund_list_by_tenant`。
- 数字服务履约仍显式 `BLOCKED_MIGRATION_0043`，不得用空数组冒充完成。
- 未手工创建任何缺失对象，未修改 Registry / Ledger 伪造执行历史。

## 授权边界

本阶段未执行 0028 / 0042 / 0043 的 Up 或 Down，未连接生产数据库，未修改 V2 控制表，未做在线 cutover。任何后续执行需单独创始人批准。

## 解除条件

- 单独授权 Migration 执行申请。
- 隔离库执行前逻辑备份与恢复验证。
- 按 Ledger 受控执行并逐项核对结构、权限、RLS、DEFINER 与回滚。
- 重新执行 B-02/B-03 原 DEFINER 路径与数字服务履约链。
