# GCOS 全局开发进度盘点报告 · Founder Development Audit

**任务编号：** GCOS-FOUNDER-PROGRESS-AUDIT-01
**任务性质：** 全局产品进度盘点 / 只读审计（READ ONLY）
**审计基线日期：** 代码与 Git 快照截至 HEAD `7fe3b05fd687a742260c93d39062db964fee8881`（`main` 分支）
**报告生成：** 2026-11-24
**方法声明：** 本报告全部结论来自对实际源码、Migration、测试文件、Git 对象与正式文档的**当场只读核对**，不采信历史交付报告中的"完成"声明作为事实来源；历史报告仅用于交叉验证。凡证据不足处一律标记 `NEEDS CONFIRMATION`。本次审计**未修改任何源码、测试、Migration、数据库、配置、PRD、文档或 Git 历史，未 Commit/Tag/Push/Reset/Rebase/Checkout，未运行任何会改变状态的操作，未连接生产数据库**。

---

## 1. 创始人摘要（一句话版）

> **GCOS 目前是一个"商户侧 + 建站 + 数字商品 Mock 交易"的工程原型：身份/租户/店铺/商品/文件安全/订单交付/平台后台/可视化建站与公开网站这一条纵向窄线已能端到端跑通（用模拟支付），但 PRD 定义的 21 个模块中，真实支付、退款对账、财务账本、订阅计费、商户准入 KYC、买家规范结账、定制服务、通知、风控客服等商业闭环核心尚未落地——距离真实商业运营还差"钱、合规、服务、增长"四座大山，当前不能称为可上线的商业化产品。**

用不懂技术的话说：**地基和"店面 + 货架 + 收银台（假钞演练）"盖好了，可以演示怎么开店、上架、下单、交付；但真钱结算、退款、 Financial 账本、平台收费、身份验证、客服风控这些"真正做生意"的部分还没接上，买家侧体验也只是最简版。**

---

## 2. 当前正式 PRD 版本及完整性

### 2.1 主基线（唯一有效）

| 项目 | 事实（含证据） |
|---|---|
| 正式主文档 | `01_PRD/GCOS_Core_Product_Production_PRD_v2.2.docx`（84 页完整整合版） |
| AI 全文检索版 | `01_PRD/GCOS_Core_Product_Production_PRD_v2.2.md`（235,536 字节，含表格，由上述 DOCX 抽取） |
| 版本 | **v2.2｜完整整合版／当前基线**，版本日期 2026-11-21 |
| 定位声明 | PRD 第 0.1 节明确："v2.2 以完整 v2.1（69 页）为详细基线，完整保留其 30 个主体章节、全部需求编号、附录 A–E，并追加附录 F–N"；"GCOS v2.2 FULL 是当前唯一工作基线" |
| 结构 | 21 个产品模块、136 条需求（P0 102 / P1 34）、6 条 P0 纵向流程、附录 A–N（Provider B 资金流、Creator Payout、FX、Growth、Trust & Safety、LTP、AI 开发治理等） |
| 权威依据 | `AGENTS.md` 与 `MANIFEST.txt` 均将 v2.2 列为"唯一正式主需求基线" |

### 2.2 配套正式规格（属于 PRD 体系，独立成文）

- `02_PROVIDER_MONEY_FLOW/Airwallex_Platform_Merchant_Money_Flow_Spec_v1.0.docx/.md`
- `03_GROWTH_OPERATIONS/GCOS_Growth_Operations_Spec_v1.0.docx/.md`
- `04_TRUST_SAFETY/GCOS_Trust_Safety_Copyright_SOP_v1.0.docx/.md`

### 2.3 完整性判断（关键结论）

- **PRD v2.2 是"完整产品蓝图"，不是"仅描述当前实现范围的基线"。** 它定义了从注册到真实资金结算、退款争议、财务对账、全球化合规、增长运营的完整端到端生产级产品。当前实现只覆盖了它 P0 范围中的一个子集。这一点必须明确：**不能用"我们按 PRD v2.2 开发"来暗示 PRD 已完成。**
- **是否存在多个版本冲突？** 有历史版本但**无有效冲突**：`08_ARCHIVE/GCOS_PRD_v2.1_original_reference.docx`、`GCOS_v2.2_earlier_concise_revision_not_master.docx` 均在归档区，`README_ARCHIVE.md` 明确"精简稿/旧版不得当作主基线"，不构成并行有效版本。
- **是否存在未合并进正式 PRD 的补充需求？** 三份配套规格（资金流/Growth/Trust&Safety）是 PRD 正文明确引用的独立规格，属同一需求体系，不属于"游离的未合并需求"。未发现其他来源的、声称是需求但不在 PRD 体系的补充文档。
- **需求下沉规则：** v2.2 第 0.3 节优先级覆盖矩阵将大量 v2.1 的 `[P0]` 标签降级为 P0.5/P1/P2（如自订域名、高级 CMS、按量计费、完整里程碑）。**降级不等于删除**——需求 ID 保留，但实施阶段后移。评估完成度时必须按覆盖后的优先级，而非正文旧标签。

---

## 3. 设计 / 架构文档盘点

| 文档 | 主题 | 状态判定（依据） |
|---|---|---|
| `docs/01_PRODUCT_MAP.md`、`02_REQUIREMENT_TRACEABILITY.md` | M0 产品地图与 136 条需求追溯 | 已冻结/已批准（M0 基线，冻结校验通过） |
| `docs/03_ARCHITECTURE.md`、`13_ARCHITECTURE_DECISIONS.md`、`14_DATA_AND_EVENT_FLOW.md` | M0 架构与 ADR | 已冻结设计；描述的目标架构**远大于**当前实现（含 outbox、事件总线、Provider adapter、ledger） |
| `docs/19_M0_FINAL_FREEZE_REVIEW.md`、`GCOS_M0_BASELINE_MANIFEST.md` | M0 冻结评审与基线清单 | 已冻结 |
| `docs/M1A1_CLOSURE_RECORD.md`、`M1A1_PROGRESS_REPORT.md` | M1-A.1 工程基础 | 已关闭（工程脚手架：health、money、ulid、契约骨架） |
| `docs/M1A2_ENGINEERING_PLAN.md`、`M1A2_TA101_*` | M1-A.2 状态机/数据事件流工程 | **已批准设计但大部分未实现**；`M1A2_TA101_CONDITIONAL_REVISION_REPORT.md` 记录条件性修订与创始人决策表；OPEN-M1A2-02 仍开放 |
| `docs/GCOS_WEBSITE_BUILDER_W0_DESIGN.md` | Website Builder 架构设计 | 已批准并冻结（W1 归档时原样归档） |
| `docs/GCOS_WEBSITE_BUILDER_W1_A/B/C_DELIVERY_REPORT.md` | W1 交付记录 | 已交付；W1-A/B/C 已归档（Tag `v0.6.0`） |
| `docs/02_PROVIDER_MONEY_FLOW`、`09_MONEY_FLOW_B_PATH.md` | B 路径资金流设计 | 已批准设计、**代码未实现**（Provider 能力默认 DISABLED） |
| `07_ENGINEERING/OPEN_DECISIONS_REGISTER.md`、`docs/12_OPEN_DECISIONS.md` | 20 项待决事项（EXT-001~012 / BASE-001~008） | 未决；`NEEDS CONFIRMATION`（创始人/法务/Provider 责任） |
| `06_AI_PROMPTS/*` | M0–M8 各阶段开发提示词 | 历史讨论/开发指令，非需求基线与设计决策 |

