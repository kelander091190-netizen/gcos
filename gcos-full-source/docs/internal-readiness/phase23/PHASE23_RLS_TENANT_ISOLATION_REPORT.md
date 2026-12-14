# Phase 23 RLS 与租户隔离报告

## 结果

`RLS_TENANT_ISOLATION: PASS_WITH_GAPS`

证据文件：`runtime/P23_RLS_APP_ROLE_PROOF.log`。

## 应用角色证明

- `gcos_app`：`rolsuper=false`、`rolbypassrls=false`。
- `product`：`relrowsecurity=true`、`relforcerowsecurity=true`。
- `customer_order`：`relrowsecurity=true`、`relforcerowsecurity=true`。

## 租户上下文证明

以无绕过权限的 `gcos_app` 执行：

- `app.tenant_id='01M98TND3HRH6W1K1P0DXEN5ZS'`：可读虚构商品 `01M9D8RAXA9B1KEBK1RAHC8ZB2` 与订单 `GC-20261209-C789E5B5`。
- `app.tenant_id='01M95CTFV0ZGWXHCAPMJZ5JC7G'`：同一商品/订单均 0 行。
- 空租户上下文：同一商品 0 行。

## API 层证明

- 未授权团队路由 401。
- 商户 token 访问不存在/其他租户商品 404。
- 错误买家访问 token 403。
- 公开端点只返回安全投影；公开网站只暴露 store slug，不暴露内部 tenant/store ID。

## GAPS

- `buyer_identity_link` 当前 `relrowsecurity=false`、`relforcerowsecurity=false`，不能列为 FORCE RLS 保护表。
- 治理角色 `gcos_test_admin` 可绕过 RLS，只用于只读治理查询，未用于应用运行态；报告中不以治理角色跨租户读取作为应用隔离证据。
- 跨三端所有表的完整 RLS 矩阵未逐表重跑。
