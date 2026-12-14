# 认证、授权与安全报告

## 身份边界

- 商户与平台使用独立登录端点与会话：`POST /auth/login` vs `POST /platform/auth/login`；浏览器实测均 201 并进入各自 Shell。
- 新版 UI 的 `api-client.ts` 使用同源 `/api/v1` + `credentials: include` + `cache: no-store`，未自建认证机制；Cookie 由 Next rewrite 透传，不跨域。
- 未修改 `SessionGuard`、`PlatformGuard`、`MerchantRoleGuard`、Step-up、审计与 RLS 策略。

## 租户隔离

沿用 Phase25 隔离 E2E 证据（当前轮未重跑）：跨商户读取订单/修改商品 404、跨买家退款 404、错误 token 下载 403、未支付订单下载 403。真实模式下的新版 UI 列表只调用服务端接口，不含商户/租户 ID 的前端注入。

## 冻结与迁移

```text
session.guard.ts            ae4ce7cd… 未变
platform.guard.ts           1f2cf6c2… 未变
payment-state-machine.ts    b2eb4b06… 未变
0043/0044/0046              未执行 Up/Down
0014a                       仅只读建议，未改脚本
```

## 环境操作

隔离 PG16 中新增虚构平台账号（app_user + platform_role=PLATFORM_OWNER）与既有虚构商户数据，仅用于本地浏览器验收；无生产 DB、真实身份、真实资金、真实 Provider。

`AUTHENTICATION: VERIFIED_COMPLETE`（隔离口径）；`AUTHORIZATION/TENANT_ISOLATION: PARTIAL`（核心链路已证，全量页面未逐项）。