**区分结论：**
- **已冻结设计：** M0 架构、M1-A.1 基线、PRD v2.2、Website Builder W0。
- **已批准但未开发：** M1-A.2 的事件/outbox/状态机细化、Provider B 路径资金流、Creator Payout Center、FX 完整规格。
- **尚未批准 / 仅讨论：** 首发 corridor、费率、币种、签约主体等 20 项（详见第 13 节）。

---

## 4. 实际源码、API 与数据库核对

### 4.1 源码与真实 API（当场读 Controller 路由 + Service 方法）

| 模块 | 真实端点（已实现） | 认证 | 证据文件 |
|---|---|---|---|
| 身份 Auth | `POST /auth/register`、`/auth/login`、`/auth/logout`、`GET /auth/me` | 注册登录匿名，其余 SessionGuard | `apps/api/src/auth/auth.controller.ts` |
| 商户 Merchant | `GET /merchant/overview`、`GET|PATCH /merchant/profile` | SessionGuard | `apps/api/src/merchant/merchant.controller.ts` |
| 店铺 Store | `GET|POST /store`、`PATCH /store/:id` | SessionGuard | `apps/api/src/store/store.controller.ts` |
| 商品 Product | `GET /products`、`GET /products/:id`、`POST /products`、`PATCH /products/:id`、`PATCH /products/:id/status` | SessionGuard | `apps/api/src/product/product.controller.ts` |
| 订单（商户） | `GET /orders`、`GET /orders/:orderNo` | SessionGuard | `apps/api/src/order/order.controller.ts` |
| 公开交易（买家，匿名） | `GET /public/stores/:slug`、`.../products`、`.../products/:id`、`POST /public/orders`、`POST /public/orders/:orderNo/pay`（**Mock 支付**）、`/query`、`/download-url` | 匿名（order_no + access_token） | `apps/api/src/order/public-order.controller.ts` |
| 文件 File | `POST /files/upload-intent`、`POST /files/:id/confirm`、`GET /files`、`GET /files/:id`、`GET /files/:id/download-url`、`POST /files/:id/rescan` | SessionGuard | `apps/api/src/files/file.controller.ts` |
| 平台 Admin | `POST /platform/auth/login`；`GET /platform/dashboard|merchants|merchants/:id|stores|products|orders|audit`、`POST /platform/merchants/:id/status` | PlatformGuard + 权限位 | `apps/api/src/platform/platform.controller.ts`、`platform-auth.controller.ts` |
| Website（商户） | `GET|POST /website`、`PATCH /website/:id`、页面 CRUD、`PATCH .../draft`、`GET|POST .../publish`、`POST .../unpublish`、`POST .../rollback`、`GET .../releases` | SessionGuard | `apps/api/src/website/website.controller.ts` |
| 公开网站（匿名） | `GET /public/websites/:slug`、`GET /public/websites/:slug/images/:fileId` | 匿名 | `apps/api/src/website/public-website.controller.ts` |
| 健康 | `GET /health/live`、`/health/ready` | 匿名 | `apps/api/src/health/health.controller.ts` |

### 4.2 明确不存在的后端能力（全库无实现代码）

支付 intent/charge/**真实 refund**/webhook 接收、任何真实 Provider（Airwallex/Stripe/Adyen/PayPal）SDK 或 HTTP 调用、connected account/payout；购物车 Cart、报价 Quote、Checkout 编排、FX 报价；定制服务委托/service order/milestone；独立买家账户；通知 Notification/邮件/SMTP；订阅 Subscription/计费 Billing；客服 Support/工单；全球市场准入 geo/国家费率；多语言 i18n；开放 API/插件/出站 webhook。

> **支付真相（决定性证据）：** 唯一"支付"端点 `OrderService.mockPay`（`apps/api/src/order/order.service.ts`，约 L356–L428）只是用数据库 CAS + 行锁把 `customer_order.status` 改为 `paid` 并生成交付权益；`is_mock_payment` 恒为 `TRUE`；生产环境由 `mockPaymentAllowed()` 禁用（约 L24–L30）。全程**无外部资金调用、无 Provider adapter、无退款分录、无财务账本**。

### 4.3 数据库（逐 Migration 核对，共 24 张业务/系统表）

| Migration | 建表 | 说明 |
|---|---|---|
| 0001 | `app_user`、`app_session`、`tenant`、`membership`、`merchant_profile` | 身份/租户根基；`gcos_app` 为 `NOSUPERUSER NOBYPASSRLS`（约 L14）；`gcos_tenant_id()` 从 `current_setting` 取上下文（约 L82–90） |
| 0002 | `store` | 店铺，`tenant_id` + slug |
| 0003 | `file_object` | 私有文件对象 |
| 0004 | `product` | 商品，`amount_minor`/`pricing_currency`/数字文件引用 |
| 0005 | `scan_result` | 病毒扫描结果、不可变最终对象 |
| 0006 | `customer_order`、`order_item`、`delivery_entitlement`、`order_access`、`public_store_index` | 订单/交付；`is_mock_payment`；无 buyer 账户表 |
| 0007 | `platform_role`、`platform_session`、`platform_audit_log` | 平台后台；仅经 SECURITY DEFINER 函数访问；审计表 append-only |
| 0008–0010 | 无新表 | 平台 owner 唯一性/生命周期/审计身份（索引、函数、列） |
| 0011 | `website`、`website_page`、`website_theme`、`website_version`、`website_release`、`website_publish`、`public_website_index` | Website Builder；`website_version/release` 不可变 + `gcos_website_immutable_guard()` 触发器（约 L314–331） |
| 0012 | 无新表 | 回收 `gcos_app` 对 `public_website_index` 的写权限，仅保留 SELECT |

**租户隔离/RLS：** 16 张业务表 `ENABLE + FORCE RLS`，策略统一 `tenant_id = gcos_tenant_id()`；复合外键 `(business_id, tenant_id)` 纵深防御；跨租户读取封装在 `SECURITY DEFINER` + 固定 `search_path` 函数中。**安全实现是本项目质量较高的部分。**

