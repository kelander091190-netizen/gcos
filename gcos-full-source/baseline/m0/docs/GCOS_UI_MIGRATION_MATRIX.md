# GCOS MVP-04.2A-B1 · 商户端核心 UI 迁移实施任务

## 1. 开发基线

正式项目稳定基线：

Tag：v0.5.0-mvp041-platform-admin

Commit：  
0bb091ce299652446e11eb6df0b70a39db4786b8

参考资料：

- GCOS_OLD_UI_FORENSIC_REPORT.md
- docs/GCOS_UI_MIGRATION_MATRIX.md

旧版 UI ZIP：GCOS-Win11一键启动包.zip

## 2. 本轮目标

正式开始将旧版 UI 的视觉设计和交互体验迁移到正式 GCOS。

本轮只实现商户端核心页面：

1. 商户 Dashboard
2. 商户 Store Settings
3. 商户 Products
4. 商户 Orders
5. 商户 Order Detail

目标是保留现有业务能力，将页面视觉和交互尽可能还原为旧版 UI。

## 3. 开工前检查

首先确认：

- 旧版 ZIP 源文件是否仍然存在。
- 旧版 ZIP 是否能够重新解压。
- 正式项目当前 HEAD 是否为预期基线或其后续已批准提交。
- 工作区是否存在未提交修改。
- docs/GCOS_UI_MIGRATION_MATRIX.md 是否完整存在。

如果旧 ZIP 无法访问，立即停止代码迁移，报告原因，不得凭报告臆造视觉细节。

如果工作区存在用户未提交的修改，不得覆盖或清理。

## 4. 视觉迁移范围

从旧项目提取并适配：

- Shell 布局
- 侧边栏和导航分组
- 顶部栏
- 页面标题和操作区域
- Dashboard 指标卡和图表
- 表格、筛选器和状态徽标
- Modal、ConfirmModal、Tabs
- Empty、Loading、Error 状态
- 表单和输入框
- 图标和视觉资源
- 响应式布局
- 亮色与暗色主题

尽可能复用旧版组件设计和交互，但必须适配正式项目现有技术栈。

## 5. 技术限制

正式项目必须继续使用：

- Next.js 15
- React 19
- App Router
- 现有 CSS 变量设计系统
- NestJS 唯一业务 API
- PostgreSQL
- 现有 Session 和 Tenant 隔离

禁止：

- 引入 React Router
- 引入 Zustand
- 将旧 Express 后端迁入
- 将 SQLite 或 JSON 快照迁入
- 将 JWT/localStorage 认证迁入
- 使用旧项目演示口令
- 将 Mock 数据当作正式业务数据
- 为了视觉还原而绕过现有 API
- 在前端自行决定 Tenant ID 或平台权限

当前项目没有 Tailwind 依赖，不得直接复制旧项目 Tailwind 类名后假装完成迁移。

不要为了图表而盲目引入 Recharts，优先评估现有技术栈中的实现方式。

## 6. 业务 API 适配

商户 Dashboard：

使用现有 GET /merchant/overview。

Store：

使用现有 GET /store、POST /store、PATCH /store/:id。

Products：

使用现有 GET /products、GET /products/:id、POST /products、PATCH /products/:id、PATCH /products/:id/status。

Orders：

使用现有 GET /orders、GET /orders/:orderNo。

所有页面必须真实连接现有 API。

如果旧 UI 存在正式 API 尚不支持的筛选字段、统计维度或操作：

- 不允许伪造数据。
- 不允许写死业务统计数字。
- 不允许擅自新增 API。
- 记录缺失能力，保留合理的空态或禁用状态。
- 不得改变现有业务状态机。

## 7. 视觉与交互要求

尽可能还原旧 UI 的：

- 色彩
- 字体层级
- 留白
- 圆角
- 阴影
- 表格密度
- 侧边栏比例
- 页面结构
- 交互状态

不要只完成一个大致相似的页面。

每个页面需要逐项对照旧版对应组件。

保留正式项目现有主题切换能力。

## 8. 验收要求

必须实际运行：

1. Typecheck
2. Lint
3. Build
4. 现有全量测试门禁
5. 相关数据库集成测试
6. 浏览器实际操作验收

至少验证：

- 商户登录
- Dashboard 数据展示
- 创建或编辑店铺
- 商品列表和详情
- 商品创建与编辑
- 商品发布与归档
- 订单列表与详情
- 主题切换
- 页面刷新后状态正常
- 未登录访问保护
- 不同 Tenant 之间的数据隔离

所有原有业务安全测试必须继续通过。

## 9. Git 管理

本轮开发不得：

- 修改历史 Commit
- 修改历史 Tag
- Push
- 配置 Remote
- 使用 git reset --hard
- 使用 git clean
- 使用 git add -A 盲目暂存

本轮先完成开发和验收，等待创始人审核。

不得自行创建正式 Release Tag。

## 10. 最终交付报告

报告必须说明：

- 实际修改的文件
- 迁移的页面和组件
- 旧版 UI 与新页面的视觉差异
- 接入的真实 API
- 尚未实现的交互
- 新增依赖及其必要性（原则上不新增）
- 测试结果
- 浏览器截图
- 已知问题
- Git 工作区状态

