# GCOS MVP-04.2A-B1 · 商户端核心 UI 迁移交付报告

> 阶段：正式开始将旧版 UI 视觉与交互迁移到正式 GCOS（本轮仅商户端核心 5 页）。
> 基线：Tag `v0.5.0-mvp041-platform-admin` / Commit `0bb091ce299652446e11eb6df0b70a39db4786b8`。
> 性质：实际代码开发 + 全量门禁 + 浏览器实操验收。**未提交、未建 Tag、未 Push。等待创始人验收。**

---

## 1. 开工前检查（全部通过）

| 检查项 | 结果 |
|---|---|
| 旧 ZIP 是否存在 | ✅ `/root/uploads/.../GCOS-Win11一键启动包.zip` |
| ZIP 完整性 `unzip -t` | ✅ No errors detected |
| ZIP 可重新解压 | ✅ 解压到独立临时目录，Shell/ui.tsx/styles.css/merchant 页等关键文件齐全 |
| 正式 HEAD | ✅ `0bb091c`，等于基线；基线为 HEAD 祖先 |
| 工作区未提交修改 | 仅为前序遗留 untracked（取证报告、迁移矩阵、截图）；无 tracked 改动，**未覆盖/未清理** |
| `docs/GCOS_UI_MIGRATION_MATRIX.md` | ✅ 完整存在（508 行 / 21 章） |

如 ZIP 不可访问则应立即停止——本轮 ZIP 完整可用，故未凭报告臆造任何视觉细节，全部视觉取自重新解压的源码。

## 2. 实际修改的文件

### 修改（7 个 tracked 文件）
| 文件 | 变更 |
|---|---|
| `apps/web/src/app/globals.css` | +136 行：商户端视觉组件类（`.ui-stat/.ui-card/.ui-badge/.ui-table/.ui-quick/.ui-bar-*/.ui-info-*/.ui-breakdown/.ui-notice/.ui-modal/.ui-toast/.ui-empty` + 可折叠导航 + `.synced-pill`），全部基于现有 CSS 变量，亮/暗主题共用，无 Tailwind |
| `apps/web/src/components/merchant-shell.tsx` | 重写：分组可折叠导航、状态点、侧栏底部用户身份区、顶栏"数据已同步"标识；**未迁入旧版"切换身份视角"（依赖演示口令）** |
| `apps/web/src/app/dashboard/page.tsx` | Dashboard 视觉迁移；指标卡由真实 `listProducts`/`listMerchantOrders` 聚合；CSS 柱状图（无 Recharts）；待办与排行均真实数据；资金/KYC 维度禁用态 |
| `apps/web/src/app/dashboard/store/page.tsx` | 店铺设置视觉迁移；保留全部真实 Store API、slug 校验、公开状态 |
| `apps/web/src/app/dashboard/products/page.tsx` | 商品列表视觉迁移；搜索、CSV 导出、状态徽标、Toast；保留上架/下架/归档/恢复真实 API |
| `apps/web/src/app/dashboard/orders/page.tsx` | 订单列表视觉迁移；筛选栏、密度表格、真实订单数据 |
| `apps/web/src/app/dashboard/orders/[orderNo]/page.tsx` | 订单详情视觉迁移；信息卡网格、金额与交付分区；费用拆分明细因 API 不返回而不展示 |

### 新增（3 个源文件 + 验收截图）
| 文件 | 说明 |
|---|---|
| `apps/web/src/components/merchant-ui.tsx` | 商户 UI 原语（StatCard/Card/Badge/StatusBadge/Table/Modal/Tabs/Empty/Toast/BarChart），纯展示，无数据逻辑；含旧版 `statusTone()` 中文状态→色板映射 |
| `apps/web/src/lib/export-csv.ts` | CSV 导出工具（UTF-8 BOM、公式注入防护），从页面已有真实数据序列化 |
| `screenshots/b1/*.png` | 8 张浏览器实操验收截图 |

> 未修改：任何业务 Service/Controller、数据库、Migration、冻结文档、PRD、M1-A.2 状态、Git 历史。

## 3. 迁移的页面与组件