**仅在 PRD 规划、Migration 中完全无表的实体：** 支付交易/payment intent、退款 refund、争议 dispute、财务账本 ledger、订阅 subscription、购物车 cart、报价 quote、委托服务/milestone、通知 notification、客服工单、邮件记录、webhook 事件、地区/国家费率 geo policy、KYC/onboarding、买家账户（仅 `buyer_email` 字段 + `order_access`）、广告（且被产品不变量禁止）、模板市场 template。

### 4.4 前端页面（真实存在的路由）

- **公开/认证：** `/`、`/login`、`/register`、`/platform/login`
- **买家窄线：** `/s/[slug]`（公开店铺）、`/s/[slug]/products/[id]`、`/checkout/[slug]/[productId]`、`/pay/[orderNo]`（模拟支付）、`/order/[orderNo]`、`/w/[slug]`（公开网站）
- **商户后台：** `/dashboard`、`/dashboard/store`、`/dashboard/website`（编辑器）、`/dashboard/products`（含增删改）、`/dashboard/orders`、`/dashboard/files`、`/dashboard/settings`
- **平台 Admin：** `/platform`、`/platform/merchants`（含详情）、`/platform/stores`、`/platform/products`、`/platform/orders`、`/platform/audit`
- 页面经 `lib/*-api.ts` 用 `fetch('/api/v1/...')` 调真实 API（`apps/web/src/app`、`apps/web/src/lib`）。`merchant-shell.tsx` 多处导航标 `locked`（账单/团队/财务等未开放）。

**前端明确缺口：** 官方营销站（定价/文档/legal）、独立 `/products` 浏览、`/cart`、买家中心 `/account`、服务咨询页、onboarding/KYB 表单、billing 订阅页、team 成员页——均不存在。

### 4.5 Worker

`apps/worker/src/worker.ts` 只有两个 BullMQ worker：`m1a1-health`（探针 no-op）与 `gcos-file-scan`（真实文件病毒扫描：ClamAV + MinIO + PG）。**无订单编排、支付、退款、通知、财务、计量任务。**

---

## 5. GCOS 完整产品模块地图（按正式 PRD 21 模块 + 任务 A–J 方向）

> 状态前缀：**【PRD-P0/P1】**=PRD 原始优先级（已按 0.3 覆盖矩阵解释）；**已实现?**=当前代码事实。模块状态用第 6 节枚举。

| # | 模块（PRD / 任务方向） | PRD 优先级 | 已实现程度 | 判定依据 |
|---|---|---|---|---|
| 1 | 身份与账户 identity（A） | P0 | PARTIAL（注册/登录/Session 有；MFA、邮箱验证、资料变更、限制申诉缺） | 0001 + auth controller |
| 2 | 多租户与团队 tenant（A） | P0 | PARTIAL（租户/Membership/RLS 有；邀请、团队管理、组织状态、导出缺） | 0001 |
| 3 | 商户准入 onboarding（A/G） | P0 | NOT STARTED（无 form、无审核工作流、无 Provider onboarding 状态、无 KYC/KYB） | 无表无码 |
| 4 | 店铺与建站 store（B/C） | P0+P0.5 | PARTIAL（基础店铺 + Website Builder 强；自定义域名/多套模板市场缺） | 0002/0011 + web |
| 5 | 商品与目录 catalog（B/D） | P0+P0.5 | PARTIAL（数字商品 CRUD/上下架有；委托服务表单、高级 Schema、版本审计弱） | 0004 |
| 6 | 买家结账 checkout（E） | P0 | PARTIAL（简化下单有；购物车、Quote、费用主价披露、FX 快照缺） | public-order |
| 7 | 订单与履约 order（D/E） | P0 | PARTIAL（订单快照/状态/数字交付有；委托三态、里程碑、队列编排缺） | 0006 + order |
| 8 | 费用与费率 fee（F/H） | P0 | NOT STARTED（四类费用、买家费、抽成、精度、命中、冲回全无代码/表） | 无表无码 |
| 9 | 支付与 Provider payment（F） | P0 | PARTIAL（仅 Mock；B 路径 Adapter/Intent/幂等/Webhook/Live Gate 全缺） | mockPay only |
| 10 | 财务与对账 finance（F/I） | P0 | NOT STARTED（不可变账本、收入确认、三方对账、差异工单全缺） | 无表无码 |
| 11 | SaaS 订阅 subscription（H） | P0 部分 | NOT STARTED（无套餐、entitlement、订阅生命周期、Mock Invoice） | 无表无码 |
| 12 | 资源计量 usage（H） | P0 基础 | NOT STARTED（连 P0 的不可变 UsageEvent 扩展点都无表） | 无表无码 |
| 13 | 文件与交付存储 file（B/D） | P0 | IMPLEMENTED→VERIFIED（私有存储、扫描、隔离扫描、签名下载、版本固定；真实 MinIO/ClamAV 生产验证 BLOCKED/SKIPPED） | 0003/0005 + file |
| 14 | 通知 notification（I） | P0 | NOT STARTED（无模板、渠道、送达日志、偏好退订） | 无表无码 |
| 15 | 客服支持 support（I） | P0 | NOT STARTED（无工单、受控访问、SLA） | 无表无码 |
| 16 | 内容管理 cms（C/I） | P1（不进首版） | PARTIAL（Website Builder 可视化编辑 + 公开渲染有；官方 CMS/多语言回退/审批流无） | website + /w |
| 17 | 平台管理 admin（I） | P0 | PARTIAL（登录/RBAC、商户账户状态审核、只读看板、审计有；国家费率/Capability/开关弱） | 0007–0010 + platform |
| 18 | 全球市场准入 geo（G） | P0 | NOT STARTED（无国家对象、扩张计划、价格披露、税务、本地化表） | 无表无码 |
| 19 | 安全与隐私 security（G） | P0 | PARTIAL（RLS/租户隔离/不可变/审计/密钥边界较强；限流、MFA、隐私权利流程缺） | Migration + AGENTS |
| 20 | 运维与可观测 ops（I） | P0 | PARTIAL（health/CI 门禁/verify:baseline 有；监控告警、备份恢复、灾备未验证） | health + .github |
| 21 | 分析与报表 analytics（I/H） | P1（不进首版） | NOT STARTED（无事件分析、商户/平台报表） | 无表无码 |

