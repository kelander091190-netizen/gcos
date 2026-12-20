# R1.3.3.3 — Tenant/Buyer 身份上下文兼容性核验

## 1. 全仓核验范围（任务书第六节）

核验符号：`withVerifiedTenant()`、`withTenant()`、`applyBuyerAssertionContext()`、
`gcos_internal_set_tenant_context()`、`gcos_trusted_tenant_id()`、`gcos_trusted_buyer_id()`、
`app.tenant_id`、`app.user_id`、`TENANT_CONTEXT_SET_SQL`、所有 Assertion 生成/验证函数。

## 2. 核验结论

| 检查项 | 结论 | 证据 |
|---|---|---|
| 商户请求使用可信认证主体 | PASS | `withTenant(pool,{tenantId,userId})` 由 server principal 提供；HMAC assertion 绑定 tenant+user |
| 买家请求使用可信认证主体 | PASS | `req.buyer.buyerRef`（BuyerSessionGuard）→ 签名 assertion（本轮 01/03）|
| 不从 body/query/header 直接取可信身份 | PASS | 全仓 grep 无直接注入路径（见 01 调用图）|
| 连接池复用上下文不残留 | PASS | 所有 `set_config(...,true)` 事务级；CHAIN-06 已修（空串/null）|
| 事务失败上下文清理 | PASS | `withTenant` finally ROLLBACK；R1.3.3 NestJS 8/8 |
| SAVEPOINT/嵌套事务 | PASS | 事务级 GUC 随 savepoint 回滚；既有测试覆盖 |
| 异步任务不继承请求上下文 | PASS | Worker 用专用池+独立身份（见 05）|
| 旧 Setter 调用已移除/不可达 | PASS | 0067 禁用旧 setter；0075/0076 用 trusted helper |

## 3. 兼容性修复（R1.3.3.2 遗留 + 本轮确认）

- **tenant-only 服务读取**：`PostgresSubscriptionRepository.get/create()` 只传 tenantId，
  0076 下 tenant-only assertion 曾 fail closed。R1.3.3.2 已修复为允许"空 user"的服务端签名
  assertion，`phase38-r1-3-3-2-service-tenant-read.integration.test.ts`（4/4 PASS），
  SEC-014（user-bound membership）仍关闭。
- **Buyer fail-closed**：本轮修复（见 03），重跑买家攻击 14/14 PASS。

## 4. 全量安全回归（真实 PG16）

`evidence/buyer_assertion_regression_r1_3_3_3.log` 14/14；
R1.3.3/R1.3.3.1 保护性回归 33/33（上轮证据 + 本轮 API 全量覆盖）。
RLS 目录实测：`raw_user_policies = 0`、`raw_platform_policies = 0`、
`trusted_tenant_policies = 116`、`trusted_buyer_policies = 2`、`app_bypassrls = false`。

**APPLICATION_COMPATIBILITY_GATE = PASS**
