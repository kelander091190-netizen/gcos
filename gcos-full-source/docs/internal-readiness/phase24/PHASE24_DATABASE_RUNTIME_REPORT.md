# Phase 24 数据库运行态报告

任务：`GCOS-PHASE24-COMMERCIAL-CLOSURE-AND-PERSISTENCE-001` · 第八、九节

## 结果

`DATABASE_RUNTIME: PASS_WITH_GAPS`

## 运行环境

- 容器：`gcos-mvp05-s2-pg16-test`（`postgres:16.6`，healthy）
- 隔离库：`gcos_phase8_e2e_pg16_rt_001`
- 隔离 Redis：`gcos-rt-redis`（`redis:7-alpine`）
- 隔离 API：端口 `3102`，`NODE_ENV=development`，`MOCK_PAYMENT_ENABLED=true`
- 隔离 Web：端口 `3000`，构建期 `API_UPSTREAM=http://127.0.0.1:3102`
- 未连接生产数据库。

## PASS 证据

- 真实 API 在隔离 PG16 写入/读取：店铺、商品、网站、页面、草稿、发布版本、模板、订单、`order_item`、`order_access`、`customer_order`、`delivery_entitlement`、download credential。
- 虚构订单创建 201、Mock 支付 201、买家查询 201；最终事实为 `paid`、`entitlement_status=active`。
- Phase24 E2E 进一步写入/读取：团队邀请事件、成员、财务审批事件、期间锁定事件、Ops ticket、Dispute。
- 重启 API 后读取：invitations / members / approval / period_state / tickets / disputes 均 200。
- `gcos_app`：`rolsuper=false`、`rolbypassrls=false`。
- `product`、`customer_order`：`relrowsecurity=true`、`relforcerowsecurity=true`。
- 以 `gcos_app` 设置正确租户上下文可读到虚构数据；错误租户/空上下文返回 0 行（Phase23 继承 RLS 证明）。

## GAPS

- 0028 / 0042 / 0043 未执行，Registry / Current / Attempt 均无记录。
- `public.identity_entity`、`gcos_buyer_order_resolve_internal`、`gcos_buyer_fulfillment_view` 仍不存在。
- 未运行完整的数据库级并发、唯一约束、外键、事务回滚专项矩阵。
- `buyer_identity_link` 未启用 FORCE RLS，依赖服务层身份校验。
- 默认运行模式仍为 memory：`OPS_PERSISTENCE_MODE`、`ACCOUNT_LIFECYCLE_PERSISTENCE_MODE`、`FULFILLMENT_PERSISTENCE_MODE`、`MERCHANT_ENTITY_BINDING_PERSISTENCE_MODE`；隔离 API 的运行态配置不等于在线 cutover。

## 判定

隔离虚构运行态真实存在且重启后可读，但 Migration 覆盖与持久化模式未闭合；不用 API 200 冒充完整 PG16 Runtime PASS。
