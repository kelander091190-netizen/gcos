# 02 模块资产清单

本清单以任务书 38 个产品模块为骨架；发现的其他源码模块在 §3 补充。状态摘要来自 `03_FUNCTION_STATUS_MATRIX.csv`，不代表商业发布就绪。

## 1. 38 个产品模块

| # | 模块 | 关联 PRD 状态摘要 | 后端位置 | 前端位置 | 主要数据库依据 |
|---:|---|---|---|---|---|
| 1 | 01 账户注册登录认证MFA Step-up恢复 | DONE 1 / PARTIAL 7 | `apps/api/src/auth, account-security, identity` | `apps/web/src/app/login, register, dashboard/settings/account` | `001 Auth/tenant; 0030/0034/0041` |
| 2 | 02 用户及商户身份 | BLOCKED_EXTERNAL 1 / DONE 2 / PARTIAL 10 | `apps/api/src/identity, merchant/onboarding` | `apps/web/src/app/dashboard/settings/identity` | `0001, 0026, 0028, 0030` |
| 3 | 03 商户资料团队角色权限租户隔离 | BLOCKED_EXTERNAL 1 / DONE 5 / NOT_IMPLEMENTED 1 / PARTIAL 5 | `apps/api/src/merchant, auth/merchant-role.guard, db` | `apps/web/src/app/dashboard, /platform/roles` | `0001, 0009, 0037, 0041` |
| 4 | 04 商品管理 | BLOCKED_AUTHORIZATION 2 / DEPRECATED 1 / DONE 4 / PARTIAL 2 | `apps/api/src/product` | `apps/web/src/app/dashboard/products, /platform/products` | `0004, 0011, 0030` |
| 5 | 05 数字商品 | BLOCKED_AUTHORIZATION 2 / DEPRECATED 1 / DONE 15 / NOT_IMPLEMENTED 1 / PARTIAL 7 | `apps/api/src/product, order, files` | `apps/web/src/app/s/[slug]/products/[id]` | `0003, 0004, 0006` |
| 6 | 06 数字服务 | BLOCKED_AUTHORIZATION 2 / DEPRECATED 1 / DONE 10 / NOT_IMPLEMENTED 1 / PARTIAL 5 | `apps/api/src/fulfillment` | `apps/web/src/app/dashboard/fulfillment` | `0021` |
| 7 | 07 商品文件和交付 | DONE 11 / NOT_IMPLEMENTED 1 / PARTIAL 5 | `apps/api/src/files, order` | `apps/web/src/app/dashboard/files` | `0003, 0005, 0006` |
| 8 | 08 Website/Page/Block | BLOCKED_AUTHORIZATION 1 / DONE 5 / PARTIAL 2 | `apps/api/src/website` | `apps/web/src/app/w/[slug], dashboard/website` | `0011, 0039` |
| 9 | 09 Renderer/Version/Release/Publish | BLOCKED_AUTHORIZATION 1 / DONE 5 / PARTIAL 2 | `apps/api/src/website, website/block-registry.ts` | `apps/web/src/app/w/[slug]/[pageSlug]` | `0011, 0012` |
| 10 | 10 W1/W2/W3 | BLOCKED_AUTHORIZATION 1 / DONE 5 / PARTIAL 2 | `apps/api/src/website` | `apps/web/src/app/w, dashboard/website` | `0011, 0039` |
| 11 | 11 购物车 Cart | DONE 9 / PARTIAL 1 | `apps/api/src/cart, buyer/cart` | `apps/web/src/app/cart/[cartId]` | `0014, 0014a, 0042` |
| 12 | 12 Quote/FeeLine | DONE 14 / NOT_IMPLEMENTED 1 / PARTIAL 2 | `apps/api/src/quote, financial-ledger/domain` | `apps/web/src/app/checkout/[slug]/[productId]` | `0013, 0018, 0021` |
| 13 | 13 Buyer/Guest Checkout | DONE 9 / PARTIAL 1 | `apps/api/src/buyer, checkout-attempt` | `apps/web/src/app/checkout` | `0016-0022` |
| 14 | 14 Payment | BLOCKED_AUTHORIZATION 1 / BLOCKED_EXTERNAL 2 / DONE 6 / MOCK_ONLY 2 / PARTIAL 3 | `apps/api/src/payment-intake, providers` | `apps/web/src/app/pay/[orderNo]` | `0023, 0036` |
| 15 | 15 Order | DONE 6 / NOT_IMPLEMENTED 1 / PARTIAL 3 | `apps/api/src/order` | `apps/web/src/app/orders, dashboard/orders` | `0006, 0021, 0022, 0029` |
| 16 | 16 Fulfillment | DONE 6 / NOT_IMPLEMENTED 1 / PARTIAL 3 | `apps/api/src/fulfillment` | `apps/web/src/app/dashboard/fulfillment` | `0021` |
| 17 | 17 Refund | BLOCKED_AUTHORIZATION 1 / BLOCKED_EXTERNAL 2 / DONE 17 / MOCK_ONLY 2 / NOT_IMPLEMENTED 2 / PARTIAL 7 | `apps/api/src/refund` | `apps/web/src/app/refunds, dashboard/refunds, /platform/refunds` | `0025` |
| 18 | 18 Financial Ledger | DONE 7 / NOT_IMPLEMENTED 2 / PARTIAL 4 | `apps/api/src/financial-ledger` | `apps/web/src/app/platform/ledger, reconciliation` | `0024` |
| 19 | 19 Settlement | BLOCKED_AUTHORIZATION 1 / BLOCKED_EXTERNAL 2 / DONE 8 / MOCK_ONLY 2 / NOT_IMPLEMENTED 1 / PARTIAL 6 | `apps/api/src/settlement` | `apps/web/src/app/dashboard/settlement` | `0024, 0038` |
| 20 | 20 Creator Payout Center | DONE 2 / NOT_IMPLEMENTED 1 / PARTIAL 3 | `apps/api/src/settlement, financial-ledger/observation` | `apps/web/src/app/dashboard/settlement, reports` | `0024, 0038` |
| 21 | 21 Customer/Buyer 主数据 | DONE 15 / NOT_IMPLEMENTED 1 / PARTIAL 4 | `apps/api/src/buyer, merchant/customers` | `apps/web/src/app/dashboard/customers` | `0017, 0029` |
| 22 | 22 商户经营报表 | PARTIAL 3 | `apps/api/src/reporting` | `apps/web/src/app/dashboard/reports` | `0038` |
| 23 | 23 平台运营报表 | PARTIAL 3 | `apps/api/src/reporting, platform` | `apps/web/src/app/platform/reports, dashboard` | `0038` |
| 24 | 24 平台商户管理 | BLOCKED_EXTERNAL 1 / DONE 2 / PARTIAL 4 | `apps/api/src/platform` | `apps/web/src/app/platform/merchants, /platform/merchants/[id]` | `0007-0010, 0026` |
| 25 | 25 平台订单运营 | BLOCKED_EXTERNAL 1 / DONE 8 / NOT_IMPLEMENTED 1 / PARTIAL 7 | `apps/api/src/platform, order` | `apps/web/src/app/platform/orders` | `0006, 0029` |
| 26 | 26 平台退款审批 | BLOCKED_AUTHORIZATION 1 / BLOCKED_EXTERNAL 2 / DONE 11 / MOCK_ONLY 2 / NOT_IMPLEMENTED 1 / PARTIAL 4 | `apps/api/src/refund, platform` | `apps/web/src/app/platform/refunds` | `0025` |
| 27 | 27 Risk Management | BLOCKED_EXTERNAL 1 / DONE 2 / PARTIAL 11 | `apps/api/src/ops, platform risk` | `apps/web/src/app/platform/risk` | `0026, 0031, 0032` |
| 28 | 28 Audit | BLOCKED_EXTERNAL 1 / DONE 2 / PARTIAL 11 | `apps/api/src/platform, ops/ops.audit.ts` | `apps/web/src/app/platform/audit` | `0007, 0026, 0031` |
| 29 | 29 Ops Ticket | PARTIAL 3 | `apps/api/src/ops` | `apps/web/src/app/dashboard/tickets, platform/tickets` | `0031, 0032` |
| 30 | 30 Dispute | BLOCKED_AUTHORIZATION 1 / BLOCKED_EXTERNAL 2 / DONE 12 / MOCK_ONLY 2 / NOT_IMPLEMENTED 1 / PARTIAL 6 | `apps/api/src/ops/ops.dispute.service.ts` | `apps/web/src/app/dashboard/disputes, platform/disputes` | `0026, 0031` |
| 31 | 31 Notification | NOOP 1 / NOT_IMPLEMENTED 1 / PARTIAL 1 | `apps/api/src/ops/ops.notification.ts` | `apps/web/src/app/notifications, platform/notifications` | `0031` |
| 32 | 32 Outbox | DONE 1 / NOOP 1 / NOT_IMPLEMENTED 4 / PARTIAL 3 | `apps/api/src/ops/adapters/postgres-outbox-writer.ts, apps/worker/src/worker.ts` | `apps/web/src/app/platform/notifications` | `0031` |
| 33 | 33 Webhook | BLOCKED_AUTHORIZATION 1 / BLOCKED_EXTERNAL 2 / DONE 6 / MOCK_ONLY 2 / PARTIAL 3 | `apps/api/src/providers/provider-webhook.*, payment-internal` | `无真实 Provider Webhook 前端` | `0023, 0036` |
| 34 | 34 文件上传存储扫描下载 | DONE 5 / PARTIAL 2 | `apps/api/src/files` | `apps/web/src/app/dashboard/files` | `0003, 0005` |
| 35 | 35 Redis/BullMQ | NON-PRD | `apps/api/src/common/rate-limit, apps/worker/src/worker.ts` | `无直接页面` | `无专用 Migration` |
| 36 | 36 PostgreSQL/Migration/RLS | NON-PRD | `apps/api/src/db, infrastructure/db/*.sql` | `平台 system/audit 间接` | `0001-0042 + control SQL` |
| 37 | 37 API与权限防护 | PARTIAL 7 | `apps/api/src/auth/session.guard.ts, platform.guard.ts, merchant-role.guard.ts` | `三端 middleware/shell` | `0001, 0007, 0030, 0034, 0041` |
| 38 | 38 监控健康检查备份恢复部署 | DONE 1 / NOT_IMPLEMENTED 3 / PARTIAL 2 | `apps/api/src/health, tools/gcos_backup.py` | `apps/web/src/app/platform/system` | `无业务 Migration` |