完成后停止，等待创始人验收。

本轮是实际代码开发，不是继续编写迁移规划文档。

| `/platform/audit` | `More.Audit` | `/platform/audit` | `GET /platform/audit` | `platform_audit_log` | `platform:audit:read` | PARTIAL | PARTIAL | 现为只读列表；旧 UI 调 `verifyAudit()` 展示审计链校验 | 复用列表；`verifyAudit` 链校验端点需新增；保持 append-only |
| `/platform/accounts` | `More.Accounts` | — | — | `platform_role` | `platform:role:manage` | BLOCKED | MISSING | 管理员增删改/启停；MVP-04.1 曾明确禁止改角色管理范围 | 迁移前重新确认边界（取证 §UNKNOWN/OD）；OWNER 生命周期只用 0009 受控函数 |
| `/platform/approvals` | `More2.Approvals` | — | — | — | — | MISSING | MISSING | 无审批规则 CRUD/启停 | 新增表+端点；规则变更需审计 |
| `/platform/apikeys` | `PlatformExtra.ApiKeys` | — | — | — | — | BLOCKED | MISSING | 无 ApiKey 生成/重置/日志 | 密钥一次性回显+脱敏；Invariant 10 禁止真实 secret 入前端/日志，先决策 |
| `/platform/webhooks` | `PlatformExtra.Webhooks` | — | — | — | — | MISSING | MISSING | 无 Webhook 新增/重试 | 正式 `contracts/webhook` 已有事件契约，可在其之上新增管理端点 |
| `/platform/config` | `More2.Config` | — | — | — | — | MISSING | MISSING | 无全局参数/汇率表只读展示 | 只读展示可迁；涉及冻结文档参数前先确认 |
| `/platform/integrations` | `Integrations` | — | — | — | — | MISSING | MISSING | 无 SMTP/LLM 配置与测试 | 密钥仅存服务端（旧做法可借鉴）；新增端点需安全审查 |
| `/platform/cms` | `More2.Cms` | — | — | — | — | MISSING | MISSING | 无官网 HTML 编辑/预览 | 新增 CMS 表+端点；注意冻结文档不可改 |
| `/platform/announcements` | `More2.Announcements` | — | — | — | — | MISSING | MISSING | 无公告 CRUD | 新增表+端点 |
| `/platform/tickets` | `More.Tickets` | — | — | — | — | MISSING | MISSING | 无工单详情/状态/回复 | 新增工单表+端点 |

### 5.2 商户后台（19 条）