**任务 A–J 补充方向状态：**
- **C. Website Builder：** 基础设施/可视化编辑/公开渲染=VERIFIED；模板系统=DESIGNED（W0）；模板市场/快速建站/自由拖拽/多页面/SEO/多语言/自定义域名=NOT STARTED 或 P0.5/P1 降级。
- **D. 商品与服务：** 数字商品=IMPLEMENTED；数字文件交付=VERIFIED；定制服务/Quote/订单阶段/里程碑/交付确认/售后/退款争议=NOT STARTED。
- **E. 买家系统：** 简化浏览/下单/下载=IMPLEMENTED；买家账户/Guest 认领/订单中心/服务咨询/售后入口=NOT STARTED。
- **F. 支付资金：** 全链 Mock；Merchant Onboarding/KYC/支付/退款/费用/分账/结算/对账/提现/争议=NOT STARTED（设计有，代码无）。
- **G. 全球化合规：** 四币种字段部分入表（pricing_currency），FX/多语言/地区准入/税务/IP 侵权流程=NOT STARTED（Trust&Safety SOP 有设计文档无代码）。
- **H. 平台商业化：** 四类收入**仅 PRD 定义，代码零实现**；广告系统=NOT IN PRD（产品不变量禁止）。
- **J. 开放生态：** Open API/Webhook/插件/模板生态/开发者系统=NOT STARTED。

---

## 6. 功能级开发进度矩阵（核心交付物）

**状态枚举（严格使用）：** `NOT STARTED`=未开始｜`DESIGNED`=已设计未开发｜`PARTIAL`=部分实现｜`IMPLEMENTED`=有实现未完整验证｜`VERIFIED`=测试+实际运行验证通过｜`ACCEPTED`=正式验收｜`ACCEPTED WITH CONDITIONS`=有条件验收｜`BLOCKED`=外部条件阻塞｜`NOT IN PRD`=正式 PRD 无此项｜`NEEDS CONFIRMATION`=证据/需求不足。

**列缩写：** 设=设计状态；后=后端；前=前端；库=数据库；测=测试状态；验=验收状态。
**测试/验收数据来源声明：** "测"列基于当场核对的测试文件存在性 + 历史归档报告声明（API 103 passed/75 skipped、Web 96、Shared 5、Contracts 40，见 `docs/GCOS_W1_FORMAL_ARCHIVE_REPORT.md` §7）；**本次审计未重跑测试**，故所有 PASS 均为历史声明而非当场验证，标 `VERIFIED*` 表示"有真实测试文件覆盖 + 历史报告 PASS，但未当场复跑"。

### 6.1 已实现切片（A/B/D/E 相关）

| 产品模块 | 功能名称 | PRD 来源 | 需求优先级 | 设 | 后 | 前 | 库 | 测 | 验 | 代码证据 | 剩余工作 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 身份 | 注册/登录/Session | AUTH-001~003 | P0 | 冻结 | VERIFIED | VERIFIED | VERIFIED | VERIFIED* | ACCEPTED | `auth/*`、0001 | 邮箱验证、MFA、密码恢复 |
| 多租户 | Tenant/Membership/RLS | TEN-001~006 | P0 | 冻结 | VERIFIED | PARTIAL | VERIFIED | VERIFIED* | ACCEPTED | 0001、`withTenant` | 团队邀请/成员管理 UI、组织状态 |
| 商户 | 商户资料读写 | ONB/merchant | P0 | 批准 | VERIFIED | VERIFIED | VERIFIED | VERIFIED* | ACCEPTED | `merchant/*` | 完整准入表单、审核工作流 |
| 店铺 | 店铺创建/配置 | STORE-001/002 | P0 | 冻结 | VERIFIED | VERIFIED | VERIFIED | VERIFIED* | ACCEPTED | `store/*`、0002 | 自定义域名（P0.5） |
| 商品 | 数字商品 CRUD/上下架 | CAT-001~005/009 | P0 | 冻结 | VERIFIED | VERIFIED | VERIFIED | VERIFIED* | ACCEPTED | `product/*`、0004 | 委托服务表单、高级 Schema、版本审计 |
| 文件 | 上传意图/确认/私有存储 | FILE-001~003 | P0 | 批准 | VERIFIED | VERIFIED | VERIFIED | VERIFIED* | ACCEPTED | `files/*`、0003 | 真实 MinIO 生产复验 |
| 文件 | 隔离扫描/超时 fail-closed | FILE-004/005 | P0 | 批准 | IMPLEMENTED | N/A | VERIFIED | VERIFIED* | ACCEPTED WITH CONDITIONS | `files/*`、`scan-core`、`worker` | 真实 ClamAV 复验（SKIPPED） |
| 文件 | 签名授权下载 | FILE-007 | P0 | 批准 | VERIFIED | VERIFIED | VERIFIED | VERIFIED* | ACCEPTED | `file.controller.ts` download-url | 下载前回调/限次依赖外部能力（OPEN-M0-10） |
| 订单 | 下单/快照/幂等 | ORD-001~004 | P0 | 批准 | VERIFIED | VERIFIED | VERIFIED | VERIFIED* | ACCEPTED | `order/*`、0006 | Quote、费用披露、购物车规范流程 |
| 订单 | 数字交付权益 | DELIVERY/FILE | P0 | 批准 | VERIFIED | VERIFIED | VERIFIED | VERIFIED* | ACCEPTED | `delivery_entitlement`、0006 | 委托三态、里程碑 |
| 支付 | Mock 支付 | PAY-001(A路径) | P0 | 批准 | IMPLEMENTED | IMPLEMENTED | PARTIAL | VERIFIED* | ACCEPTED WITH CONDITIONS | `order.service.ts mockPay` | 生产禁用、仅演练；不可称真实支付 |
| 公开交易 | 公开店铺/商品/订单查询 | BUY-001~008 | P0 | 批准 | VERIFIED | VERIFIED | VERIFIED | VERIFIED* | ACCEPTED | `public-order.controller.ts` | 独立 /products、/cart、买家中心 |
| 平台 | 平台登录/RBAC/审计 | ADM-001/002 | P0 | 批准 | VERIFIED | VERIFIED | VERIFIED | VERIFIED* | ACCEPTED | `platform/*`、0007–0010 | 国家费率/Provider capability 配置 |
| 平台 | 商户账户状态审核 | ADM-006 | P0 | 批准 | VERIFIED | VERIFIED | VERIFIED | VERIFIED* | ACCEPTED | `platform.service.ts setTenantStatus` | 补件流程、复制审 |
| Website | 可视化编辑器/16 Block | W0/W1-B | 已批准 | VERIFIED | VERIFIED | VERIFIED | VERIFIED | VERIFIED* | ACCEPTED WITH CONDITIONS | `website-editor/*`、`block-registry.ts` | 多页面/模板市场/自由拖拽 |
| Website | 发布/取消/回滚/版本快照 | W1-A | 已批准 | VERIFIED | VERIFIED | VERIFIED | VERIFIED | VERIFIED* | ACCEPTED | `website.service.ts`、0011 | — |
| Website | 公开网站匿名渲染 + 图片代理 | W1-C | 已批准 | VERIFIED | VERIFIED | VERIFIED | VERIFIED | VERIFIED* | ACCEPTED WITH CONDITIONS | `public-website.controller.ts`、`/w/[slug]` | 生产缓存/CDN 策略 |

