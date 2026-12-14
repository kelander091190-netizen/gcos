# 正式网站前端页面清单（Phase19 + 前端质量专项）

生成：2026-12-08；来源：正式工作区 `apps/web/src/app` 实际路由（75 个 `page.tsx`），非截图或设计稿推断。
技术栈：Next.js 15 / React 19（未改）。唯一建站内核：Website/Page/Block/Renderer/Version/Release/Publish（无第二套）。

## 视觉参考可用性（如实披露）

- `GCOS-Win11一键启动包.zip`：**已取得并解压检查**（`C:/Users/Administrator/Desktop/GCOS-Win11一键启动包`）。官网 `gcos/site/index.html` 采用 v2-site / Creator OS 设计语言，导航「产品·方案与定价·最新动态·关于我们·开发者文件」，含 `assets/style.css`、`v2.css`、`cms.css`。参考项目仅用于视觉/布局/交互模式，UNUSED 其 React 18/Vite 业务代码与资金语义。
- `GCOS网站全页面截图_20261208.zip`：**未找到**（Downloads / Desktop / 工作区均无同名文件）。最接近的 `GCOS后台页面截图.zip`（2026-11-24）与工作区 `docs/**/screenshots` 的 310 张历史截图可作基线。本阶段不假称已完成 12-08 截图对照，改以真实浏览器新截图为准。

## 分类清单与状态

状态：`完整`（真实 API + 交互 + 状态）、`部分`（有 API 但存在口径/交互缺口）、`受限`（Memory/未授权/外部依赖）、`空白`（仅骨架）。

### A. 官网（公开）
| 路由 | 页面 | 用户 | 状态 | 数据源 | 备注 |
|---|---|---|---|---|---|
| `/` | 官网首页 | 访客 | 部分 | OfficialSiteReplica（Shadow DOM 复刻已批准静态设计） | 复刻层；未逐项重做 v2 官网 |
| `/zh`,`/en` 等 `[locale]` | 多语言营销页 | 访客 | 部分 | 本地内容 | 与 `/` 并存 |
| `/help`,`/contact`,`/legal`,`/support` | 帮助/联系/法务/支持 | 访客 | 部分 | 静态/API | 三断点验收 PASS |

### B. 商户后台（Creator Business Workspace）— 25 路由
八工作域导航已落地（`merchant-shell.tsx`），三角色 UX 过滤（服务端 `MerchantRoleGuard` 为权威）。

| 工作域 | 路由 | 状态 | 本阶段处理 |
|---|---|---|---|
| 经营总览 | `/dashboard` | 部分→改进 | M-01 跨币种营收/排行按币种分组，不再混合求和 |
| 店铺与建站 | `/dashboard/store`,`/dashboard/website`,`/dashboard/files` | 部分 | Logo 仍为文本引用（需 files API，列阻塞）；网站编辑走 W3 |
| 商品与服务 | `/dashboard/products`(含 new/[id]/edit),`/dashboard/categories` | 部分→改进 | M-06 实体商品不显示无效「上架」；M-15 编辑回显并保留已关联文件 |
| 订单与履约 | `/dashboard/orders`,`/dashboard/fulfillment`,`/dashboard/refunds` | 部分→改进 | M-02 顶栏搜索参数统一；M-17 退款金额单位文案明确 |
| 客户与支持 | `/dashboard/customers`,`/dashboard/tickets`,`/dashboard/disputes`,`/dashboard/notifications` | 受限 | Ops 默认 memory；客户无稳定买家 ID（需 Migration） |
| 财务与结算观察 | `/dashboard/transactions`,`/dashboard/settlement` | 部分→改进 | M-03 空交易不再硬编码 0.00 CNY；结算申请外部阻塞 |
| 数据分析 | `/dashboard/reports` | 部分→改进 | M-04 币种选项对齐商品配置；M-05 结算状态主值展示真实字段 |
| 团队与账户 | `/dashboard/settings`(含 account 子页) | 受限 | 成员/邀请/MFA/Step-up 自助能力未实现（需新 API） |