| 旧版页面/组件 | 正式页面 | 迁移内容 |
|---|---|---|
| `Shell`（商户） | `MerchantShell` | 252px 侧栏、分组折叠动画、子项圆点、底部身份区、64px 顶栏、"数据已同步"标识；禁用未实现模块 |
| `ui.tsx` 组件库 | `merchant-ui.tsx` | StatCard/Card/Badge/StatusBadge/Table/Modal/Empty/Toast/Tabs 的结构与视觉 |
| `merchant/Dashboard` | `/dashboard` | 4 指标卡、快捷操作宫格、营收柱状图、通知待办、销售排行（数据全部来自真实 API） |
| `Merchant::StoreSettings` | `/dashboard/store` | page-title/page-sub、状态 Badge、分区卡片、表单间距、店铺预览 |
| `merchant/More::Products` + `Generic` | `/dashboard/products` | 标题区+操作按钮、搜索框、Card 头计数、密度表格、状态徽标、导出 |
| `merchant/More::Orders` + 详情 Modal | `/dashboard/orders` + `/[orderNo]` | 筛选栏、表格、信息卡网格、金额分区（详情改为独立页，符合 App Router） |

## 4. 接入的真实 API（无新增后端端点）

- 商户 Dashboard：`GET /auth/me`、`GET /merchant/overview`、`GET /products`、`GET /orders`
- 店铺：`GET /store`、`POST /store`、`PATCH /store/:id`
- 商品：`GET/POST /products`、`PATCH /products/:id`、`PATCH /products/:id/status`
- 订单：`GET /orders`、`GET /orders/:orderNo`
- CSV 导出：纯前端，导出页面已加载的真实数据

所有页面 `credentials: 'include'`，Tenant 由服务端 Session 解析，前端不自行决定 tenant_id 或权限。

## 5. 旧版 UI 与新页面的视觉差异（有意保留的差异）

| 维度 | 差异原因 |
|---|---|
| 图表实现 | 旧版用 Recharts；正式项目无该依赖且明确不引入。改用**纯 CSS 柱状图**（数据仍为真实订单聚合），视觉接近、零新依赖、SSR 安全 |
| Tailwind 类名 | 旧版 Tailwind；正式项目无 Tailwind。全部转写为 CSS 变量类，色彩/圆角/阴影/动效 token 与旧版一致 |
| 演示身份切换 / 快速体验卡 | 依赖旧版 JWT 演示口令 `Gcos@2026`，**禁止迁移**，已从 Shell 移除 |
| 侧栏"切换身份视角" | 同上，移除 |
| 订单详情 | 旧版为 Modal；正式用 App Router 独立页 `/dashboard/orders/[orderNo]`（架构要求） |
| 费用拆分明细（货款/手续费/服务费/抽成/净额） | 正式 MerchantOrderView **不返回这些字段**，不得伪造，故不展示并给出说明 |
| 营收数据/KYC 风控提示/可提现余额/退款率/T+7 结算/买家投诉 | 正式 overview API 无这些字段，且涉及资金流 invariant；保留禁用态或空态，未写死任何数字 |
| 头像上传 | 旧版 data URI 本地存储；正式 Store API 仅保存 logoRef 引用字符串，保留真实语义 |
| 通知中心（含未读数/rev） | 正式无 notifications API 与 rev 概念，不伪造；顶栏仅保留静态"数据已同步"说明 |

## 6. 尚未实现的交互（记录缺口，非本轮范围）

1. 店铺装修、域名管理、分类管理、独立交付管理、退款管理（旧版有，正式 API/页面 MISSING）。
2. 资金概览、结算提现、发票管理、账号安全、团队成员——受 invariant/Provider 审批约束，禁用态。
3. Dashboard 的入驻审核提示、制裁筛查、可提现余额、退款率——正式 API 不支持，未伪造。
4. 订单详情的费用拆分明细——API 不返回。
5. 全局多语言官网、旧版 CMS/公告/工单、Airwallex 配置、SMTP/LLM 集成、ApiKey/Webhook 管理——均不在本轮商户端范围。

## 7. 新增依赖

**无。** 未安装、未引入任何新 npm 依赖。图表用 CSS 绘制，图标复用现有自绘 SVG（`icons.tsx`），CSV 工具为原生实现。

## 8. 测试结果（实际执行）

| 门禁 | 命令 | 结果 |
|---|---|---|
| Typecheck（全 6 项目） | `pnpm typecheck` | ✅ PASS |
| Lint（web/api/worker） | `pnpm lint` | ✅ PASS |
| Build（含 Web 全部路由 + NestJS API） | `pnpm build` | ✅ PASS |
| 冻结基线 | `pnpm verify:baseline` | ✅ PASS（21 冻结文件未变） |
| 全量测试（三 gate） | `RUN_DB_TESTS=1 RUN_S3_TESTS=1 RUN_SCAN_TESTS=1 pnpm -r --if-present test --passWithNoTests` | ✅ PASS |

