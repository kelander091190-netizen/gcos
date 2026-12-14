# Merchant RBAC Security Completion Report

任务：GCOS Phase 13 P0-A  
目标：商户后台敏感操作由服务端权限控制，不依赖前端隐藏。

## 1. 权限矩阵

`apps/api/src/auth/merchant-permissions.ts` 定义能力：

- `READ`、`CREATE`、`UPDATE`、`DELETE`、`PUBLISH`、`REVIEW`
- `REFUND`、`SETTLEMENT_READ`、`SETTLEMENT_REQUEST`
- `MEMBER_MANAGE`、`SETTINGS_MANAGE`

最小权限分配：

| 角色 | 能力 |
|---|---|
| `MERCHANT_OWNER` | 全部商户能力 |
| `MERCHANT_STAFF` | READ / CREATE / UPDATE / PUBLISH / REVIEW |
| `MERCHANT_FINANCE` | READ / SETTLEMENT_READ / SETTLEMENT_REQUEST |

STAFF/FINANCE 均不获得 DELETE、REFUND、MEMBER_MANAGE、SETTINGS_MANAGE 或任何平台管理权限。未修改 0001/0007/0026/0033 等冻结权限定义，也未扩大 SUPPORT/VIEWER。

## 2. 服务端守卫

`apps/api/src/auth/merchant-role.guard.ts` 提供：

- `RequireMerchantPermission(permission)`
- `MerchantOwnerOnly()`
- `MerchantRoleGuard`

守卫从 DB membership 读取当前用户角色，tenant/user 只取 `req.auth`，不接受客户端 `tenantId`；未知角色、跨租户、缺失 principal 一律拒绝。权限决策写入 0037 `merchant_permission_audit`，append-only。

已挂载点：

- `merchant.controller.ts`：profile 读/更新
- `merchant-operations.controller.ts`：退款申请与查询、交易查询
- `order.controller.ts`：订单详情与商户操作
- `product.controller.ts`：商品创建/更新/发布/下架/删除（删除为 owner-only 软归档）
- `store.controller.ts`：店铺配置
- `settlement-center.controller.ts`：结算读与申请

## 3. 三层证据

- API：守卫与 controller decorator 元数据测试。
- Service：现有 `withTenant` + RLS 租户解析，退款/订单/结算显式 tenant 校验。
- DB：0037 新表使用真实 `tenant_id`、ENABLE + FORCE RLS、`tenant_id = gcos_tenant_id()`、`gcos_app` 仅 SELECT/INSERT、无 UPDATE/DELETE grant、append-only 触发器。

## 4. 测试

- `merchant-role.guard.test.ts`：正常授权、无权限拒绝、伪造 tenant、非法角色提升。
- `settlement-center.service.test.ts` / contract static：退款权限、结算申请权限、跨租户与无余额字段。
- 定向执行：7 files / 48 tests 全通过（含 RBAC、结算、报表与 Ops 读路径）。

## 5. 判定

`MERCHANT_RBAC: PASS_WITH_GAPS`。服务端权限矩阵与守卫测试通过；真实 API 运行态四个新增端点未认证访问全部 401（`P13_RUNTIME_SMOKE.evidence.json`）；完整集中验收后 API 910 passed / 171 skipped。缺口：未做 authenticated 浏览器点击 E2E；0026 平台 SUPPORT/VIEWER 边界未扩大；商户 onboarding 既有权限位可达性问题未静默扩权。
