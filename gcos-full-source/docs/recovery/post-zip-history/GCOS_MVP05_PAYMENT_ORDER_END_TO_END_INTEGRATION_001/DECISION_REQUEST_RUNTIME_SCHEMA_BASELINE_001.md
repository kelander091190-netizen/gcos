# 最小决策请求：隔离 PG16 运行态端到端验证缺少 0016–0022 结构基线

任务：`GCOS-MVP05-PAYMENT-ORDER-END-TO-END-INTEGRATION-001`  
性质：运行时阻断决策请求；本文件本身不构成授权。  
生成时间：2026-12-02（本轮执行后）

## 1. 已确认事实

1. 只读连接身份：`127.0.0.1:55432` / `gcos_mvp05_rt_down_test` / `gcos_test_admin` / PostgreSQL 16.6。
2. V2 Migration Ledger 当前状态：
   - registry 50 行；
   - `UP CURRENT`：0001–0015 与 0023；
   - 0016–0022 不在 `current_v2`，即未在当前库生命周期内应用；
   - applied 52 行，attempt 38 行（35 SUCCEEDED / 3 FAILED / 0 ATTEMPTING / 0 UNKNOWN）。
3. 只读 schema 探查：
   - 存在：`tenant`、`product`、`file_object`、`quote`、`customer_order`、`order_item`、`delivery_entitlement`、`order_access`、`payment_operation`、`provider_event_inbox`；
   - 不存在：`checkout_attempt`、`guest_order_trust_anchor`、`order_fulfillment_bridge`。
4. 本轮源码链已把 checkout attempt id 作为本地 payment-intent identity，可信 expected evidence 和唯一履约入口都依赖上述三张缺失表。
5. 当前任务明确禁止未经另行批准“新增或执行 Migration”。因此不能在本轮补跑 0016–0022，也不能改写 Ledger 状态来绕过。

## 2. 阻断后果

- `BuyerCheckoutService` 创建 orders 时会写入 `checkout_attempt` / `guest_order_trust_anchor` / `order_fulfillment_bridge`；当前库会直接失败。
- `OrderExpectedEvidenceProvider` 读取 `checkout_attempt`；当前库无法提供可信 expected evidence。
- `OrderSettlementAdapter` 推进 bridge 并幂等创建 entitlement；当前库无法完成该受控副作用。
- 因此不能宣称 `END-TO-END TRANSACTION INTEGRATION` 运行态 PASS，也不能宣称 PAYMENT / ORDER / FULFILLMENT 运行态一致。

## 3. 可选裁决

### 选项 A（推荐）

授权在同一个专用隔离库 `gcos_mvp05_rt_down_test` 中，通过既有 V2 Ledger 正式函数按序执行已经存在的 0016–0022 Up Migration，随后重跑本轮端到端运行态验证。

范围限制：

- 不新增 Migration 文件；
- 不修改 0001–0023 SQL、V2 Ledger 控制文件、baseline extension 或 registry SHA；
- 不扩大数据库角色、权限、RLS 或 `SECURITY DEFINER` 权限；
- 不连接生产库、真实 Provider、真实资金、退款或结算；
- 所有生命周期必须通过 `gcos_migration_*_v2` 正式函数记录，禁止手工改状态；
- 执行前先做该隔离库逻辑备份与恢复抽样，执行后核对账本和结构。

### 选项 B

授权改用另一个能够证明隔离身份、且已经 lifecycle-applied 0016–0022 的专用测试库执行本轮运行态验证。不得仅凭表存在作为依据，必须提供 V2 Ledger `current_v2` 证据。

### 选项 C

保持当前源码完成 + 离线测试通过状态，不执行本轮 PG16 端到端运行态验证；最终报告明确标记 runtime unverified，并继续列为商业阻断项。

## 4. 请求

请创始人选择 A / B / C。未收到明确批准前，不执行任何 Migration，也不将该阻断项写成 PASS。
