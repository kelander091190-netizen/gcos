# Phase 19A — 全站 75 页逐页视觉与交互状态表

生成：2026-12-08；来源：`apps/web/src/app` 实际 75 个 `page.tsx` 路由 + 真实 Edge 浏览器截图（`screenshots/BASELINE`、`screenshots/FINAL`、`screenshots/FINAL/D*.png`）。
判定纪律：路由存在 ≠ 页面完成；能打开 ≠ 视觉通过；少数截图 ≠ 全站检查。每条状态基于**真实截图 + 源码结构 + 真实 API 数据**。

## 状态定义

- **PASS**：真实截图确认布局完整、信息密度合理、无异常空白；控件有效；有真实数据或专业空态。
- **PASS_WITH_GAPS**：主体成熟，但存在已明示的后端依赖 / 未开能力 / 高级交互缺口。
- **PARTIAL**：有真实 API 与结构，但首屏密度或信息层级不足，本阶段已整改或列为受限。
- **NOT_VERIFIABLE**：动态详情路由，本阶段无对应 fixture 实例数据，无法生成真实截图（不伪造）。
- **REDIRECT**：该路由仅为重定向，不是独立页面。

统计口径：以 75 个 `page.tsx` 路由为分母；动态路由按路由模板计 1 个，不按实例重复计。

---

## A. 官网与公开信息（12 路由）

| 路由 | 页面名称 | 所属端 | 截图 | 视觉状态 | 空白 | 布局/层级 | 交互 | Win11 映射 | 改造内容 | 复验 |
|---|---|---|---|---|---|---|---|---|---|---|
| `/` | 官网首页 | 官网 | `001-home.png` | PASS | 无 | 紫蓝 Hero + 产品样机 + CTA，层级清晰 | CTA/导航有效 | R1/R2/R3 | 继承 Phase19，未重复改 | FINAL PASS |
| `/[locale]` | 多语言营销页（zh 为实例） | 官网 | `002-zh-home.png` | PASS | 无 | 同首页，语言切换可见 | 语言切换有效 | R5 | 继承 | FINAL PASS |
| `/[locale]/contact` | 多语言联系页 | 官网 | `011-zh-contact.png` | PASS | 无 | 表单+信息分区 | 表单可用 | R5 | 继承 | FINAL PASS |
| `/[locale]/help` | 多语言帮助 | 官网 | `007-zh-help.png` | PASS | 无 | 分区清晰 | 链接有效 | R5 | 继承 | FINAL PASS |
| `/[locale]/help/faq` | 多语言 FAQ | 官网 | `009-zh-help-faq.png` | PASS | 无 | FAQ 列表清晰 | 展开有效 | R4 | 继承 | FINAL PASS |
| `/[locale]/legal/[doc]` | 多语言法务文档 | 官网 | `D02-locale-legal.png` | PASS | 无 | 文档排版 | 可访问 | R5 | 继承 | FINAL PASS |
| `/contact` | 联系页 | 官网 | `010-contact.png` | PASS | 无 | 分区清晰 | 表单可用 | R5 | 继承 | FINAL PASS |
| `/help` | 帮助中心 | 官网 | `006-help.png` | PASS | 无 | 分区清晰 | 链接有效 | R4 | 继承 | FINAL PASS |
| `/help/faq` | FAQ 重定向 | 官网 | （见 `/zh/help/faq`） | REDIRECT | — | `redirect('/zh/help/faq')` | 自动跳转 | — | 未改；CDP 把 Next.js redirect 的 throw 记为一次性 `Uncaught`，非真实页面错误（console_errors=0） | 目标页正常 |
| `/legal/[doc]` | 法务文档 | 官网 | `D01-legal-doc.png` | PASS | 无 | 文档排版 | 可访问 | R5 | 继承 | FINAL PASS |
| `/login` | 商户登录 | 账户 | `003-login.png` | PASS | 无 | 左右分栏品牌+表单，成熟 | 真实 API 登录有效 | R1/R2 | Phase19 登录页数字改口径后继承 | FINAL PASS |
| `/register` | 注册 | 账户 | `005-register.png` | PASS | 无 | 分栏表单 | 真实 API 注册有效 | R1 | 继承 | FINAL PASS |