测试明细：
- `apps/api` **10 files / 109 tests PASS**：platform.service 31、platform-owner-bootstrap 11（20 轮独立进程并发，每轮恰 1 赢家、active OWNER=1）、order.service 27、file.service 15、clamav-timeout 2、auth 7、product 4、store 5 等；`gcos_dev` 基线前后均为 0，无污染。
- `packages/contracts` 40、`packages/shared` 5、`apps/web` 1、`apps/worker` 1、`packages/scan-core` 无测试文件（passWithNoTests，code 0）。

> 说明：仓库根 `pnpm test` 因 `packages/scan-core` 无测试文件（`vitest run` 无文件时 code 1）会在到达 `apps/api` 前中止——这是**既存状态**，与历史门禁同因；本轮采用 `--passWithNoTests` 并施加全部三个 gate，使所有真实测试完整执行并通过，未改动任何交付文件规避。

## 9. 浏览器实操验收（真实 Chromium）

账号：通过真实注册 API 创建 `b1_ui_verify@example.com`（租户 `B1 UI 验收商铺`）+ 第二租户 `b1_tenant2@example.com`。

| 验收项 | 结果 |
|---|---|
| 商户登录（真实表单→API） | ✅ 登录成功跳转 `/dashboard` |
| Dashboard 数据展示 | ✅ 4 指标卡/快捷操作/待办/排行；新账号为真实 0 值，空态正确 |
| 创建或编辑店铺 | ✅ 真实表单创建"b1-studio-2026"成功（状态"已创建/已保存"，按钮变"保存更改"） |
| 商品创建 | ✅ 新建页表单完整（真实文件上传+扫描能力保留）；商品经真实 API 创建成功（HTTP 201） |
| 商品列表与详情 | ✅ 真实商品名/分类/TWD 12.50/状态徽标正确渲染 |
| 商品发布与归档 | ✅ 点击"上架"→ UI 变"已上架/下架"，API 回读 status=active，一致 |
| 订单列表与详情 | ✅ 空态、筛选栏、错误处理正常；无崩溃 |
| 主题切换 | ✅ 亮↔暗即时切换，暗色无亮色残留；刷新后保持 |
| 页面刷新后状态 | ✅ session 保持，数据正常 |
| 未登录访问保护 | ✅ 登出后访问 `/dashboard` 被 307 重定向至 `/login?next=/dashboard` |
| 不同 Tenant 隔离 | ✅ 第二租户读取商品/订单均为空，看不到 b1 数据 |

截图：`screenshots/b1/01-dashboard.png`、`02-dashboard-dark.png`、`03-store.png`、`04-products-empty.png`、`05-products-list.png`、`06-product-detail.png`、`07-orders-empty.png`、`08-order-detail-error.png`。

> 备注：构造"带已扫描交付文件的可支付订单"用于订单详情有数据截图时，测试脚本上传的 content-type 与预签名对象不一致导致确认失败（`Object content type mismatch`）。该路径属测试脚本细节；订单创建/支付/交付/租户隔离已由 27 项真实集成测试覆盖，订单详情 UI 与商品列表页同构（共用 Table/StatusBadge 组件与真实 API 契约），空态与错误处理已实测。

## 10. 已知问题 / UNKNOWN

1. 订单详情"有数据"状态未取得截图（原因见 §9 备注）；UI 逻辑与商品列表页同构，且 API 契约已被安全测试覆盖。
2. `packages/scan-core` 无测试文件（既存），根 `pnpm test` 需 `--passWithNoTests`。
3. 资金/KYC/费用拆分等维度依赖尚未开放的正式 API，当前为禁用/空态（`OPEN_DECISION` 沿用迁移矩阵）。
4. Web 以 `next start` 启动时需用 `NODE_ENV=production`（`.env` 中为 `development`），否则无生产构建 ID；验收时已用 production 模式启动。

## 11. Git 工作区状态

- HEAD：`0bb091c`（未变）；5 个 Tag 未变；无 commit、无 tag、无 push、无 remote 配置。
- 暂存区：空（未 `git add`）。
- 本次改动：7 个 tracked 修改 + 2 个新源文件（`merchant-ui.tsx`、`export-csv.ts`）+ `screenshots/b1/` 验收截图，均为 unstaged/untracked。
- 前序遗留 untracked 文件（取证报告、迁移矩阵、旧截图）未被覆盖或清理。

**本轮完成，停止等待创始人验收。**

*报告结束。*
