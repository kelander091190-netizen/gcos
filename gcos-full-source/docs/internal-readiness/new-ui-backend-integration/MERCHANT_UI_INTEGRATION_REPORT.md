# 商户后台新版 UI 接入报告

范围：新版 UI 34 条 `/dashboard/**` 路由；Shell = `components/layout/ConsoleShell.tsx` with `workspace="merchant"`。

## 已接入真实数据（隔离 API 3102 验证）

| 页面 | 接口 | 证据 |
| --- | --- | --- |
| `/dashboard` 经营仪表盘 | `GET /orders`, `GET /products` | 截图显示有效订单 2、草稿商品 1，不再显示 `$128,430` 示例值 |
| `/dashboard/orders` | `GET /orders` | 截图显示 `GC-20261210-...` 真实虚构订单、`p25-buyer-...`、`$19.99` |
| `/dashboard/products` | `GET /products` | 商品来自服务端 `status/amount_minor/pricing_currency` |
| `/dashboard/customers` | `GET /merchant/customers` | SimpleTablePageView 真实模式加载服务端字段 |
| `/dashboard/{disputes,files,tickets,transactions,settings/identity,...}` | 已核实后端路由 | SimpleTablePageView 对 24 个页面配置了真实端点映射；有端点则显示服务端字段，无端点则显示"无可用真实接口"，不展示假数据 |

## 仍为示例或受限

- 仪表盘"销售趋势"图、待办事项、全局能力横幅仍为新版 UI 原始示例数据（明确标注 `DEMO_SEED` / `ANALYTICS` 未验证），未伪称真实。
- 平台服务费、结算预计到帐等 KPI 在无收入聚合接口时显示"以服务端为准"。
- 23 个静态表格页的统计卡在真实模式下显示"以服务端返回为准"，不再显示写死数字。
- W3 编辑器相关页面保留新版 UI 结构，真实持久化沿用 Phase25 已验证的 website API；D2 全矩阵未重跑。

## 判定

`MERCHANT_UI_INTEGRATION: PARTIAL`：新版设计、Shell、导航与组件完整保留；核心列表页真实 API 接入完成；仍有部分示例区块与未映射页面。