### 6.2 未实现切片（PRD 核心商业闭环，全部 NOT STARTED，除非另注）

| 产品模块 | 功能名称 | PRD 来源 | 需求优先级 | 设 | 后 | 前 | 库 | 测 | 验 | 代码证据 | 剩余工作 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 商户准入 | 准入表单 + GCOS 审核工作流 | ONB-001~004 | P0 | DESIGNED | NOT STARTED | NOT STARTED | NOT STARTED | 未测试 | 未验收 | 无表无码 | 全量开发 |
| 商户准入 | KYC/KYB（Provider-hosted 优先） | ONB/EXT-001 | P0 | DESIGNED | NOT STARTED | NOT STARTED | NOT STARTED | 未测试 | 未验收 | 无 | 需 Provider 批准 + 走廊决策 |
| 结账 | 购物车 Cart | CART/BUY | P0 | DESIGNED | NOT STARTED | NOT STARTED | NOT STARTED | 未测试 | 未验收 | 无表 | 全量开发 |
| 结账 | 报价 Quote + TTL | QUOTE/BUY | P0 | DESIGNED | NOT STARTED | NOT STARTED | NOT STARTED | 未测试 | 未验收 | 无表 | BASE-002 TTL 待确认 |
| 结账 | 费用主价披露 + FX 快照 | FEE/H | P0 | DESIGNED | NOT STARTED | NOT STARTED | NOT STARTED | 未测试 | 未验收 | 无 | 四币种 + EXT-004/010 |
| 费用费率 | 四类收入独立 + 买家费 + 抽成 | FEE-001~006 | P0 | DESIGNED | NOT STARTED | NOT STARTED | NOT STARTED | 未测试 | 未验收 | 无表 | 需费率政策决策 EXT-005 |
| 支付 | Provider Adapter + Intent + 幂等 + Webhook | PAY-001~014/B路径 | P0 | DESIGNED | NOT STARTED | NOT STARTED | NOT STARTED | 未测试 | 未验收 | 无（仅契约 DTO） | 需书面批准 EXT-002/006，默认 DISABLED |
| 支付 | Live Gate / 密钥隔离 | PAY/L | P0 | DESIGNED | NOT STARTED | N/A | N/A | 未测试 | 未验收 | 无 | 合规 + Provider 证据 |
| 财务 | 不可变账本 Ledger | FIN-001~004 | P0 | DESIGNED | NOT STARTED | NOT STARTED | NOT STARTED | 未测试 | 未验收 | 无表 | 全量开发 |
| 财务 | 三方对账 + 差异工单 | FIN-006 | P0 | DESIGNED | NOT STARTED | NOT STARTED | NOT STARTED | 未测试 | 未验收 | 无 | 依赖支付真实数据 |
| 退款争议 | 退款状态机 + 费用冲回 | PAY-008~012/E2 | P0 | DESIGNED | NOT STARTED | NOT STARTED | NOT STARTED | 未测试 | 未验收 | 无表 | BASE-003/EXT-009 |
| 退款争议 | dispute case / 拒付 | PAY-009~012 | P0 | DESIGNED | NOT STARTED | NOT STARTED | NOT STARTED | 未测试 | 未验收 | 无 | Provider 能力依赖 |
| 服务 | 定制服务委托 + 里程碑三态 | ORD/D4 | P0(部分降级) | DESIGNED | NOT STARTED | NOT STARTED | NOT STARTED | 未测试 | 未验收 | 无 | 依赖 EXT-003 首发品类决策 |
| 订阅 | 套餐 entitlement + 生命周期 + Mock Invoice | SUB-001/002/004 | P0 部分 | DESIGNED | NOT STARTED | NOT STARTED | NOT STARTED | 未测试 | 未验收 | 无表 | 全量开发 |
| 计量 | 不可变 UsageEvent 扩展点 | USAGE-001 | P0 基础 | DESIGNED | NOT STARTED | N/A | NOT STARTED | 未测试 | 未验收 | 无表 | 建表即可（扩展点） |
| 通知 | 模板/渠道/送达日志 | NOT-001/002 | P0 | DESIGNED | NOT STARTED | NOT STARTED | NOT STARTED | 未测试 | 未验收 | 无表 | 全量开发 |
| 客服 | 工单 + 受控访问 | SUP-002 | P0 | DESIGNED | NOT STARTED | NOT STARTED | NOT STARTED | 未测试 | 未验收 | 无表 | 全量开发 |
| 全球化 | 国家政策/市场准入/税务 | GEO-003/004/005 | P0 | DESIGNED | NOT STARTED | NOT STARTED | NOT STARTED | 未测试 | 未验收 | 无表 | EXT-001 + 法务 |
| 信任安全 | IP 侵权投诉/证据/申辩流程 | TRUST/J | P0 基本 | DESIGNED | NOT STARTED | NOT STARTED | NOT STARTED | 未测试 | 未验收 | 无（SOP 有文档） | 依 EXT-012 法定期限 |
| 买家 | 账户/Guest 认领/订单中心 | BUY/AUTH | P0 | DESIGNED | NOT STARTED | NOT STARTED | NOT STARTED | 未测试 | 未验收 | 仅 order_access 字段 | 全量开发 |
| 分析 | 事件分析/商户报表 | AN | P1 | DESIGNED | NOT STARTED | NOT STARTED | N/A | 未测试 | 未验收 | 无 | 有真实数据后 |
| 开放生态 | Open API/Webhook/插件 | — | P2/未定 | NEEDS CONFIRMATION | NOT STARTED | NOT STARTED | N/A | 未测试 | 未验收 | 无（webhook DTO 仅契约） | 需求确认后 |
| 广告 | 广告产品/模块 | — | NOT IN PRD | NOT IN PRD | NOT IN PRD | NOT IN PRD | NOT IN PRD | N/A | N/A | 产品不变量 1 明确禁止 | 不做 |

---

## 7. 历史 MVP / 阶段进度映射

> **重要澄清：** `MVP-01~04`、`B1~B4`、`W0/W1` 是**开发任务编号**；PRD 中的 `M0~M8` 是**工程 Gate 编号**，二者不是同一套体系，不能画等号。当前 HEAD 对应 11 个 Tag，全部在 `main` 分支，无 Push/Remote 配置痕迹可查。

