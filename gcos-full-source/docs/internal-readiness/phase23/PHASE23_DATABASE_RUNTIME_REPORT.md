# Phase 23 数据库运行态报告

## 结果

`DATABASE_RUNTIME: PASS_WITH_GAPS`

## PASS 证据

- 隔离 PostgreSQL 16.6：容器 `gcos-mvp05-s2-pg16-test`，数据库 `gcos_phase8_e2e_pg16_rt_001`。
- 通过真实 API 在该库写入并读取：店铺、商品、网站、页面、草稿、发布版本、模板、订单、order_item、order_access、customer_order 状态、delivery_entitlement、download credential。
- 订单创建 201、Mock 支付 201、买家查询 201；数据库最终状态 `paid`、`entitlement_status=active`。
- 重启 API 后重新查询同一订单和公开网站，数据仍在，权限未降级。
- `gcos_app` 为 `rolsuper=false`、`rolbypassrls=false`。
- `product` 与 `customer_order` 为 `relrowsecurity=true, relforcerowsecurity=true`。
- 以 `gcos_app` 设置正确租户上下文可读到虚构商品/订单；设置另一租户或空租户上下文均返回 0 行。

## GAPS

- 未执行 0028/0042/0043，B-02/B-03 所需对象不存在。
- 未运行完整的数据库级写入/更新/事务回滚/并发/唯一约束/外键专项矩阵；本阶段证据主要来自 API 触发的真实数据库读写。
- `buyer_identity_link` 当前 `relrowsecurity=false, relforcerowsecurity=false`，其访问依赖服务层身份校验，不能声明为 FORCE RLS 租户表。
- 默认运行常量仍多为 memory：`OPS_PERSISTENCE_MODE`、`ACCOUNT_LIFECYCLE_PERSISTENCE_MODE`、`FULFILLMENT_PERSISTENCE_MODE`、`MERCHANT_ENTITY_BINDING_PERSISTENCE_MODE`；未做在线 cutover。

## 判定

隔离虚构运行态真实存在，但迁移与持久化覆盖不完整，不使用 API 200 冒充完整 PG16 Runtime PASS。