## B. 商户后台 Creator Business Workspace（25 路由）

| 路由 | 页面名称 | 所属端 | 截图 | 视觉状态 | 空白 | 布局/层级 | 交互 | Win11 映射 | 改造内容 | 复验 |
|---|---|---|---|---|---|---|---|---|---|---|
| `/dashboard` | 经营仪表板 | 商户 | `M01-dashboard.png` | PASS | 无 | KPI+快捷+图表+待办，密度高 | 快捷入口有效 | R6/R7 | Phase19 多币种分组后继承 | FINAL PASS |
| `/dashboard/customers` | 客户管理 | 商户 | `M06-customers.png` | PASS_WITH_GAPS | 无 | 统计+列表 | 下钻受限 | R6 | 继承；客户无稳定买家 ID（需 Migration） | FINAL PASS_WITH_GAPS |
| `/dashboard/disputes` | 争议管理 | 商户 | `M10-disputes.png` | PASS_WITH_GAPS | 无 | 卡片列表+状态 | 裁决权限受限 | R6 | 继承；Ops 默认 memory | FINAL PASS_WITH_GAPS |
| `/dashboard/files` | 文件管理 | 商户 | `M14-files.png` | PASS | **已整改**：原首屏仅 1 行数据+大空白 | 新增 4 项真实 KPI 概览填充首屏；详情交互原有 | 搜索/筛选/重扫有效 | R6/R7 | 新增 `WorkspaceOverview`（文件总数/可下载/扫描中/已关联），全部来自现有 `scanState`/`linkedCount` 真实字段 | FINAL PASS |
| `/dashboard/fulfillment` | 履约管理 | 商户 | `M05-fulfillment.png` | PASS_WITH_GAPS | 无 | 列表+状态 | OWNER 强制校验有效 | R6 | Phase19 文案产品化后继承；持久化需授权 | FINAL PASS_WITH_GAPS |
| `/dashboard/fulfillment/[orderNo]` | 履约详情 | 商户 | 无实例 | NOT_VERIFIABLE | — | 结构完整（head=1/empty=3/err=2） | — | R6 | 本阶段未改；隔离库无对应履约单实例 | 如实标注 |
| `/dashboard/notifications` | 通知中心 | 商户 | `M15-notifications.png` | PASS_WITH_GAPS | 无 | 列表+筛选 | 铃铛跳通知页有效；未读角标需新 API | R6 | Phase19 Outbox 文案修正后继承 | FINAL PASS_WITH_GAPS |
| `/dashboard/orders` | 订单列表 | 商户 | `M04-orders.png` | PASS | 无 | 筛选+卡片列表 | Phase19 顶栏搜索接线有效 | R6 | 继承 | FINAL PASS |
| `/dashboard/orders/[orderNo]` | 订单详情 | 商户 | 无实例 | NOT_VERIFIABLE | — | 结构完整（head=1/err=2） | — | R6 | 本阶段未改；owner 租户无订单实例 | 如实标注 |
| `/dashboard/products` | 商品列表 | 商户 | `M02-products.png` | PASS | 无 | 筛选+卡片表格 | Phase19 实体商品禁上架有效 | R6 | 继承 | FINAL PASS |
| `/dashboard/products/[id]` | 商品详情 | 商户 | `D05-product-detail.png` | PASS | 无 | 详情信息组织清晰 | 可访问 | R6 | 真实 fixture ID 补拍 | FINAL PASS |
| `/dashboard/products/[id]/edit` | 商品编辑 | 商户 | `D06-product-edit.png` | PASS | 无 | 表单完整 | Phase19 附件回显保留修复有效 | R6 | 真实 fixture ID 补拍 | FINAL PASS |
| `/dashboard/products/new` | 新建商品 | 商户 | `M03-products-new.png` | PASS | 无 | 表单分区 | 真实 API 创建 | R6 | 继承 | FINAL PASS |
| `/dashboard/refunds` | 退款管理 | 商户 | `M09-refunds.png` | PASS_WITH_GAPS | 无 | 列表+状态 | Phase19 金额单位文案后继承 | R6 | B-02 订单号解析需新 API | FINAL PASS_WITH_GAPS |
| `/dashboard/reports` | 经营报表 | 商户 | `M11-reports.png` | PASS | 无 | 多表+图表，密度高 | Phase19 多币种/结算主值修复有效 | R6/R7 | 继承 | FINAL PASS |
| `/dashboard/settings` | 设置总览 | 商户 | `M17-settings.png` | PASS | 无 | 设置入口分区 | 有效 | R6 | 继承 | FINAL PASS |
| `/dashboard/settings/account` | 账户安全 | 商户 | `M19-settings-account.png` | PASS_WITH_GAPS | 无 | 状态卡片 | 成员/邀请/MFA 自助需新 API | R6 | Phase19 标注受限 | FINAL PASS_WITH_GAPS |
| `/dashboard/settings/identity` | 身份合规 | 商户 | `M20-settings-identity.png` | PARTIAL | 原错误态区域大空白 | 顶部说明+状态区；接口失败时信息区收缩 | 重试按钮有效；错误文案为后端原始 `Internal identity error`（未虚构改写） | R6 | 本阶段未改文案（避免掩盖真实接口状态）；展示型空态在 FINAL 中由真实接口状态决定 | FINAL PARTIAL（如实） |
| `/dashboard/settings/profile` | 个人资料 | 商户 | `M18-settings-profile.png` | PASS | 无 | 表单分区 | 有效 | R6 | 继承 | FINAL PASS |
| `/dashboard/settings/provider` | Provider 设置 | 商户 | `M21-settings-provider.png` | PASS_WITH_GAPS | 无 | 状态说明+表单 | 真实 Provider 未授权 | R6 | 继承；能力矩阵 PENDING | FINAL PASS_WITH_GAPS |
| `/dashboard/settlement` | 结算观察 | 商户 | `M08-settlement.png` | PASS_WITH_GAPS | 无 | 表格+说明 | 结算申请因外部 Provider 阻塞禁用 | R6/R7 | Phase19 标注外部阻塞 | FINAL PASS_WITH_GAPS |
| `/dashboard/store` | 店铺设置 | 商户 | `M12-store.png` | PASS_WITH_GAPS | 无 | 分区表单 | Logo 仍为文本引用（需 files API 接线） | R6 | Phase19 标注阻塞 | FINAL PASS_WITH_GAPS |
| `/dashboard/tickets` | 客服工单 | 商户 | `M16-tickets.png` | PASS_WITH_GAPS | 无 | 卡片列表 | Ops 默认 memory | R6 | 继承 | FINAL PASS_WITH_GAPS |
| `/dashboard/transactions` | 交易记录 | 商户 | `M07-transactions.png` | PASS | 无 | 表格+说明 | Phase19 空交易不硬编码 0 有效 | R6/R7 | 继承 | FINAL PASS |
| `/dashboard/website` | 网站编辑入口 | 商户 | `M13-website.png` | PASS | 无 | 直接渲染完整 W3 编辑器（组件 7 行但内核数千行） | 编辑器交互有效 | R6 | 继承；不重复审计 | FINAL PASS |