| OLD_UI_ROUTE | OLD_UI_COMPONENT | CURRENT_GCOS_ROUTE | CURRENT_API | CURRENT_DB_MODEL | CURRENT_PERMISSION | UI_MIGRATION_STATUS | API_STATUS | IMPLEMENTATION_GAP | RECOMMENDATION |
|---|---|---|---|---|---|---|---|---|---|
| `/merchant/` | `merchant/Dashboard` | `/dashboard` | `GET /merchant/overview` + `GET /auth/me` | `merchant_profile,store,product` | Session + tenant | PARTIAL | PARTIAL | 现为 3 指标卡+资料+模块宫格；旧 UI 有风控提示条、4 指标、快捷操作、7 日营收图、销售排行 | 复用现有页；去兜底数字；补图表（自绘）与待办，接正式聚合数据 |
| `/merchant/store` | `Merchant::StoreSettings` | `/dashboard/store` | `GET/POST /store`、`PATCH /store/:id` | `store` | Session + tenant | PARTIAL | PARTIAL | 现有 name/slug/description/isPublic；旧 UI 另有头像上传、语言、营业状态、币区只读 | 复用表单；头像走正式 files（MinIO+扫描）；币种展示遵守 invariant 12 分离 |
| `/merchant/builder` | `builder/Builder` | — | — | — | Session + tenant | MISSING | MISSING | 无装修器；正式 `store` 无区块/主题/模板模型 | **纯前端交互可整体迁移**；数据契约落点待决策（`OPEN_DECISION`）；发布端点需新增 |
| `/merchant/domain` | `Merchant::Domain` | — | — | — | Session + tenant | MISSING | MISSING | 无域名绑定/验证/SSL 状态 | 新增端点；DNS 验证与冷却期逻辑须按正式规范重做 |
| `/merchant/products` | `merchant/More.Products` | `/dashboard/products`（+new/[id]/edit） | `GET/POST /products`、`PATCH /products/:id(/status)` | `product` | Session + tenant | PARTIAL | PARTIAL | 正式有 CRUD 4 页；旧 UI 商品页另有批量/分类等 | 复用现有 CRUD；分类相关见 `/categories` |
| `/merchant/categories` | `merchant/More.Categories` | — | — | — | Session + tenant | MISSING | MISSING | 无分类表与管理页 | 新增 category 表+端点后再建页 |
| `/merchant/orders` | `merchant/More.Orders` | `/dashboard/orders`（+`[orderNo]`） | `GET /orders`、`GET /orders/:orderNo` | `customer_order,order_item,delivery_entitlement` | Session + tenant | PARTIAL | PARTIAL | 正式有列表+详情；旧 UI 有更多筛选/状态流 | 复用现有；状态机复用 `order.service` |
| `/merchant/delivery` | `merchant/More.Delivery` | —（交付能力在订单/文件层） | `POST /files/upload-intent` + `POST /files/:id/confirm` | `file_object,scan_result,delivery_entitlement` | Session + tenant | PARTIAL | PARTIAL | 正式有文件上传+ClamAV 扫描+交付权益，但无独立交付管理页 | 复用正式 files/entitlement；UI 页按需新增，不迁旧上传实现 |
| `/merchant/refunds` | `merchant/More.Refunds` | — | — | `customer_order` | Session + tenant | MISSING | MISSING | 无商户退款申请页 | 退款须幂等 + append-only 分录；先确认正式退款端点是否完整（`UNKNOWN`） |
| `/merchant/finance` | `merchant/More.Finance` | — | — | — | Session + tenant | BLOCKED | BLOCKED | 资金全景；invariant 8 | 仅展示 Provider 来源状态；不得自建钱包/代付 |
| `/merchant/funds` | `MerchantExtra.MerchantFunds` | — | — | — | Session + tenant | BLOCKED | BLOCKED | 同上，资金 6 状态 | 同上 |
| `/merchant/withdraw` | `merchant/More.Withdraw` | — | — | — | Session + tenant | BLOCKED | BLOCKED | 发起提现；需 Provider 批准 | 不得迁移；只有 Provider 支持且 GCOS 获批才可触发 |
| `/merchant/invoices` | `merchant/More.Invoices` | — | — | — | Session + tenant | MISSING | MISSING | 无发票管理 | 新增表+端点（含税/合规待确认） |
| `/merchant/kyc` | `merchant/More.MerchantKyc` | — | — | — | Session + tenant | BLOCKED | MISSING | 商户 KYC 提交/材料 | 敏感材料须合规系统处理，平台不存原件；先 Trust/Safety 决策 |
| `/merchant/refund-rules` | `MerchantExtra.RefundRules` | — | — | — | Session + tenant | MISSING | MISSING | 无退款规则配置 | 规则涉及定价/资金，先 Decision Request |
| `/merchant/customers` | `merchant/More.Customers` | — | — | — | Session + tenant | MISSING | MISSING | 无买家客户列表 | 注意买家邮箱/PII，新增端点需隐私审查 |
| `/merchant/disputes` | `merchant/More.Disputes` | — | — | — | Session + tenant | MISSING | MISSING | 无争议举证上传 | 复用 files 上传；争议端点需新增 |
| `/merchant/team` | `merchant/More.Team` | — | — | `membership` | Session + tenant | MISSING | MISSING | 有 `membership` 表但无团队 UI/端点 | 在 tenant/RLS 边界内新增成员管理端点 |
| `/merchant/settings` | `merchant/More.Settings` | —（改密码端点已存在） | `POST /auth/password`* | `app_user` | Session + tenant | PARTIAL | PARTIAL | 正式有 `POST /auth/password`?（见 §15 UNKNOWN）；无 2FA 开关页 | 改密码复用正式认证；2FA 需正式实现后再接，不迁旧本地态 |

> `*`：取证/Controller 清单中 auth 控制器实际列出 `register/login/logout/me`；`POST /auth/password` 见旧 UI `api.changePassword` 与历史报告描述，正式项目是否真实存在需现场复核，故标 `UNKNOWN`（见 §15）。

### 5.3 平台+商户后台映射覆盖率

| 状态 | 平台（34） | 商户（19） | 合计（53） | 占比 |
|---|---|---|---|---|
| EXISTING（等价可复用） | 0 | 0 | 0 | 0% |
| PARTIAL（部分实现） | 8 | 6 | 14 | 26.4% |
| MISSING（不存在） | 16 | 9 | 25 | 47.2% |
| BLOCKED（受限禁止） | 10 | 4 | 14 | 26.4% |
| UNKNOWN | 0 | 0（1 项 API 待确认） | — | — |

- **53 条后台路由映射覆盖率：53/53 = 100%**（逐条已标记）。
- **存在可复用实现（PARTIAL）的路由：14/53 ≈ 26.4%**；**完全等价 EXISTING：0/53**。
- **需新增后端能力（MISSING + BLOCKED）：39/53 ≈ 73.6%**，其中 **14 条受 invariant 明确限制**。

---

## 6. 买家端、官网、建站器映射表

### 6.1 买家端与公开页面

