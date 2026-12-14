# Migration 0043 只读审查

范围：`infrastructure/db/0043_phase20_core_persistence_and_buyer_commerce.sql` 与 Down 文件。  
授权：只读审查；**未执行 Up/Down，未连接生产库，未修改控制表**。

## 结论

| 项目 | 结论 |
|---|---|
| MIGRATION_0043_REVIEW | PASS_WITH_GAPS |
| MIGRATION_0043_UP_DOWN_SAFETY | CONDITIONAL |
| MIGRATION_0043_RLS_SAFETY | PASS_STATIC |
| MIGRATION_0043_ADAPTER_COMPATIBILITY | PASS_WITH_GAPS |
| MIGRATION_0043_RUNTIME_READINESS | BLOCKED |
| MIGRATION_0043_EXECUTION_STATUS | NOT_EXECUTED |

## 结构检查

- 新建 `service_profile`、`service_order`、`service_order_event`、`merchant_entity_binding`。
- 唯一约束可支撑 FK：
  - `service_profile(tenant_id,id)`
  - `service_order(tenant_id,order_no)`
  - `merchant_entity_binding(tenant_id)`
- 索引覆盖 tenant 与常用查询路径。
- Down 按逆序删除函数与表；若对象在 0043 之前已存在，则 Down 具备破坏性，只适用于确认为新增的环境。

## RLS 与 Tenant

- 四张新表均 `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY`。
- 策略使用 `tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26)`；tenant 上下文缺失时返回 NULL，不暴露数据。
- `gcos_app` 获得最小 DML/EXECUTE；`PUBLIC` 与 `gcos_test_app` 被 REVOKE。
- 两个 DEFINER 函数通过 `guest_order_trust_anchor` + `customer_order` 的 buyer/email/order 绑定限定归属；未使用 RLS 关闭或全局共享连接。

## 与 Adapter 对应关系

- `PostgresFulfillmentRepository` 的 INSERT/SELECT/事件追加 SQL 与 0043 字段一致；`appendEvent` 对 `(tenant_id,id)` 冲突返回 409。
- `PostgresMerchantEntityBinding` 的 upsert 与 `(tenant_id)` 唯一约束一致，delete 按 tenant 过滤。
- 运行态不兼容点：`merchant_entity_binding.entity_id` 外键指向 `public.identity_entity(tenant_id,id)`，该表在隔离库 `gcos_phase8_e2e_pg16_rt_001` 中不存在。执行 0043 前必须解决该结构依赖并取得单独授权。

## 运行态检查

- PG16.6 container `gcos-mvp05-s2-pg16-test` healthy，127.0.0.1:55432。
- 0043 四张表和两个函数均不存在。
- 依赖表存在：guest_order_trust_anchor、customer_order、delivery_entitlement、refund_request、buyer_cart_access、buyer_identity_link、public_store_index。
- 数据格式抽查：223/223 order_no、126/126 buyer_ref/email_digest 符合函数输入正则。
- DEFINER 函数中 `LIMIT 1` 无确定性 ORDER BY，作为并发非确定性风险记录，不作为当前阻断。