## C. 平台运营后台 GCOS Operations Workspace（24 路由）

| 路由 | 页面名称 | 所属端 | 截图 | 视觉状态 | 空白 | 布局/层级 | 交互 | Win11 映射 | 改造内容 | 复验 |
|---|---|---|---|---|---|---|---|---|---|---|
| `/platform` | 运营总览 | 平台 | `P01-overview.png` | PASS | 无 | 指标+工作区+待办 | Phase19 存量/待办口径修正有效 | R6/R7 | 继承 | FINAL PASS |
| `/platform/audit` | 审计日志 | 平台 | `P15-audit.png` | PASS_WITH_GAPS | 无 | 过滤+表格+Request ID | 服务端过滤缺口（前端 200 条 includes） | R6/R8 | 新增 `WorkspaceIntro` + 概览（加载/可见）；保留原过滤 | FINAL PASS_WITH_GAPS |
| `/platform/disputes` | 争议复核 | 平台 | `P07-disputes.png` | PASS_WITH_GAPS | 无 | 头部+刷新+表格 | 终态裁决需 Step-up/授权 | R6 | 已用统一 async 状态，继承 | FINAL PASS_WITH_GAPS |
| `/platform/disputes/[id]` | 争议详情 | 平台 | 无实例 | NOT_VERIFIABLE | — | 结构完整（head=1/card=9） | — | R6 | 隔离库无争议实例 | 如实标注 |
| `/platform/identity/cases` | 身份个案复核 | 平台 | `P12-identity-cases.png` | PASS_WITH_GAPS | 无 | 过滤+表格+审核历史 | Step-up 复核受控 | R6 | 新增 `WorkspaceIntro` | FINAL PASS_WITH_GAPS |
| `/platform/ledger` | 账务查询 | 平台 | `P08-ledger.png` | PASS_WITH_GAPS | 无 | 指标+表格 | DEFINER 受控投影只读 | R6/R7 | 新增 `WorkspaceIntro` | FINAL PASS_WITH_GAPS |
| `/platform/login` | 平台登录 | 账户 | `004-platform-login.png` | PASS | 无 | 分栏品牌+表单，成熟 | 真实平台 API 登录有效 | R1/R2 | Phase19 「10 运营工作域」口径继承 | FINAL PASS |
| `/platform/merchants` | 商户管理 | 平台 | `P02-merchants.png` | PASS | 无 | **改造后**：头部+4 KPI+卡片表格+筛选+专业空态 | 顶栏 `?q=` 搜索有效、详情链接有效 | R6/R7/R8 | 裸表格 → `WorkspaceIntro`+`WorkspaceOverview`+卡片表格+`WorkspaceEmpty`+`WorkspaceGuide` | FINAL PASS |
| `/platform/merchants/[id]` | 商户详情 | 平台 | `D08-platform-merchant.png` | PASS | 无 | 多卡片详情，信息完整 | 生命周期动作受 RBAC/Step-up | R6 | 真实 fixture ID 补拍 | FINAL PASS |
| `/platform/notifications` | 通知中心 | 平台 | `P17-notifications.png` | PASS_WITH_GAPS | 无 | 头部+表格 | Phase19 Outbox 文案修正有效 | R6 | 继承 | FINAL PASS_WITH_GAPS |
| `/platform/orders` | 订单查询 | 平台 | `P05-orders.png` | PASS | 无 | **改造后**：状态筛选+KPI+卡片表格+空态 | 筛选/详情有效 | R6/R7/R8 | 裸表格 → 统一头部+概览+卡片+空态+观察口径引导 | FINAL PASS |
| `/platform/orders/[orderNo]` | 订单详情 | 平台 | `D07-platform-order.png` | PASS | 无 | 详情信息组织完整 | 可访问 | R6 | 真实 fixture ID 补拍 | FINAL PASS |
| `/platform/products` | 商品治理 | 平台 | `P04-products.png` | PASS | 无 | **改造后**：头部+4 KPI+搜索/筛选+卡片表格+空态 | 搜索/筛选真实有效 | R6/R7/R8 | 裸表格 → 统一头部+概览+搜索筛选+空态+治理边界引导 | FINAL PASS |
| `/platform/reconciliation` | 对账工作台 | 平台 | `P09-reconciliation.png` | PASS_WITH_GAPS | 无 | 指标+事实标签+表格 | 观察无真实 feed（需授权） | R6/R7 | 新增 `WorkspaceIntro`（错误态与正常态统一） | FINAL PASS_WITH_GAPS |
| `/platform/refunds` | 退款审核 | 平台 | `P06-refunds.png` | PASS_WITH_GAPS | 无 | 敏感操作面板+列表 | 固定 Mock 通道（外部阻塞） | R6 | 新增 `WorkspaceIntro` | FINAL PASS_WITH_GAPS |
| `/platform/reports` | 平台经营报表 | 平台 | `P10-reports.png` | PASS_WITH_GAPS | 无 | 卡片族丰富，密度高 | 观察类无真实 feed | R6/R7 | 继承 | FINAL PASS_WITH_GAPS |
| `/platform/risk` | 风险与异常 | 平台 | `P11-risk.png` | PASS | 无 | **改造后**：头部+4 KPI+卡片表格+空态+处置引导 | 处置入口链接有效 | R6/R7/R8 | 裸 h1 → 统一头部+概览+卡片+专业空态+错误重试+边界引导 | FINAL PASS |
| `/platform/roles` | 平台角色 | 平台 | `P14-roles.png` | PASS | 无 | 统一头部+角色卡片 | 只读视图 | R6/R8 | Phase19 权限表口径修正后继承 | FINAL PASS |
| `/platform/settings` | 系统配置 | 平台 | `P18-settings.png` | PASS_WITH_GAPS | 无 | 统一头部+表格 | 配置变更受控 | R6 | 继承 | FINAL PASS_WITH_GAPS |
| `/platform/stores` | 店铺管理 | 平台 | `P03-stores.png` | PASS | 无 | **改造后**：头部+4 KPI+搜索/筛选+卡片表格+空态 | 搜索/筛选真实有效 | R6/R7/R8 | 裸表格 → 统一头部+概览+搜索筛选+空态+治理边界引导 | FINAL PASS |
| `/platform/system` | 系统状态 | 平台 | `P19-system.png` | PASS_WITH_GAPS | 无 | 只读说明+探针卡片 | health/ready 假 ok（需隔离验证） | R6 | 继承 | FINAL PASS_WITH_GAPS |
| `/platform/tickets` | 客服工单 | 平台 | `P16-tickets.png` | PASS_WITH_GAPS | 无 | 统一头部+表格 | Ops 默认 memory | R6 | 继承 | FINAL PASS_WITH_GAPS |
| `/platform/tickets/[id]` | 工单详情 | 平台 | 无实例 | NOT_VERIFIABLE | — | 结构完整（head=1/card=6） | — | R6 | 隔离库无工单实例 | 如实标注 |
| `/platform/users` | 平台用户 | 平台 | `P13-users.png` | PASS_WITH_GAPS | 无 | 统一头部+表格 | RBAC 受控 | R6 | 继承 | FINAL PASS_WITH_GAPS |