### C. 平台运营后台（GCOS Operations Workspace）— 24 路由
十工作域导航已落地（`platform-shell.tsx`），与商户后台视觉结构分离。

| 工作域 | 路由 | 状态 | 本阶段处理 |
|---|---|---|---|
| 平台总览 | `/platform` | 部分→改进 | P-03 「待办事项」改名「运营工作区」，存量与待办口径区分 |
| 商户生命周期 | `/platform/merchants` | 部分→改进 | P-02 顶栏 `?q=` 搜索接线 |
| 店铺与商品治理 | `/platform/stores`,`/platform/products` | 部分 | 无服务端筛选（列缺口） |
| 交易与订单 | `/platform/orders`,`/platform/refunds`,`/platform/disputes` | 受限 | 退款固定 Mock 通道（外部阻塞） |
| 财务与资金观察 | `/platform/ledger`,`/platform/reconciliation`,`/platform/reports` | 部分 | Observation 无真实 feed（列缺口） |
| 风险与合规 | `/platform/risk` | 部分 | 风险处置入口 |
| 平台运营 | `/platform/tickets`,`/platform/notifications` | 受限→改进 | P-10 Outbox 状态改「本地处理（未外发）」，不再误导为已投递 |
| 安全与治理 | `/platform/users`,`/platform/roles`,`/platform/audit`,`/platform/settings` | 部分→改进 | P-11 角色页改当前权限表口径；审计前端过滤缺口列遗留 |
| 系统与可靠性 | `/platform/system` | 部分 | health/ready 假 ok 列缺口（需隔离验证） |
| 外部集成 | （导航禁用项） | 阻塞 | Provider 合同/Sandbox 未授权 |
| 登录 | `/platform/login` | 完整→改进 | P-14 静态「33 管理模块」改为「10 运营工作域」 |

### D. 买家品牌站（Buyer）— `/s/[slug]` 2 路由 + cart/checkout/pay/order(s)/refunds
| 路由 | 页面 | 状态 | 本阶段处理 |
|---|---|---|---|
| `/s/[slug]` | 店铺首页+商品列表 | 部分 | 真实 store/product API；搜索/分类前端过滤 |
| `/s/[slug]/products/[id]` | 商品详情 | 部分 | `prepareBuyerCart` 真实购买入口 |
| `/cart/[cartId]` | 购物车 | 部分 | 邮箱验证门槛、增删改数量；无 `/cart` 根路由（列缺口） |
| `/checkout`,`/pay/[orderNo]` | 结算与支付 | 部分→改进 | B-04 支付失败/取消态展示与重试 |
| `/order/[orderNo]`,`/orders` | 订单结果/查询 | 部分 | 履约仅前端派生文案（需 buyer fulfillment API） |
| `/refunds` | 售后退款 | 受限 | B-02 需内部 orderId ULID，订单只给订单号（需新 API） |

### E. W3 建站编辑器 — `/w/[slug]` 2 路由
| 路由 | 页面 | 状态 | 备注 |
|---|---|---|---|
| `/w/[slug]` | 已发布站公开渲染 | 部分 | 单一 BlockRenderer，商品价运行时真实读取；商品卡片缺购买入口因 website.slug ≠ store.slug 且公开 DTO 未暴露 storeSlug → 列后端依赖阻塞（未擅自造死链） |
| `/w/[slug]/[pageSlug]` | 子页面渲染 | 部分 | 同上 |
| 编辑器（website-editor 组件族） | 工具栏/面板/画布/属性 | 部分 | 已有拖拽/多选/组合/撤销/响应式 token/焦点陷阱；嵌套 DnD、吸附参考线、模板中心 API 接线列为遗留 |

## 页面清单结论

正式项目前端页面不是空白骨架：75 个路由中绝大多数已接真实 API，且已建立完整设计 token 与三套 Shell（官网/商户/平台/买家/W3）。本阶段不重写路由或替换技术栈，聚焦（1）数据正确性，（2）死控件/假数据，（3）交互状态完整，（4）真实浏览器视觉验收。受后端 API / 授权 / 外部 Provider 限制的项目如实列为遗留，不伪造完成。