| OLD_UI_ROUTE | OLD_UI_COMPONENT | CURRENT_GCOS_ROUTE | CURRENT_API | CURRENT_DB_MODEL | CURRENT_PERMISSION | UI_MIGRATION_STATUS | API_STATUS | IMPLEMENTATION_GAP | RECOMMENDATION |
|---|---|---|---|---|---|---|---|---|---|
| `/stores` | `storefront/StoreDir` | —（仅 `/s/[slug]` 单店，无目录页） | `GET /public/stores/:slug`（单店，非列表） | `store,public_store_index` | 公开 | MISSING | MISSING | 无店铺目录聚合端点与卡片墙页 | 新增 `GET /public/stores` 列表端点；仅收录正常营业公开店铺；卡片墙 UI 可迁 |
| `/s/:mid` | `storefront/Storefront` | `/s/[slug]`（+`/products/[id]`） | `GET /public/stores/:slug(/products...)` | `store,product,public_store_index` | 公开 | PARTIAL | PARTIAL | 现有店铺头+商品网格+商品详情；旧 UI 有主题化区块渲染、费用分栏（价+2%服务费=实付）、购物车、结算弹窗、我的订单、审核预览模式 | 视觉/费用分栏可迁；支付改正式 mock 流程；审核预览按正式实现重做；主题区块依赖 builder 契约 |
| `/pay/mock/:token` | `PayResult`（mock） | `/pay/[orderNo]` | `POST /public/orders/:orderNo/pay` | `customer_order` | 公开 + access token | PARTIAL | EXISTING | 正式有模拟支付页与端点；旧 UI 为 HPP 模拟令牌路径 | 复用正式 mock 支付，不迁旧模拟收银台 |
| `/pay/result` | `PayResult`（HPP 回跳） | — | — | `customer_order` | 公开 | BLOCKED | BLOCKED | 真实 Airwallex 回跳与 Webhook 异步确认；B 路径 DISABLED | 保持 DISABLED；如启用须按正式 Provider 流程与新决策 |
| `/legal/:doc`、`/legal` | `Legal` | — | — | — | 公开 | MISSING | MISSING | 无法律页路由；正式无法律文档内容 | 6 份文档内容可作内容源（法务复核）；App Router 动态段建页 |

### 6.2 建站器

| OLD_UI_ROUTE | OLD_UI_COMPONENT | CURRENT_GCOS_ROUTE | CURRENT_API | CURRENT_DB_MODEL | CURRENT_PERMISSION | UI_MIGRATION_STATUS | API_STATUS | IMPLEMENTATION_GAP | RECOMMENDATION |
|---|---|---|---|---|---|---|---|---|---|
| `/merchant/builder` | `builder/Builder` | — | — | — | Session + tenant | MISSING | MISSING | 区块库/画布/属性面板/撤销重做/主题/模板/拖拽排序均无；`storefront.ts`（4 主题/12 区块/3 模板）无正式落点 | **整体迁移纯前端交互**；数据契约落 `contracts` 还是前端待决策；发布/浏览计数端点需新增 |

> 建站器在旧 UI 中同时计入商户 19 条路由（§5.2 `/merchant/builder`）。此处从「独立能力」视角单独评估，避免重复计数时混淆：后台映射统计 §5.3 已含该条。

### 6.3 五语言营销官网 + 法律页

| OLD_UI_ROUTE | OLD_UI_COMPONENT | CURRENT_GCOS_ROUTE | CURRENT_API | CURRENT_DB_MODEL | CURRENT_PERMISSION | UI_MIGRATION_STATUS | API_STATUS | IMPLEMENTATION_GAP | RECOMMENDATION |
|---|---|---|---|---|---|---|---|---|---|
| `site/*`（zh/en/ja/ko/zh-TW × 10 页 = 50 + `site/legal/*` 7 页 = 57 HTML） | 静态 HTML/CSS/内联 SVG | `/`（正式仅 1 首页） | — | — | 公开 | MISSING | EXISTING（静态资源无需 API） | 正式无 5 语言营销站与法律静态页；无 i18n 路由策略 | 作为 `public/site/` 静态资源托管或 Next 静态路由；多语言是否与后台分离待决策（`OPEN_DECISION`） |

**买家端/官网/建站器映射覆盖率**：

| 分组 | 项数 | EXISTING | PARTIAL | MISSING | BLOCKED | 已映射 |
|---|---|---|---|---|---|---|
| 买家端（含法律页） | 5 | 0 | 2（`/s/:mid`、`/pay/mock/:token`） | 2（`/stores`、`/legal`） | 1（`/pay/result`） | 5/5 = 100% |
| 建站器 | 1 | 0 | 0 | 1 | 0 | 1/1 = 100% |
| 营销官网（按站点整体计） | 1（57 HTML） | 0 | 0 | 1 | 0 | 1/1 = 100% |

---

## 7. 旧组件到正式组件的复用方案

| 旧组件（源文件） | 正式对应 | 复用方式 | 约束 |
|---|---|---|---|
| `ui.tsx` `Card/Badge/StatCard/Table/Modal/ConfirmModal/Tabs/Empty/Link` | `globals.css` 现有 `.card/.badge/.stat-card/.stat-grid/.table-wrap/.btn` + 自绘结构 | **视觉与结构复用**：按现有 class 重写 JSX，不搬 Tailwind 类名 | 正式无组件库，需在 `components/` 沉淀等价 React 组件 |
| `StatusBadge.statusTone()`（中文状态→色板） | 无 | 迁移为单一 `statusTone()` 工具 + CSS 变量类 | 状态词须改正式状态枚举 |
| `Shell`（侧栏折叠/顶栏/抽屉） | `platform-shell.tsx` / `merchant-shell.tsx` | **已有等价实现**：在此基础上补分组与通知中心视觉 | 权限门控走 `permissions`，不迁旧身份切换 |
| `GeoCard`（国家下钻 + createPortal） | 无 | 交互模型可迁；改条件渲染 + 自绘饼图（SVG） | 需后端国家聚合数据；`UNKNOWN` 订单是否含 buyerCountry |
| `StoreBlockView` / `BlockPreview`（区块渲染） | 无 | 与 builder 契约一起迁移 | 依赖 storefront 数据契约落点决策 |
| `CheckoutModal`（费用分栏） | `checkout/[slug]/[productId]/page.tsx` + `pay/[orderNo]` | **视觉复用**：费用分栏列示可加到现有结算页 | 支付跳正式 mock，不迁 Airwallex HPP |
| `SiteThumb`（站点缩略图） | 无 | 纯前端渲染可迁 | 用于审核入口，链接签发须正式实现 |
| `exportCSV`（`export.ts`） | 无 | 工具函数可直接复用（UTF-8 BOM） | 导出数据来自正式 API，非 seed |
| `lucide-react` 图标（60+） | `components/icons.tsx`（22 个自绘 SVG） | 按现有图标补齐缺失项，不用 lucide | 不安装新依赖 |
| recharts 图表 | 无 | 用自绘 SVG 折线/柱/饼图替代 | 不安装新依赖（见 §10.6） |