| 阶段编号 | 内容 | 对应 PRD 模块 | Git 证据 | 状态 |
|---|---|---|---|---|
| M0 / M1-A.1 / M1-A.2 | 需求冻结、工程基础、状态机与数据事件流设计 | 横切 | commit `b979fb6`（部分）、`c7e3061`、`0ee73b0` | M0/A1 完成；A2 设计完成、实现未授权 |
| MVP-01 | 账户/认证/Tenant 基础 | identity/tenant | commit `b979fb6` | 已完成（基础） |
| MVP-02 | 店铺管理 | store | Tag `v0.2.0-mvp02-store` | 已完成 |
| MVP-02（批 1） | 商品管理 + 私有 MinIO 文件 | catalog/file | commit `0a62fbb`、Tag `v0.3.0` | 已完成 |
| MVP-02.1 | 文件病毒扫描安全 + 下载授权 | file/security | commit `90e9057`、Tag `v0.3.1` | 已完成（生产验证有条件） |
| MVP-03 | 数字商品订单 + 安全交付端到端 | order/delivery | commit `a5123d6`、Tag `v0.4.0` | 已完成（Mock 支付） |
| MVP-04.1 | 平台管理 + RBAC + owner 生命周期安全 | admin | commit `5f2f73f`/`0bb091c`、Tag `v0.5.0` | 已完成 |
| MVP-04.2A B1 | 商户核心 UI 迁移 | store/catalog UI | commit `a9a9a5d`、Tag `v0.5.1` | 已完成 |
| MVP-04.2A B2-B1 | 订单日期过滤 + CSV 导出 | order UI | commit `67a357d`、Tag `v0.5.2` | 已完成 |
| MVP-04.2A B2-B2 | 商户文件管理 | file UI | commit `214dc7d`、Tag `v0.5.3` | 已完成 |
| MVP-04.2A B3 | 商品管理效率 | catalog UI | commit `ffc48f0`、Tag `v0.5.4` | 已完成 |
| MVP-04.2A B4 | 商户资料设置 | merchant UI | commit `2f77f09`、Tag `v0.5.5` | 已完成 |
| Website W0 | 建站架构设计 | store/cms | `docs/GCOS_WEBSITE_BUILDER_W0_DESIGN.md` | 设计冻结 |
| Website W1-A | 建站后端 + 发布基础设施 | store/cms | 含于 commit `7fe3b05` | 已完成 |
| Website W1-B | 可视化编辑器 | store/cms | 含于 commit `7fe3b05` | 已完成 |
| Website W1-C | 公开网站渲染器 | store/cms | 含于 commit `7fe3b05` | 已完成 |
| Website W1 归档 | 统一归档 + Annotated Tag | — | commit `7fe3b05`、Tag `v0.6.0-website-builder-w1` | ACCEPTED WITH CONDITIONS |

**映射结论：** 所有历史阶段集中在 PRD 的 **P0 六条流程中的 ①商户准入(基础)、②建店上架、⑤数字交付，以及平台管理**，并额外做了 Website Builder（部分属于 P0.5/P1 降级范围）。**③买家结账的规范流程、④支付与费率、⑥退款争议对账这三条 P0 核心流程基本未动。** 换句话说，已完成的开发偏向"店面与内容"，而 PRD 商业闭环最关键的"钱与履约例外"尚未开发。

---

## 8. 支付与全球化能力现状

### 8.1 支付（严格区分 Mock 与真实）

| 能力 | 现状 | 证据/依据 |
|---|---|---|
| Mock 支付 | 已实现，仅非生产可用，生产禁用 | `order.service.ts mockPay`、`mockPaymentAllowed()` |
| 真实支付 Provider | **无代码**（无 SDK、无 HTTP 调用、无 adapter 实现） | 全库搜索无命中 |
| Payment Intent / 网关 | 无表无码 | Migration 无 payment 表 |
| Webhook 接收/验签 | 无（仅 DTO 契约 `packages/contracts`） | 无 controller |
| 退款 / 拒付 / 争议 | 无表无码 | 无 refund/dispute 表 |
| 财务账本 / 对账 / 提现 | 无表无码 | 无 ledger 表 |
| Connected Account / Payout | 无代码，默认 DISABLED | AGENTS 产品不变量 4/5/8 |
| Live Gate / 密钥隔离 | 无实现 | 附录 L 有规格 |

> **红线复述（不可逾越）：** 不得用普通 GCOS 商户账户或平台主账户代收第三方商户本金；普通 Airwallex API Key ≠ Platform/Connected Account 权限；真实支付/退款/分账/提现须逐市场审查 + Provider 书面批准，且**不在本次只读授权内**。

### 8.2 全球化与合规

- **已入表：** `product.pricing_currency`（定价币种单列）；四币种分离在 PRD/契约中有定义，但 payment/settlement 币种、FX 报价快照**无实现**。
- **多语言 / 多币种展示 / 汇率 / 国家准入 / 地区收费 / 税务 / IP 侵权处理 / 风控：** 均为**设计有文档、代码零实现**，且多数依赖 `EXT-001/004/010/012` 决策与法务意见。
- **Trust & Safety：** 有 `04_TRUST_SAFETY` SOP 与 PRD 附录 J，但无投诉入口、案件状态机、证据保存的代码或表。

---

## 9. 商业化就绪程度评估（13 项）

每项标注四个维度：**技**=技术是否实现｜**外**=外部服务是否接入｜**法**=法律合规是否确认｜**商**=商业运营是否验证。

| # | 评估项 | 技 | 外 | 法 | 商 | 综合判定 |
|---|---|---|---|---|---|---|
| 1 | 商户注册并建立店铺 | 已实现（基础） | 不适用 | 部分（无准入审核/KYC） | 未验证 | **PARTIAL**：能建店，但无准入合规 |
| 2 | 商户建立独立网站 | 已实现（W1） | 不适用 | 未确认（内容合规） | 未验证 | **PARTIAL→可用**：编辑器+公开渲染可演示 |
| 3 | 商户上传并销售数字商品 | 已实现（Mock） | 存储为 S3 shim | 未确认 | 未验证 | **PARTIAL**：能上架+Mock 下单，非真钱 |
| 4 | 买家完成真实购买 | 仅 Mock | **未接入** | 未确认 | 未验证 | **NOT READY**：真钱通道为零 |
| 5 | 商户销售定制服务 | 未实现 | 不适用 | 未确认 | 未验证 | **NOT READY**：无委托服务建模 |
| 6 | 买家服务确认与交付 | 未实现 | 不适用 | 未确认 | 未验证 | **NOT READY**：无委托三态/里程碑 |
| 7 | 真实支付可用 | 未实现 | **未接入** | **未确认** | 未验证 | **BLOCKED**：需 Provider 书面批准 + corridor |
| 8 | 商户 KYC 可用 | 未实现 | 未接入 | **未确认** | 未验证 | **BLOCKED**：需 EXT-001 + Provider onboarding |
| 9 | 退款与争议可用 | 未实现 | 未接入 | 未确认 | 未验证 | **NOT READY**：无状态机/账本/Provider 能力 |
| 10 | 结算与对账可用 | 未实现 | 未接入 | 未确认 | 未验证 | **NOT READY**：无账本/对账 |
| 11 | 地区准入与收费规则 | 未实现 | 不适用 | **未确认** | 未验证 | **NOT READY**：无 geo 表/政策 |
| 12 | 平台可持续收入机制 | 未实现 | 不适用 | 未确认 | 未验证 | **NOT READY**：四类收入零代码 |
| 13 | 客服与风险处理能力 | 部分（平台审核） | 不适用 | 未确认 | 未验证 | **PARTIAL**：有商户审核，无工单/风控/IP 流程 |

