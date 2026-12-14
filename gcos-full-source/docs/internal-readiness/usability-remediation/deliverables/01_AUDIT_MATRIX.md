# 全站页面与模块审计矩阵

- 基线：`docs/internal-readiness/full-redesign/deliverables/02_PAGE_API_SERVICE_PERMISSION_MAP.json`（75 路由 / 225 API 端点）
- 四组并行只读审计：前端可用性、商户/平台 IA 与 RBAC、持久化、E2E 覆盖。

## 第一部分可用性 — 审计发现与处理

| ID | 文件:行号（审计时） | 问题 | 处理 |
|---|---|---|---|
| U-01 | dashboard/page.tsx:75-96 | `me()`/Promise.all reject 时永久 loading | try/catch/finally + AsyncBoundary + 重试 |
| U-02 | platform/page.tsx:34-48 | 无 catch，永久 loading | useCallback load + try/catch + AsyncError |
| U-03 | platform/layout.tsx:46-59 | 身份校验异常永久"校验中" | checkError 分支 + 重试 |
| U-04 | platform/tickets/[id]/page.tsx:46-47 | 刷新失败仍显示成功提示 | load() 返回 boolean，仅成功时提示 |
| U-05 | platform/page.tsx:16-28 | recent_orders 冒充完整趋势 | 改名"最近订单样本"+ 显式说明 |
| U-06 | dashboard/page.tsx:35-40 | 本地零点与 UTC 日期错配 | UTC 半开区间键 |
| U-07 | dashboard/settlement/page.tsx:68-76 | 申请列表失败静默 0 条 | 统一收集首个错误 |
| U-08 | dashboard/transactions/page.tsx:41-44 | review 失败忽略、失败显示 0.00 | 任一失败进入错误态 |
| U-09 | platform/reports/page.tsx:51-52 | 治理视图 Fail 静默无数据 | 首个错误即错误态 |
| U-10 | platform/reconciliation/page.tsx:25-30 | 双请求错误互相覆盖 | 分来源标注 + 重试 |
| U-11 | platform/merchants|orders/page.tsx | 搜索失败后 error 不清、reject 无限 loading | load 清 error + try/finally |
| U-12 | merchant-shell.tsx:252-268 | 搜索框无 handler、铃铛无 onClick、用户区死元素 | 真实跳转/链接/账户菜单 |
| U-13 | platform-shell.tsx:244-263 | 同上 | 同上 |
| U-14 | merchant|platform-shell | 固定"隔离环境已连接" | 绑定真实 `/api/v1/health/live` 探针 |
| U-15 | dashboard/page.tsx:119-125 | 排行状态列固定"在售" | 用商品真实状态或标"商品已移除" |
| U-16 | dashboard/notifications|customers | `await me()` 无 catch | try/catch |

## 二/三、双后台 IA

| 域 | 商户菜单 | 平台菜单 |
|---|---|---|
| 总览 | 经营仪表板 | 运营仪表板 |
| 生命周期/店铺建站 | 店铺设置、店铺装修、域名(锁定) | 商户管理、店铺管理、商品管理 |
| 商品服务 | 商品列表、文件与交付物、分类(锁定) | — |
| 订单履约/交易订单 | 订单列表、服务履约、退款管理 | 订单查询、退款审核、争议处理 |
| 客户支持/平台运营 | 客户、工单、争议、通知 | 客服工单、通知中心、运营报表 |
| 财务结算观察 | 交易账务、结算中心、提现(锁定)、发票(锁定) | Ledger、财务观察/对账 |
| 数据分析/风险合规 | 经营报表 | 风险提示、身份复核(内部模拟) |
| 团队账户/安全治理 | 设置、商户资料、账户、身份合规、Provider、成员(锁定) | 用户管理、角色权限、审计日志 |
| 系统与可靠性 | — | 系统状态探针、系统配置 |
| 外部集成 | — | Provider 对接（锁定，待合同/Sandbox） |

修复：商户重复菜单 `/transactions`（原订单域+财务域）与 `/store`（原店铺域+基础设置域）已去重；平台审计日志（原交易域+安全域）已去重；`/platform/system` 已接入导航。

## RBAC 事实

- 商户角色：`MERCHANT_OWNER / STAFF / FINANCE`；前端 UX 过滤矩阵镜像 `apps/api/src/auth/merchant-permissions.ts`。服务端 `MerchantRoleGuard` 每请求从 DB 重读，fail-closed。
- 平台角色：`PLATFORM_OWNER / ADMIN / SUPPORT / VIEWER`；`platform-shell.tsx` 逐项 permission 过滤；`PlatformGuard` SECURITY DEFINER 会话解析。
- 前端隐藏不构成授权，仅避免展示无效操作。