## D. 买家品牌站与交易（10 路由）

| 路由 | 页面名称 | 所属端 | 截图 | 视觉状态 | 空白 | 布局/层级 | 交互 | Win11 映射 | 改造内容 | 复验 |
|---|---|---|---|---|---|---|---|---|---|---|
| `/s/[slug]` | 品牌店铺首页 | 买家 | `016-storefront.png` | PASS | **已整改**：原搜索框/下拉被 flex 拉伸成巨大方块 | 修复后正常单行筛选栏+商品卡片 | 搜索/分类/清除有效；购买入口在商品详情 | R4 | **CSS 真 bug 修复**：`.store-filter-row .field` 增加 `align-self:flex-start`、input/select 固定 `height:2.6rem` | FINAL PASS |
| `/s/[slug]/products/[id]` | 商品详情 | 买家 | `D03-buyer-product.png` | PASS_WITH_GAPS | 无 | 商品信息+购买区 | 立即购买/加入购物车有效；非数字商品正确禁用 | R4 | 真实 fixture ID 补拍 | FINAL PASS_WITH_GAPS |
| `/cart/[cartId]` | 购物车 | 买家 | 无实例 | NOT_VERIFIABLE | — | 结构完整（empty=4/err=4/card=5） | — | R4 | 本阶段未改；需有效 cartId | 如实标注 |
| `/checkout/[slug]/[productId]` | 单品结算 | 买家 | `D04-checkout.png` | PASS | 无 | 结算表单分区 | 真实 prepareBuyerCart | R4 | 真实 fixture ID 补拍 | FINAL PASS |
| `/order/[orderNo]` | 订单结果 | 买家 | 无实例 | NOT_VERIFIABLE | — | 结构完整（err=5/card=8） | — | R4 | B-03 权威履约视图需新 API | 如实标注 |
| `/orders` | 订单查询 | 买家 | `017-orders-guest.png` | PASS_WITH_GAPS | 无 | 邮箱查询+列表 | 履约仅前端派生文案 | R4 | Phase19 标注 B-03 | FINAL PASS_WITH_GAPS |
| `/pay/[orderNo]` | 支付页 | 买家 | 无实例 | NOT_VERIFIABLE | — | 结构完整（err=4/card=4） | — | R4 | Phase19 失败/取消态修复后继承，需实例验证 | 如实标注 |
| `/pay/[orderNo]/dispute` | 支付争议 | 买家 | 无实例 | NOT_VERIFIABLE | — | 结构完整（empty=2/err=2/card=3） | — | R4 | 需订单实例 | 如实标注 |
| `/refunds` | 售后退款 | 买家 | `018-refunds-guest.png` | PASS_WITH_GAPS | 无 | 表单+说明 | B-02 需内部 orderId ULID（新 API） | R4 | Phase19 标注阻塞 | FINAL PASS_WITH_GAPS |
| `/notifications` | 通知 | 买家 | `019-notifications-guest.png` | PASS | 无 | 列表+状态 | 有效 | R4 | 继承 | FINAL PASS |