**总体结论：** 13 项中 **0 项完全商业化就绪**；3 项 PARTIAL（注册建店、独立网站、数字商品上架 + 平台审核），10 项 NOT READY/BLOCKED。**当前不能进行真实交易，也不能宣称任何商业闭环。**

---

## 10. 测试与 Git 状态

### 10.1 Git（当场核对）

| 项 | 事实 |
|---|---|
| 分支 / HEAD | `main` / `7fe3b05fd687a742260c93d39062db964fee8881`（Website Builder W1 归档） |
| 父提交 | `2f77f09c831cbd5c2ada219affc148d312ca199a` |
| Annotated Tag | `v0.6.0-website-builder-w1`，Tag Object SHA `b5241777c5c55ee0e8fa4fb9f846a7c8544b8c44` |
| Tag 总数 | 11（v0.2.0 → v0.6.0 全部保留） |
| 工作区已跟踪文件 | 无未提交修改（`git status` 无 `M`/`A`/`D` 条目） |
| 未跟踪文件 | 12 项，均为非 W1 的历史产物（B3/B4 readiness、UI 迁移矩阵、旧 UI 取证报告、归档事件、截图、发布策略 HTML 等），按授权保留 |

### 10.2 测试（文件当场统计 / PASS 为历史声明）

| 包 | 测试文件数 | 覆盖主题 | PASS 数（历史报告声明，未当场复跑） |
|---|---:|---|---:|
| apps/api | 16 | auth、merchant、product、store、order、file、clamav-timeout、platform、owner-bootstrap、health、website（dto/service/registry/public controller） | 103 passed / 75 skipped |
| apps/web | 10 | api-client、auth、profile、order/product filters、file mgmt、website theme/blocks/autosave、public-website-view | 96 passed |
| apps/worker | 1 | 仅 worker 配置默认值 | 未单列 |
| packages/shared | 2 | money、ulid | 5 passed |
| packages/contracts | 4 | amount、payment、webhook、openapi 结构 | 40 passed |
| packages/scan-core | 0 | 有 test 脚本但**无测试文件** | 导致 `pnpm test` exit 1（既有基线问题） |
| tests/ | 0 | unit/integration 目录为空 | — |

- **跳过 / 阻塞项：** 多数真实外部服务集成测试在门禁下 `describe.skip`；真实 ClamAV = **SKIPPED**（服务未运行，`clean` 由夹具注入）；真实 MinIO = **BLOCKED**（镜像 TLS 超时，以 S3 兼容 shim 承载真实 PNG 做像素验证）。二者**未被冒称 PASS**，是生产上线前强制复验条件。
- **测试真实性注意：** 存在相当比例的 DTO/契约/纯函数单测；API 集成测试依赖真实 PG+RLS FORCE（门禁 `RUN_DB_TESTS=1`）。本报告**未执行任何测试**，PASS 数均来自历史归档报告，标记为"历史声明"。

---

## 11. 未完成、阻塞与风险事项

| 类别 | 事项 | 性质 |
|---|---|---|
| 商业闭环缺口 | 真实支付、退款争议、财务账本、对账、订阅计费、费率抽成、准入 KYC、通知、客服、geo、委托服务、买家中心——全部未开发 | 核心差距（详见第 6.2 节） |
| 外部阻塞 | 真实支付/退款/分账/提现须 Provider 书面批准 + corridor 审查 | BLOCKED（EXT-002/006/009） |
| 外部阻塞 | 真实 MinIO 生产复验（版本化 GET、Content-Type、fail-closed） | BLOCKED（沙箱 TLS 超时） |
| 外部阻塞 | 真实 ClamAV 扫描复验（图片资格链路） | SKIPPED（服务未运行） |
| 决策阻塞 | 20 项 EXT/BASE 决策未决（corridor、签约主体、费率、币种、首发品类等），未决时系统保守 FAIL CLOSED | NEEDS CONFIRMATION |
| 工程质量 | `pnpm test` 因 scan-core 无测试文件 exit 1；worker 仅探针+扫描，无业务任务 | 既有基线问题 |
| 合规风险 | 无 MFA/限流/隐私权利流程；无 geo 政策与税务；无 Trust&Safety 代码 | PRD P0 安全/合规硬要求未满足 |
| 文档一致性 | `README.md` 仍写 "M1-A.1 IN PROGRESS / implements no business workflows"，与实际已实现大量业务代码**不符**（陈旧文档） | 文档未同步（仅记录，不改） |

---

## 12. 下一阶段开发优先级建议（基于真实盘点，不自动启动）

> 排序原则：**商业闭环优先于内容/体验增强**；不默认 W2 优先；涉及资金流先提交 Decision Request（AGENTS 规则）；B 路径默认 DISABLED。

### P0（阻止产品继续推进的关键缺口）

1. **规范买家结账合规链（Quote + 费用主价披露 + FX 快照 + Cart）**
   - 为什么现在做：现有下单绕过 PRD P0-C 的"价格披露/Quote/幂等"合规硬要求，存在"静默改价/费用不透明"风险，是任何真实交易的前置。
   - 依赖：商品（已完成）、店铺（已完成）。
   - 工作量：L。价值：让"买家付费"这件事合法、可审计。外部依赖：EXT-004/005/010（币种、费率、FX）。
2. **财务账本 Ledger + 退款状态机 + 费用冲回（均可先以 Mock 验证）**
   - 为什么现在做：这是 P0-F 核心，也是真实资金流的"账"；无账本则任何支付都是黑盒，无法对账、无法退款。
   - 依赖：订单（已完成）。工作量：XL。价值：为支付上线准备可验证的财务底座。外部依赖：BASE-003/EXT-009（退款责任）。
3. **支付 Provider 适配层 + 幂等 + Webhook 验签（B 路径，代码先行、默认 DISABLED）**
   - 为什么现在做：真实支付的工程前置可先做，待 Provider 批准即可开闸；不做则永远卡在 Mock。
   - 依赖：账本（P0-2）、决策 EXT-002/006。工作量：XL。价值：打通真实支付通道的技术条件。外部依赖：**强**（书面批准，未批不得 Live）。

