# 平台后台新版 UI 接入报告

范围：新版 UI 24 条 `/platform/**` 路由；Shell = `ConsoleShell workspace="platform"`；登录页 `/platform/login` 独立于 Shell。

## 认证

隔离库补齐虚构平台账号 `p25-platform@example.test`（`platform_role=PLATFORM_OWNER`，仅隔离 PG16）。浏览器实测 `POST /platform/auth/login` 201，随后跳转 `/platform`；后续平台 API 请求均 200。平台身份与商户身份使用不同 Cookie/Guard，未复用商户会话。

## 已接入真实数据

| 页面 | 接口 | 证据 |
| --- | --- | --- |
| `/platform/merchants` | `GET /platform/merchants` | 截图显示 P25 虚构商户列表，不再显示 Studio Koto 示例；KPI 总数改为服务端行数 |
| `/platform/orders`、`/platform/products`、`/platform/stores`、`/platform/audit`、`/platform/risk`、`/platform/ops/tickets`、`/platform/ops/users`、`/platform/ledger` 等 | 已在 `SimpleTablePageView` 映射真实端点 | 真实模式显示服务端字段；缺字段显示 `—`；接口错误显示错误码 |
| `/platform/dashboard`、`/platform/reports` | `GET /platform/dashboard` 等 | 部分统计仍为新版 UI 原始示例并标注 DEMO_SEED；未伪称真实 |

## 权限与审计

- 前端仅保留新版 UI 原有导航/按钮；后端 `PlatformGuard` / `RequirePlatform` / Step-up / 审计未改，仍为最终边界。
- 未放宽任何平台权限；未执行 Step-up 高风险操作的真实场景（MFA enforce 未授权），相关按钮状态按 UI 原样保留。

## 判定

`PLATFORM_UI_INTEGRATION: PARTIAL`：新版平台 Shell/页面完整保留，登录与商户管理真实数据已验证；多数治理页面完成端点映射但字段级真实语义与高风险操作仍需逐页验收。
