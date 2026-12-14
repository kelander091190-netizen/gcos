# Phase 24 RLS 与租户隔离报告

任务：`GCOS-PHASE24-COMMERCIAL-CLOSURE-AND-PERSISTENCE-001` · 第十节

## 结果

`RLS_TENANT_ISOLATION: PASS_WITH_GAPS`

## 应用角色证明

继承 Phase23 只读证据 `runtime/P23_RLS_APP_ROLE_PROOF.log`：

```text
gcos_app  rolsuper=f  rolbypassrls=f
product          relrowsecurity=t  relforcerowsecurity=t
customer_order   relrowsecurity=t  relforcerowsecurity=t
buyer_identity_link relrowsecurity=f relforcerowsecurity=f
```

- 正确租户上下文可读虚构商品与订单。
- 另一租户上下文与空租户上下文均 0 行。
- 未在 Phase24 关闭 RLS 或 FORCE RLS。

## 本阶段新增隔离路径

- B-02：信任锚点返回权威 `tenantId` 后，订单读取在 `withTenant()` 事务内完成；客户端不能提供 `tenantId`。
- B-03：订单、权益、履约桥、退款事实全部在 `withTenant()` 中读取；退款走受控 DEFINER reader，不扩大 `gcos_app` 权限。
- 团队邀请复用 `ops_idempotency_request`，事件查询限定 scope / principal / tenant；OWNER-only 的 resend/cancel 保持。
- 财务治理 append-only 事件 scope 为 `PLATFORM`，审批人来自已认证 session，不信任请求体身份。

## API 层负向证据

继承 Phase23 与 Phase24 E2E：

- 未授权团队路由 401。
- 未授权平台审计 401。
- 虚构商户读取其他租户/不存在商品 404。
- 错误订单访问 token 403。
- B-02 非法订单号 422；session 无邮箱 fail-closed。

## GAPS

- `buyer_identity_link` 仍非 FORCE RLS，不能列为完整租户隔离保障。
- `gcos_test_admin` 可绕过 RLS，只用于只读治理证据，不作为应用隔离证据。
- 未对三端所有表逐表重跑 RLS 矩阵。
- 财务治理使用 PLATFORM scope 通用表，未做跨租户负向浏览器 E2E。

## 证据

- `runtime/P23_RLS_APP_ROLE_PROOF.log`
- `runtime/P23_MIGRATION_RLS_READONLY.log`
- `runtime/P24_E2E_RESULTS.json`
- `PHASE24_SECURITY_REGRESSION_REPORT.md`