### P1（商业闭环必须具备）

4. **商户准入工作流 + KYC/KYB 对接状态**（依赖 EXT-001 + Provider onboarding，工作 L）。
5. **通知系统（模板/渠道/送达日志）**（工作 M，跨域基础件）。
6. **订阅与套餐 entitlement + Mock Invoice（收入机制第一步）**（工作 L，依赖费率决策）。
7. **结算对账 + 差异工单**（依赖真实支付数据，工作 L）。

### P2（提升转化与经营效率）

8. 委托服务委托工作流/里程碑（依赖首发品类决策 EXT-003，工作 L）。
9. 客服工单 + 受控访问（M）。
10. Website Builder W2：多页面/模板系统/SEO（L，注意：多页面/模板市场多为 P0.5/P1 降级，非当前必须）。
11. 买家中心/订单管理 UI（M）。

### P3（长期生态）

12. 开放 API / 出站 Webhook / 插件（需求待确认，XL）。
13. 分析与报表、增长埋点（P1 降级，L）。
14. 多语言、自定义域名、高级 CMS（P0.5/P1，L）。

---

## 13. 未来三个阶段路线图（建议，非承诺）

### 阶段一 · "让交易合规可验证"（P0，可先做，弱外部依赖）
- 范围：Quote/费用披露/FX 快照/Cart（P0-C）+ 财务账本/退款状态机/费用冲回（P0-F，Mock 验证）+ 最小不可变 UsageEvent 扩展点。
- 依赖：已完成订单、商品、店铺、文件。
- 价值：把"钱怎么算、账怎么记、款怎么退"变成可测试、可审计的代码；是一切真实支付的地基。
- 门禁：涉及费率/币种/退款责任，先提交 Decision Request（EXT-005/BASE-003 等）。

### 阶段二 · "打通真实资金通道"（P0/P0.5，强外部依赖）
- 范围：Provider Adapter（Mock→Sandbox→Live 三段式）、Payment Intent、幂等、Webhook 验签、Connected Account 引用、Live Gate；商户准入 + KYC 对接状态；结算/对账。
- 依赖：阶段一账本；Provider 书面批准与 corridor 决策（EXT-001/002/006/009）。
- 价值：满足 PRD 的 Live Transaction Proof（LTP）前置条件；无批准则本阶段保持 DISABLED 并只做 Sandbox 代码。
- 风险：**外部批准不可控**——若未批准，阶段二只能停在设计与 Sandbox，不得上线 Live。

### 阶段三 · "商业闭环成形与经营提效"（P1）
- 范围：订阅/套餐 entitlement + 收入机制（四类费用落地）、通知系统、客服工单、结算对账自动化；视 EXT-003 决策补定制服务工作流；Website W2 增强（多页面/模板）。
- 依赖：阶段一、二真实数据。
- 价值：形成"能收费、能服务、能运营、能增长"的最小商业系统，支撑 Commercial Pilot Exit。

> 该顺序**不默认 W2 优先**：Website Builder 已相对完整，继续投入 W2 的边际商业化价值低于补齐"钱与履约例外"。

---

## 14. 当前无法确认事项与需要创始人决策的问题

### 14.1 证据不足标记（NEEDS CONFIRMATION）

- 本次审计**未重跑测试、未连接数据库、未做浏览器 E2E**，所有 PASS/验收数字来自历史报告，是否仍成立需创始人决定复验授权。
- 真实 MinIO / ClamAV 生产行为无法在沙箱验证（BLOCKED/SKIPPED）。
- `README.md` 声称"无业务工作流"与实际代码矛盾，哪份为准需确认（本报告以实际代码为准）。
- 未跟踪的 12 项文件是否纳入未来版本控制，未决。
- 是否有 Remote/Push 历史无法仅凭本地对象确认（本地无 Remote 配置痕迹）。

### 14.2 最重要的五个创始人决策（按阻塞程度）

1. **首发商品垂直类型（EXT-003）：数字商品 还是 数字委托服务？** —— 直接决定 P1 的委托服务/里程碑是否必须进商业闭环，影响产品形态与工期。**这是当前最优先的产品决策。**
2. **首发 corridor 与签约主体（EXT-001）：GCOS 签约主体、商户国别/类型、买家国别？** —— 没有它就无法开 Live、无法做 KYC 与地区政策。涉及创始人+法务+Provider。
3. **Airwallex Platform 产品协议与书面批准（EXT-002/006/009）：能否拿到 Platform/Connected Account 能力、资金流与退款责任的书面确认？** —— 决定阶段二能否真正打通真实支付；未批则永远 Mock。
4. **费率与收入模型（EXT-005/BASE-003）：买家平台费与商户抽成是否启用、费率多少、退款规则采用哪套？** —— 决定平台可持续收入机制与费用代码的实现参数。
5. **下一阶段方向优先级：是否接受本报告建议的"先钱与合规、后 W2"排序？** —— 若不认可，需要创始人重新指定 P0 顺序（例如坚持先 W2 或先买家体验），本报告据此调整。

**次要需确认：** 币种/FX 组合（EXT-004/010）、payout 触发方式（EXT-007）、reserve 规则（EXT-008）、Trust&Safety 法定期限（EXT-012）、以及 8 项 BASE 默认值的最终冻结。

---

## 附：本报告的证据索引（可逐项回溯）

- 需求基线：`01_PRD/GCOS_Core_Product_Production_PRD_v2.2.md`（0.1/0.3 节、21 模块、附录 F–N）
- 工程规则：`AGENTS.md`（产品不变量 1–12、Engineering rules）
- 设计/决策：`docs/01_PRODUCT_MAP.md`、`docs/16_MODULE_PRIORITY_MATRIX.md`、`docs/12_OPEN_DECISIONS.md`、`docs/19_M0_FINAL_FREEZE_REVIEW.md`
- 后端源码：`apps/api/src/**/*.controller.ts`、`apps/api/src/**/*.service.ts`（尤其 `order/order.service.ts` 的 `mockPay`）
- 前端源码：`apps/web/src/app/**/page.tsx`、`apps/web/src/lib/*-api.ts`
- 数据库：`infrastructure/db/0001_*.sql` … `0012_*.sql`
- Worker/契约：`apps/worker/src/worker.ts`、`packages/shared/**`、`packages/contracts/**`
- 测试与验收：`**/*.test.ts`、`docs/GCOS_W1_FORMAL_ARCHIVE_REPORT.md`
- Git：`git log/tag/status/show`（HEAD `7fe3b05`，Tag `v0.6.0-website-builder-w1`）

> **只读声明重申：** 本次盘点未改变任何项目状态；报告的这一份文件是本次审计唯一新增内容。创始人决定下一阶段后，需另行授权方可开始开发。