## E. W3 建站与客服（4 路由）

| 路由 | 页面名称 | 所属端 | 截图 | 视觉状态 | 空白 | 布局/层级 | 交互 | Win11 映射 | 改造内容 | 复验 |
|---|---|---|---|---|---|---|---|---|---|---|
| `/w/[slug]` | W3 公开站渲染 | W3 | `013/014/015-tpl-*.png`（4 模板实例） | PASS_WITH_GAPS | 无 | 单一 BlockRenderer 渲染 54 注册类型 | 商品卡片购买入口因 website.slug ≠ store.slug 且 DTO 未暴露 storeSlug → 后端依赖阻塞（未造死链） | R4/R10 | 继承 Phase19 回退决策 | FINAL PASS_WITH_GAPS |
| `/w/[slug]/[pageSlug]` | W3 子页面渲染 | W3 | 无独立实例 | NOT_VERIFIABLE | — | 同一渲染内核 | — | R10 | 不破坏共用内核 | 如实标注 |
| `/support/new` | 新建客服工单 | 客服 | `020-support-new.png` | PASS | 无 | 表单分区 | 真实 API 提交 | R4 | 继承 | FINAL PASS |
| `/support/tickets` | 我的工单 | 客服 | `021-support-tickets.png` | PASS | 无 | 列表+状态 | 真实 API 列表 | R4 | 继承 | FINAL PASS |

