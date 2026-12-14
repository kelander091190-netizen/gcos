# 06 认证、授权与 RBAC 矩阵

## 1. 会话与凭据

| 通道 | 凭据 | 来源 | 前端要求 |
| --- | --- | --- | --- |
| 商户后台 | HttpOnly cookie `gcos_session` | `auth.controller.ts` / `SessionGuard` | `credentials: include`；不可自存 tenant/role |
| 平台后台 | HttpOnly cookie `gcos_platform_session` | `platform-auth.controller.ts` / `PlatformGuard` | 与商户 cookie 不互通 |
| 买家/GUEST | buyer session + CSRF cookie | `buyer.controller.ts` / `BuyerSessionGuard` | 写请求带 `x-csrf-token` |
| Quote 历史 | `Authorization: Bearer <opaque>` | `quote.controller.ts` | 单次凭据，不进 URL/localStorage |

`GET /auth/me` 返回当前商户身份；平台侧由平台会话解析；买家侧 `GET /buyer/session` / `GET /buyer/identity-links`。

## 2. 商户角色与权限

权威矩阵：`apps/api/src/auth/merchant-permissions.ts`

| 角色 | 权限 |
| --- | --- |
| `MERCHANT_OWNER` | READ / CREATE / UPDATE / DELETE / PUBLISH / REVIEW / REFUND / SETTLEMENT_READ / SETTLEMENT_REQUEST / MEMBER_MANAGE / SETTINGS_MANAGE |
| `MERCHANT_STAFF` | READ / CREATE / UPDATE / PUBLISH / REVIEW |
| `MERCHANT_FINANCE` | READ / SETTLEMENT_READ / SETTLEMENT_REQUEST |

注意：DB enum 中还存在 `MERCHANT_STAFF`、`MERCHANT_FINANCE`；团队邀请可邀请的角色由 `TEAM_INVITED_ROLES` 约束。SUPPORT/VIEWER 等描述属于平台角色或历史文案，前端不得据此给商户成员赋权。

## 3. 平台角色与权限

权威矩阵：`infrastructure/db/0026_commercial_v1_operations.sql` 的 `gcos_platform_role_permissions()`。

| 角色 | 关键权限 |
| --- | --- |
| `PLATFORM_OWNER` | 全部 14 位，含 `platform:role:manage`、`platform:refund:resolve` |
| `PLATFORM_ADMIN` | 除 `role:manage` 外全部业务位，含 `refund:resolve` |
| `PLATFORM_SUPPORT` | 读写/商户暂停/refund read/decide/submit/risk；**无** `refund:resolve`、无 ledger read |
| `PLATFORM_VIEWER` | dashboard/merchant/store/product/order/refund:read/risk:read；只读 |

`CommercialPlatformGuard` 对 `refund:read|decide|submit`、`ledger:read`、`risk:read` 有 legacy alias 兼容；`refund:resolve` 没有 alias，必须真实拥有该位。

## 4. 页面访问（前端只做 UI 收敛）

- `/dashboard/**`：`gcos_session` + `SessionGuard`；进入页面先 `me()`，失败跳 `/login?next=...`。
- `/platform/**`：`gcos_platform_session`；失败跳 `/platform/login`。
- `/cart/**`、`/checkout/**`、`/pay/**`、`/support/**`：buyer session / one-time access token；写操作需 CSRF。
- `/s/**`、`/w/**`、`/{locale}/**`：公开匿名安全投影。
- 详细逐页角色见 `evidence/RBAC_PAGE_MATRIX.csv`。

## 5. 高风险操作与 Step-up

- 高风险动作在 `apps/api/src/auth/high-risk-operation.registry.ts` 与 `mfa-policy.ts` 中登记。
- Step-up 挑战：`POST /auth/mfa/step-up/challenge`，接受 6 位 TOTP 或 recovery code。
- 前端不得在客户端自行判断“已 Step-up”；必须以服务端响应与请求上下文为准。

## 6. MFA 当前状态

- `MFA_ENFORCEMENT_MODE`：`off | shadow | enforce`。
- 未显式设置时，production/preproduction 默认 `enforce`，其他环境默认 `shadow`。
- Phase24 隔离 API 使用 `shadow`；商业 enforce 未授权。
- MFA enroll/confirm/unbind/recovery 路由存在，但真实外部投递未授权。

## 7. 租户隔离

- 所有商户数据读取必须经服务端派生的 tenant context；`withTenant()` 设置 `SET LOCAL app.tenant_id`。
- `gcos_app` 无 superuser / bypass RLS。
- 公开端点只返回安全投影，不暴露内部 tenant/store ID。
- 前端传来的 `tenantId`、`buyerId`、内部 `orderId` 一律不得作为权限依据。

## 8. 失败处理约定

| 情况 | 后端行为 | 前端建议 |
| --- | --- | --- |
| 未认证 | 401 `AUTH_UNAUTHENTICATED` / `PLATFORM_UNAUTHENTICATED` / `BUYER_SESSION_INVALID` | 清本地视图态，跳对应登录页 |
| 无权限 | 403 `PLATFORM_FORBIDDEN` / `TENANT_ACCESS_DENIED` / `ORDER_INVALID_ACCESS` | 显示权限不足，不重试 |
| 会话过期 | 401 + 清 cookie（平台守卫） | 提示重新登录 |
| 跨租户 | 404 `NOT_FOUND` / 资源类错误 | 不得泄露资源存在性 |
| CSRF 失败 | `BUYER_CSRF_INVALID` / `CSRF_INVALID` | 重新获取 session/CSRF 后重试一次 |

## 9. 强制规则

**前端隐藏按钮不等于安全授权。** 所有权限必须由后端 Guard / 权限位 / RLS 再次执行。前端只负责呈现与交互收敛。
