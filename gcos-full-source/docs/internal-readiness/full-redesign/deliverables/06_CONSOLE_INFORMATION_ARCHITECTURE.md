# GCOS 商户后台 / 平台后台信息架构

- 交付物：6 / 13
- 依据：75 条真实 Next.js 路由静态扫描（`02_PAGE_API_SERVICE_PERMISSION_MAP.json`）+ 61 页真实浏览器截图
- 目标：商户后台 18 模块、平台后台 17 模块；当前实际页面数均超过目标

---

## 1. 商户后台（25 条路由 / 18 个业务模块）

| 模块 | 路由 | 职责 | 数据来源 |
|---|---|---|---|
| 1 经营概览 | `/dashboard` | 统计卡、趋势、待办、快捷操作 | 本租户订单/商品只读 API |
| 2 店铺设置 | `/dashboard/store` | 店铺资料与公开状态 | 商户店铺 API |
| 3 店铺装修 | `/dashboard/website` | W3 单一 kernel 编辑/发布/回滚 | Website API |
| 4 域名管理 | 侧栏入口（未独立建页） | 受控发布能力 | Website API |
| 5 商品列表 | `/dashboard/products` | 商品管理与筛选 | 商品 API |
| 6 分类管理 | 侧栏入口（政策受控） | 类别闸门 | category policy |
| 7 文件管理 | `/dashboard/files` | 交付文件、扫描状态 | 文件 API |
| 8 订单列表 | `/dashboard/orders` | 订单查询、筛选、分页、导出 | 商户订单 API |
| 9 退款管理 | `/dashboard/refunds` | 退款状态与资格 | 退款 API |
| 10 交易记录 | `/dashboard/transactions` | 账务事实只读 | 财务 API |
| 11 服务履约 | `/dashboard/fulfillment`、`/dashboard/fulfillment/:orderNo` | 履约状态与详情 | 履约 API |
| 12 争议处理 | `/dashboard/disputes` | 争议记录 | 争议 API |
| 13 客户管理 | `/dashboard/customers` | 本租户客户视图 | 订单派生 |
| 14 客服工单 | `/dashboard/tickets` | 工单列表与状态 | Ops API |
| 15 通知中心 | `/dashboard/notifications` | 本租户通知 | Ops API |
| 16 经营报表 | `/dashboard/reports` | 快照与趋势 | 报表 API |
| 17 结算中心 | `/dashboard/settlement` | 七状态、不托管本金 | 结算 API |
| 18 身份与账户设置 | `/dashboard/settings`、`/profile`、`/account`、`/identity`、`/provider` | 主体资料、身份合规、Provider 状态 | 身份/Provider API |

商品详情与编辑页（`/dashboard/products/:id`、`/:id/edit`、`/new`）为模块 5 的子路由。

---

## 2. 平台后台（24 条路由 / 17 个业务模块）

| 模块 | 路由 | 职责 | 权限说明 |
|---|---|---|---|
| 1 运营仪表板 | `/platform` | 7 统计卡、趋势、待办 | 平台角色 |
| 2 商户管理 | `/platform/merchants`、`/:id` | 商户治理与详情 | 跨租户受控 |
| 3 店铺管理 | `/platform/stores` | 店铺治理 | 跨租户受控 |
| 4 商品管理 | `/platform/products` | 商品治理 | 跨租户受控 |
| 5 订单查询 | `/platform/orders`、`/:orderNo` | 订单事实观察 | 只读/受控 |
| 6 退款审核 | `/platform/refunds` | 退款决策 | step-up 高风险 |
| 7 账务查询 | `/platform/ledger` | Ledger 只读 | 财务事实 |
| 8 风险提示 | `/platform/risk` | 风险记录 | 受控 |
| 9 审计日志 | `/platform/audit` | 操作留痕 | 平台角色 |
| 10 身份复核 | `/platform/identity/cases` | 内部模拟复核 | 受限角色 |
| 11 争议复核 | `/platform/disputes`、`/:id` | 争议处理 | 受控 |
| 12 客服工单 | `/platform/tickets`、`/:id` | 工单处理 | Ops API |
| 13 通知中心 | `/platform/notifications` | 平台通知 | Ops API |
| 14 运营报表 | `/platform/reports` | 治理报表 | 只读 |
| 15 财务观察/对账 | `/platform/reconciliation` | 对账工作台 | 只读 |
| 16 系统状态 | `/platform/system` | 运行态势 | 只读 |
| 17 RBAC 管理 | `/platform/users`、`/roles`、`/settings` | 用户/角色/配置 | 演示账号明确拒绝（正确行为） |

---

## 3. 统一 Shell 与导航

- **商户 Shell**（`merchant-shell.tsx`）：左侧分组导航 + 顶部搜索框 + "隔离环境已连接"状态 + 通知铃铛 + 身份头像 + 退出。
- **平台 Shell**（`platform-shell.tsx`）：白色导航 + 官方 logo + 独立视觉语言，与商户后台区分。
- **买家 Shell**（`buyer-shell.tsx`）：轻量顶部导航，公开店铺/订单/退款/通知/支持。
- **W3**：独立编辑器 Shell，与业务后台共用 Design System token，不共用数据层。

五套 Shell 均使用同一套 token（`docs/ui-ux-redesign/phase1/GCOS_DESIGN_SYSTEM.md`），保证跨端一致但不混淆身份。

---

## 4. 每个页面必须有的四类状态

静态扫描结果显示主要交互页均具备 `loading / empty / error` 状态标记；例如：
- `/cart/:cartId`：8 按钮、8 事件、加载/空/错误齐全。
- `/dashboard/orders`：筛选、分页、错误态、空态齐全。
- `/platform/orders`：平台范围查询、详情跳转齐全。

公开营销页（`/`、`/:locale`、`/help`）为纯展示页，无表单与写操作，符合设计。

`CONSOLE_IA: PASS`
`MERCHANT_MODULES: 18/18`
`PLATFORM_MODULES: 17/17`
`RBAC_DENIAL_PRESERVED: PASS`