---

## 8. 视觉设计系统迁移方案

**结论：设计 token 已基本迁移完成，剩余为「类名→现有 CSS 结构」的转写工作。**

| 维度 | 旧 UI（Tailwind） | 正式项目（现状） | 迁移动作 |
|---|---|---|---|
| 配色 | brand #8B6CFF 等 7 组 | `globals.css:root` 已定义同值 CSS 变量（`--brand/-50/-100/-500/-600/-700`、`--blue`、`--mint`、`--amber`、`--red`） | **已完成**；新页直接引用变量 |
| 圆角/阴影/曲线 | `xl=14px/2xl=20px`、card/lift shadow、ease | `--radius-lg:14px`、`--radius-xl:20px`、`--shadow-card`、`--shadow-lift`、`--ease` 同值 | **已完成** |
| 字体栈 | Inter 系统栈 | `--font-sans: Inter,...PingFang SC...` | **已完成**；Inter 来源仍 `UNKNOWN`（无本地字体/CDN） |
| 主题 | 无暗色 | 亮/暗双主题 + `[data-theme]` + themeInit 防 FOUC | **正式更完整**；旧 UI 无此能力，无需迁 |
| 组件类 | `.card/.btn/.badge/.input/.label/.th/.td/...` | `.card/.btn/.badge/.stat-card/.table-wrap/.alert/.tile/...` | **部分对应**；缺 `.input/.label/.page-title/.hash-link` 等需在 `globals.css` 补齐 |
| 动效 | fade-in、按压 feedback、reduce-motion、滚动条 | 已有 `--ease`、`spinner`；需核对 reduce-motion/滚动条 | 补齐 `@media (prefers-reduced-motion)` 与自定义滚动条 |
| 图表配色 | recharts 与 token 同色 | 无图表 | 自绘 SVG 沿用 CSS 变量色 |


**方案**：不引入 Tailwind；以 `globals.css` 为单一真源，把旧 UI 缺失的组件类补成 CSS 变量驱动的类，页面 JSX 用现有/新增 class 表达，避免样式两套体系并存。

---

## 9. 缺失 API 清单（需正式后端支持的能力）

> 均为「旧 UI 有、正式无」。按 invariant：涉及资金流/租户边界/认证/API 契约/定价的须先 Decision Request；未批准 Provider 能力保持 `DISABLED`。

| 功能 | 旧 op / 端点 | 正式侧现状 | 前置条件 |
|---|---|---|---|
| 平台仪表板国家来源下钻 | 前端 `geoAgg` | 无聚合端点；订单是否含 buyerCountry `UNKNOWN` | 先确认数据字段，再新增聚合端点 |
| 商户多维筛选/批量套餐/标签/通知 | `changeMerchantPlan/applyMerchantTags/batchNotifyMerchants` | 仅 search + 状态变更 | 批量与套餐变更带审计；`OPEN_DECISION` |
| KYC 工作台（核验/材料/制裁/规则） | `approveKyc/requestKycSupplement/saveAutoReviewRule` | 无模块 | Trust/Safety SOP；敏感材料不存原件 |
| 店铺装修发布/浏览计数 | `publishStorefront/recordStoreView` | 无区块模型 | 契约落点决策 + 新表+端点 |
| 加密审核预览链接 | `review/issue`+`review/verify` | 无 | 正式 HMAC+短时效+分级审计重实现；`OPEN_DECISION` |
| 商品全域治理/禁售/投诉 | `governProduct/saveProhibitedRule/handleComplaint` | 只读列表 | 侵权 SOP 端点 |
| 争议/举证/平台介入 | `submitDisputeEvidence/escalateDispute/resolveDispute` | 无 | append-only 资金更正约束 |
| 审计链校验 | `api.verifyAudit()` | 只读列表 | 新增链校验端点 |
| ApiKey/Webhook 管理 | `createApiKey/rotateApiKey/savePlatformWebhook` | 无 | 密钥一次性回显+脱敏；Invariant 10 |
| SMTP/LLM 集成 | `/api/integrations/*` | 无 | 密钥仅服务端；安全审查 |
| CMS/公告/全局配置 | `saveCmsPage/saveAnnouncement/Config` | 无 | 不改冻结文档 |
| 工单客服 | `handleTicket` | 无 | 新增表+端点 |
| 店铺目录聚合 | 无（前端从 state） | 仅单店 | `GET /public/stores` |
| 法律页内容 | `Legal.tsx` 6 文档 | 无 | 法务复核后建静态页 |
| 分类管理 | `saveCategory/deleteCategory` | 无 category 表 | 新增表+端点 |
| 商户退款申请 | `requestRefundByBuyer` 等 | 正式退款完整性 `UNKNOWN` | 幂等+append-only 分录 |
| 域名绑定 | `bindDomain` | 无 | DNS 验证/冷却期按正式规范 |
| 套餐/协议/合同/发票 | `savePlanDef/saveAgreement/archiveContract` 等 | 无 | 法务/定价决策 |
| 多语言/币种展示 | 前端 money() | 正式 `Money` 契约存在 | invariant 12 四币种分离 |