## 2. 前端路由分布

| 区域 | 页面数 | 证据 |
|---|---:|---|
| 商户后台 dashboard | 25 | `apps/web/src/app/**/page.tsx` 静态扫描 |
| 平台后台 platform | 24 | `apps/web/src/app/**/page.tsx` 静态扫描 |
| 官网与其他入口 | 11 | `apps/web/src/app/**/page.tsx` 静态扫描 |
| 买家交易 | 6 | `apps/web/src/app/**/page.tsx` 静态扫描 |
| 官网支持/法务/联系 | 5 | `apps/web/src/app/**/page.tsx` 静态扫描 |
| W1/W2/W3 建站 /w | 2 | `apps/web/src/app/**/page.tsx` 静态扫描 |
| 买家品牌店 /s | 2 | `apps/web/src/app/**/page.tsx` 静态扫描 |

合计 75 页；Phase 19A 记录 69 张真实截图（61 静态 + 8 动态实例），9 个动态页因无 fixture 实例标记 NOT_VERIFIABLE，1 个 redirect 页不单独计数。

## 3. 后端源码模块（发现项补充）

| 模块 | 文件数 | Controller | Service | Repository 相关 | 测试文件 |
|---|---:|---:|---:|---:|---:|
| `auth` | 34 | 2 | 3 | 0 | 16 |
| `buyer` | 40 | 4 | 9 | 0 | 14 |
| `cart` | 14 | 1 | 1 | 0 | 4 |
| `common` | 18 | 0 | 0 | 0 | 6 |
| `db` | 7 | 0 | 0 | 0 | 3 |
| `files` | 10 | 1 | 1 | 0 | 4 |
| `financial-ledger` | 48 | 1 | 8 | 0 | 8 |
| `fulfillment` | 9 | 1 | 1 | 1 | 1 |
| `health` | 4 | 1 | 1 | 0 | 1 |
| `identity` | 32 | 5 | 1 | 3 | 11 |
| `merchant` | 12 | 3 | 3 | 0 | 3 |
| `ops` | 43 | 3 | 4 | 1 | 16 |
| `order` | 13 | 2 | 1 | 0 | 6 |
| `order-binding` | 5 | 0 | 1 | 1 | 1 |
| `payment-intake` | 30 | 2 | 1 | 0 | 10 |
| `platform` | 14 | 3 | 2 | 0 | 4 |
| `product` | 9 | 1 | 2 | 0 | 4 |
| `providers` | 14 | 2 | 2 | 0 | 1 |
| `quote` | 14 | 1 | 1 | 0 | 6 |
| `refund` | 30 | 2 | 2 | 2 | 8 |
| `reporting` | 8 | 1 | 1 | 0 | 2 |
| `settlement` | 9 | 1 | 1 | 0 | 3 |
| `store` | 5 | 1 | 1 | 0 | 1 |
| `website` | 19 | 2 | 3 | 0 | 9 |

合计 24 个一级模块、40 个 Controller、50 个 Service、8 个按文件名识别的 repository 文件、142 个 API 测试文件。

## 4. 非 PRD 但必须纳入的功能资产

- `providers/`：Airwallex adapter、capability matrix、provider binding、webhook intake；能力矩阵十项为 `PENDING_PROVIDER_CONFIRMATION`。
- `payment-intake/`：Payment event intake、PAY-SM 消费、recovery runtime、NOOP alert transport。
- `order-binding/`：guest order trust anchor 与订单绑定持久化。
- `financial-ledger/`：append-only ledger、policy、reconciliation、recovery worker。
- `settlement/`、`reporting/`：结算中心与报表快照。
- `ops/`：ticket/dispute/notification/outbox/atomic persistence。
- `common/rate-limit`、`db`、`health`、`worker`：限流、租户上下文、健康探针与异步处理。

这些模块已纳入 §1 的 38 个产品或 §3 的源码模块清单，未遗漏、未重复计数。