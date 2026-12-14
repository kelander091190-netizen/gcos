# Phase 20 Migration 0043 审查

## 1. 文件

| 文件 | SHA-256 见 |
|---|---|
| `0043_phase20_core_persistence_and_buyer_commerce.sql` | `evidence/P20_FILE_HASHES.sha256` |
| `0043_phase20_core_persistence_and_buyer_commerce.down.sql` | `evidence/P20_FILE_HASHES.sha256` |

## 2. 状态

`FILE_ONLY_NOT_EXECUTED`

- 未连接任何数据库。
- 未执行 Up 或 Down。
- 未登记 Migration 执行账本。
- 未写 V2 控制表。
- `verify-migration-ledger` 仍为 54/54 PASS，不含 0043。

## 3. Up 结构审查

1. `service_profile`：id/tenant/name/internal_only 约束；tenant 内 id 唯一。
2. `service_order`：order_no 格式、状态白名单、tenant+order_no 唯一、profile FK 带 tenant。
3. `service_order_event`：事件类型白名单、append-only grant、tenant+order_no FK。
4. `merchant_entity_binding`：tenant 唯一、identity_entity 复合 FK、source 固定 `INTERNAL_SIMULATION`。
5. 三张 service 表 + binding 表均 ENABLE + FORCE RLS，策略使用 `current_setting('app.tenant_id', true)`。
6. `gcos_buyer_order_resolve_internal` / `gcos_buyer_fulfillment_view`：输入正则、trust anchor 绑定、SECURITY DEFINER、固定 search_path、最小 EXECUTE。
7. 事务包裹 `BEGIN ... COMMIT`。

## 4. Down 结构审查

Down 按逆序 drop 两个函数与四张表，使用 `IF EXISTS`，不触碰 0001–0042 既有对象。未包含破坏性数据备份逻辑；执行前仍需按制度做逻辑备份与身份核验。

## 5. 待授权后的执行前门禁

1. 确认隔离 PG16 数据库身份与唯一目标库。
2. 执行前逻辑备份与可恢复抽样。
3. 静态核对文件 SHA 与本文清单一致。
4. Up → 结构/权限/RLS/DEFINER 断言 → Down → 再 Up 生命周期验证。
5. 负向测试：跨 tenant 读取/写入、非 gcos_app 执行、非法 orderNo/buyerRef/digest、撤销 anchor。
6. 通过后再由单独授权决定是否登记 ledger / V2 控制表。

## 6. 风险

- `gcos_s1_owner` 与 `identity_entity` 复合 FK 依赖既有隔离库结构，尚未运行态证明。
- service_order 未与 customer_order 建立 FK，靠 order_no 与 trust anchor 关联；避免触碰冻结 0006/0013 语义，但需在业务层保持 order_no 权威。
- 两个 DEFINER 函数返回 JSONB，TS 层做 snake_case → camelCase 映射；映射测试已通过，但未做真实 PG JSONB hydration 验证。