---

## 10. 被安全或架构限制的功能清单（BLOCKED）

| 功能 | 限制依据（AGENTS.md） | 处理 |
|---|---|---|
| 平台资金 6 状态全景 | invariant 8：只展示 Provider 来源资金状态 | 仅展示，不得自建 |
| 结算批次生成/执行 | invariant 6/7：禁止代收代付、自建钱包 | 不得迁移 |
| 提现 / Payout | invariant 8：仅 Provider 支持且获批才触发 | 保持 DISABLED |
| 分账规则与费率 | 未批准 Provider 能力 | 保持 DISABLED |
| 人工调账 | 财务分录 append-only；reversal/adjustment | 不得直接改资金 |
| Airwallex 配置/探测/真实 HPP 回跳 | invariant 4：B 路径 DISABLED | 保持 DISABLED |
| 管理员/角色管理页面 | MVP-04.1 曾禁止改角色管理范围 | 迁移前重新确认；OWNER 用 0009 受控函数 |
| ApiKey 明文 | invariant 10：secret 不入前端/日志/Git | 一次性回显+脱敏 |
| 商户 KYC 原始材料 | invariant 10 + Trust/Safety SOP | 平台不存原件，合规系统处理 |
| JWT/localStorage 认证、演示口令 `Gcos@2026` | 正式用 cookie Session + 服务端 RBAC | **禁止迁移** |
| SQLite JSON 数据层 / Express 后端 / 旧租户模型 | 正式用 PostgreSQL+RLS+NestJS | **禁止迁移** |
| seed 模拟数据（12 商户/订单/KYC/审计） | 正式有真实数据/迁移 | **禁止迁入** |

---

## 11. 页面迁移优先级

沿用取证报告分级并结合本轮实测：

**高优先级（已有业务/可整体迁移纯前端）**
- 平台仪表板 `/platform`（复用 + 图表）
- 商户仪表板 `/dashboard`、商户列表 `/platform/merchants`、商户详情 `/platform/merchants/[id]`
- 平台订单 `/platform/orders`、平台商品 `/platform/products`、平台店铺 `/platform/stores`
- 平台审计 `/platform/audit`
- 建站器 `/merchant/builder`（纯前端整体迁移）
- 买家店铺 `/s/[slug]`、店铺目录 `/stores`
- 法律页 `/legal/:doc`

**中优先级（需新增 API 或合规设计）**
- KYC 工作台、MerchantSites、Plans、MerchantStatus（可复用卡）、协议合同、商品治理、争议、ApiKey/Webhook、审计链校验、集成、支付结果 mock
- 商户设置/域名/团队/交付页

**低优先级（BLOCKED 展示型或远期）**
- 资金/结算/提现/分账/调账/支付配置（仅展示 Provider 状态）
- CMS/公告/工单/全局配置

---

## 12. 建议的开发批次及每批验收标准

> 原则：**不因旧 UI 有某页就默认立即实现其业务**。每批为一条垂直切片，含测试/迁移审查/安全审查/回滚；涉及 invariant 先 Decision Request；人工验收后才提交/合并（AGENTS.md workflow）。

### 第一批：已有业务页面的 UI 还原
- **范围**：平台仪表板、商户仪表板、商户列表/详情、平台订单/商品/店铺、平台审计、买家店铺/结算/支付结果（mock）、法律页。
- **动作**：以现有 24 页为基础，补图表（自绘 SVG）、费用分栏、筛选、导出接线；去兜底演示数字；法律 6 文档建静态页。
- **依赖**：国家聚合端点、审计链校验端点（`verifyAudit`）、店铺目录列表端点；均须先确认/新增。
- **验收**：现有 `pnpm test`（含 3 gate）、typecheck/lint/build、`verify:baseline`（21 冻结文件）；视觉对照 6 张截图；全部数据来自正式 API（无 seed/兜底常量）。

### 第二批：平台与商户管理页面补齐
- **范围**：MerchantStatus（复用）、KYC 工作台、Plans、MerchantSites、商品治理、争议、分类、团队、域名、审计链校验、ApiKey/Webhook 管理。
- **前置**：Trust/Safety KYC 设计、侵权 SOP 端点、密钥脱敏规范、角色管理边界复核——均先 Decision Request。
- **验收**：每页新增端点有单测+集成测试；涉及资金/租户/定价的改动有 Decision Request 与安全审查记录；密钥不入前端/日志。