---

## 覆盖统计（以 75 路由为分母）

| 指标 | 数量 |
|---|---|
| 页面总数 | 75 |
| 有真实浏览器截图（静态页 + 动态实例） | 69 张（61 张 FINAL 全站 + 8 张动态 `D*`）；`/help/faq` 为 REDIRECT，其目标页 `/zh/help/faq` 已有截图 |
| 视觉 PASS | 38 |
| PASS_WITH_GAPS（主体成熟/后端依赖明示） | 26 |
| PARTIAL（本阶段如实保留） | 1（`/dashboard/settings/identity`） |
| NOT_VERIFIABLE（无 fixture 实例，未伪造） | 9 |
| REDIRECT（非独立页面） | 1（`/help/faq`） |
| 后端依赖阻塞页（B-01/B-02/B-03/M-12 等所在页） | 8（已计入 PASS_WITH_GAPS） |
| 本阶段实际改造页面 | 12（平台 10 + 商户 1 + 买家 CSS 1；CSS 设计系统全局 1） |

## 空白问题整改结论

本阶段确认的"大量空白"根因有两类：
1. **首屏信息密度不足**（文件管理页仅 1 行数据）：通过真实 KPI 概览条填充，不虚构数据。
2. **CSS 布局 bug**（买家店搜索框被 flex 拉伸成巨大方块）：通过明确 flex 宽度与固定控件高度修复。
3. 平台治理页的"空白感"来自裸表格无头部/统计/空态设计：通过统一设计系统组件解决。

未通过删除功能、隐藏内容或缩短页面掩盖任何未完成问题。