### 第三批：买家店铺与公开页面统一
- **范围**：店铺目录、主题化店铺外壳、购物车/结算弹窗、我的订单、法律页多语言、审核预览（若获批）。
- **前置**：storefront 契约落点、审核预览安全决策、买家 PII 隐私审查。
- **验收**：公开端点（`/public/*`）无 tenant 越权；审核链接 HMAC+短时效+审计；支付走正式 mock/Provider 流程。

### 第四批：建站器与营销官网
- **范围**：Builder 整体迁移（区块/主题/模板/撤销重做/拖拽）、4 主题+12 区块+3 模板契约、5 语言 57 页静态站托管。
- **前置**：契约落 `contracts` 或前端的决策；i18n 策略（官网与后台是否分离）。
- **验收**：装修发布→买家所见一致（单一事实源）；静态站路由与正式 IA 对齐；无新依赖引入。

### 第五批：缺失业务能力的独立开发
- **范围**：资金/结算/提现/分账展示（仅 Provider 来源）、CMS/公告/工单/集成/全局配置、发票、自动审核/审批规则。
- **前置**：逐项 Decision Request；Provider 能力未获批保持 DISABLED。
- **验收**：不触碰 invariant；财务 append-only；未批准能力标 DISABLED；全量门禁 + 人工验收。

---

## 13. 特别技术审查（10 项）

1. **Tailwind → 纯 CSS**：正式项目无 Tailwind 且明确不引入。方案=以 `globals.css` CSS 变量为真源，补齐缺失组件类，JSX 用现有/新增 class 表达。**已完成 token 层**，剩余类转写工作量中等。
2. **React Router → App Router**：旧 `<Routes>/<Navigate>/useNavigate/useParams` 改为文件路由 `app/**/page.tsx` + `next/navigation`；`/platform/*` 用 `platform/layout.tsx` 做身份校验；`/dashboard/*` 用 middleware（UX）+ 服务端 SessionGuard（安全边界）双层。
3. **Shell 适配双端权限**：正式已有 `platform-shell`（按 `permissions` 门控）+ `merchant-shell`（locked 项）**物理分离**，优于旧 UI 单 Shell 靠 `mode` 切换。建议保持分离，不合并。
4. **React 18 → 19 兼容**：旧组件多为函数组件 + hooks，兼容良好；注意 `useDB`（Zustand）改为正式 API 数据层（SWR/TanStack Query 或自研），`findDOMNode` 等 React 19 移除的 API 未发现使用。
5. **SSR/客户端/localStorage/createPortal**：正式 24 页中 23 页已 `"use client"`；`localStorage`（gcos-theme）已在根 layout 用 inline script + `suppressHydrationWarning` 处理；旧 `createPortal`（GeoCard）改条件渲染；review token 的 `replaceState` 在 effect 内执行；避免 SSR 访问 `window`。
6. **Recharts 是否引入**：**不建议**。正式栈已明确不引入 recharts，且未安装。方案=用自绘 SVG 折线/柱/饼图（沿用 CSS 变量配色），零新依赖、SSR 安全。若产品强需交互图表，须先评估依赖引入决策（当前 `OPEN_DECISION`）。
7. **图标/字体/图片/动画**：图标=扩充 `icons.tsx` 自绘 SVG（22→所需数量），不用 lucide；字体=沿用系统 Inter 栈（来源 `UNKNOWN`）；图片=logo.svg 放 `public/`，商品封面旧为运行时 SVG data URI，正式用占位或正式文件；动画=补齐 fade-in/按压/reduce-motion 到 CSS。
|  |  |  |
| --- | --- | --- |
8. **Mock 数据清除与 API 替换**：旧 `seed.ts`/`seed-data.mjs`（12 商户等）**一律不迁**。所有页面数据源改为正式 API（`platform-api`/`order-api`/`auth-api`）；删除任何兜底常量（如 `|| 88`）；验收时以「无 seed、无兜底数字」为硬标准。
9. **多语言官网 vs 后台多语言**：官网 5 语言（zh/en/ja/ko/zh-TW）是静态营销内容，后台为运营工具。建议**分开处理**：官网走 `public/site/` 静态或多语言静态路由；后台暂不强制多语言（正式现状为中文）。是否统一 i18n 策略为 `OPEN_DECISION`。
10. **买家公开店铺 vs 商户后台路由边界**：正式已清晰分离——公开侧 `/s/[slug]` + `/public/*`（无 Session，靠 slug/access token）；后台 `/dashboard/*`（Session + tenant + middleware UX guard）。建议保持此边界，不迁旧 UI「同 SPA 内靠 Guard 切换」的模式。

---

## 14. Git 与工作区终态（现场核对）

| 项 | 实际值 |
|---|---|
| HEAD | `0bb091ce299652446e11eb6df0b70a39db4786b8` |
| 稳定 Tag | `v0.5.0-mvp041-platform-admin` → `0bb091c...`（一致） |
| 全部 Tag（5） | `v0.2.0-mvp02-store`→`b979fb6d…`；`v0.3.0-mvp02-products-files`→`0a62fbb0…`；`v0.3.1-mvp021-file-security`→`90e90576…`；`v0.4.0-mvp03-orders-delivery`→`a5123d6e…`；`v0.5.0-mvp041-platform-admin`→`0bb091c…` |
| 工作区状态 | 本轮前：`GCOS_OLD_UI_FORENSIC_REPORT.md`、`screenshots/*.html`、`screenshots/public/` 为 untracked；本轮仅新增本文件 |
| Git 写操作 | **无**：未 commit / tag / push / 改历史 |

---

## 15. 所有 UNKNOWN 与 OPEN_DECISION

### UNKNOWN（证据不足）
1. 正式订单 `customer_order` / `order_item` 是否含 `buyer_country` 字段——影响平台国家来源下钻是否可行（需查 0006 DDL 或运行期数据；本轮未逐字段核对）。
2. 正式项目是否真实存在 `POST /auth/password`（旧 UI 有 `changePassword`）——Controller 清单仅列 register/login/logout/me（`§5.2` 标注）。
3. 正式退款端点（退款申请/处理）完整性——影响 `/merchant/refunds` 映射。
4. 旧 UI 中无 onClick 的按钮（如商户总览「导出」）是否为未完成功能——按纯展示归类。
5. 旧 `merchant/More.tsx` 的 `PaymentConfig/ApiKeys/Webhooks`、`More2.tsx` 的 `MerchantRisk`、`platform/Generic.tsx` 是否有其它入口或死代码。
6. 旧 `types.ts` 定义 7 种 Role，但登录仅 ADM-01/M-1001——细粒度角色是否实际可用。
7. Inter 字体来源（本地文件/CDN/系统）——无本地字体与 CDN 引用。
8. 旧 `server/.env` 是否曾配置真实凭证（本轮未读取明文，避免泄露）。
9. 6 张截图是否与当前实现逐张一致（仅登记资源，未做像素级比对）。

### OPEN_DECISION（需创始人/架构/法务/合规决策）
1. 设计 Token 落地形式：维持现有 CSS 变量方案（推荐）还是引入 Tailwind——**当前无 Tailwind，建议维持 CSS 变量**。
2. storefront 装修数据契约落点：前端类型 / `packages/contracts` / API DTO。
3. 加密审核预览链接是否纳入正式 GCOS（HMAC+短时效+分级审计+超级管理员免审计逻辑与正式 RBAC 对齐）。
4. 角色管理边界：MVP-04.1 曾禁止改角色管理，是否放行 `/platform/accounts`；OWNER 生命周期继续用 0009 受控函数。
5. 套餐变更/通知/调账/平台介入等 op 是否触碰资金流/租户边界/定价 invariant——逐项 Decision Request。
6. 资金相关页面是否仅保留 Provider 来源状态展示（推荐）——涉及 invariant 6/7/8。
7. ApiKey/SMTP/LLM 密钥管理规范（一次性回显、脱敏、仅服务端）——安全决策。
8. 多语言策略：官网与后台是否分离 i18n；5 语言静态站托管方式。
9. 是否引入交互图表库（recharts 等）——当前建议自绘 SVG、零新依赖。
10. KYC/制裁筛查/AML 的合规边界与材料处理规范（Trust/Safety SOP）。
11. 法律 6 文档内容是否可直接作为正式法律页内容源（法务复核）。
12. CMS/公告/工单/发票等新增业务是否纳入本路线图及优先级。

---

## 16. 完成标准（实际核查数据）

| 指标 | 实际值 |
|---|---|
| 实际核查的前端路由数量 | **24 page.tsx + 2 layout + 1 route.ts**（`apps/web/src/app/**`） |
| 实际核查的 API 数量 | **10 Controller / 41 端点**（`apps/api/src/**/*.controller.ts`） |
| 实际核查的数据库 Migration 数量 | **10 up + 10 down（全配对），17 张业务表，3 个枚举** |
| 实际核查的共享包 | 3（contracts / shared / scan-core） |
| 实际核查的测试文件 | 18 个 `*.test.ts` + 验收资料（M1A/M1A2 报告、RELEASE_ACCEPTANCE_POLICY） |
| 旧 UI 后台路由数 | **53**（平台 34 + 商户 19，源码实测） |
| **53 条后台路由映射覆盖率** | **53/53 = 100%**（EXISTING 0 / PARTIAL 14 / MISSING 25 / BLOCKED 14） |
| 买家端映射覆盖率 | 5/5 = 100%（EXISTING 0 / PARTIAL 2 / MISSING 2 / BLOCKED 1） |
| 建站器映射覆盖率 | 1/1 = 100%（MISSING 1） |
| 营销官网映射覆盖率 | 1/1 = 100%（MISSING 1，含 57 HTML） |
| 不可确认内容 | 9 项 UNKNOWN + 12 项 OPEN_DECISION（见 §15） |
| 文件实际路径 | `/workspace/docs/GCOS_UI_MIGRATION_MATRIX.md` |

**本轮未写业务代码、未创建 Migration、未修改任何现有正式项目文件、未改动冻结文档/PRD v2.2/M1-A.2 状态、未执行任何 Git 写操作。等待创始人审查。**

*文档结束。*
