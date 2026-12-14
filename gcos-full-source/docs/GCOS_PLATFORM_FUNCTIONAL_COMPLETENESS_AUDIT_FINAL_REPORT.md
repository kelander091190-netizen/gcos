# GCOS 全站功能完整度审计最终报告

任务编号：`GCOS-PLATFORM-FUNCTIONAL-COMPLETENESS-AUDIT-001`  
审计性质：只读审计  
审计日期：2026-12-05  
审计基线：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`  
报告名称：`GCOS_PLATFORM_FUNCTIONAL_COMPLETENESS_AUDIT_FINAL_REPORT.md`

---

## 0. 审计结论摘要

```text
AUDIT_EXECUTION: PASS
PLATFORM_FUNCTIONAL_COMPLETENESS: PARTIAL
INTERNAL_PLATFORM_COMPLETE: NO
FROZEN_BOUNDARY: PRESERVED
COMMERCIAL_RELEASE_STATUS: NOT READY
NEXT_ROUND_IMPLEMENTATION: REQUIRES_NEW_FOUNDER_AUTHORIZATION
```

本轮按源码、页面路由、API、数据库对象、Migration、权限、测试与现有证据文档对 GCOS 当前工作区进行了集中只读审计。

核心判断：

1. **GCOS 已不是静态原型。** 前端通过 Next.js rewrite 调用同源 `/api/v1/*`，NestJS 后端真实连接 Postgres/Redis/MinIO 等基础设施；买家订单、商品、店铺、退款、平台只读运营、Website Builder、文件管理等均有真实 API 与持久化支撑。
2. **核心交易与资金安全冻结链路保持完整。** Buyer/Guest Checkout、PAY-SM、PAY-EI、Financial Ledger、Refund R2、Phase 3.1 E、P0-A 安全修复均保持冻结语义；本审计未修改这些成果。
3. **全站尚未达到“内部功能完整平台”。** 主要缺口不是单点 bug，而是业务域缺失：争议、客服、通用通知、平台用户/角色/系统配置、完整 KYC/KYB/UBO 资料持久化、身份人工复核 API、独立风控与分析、i18n、汇率、自动调度与发布门禁。
4. **前后端存在关键未接通链路。** 后端已有 Cart/Quote/Checkout 冻结链路，但当前 Web 买家下单主路径实际调用 `/public/orders` + Mock Pay，并未消费 Cart→Quote→Buyer Checkout 链路。
5. **Mock 与真实能力边界总体诚实，但存在两处误导风险：**
   - 身份 KYB/KYC 为 `NON_PERSISTENT_MOCK`，不得视为合规闭环；
   - `merchant overview` 静态模块清单把未实现模块显示为 implemented。
6. **外部依赖仍是硬阻断。** 真实支付 Provider、Provider Retrieve 合同、Webhook 验签与密钥轮换、真实 KYC/KYB Provider、邮件/短信通知、生产数据库与部署均未授权或未闭合。

---

## 1. 审计范围与方法

### 1.1 审计范围

- 买家端：首页、注册登录、商品浏览、搜索、商品详情、购物车、报价、Checkout、订单、数字商品交付、服务履约、退款、争议、通知、客服。
- 商户端：商户注册、店铺管理、商品及服务发布、定价、订单管理、履约、客户管理、经营数据、财务状态。
- 平台管理后台：用户、商户、商品、订单、退款、风险、客服、财务观察、权限、审计、系统配置。
- 身份合规系统：KYB、KYC、UBO、董事、法定代表人、授权代表、资料管理、审核工作流、人工复核。
- 平台基础能力：RBAC、多语言、多币种、通知、文件管理、搜索、日志、监控、风控、数据分析。

### 1.2 证据来源

本轮采用四组并行只读核验：

1. 前端源码组：`apps/web/src`、`apps/web/next.config.mjs`、`middleware.ts`。
2. API 源码组：`apps/api/src` 全部 module/controller/service/guard/adapter/worker。
3. 数据模型组：`infrastructure/db`、`packages/contracts`、`apps/api/src/db`、`financial-ledger`、`order-binding`、`refund`。
4. 测试与文档组：测试文件、CI、Worker、docs 中既有验收/审计/决策报告。

### 1.3 严格口径

- `COMPLETE`：实现完整，有源码链路与测试证据支持。
- `PARTIAL`：已有实现，但业务闭环不完整、前后端未接通、依赖 Mock 或证据不足。
- `MISSING`：未发现实现。
- `BLOCKED_EXTERNAL`：内部实现可部分完成，但真实闭环依赖外部服务、合同、部署或授权。
- `NEEDS_VERIFICATION`：有实现痕迹，但缺少充分运行态或验收证据。

本审计**未重新执行测试、构建、Migration、数据库查询、Provider 调用或生产部署**。历史测试数字仅作为既有证据引用，不等同于本轮实测。

---

## 2. 全站功能地图与完成度

### 2.1 买家端

| 功能 | 状态 | 页面/组件证据 | API/数据证据 | 判断 |
|---|---|---|---|---|
| 首页 | COMPLETE | `apps/web/src/app/page.tsx` | 静态营销页，无业务 API | 静态入口完整 |
| 注册登录 | COMPLETE | `apps/web/src/app/register/page.tsx`、`login/page.tsx`、`lib/auth-api.ts` | `/auth/register`、`/auth/login`、`/auth/me` | 真实 API 闭环 |
| 商品浏览 | COMPLETE | `app/s/[slug]/page.tsx`、`app/s/[slug]/products/[id]/page.tsx` | `/public/stores/:slug`、`/public/stores/:slug/products` | 真实公开读取 |
| 搜索 | PARTIAL | `components/merchant-ui.tsx`、`lib/order-filters.ts` | 仅有订单/商品筛选，无全站搜索 API | 缺全局搜索 |
| 商品详情 | COMPLETE | `app/s/[slug]/products/[id]/page.tsx` | 公开商品 API | 可完整展示并进入下单 |
| 购物车 | PARTIAL | Web 未发现 `/carts` 调用 | 后端 `cart.controller.ts` + 0014/0014a 表完整 | 后端完整，前端未接通 |
| 报价 | PARTIAL | Web 未发现 `/quotes` 调用 | 后端 `quote.controller.ts` + 0013/0018 | 后端完整，前端未接通 |
| Checkout | PARTIAL | `app/checkout/[slug]/[productId]/page.tsx` 调 `/public/orders` | 冻结 `/buyer/checkout` 存在但前端未消费 | 冻结后端完整，全站闭环未接通 |
| 订单 | COMPLETE | `app/order/[orderNo]/page.tsx` | `/public/orders/:orderNo/query` | 查询闭环真实 |
| 数字商品交付 | COMPLETE | `app/order/[orderNo]/page.tsx` | `/download-url` + entitlement + MinIO 预签名 | 交付链路真实 |
| 服务履约 | PARTIAL | 未见独立服务履约工作台 | `order_fulfillment_bridge`、entitlement、退款撤销任务 | 有履约桥，无完整服务履约流程 |
| 退款 | COMPLETE | `app/dashboard/refunds/page.tsx`、买家退款 API client | `/orders/:orderId/refund-requests`、`/buyer/refunds/*` | 冻结 R2 状态机有测试证据 |
| 争议 | MISSING | 未发现 dispute 页面/组件 | 未发现 dispute controller/table | 完全缺失 |
| 通知 | BLOCKED_EXTERNAL | 未见用户通知中心 | `NoopBuyerClaimNotifier` 直接失败 | 缺邮件/短信投递 |
| 客服 | MISSING | 未发现工单页面 | 未发现 support/ticket 模块 | 完全缺失 |

### 2.2 商户端

| 功能 | 状态 | 证据 | 判断 |
|---|---|---|---|
| 商户注册 | COMPLETE | `/auth/register`、0001 tenant/membership | 真实租户创建 |
| 店铺管理 | COMPLETE | `app/dashboard/store/page.tsx`、`store.controller.ts`、0002 | 创建/更新/发布/暂停/恢复均有 API |
| 商品发布 | COMPLETE | `product-form.tsx`、`product.controller.ts`、0004 | 含状态机与发布校验 |
| 服务发布 | PARTIAL | 商品模型主要面向数字商品/交付文件 | 无独立服务 SKU/预约/履约工作流 |
| 定价 | COMPLETE | `product-form.tsx`、最小货币单位存储 | 支持多币种字段与整数金额 |
| 订单管理 | COMPLETE | `app/dashboard/orders/**`、`order.controller.ts` | 分页、筛选、详情真实 |
| 履约 | PARTIAL | `order_fulfillment_bridge`、`delivery_entitlement` | 有数字交付，无完整服务履约控制面 |
| 客户管理 | MISSING/PARTIAL | 买家 identity-link API 存在；商户端无客户列表/画像 | 客户运营能力缺失 |
| 经营数据 | PARTIAL | `app/dashboard/page.tsx`、`merchant.service.ts:125-134` | 数据来自订单，但静态模块清单虚报部分能力 |
| 财务状态 | PARTIAL | `app/dashboard/transactions/page.tsx`、`/merchant/transactions` | 只读事件/退款索引，无余额、钱包、payout |
| KYB 提交 | BLOCKED_EXTERNAL | `app/dashboard/settings/page.tsx:152`、`identity.types.ts:237` | 明确 `NON_PERSISTENT_MOCK` |
| 商户资料 | COMPLETE | `/merchant/profile` | 真实持久化 |
| 账户安全设置 | PARTIAL | `app/dashboard/settings/account/page.tsx` | 登录邮箱/密码修改未开放 |
| Website Builder | PARTIAL | `website-api.ts`、website module、0011/0012 | 草稿/发布/撤销真实，但发布文案陈旧、回滚 UI 未接 |

### 2.3 平台管理后台

| 功能 | 状态 | 证据 | 判断 |
|---|---|---|---|
| 平台登录 | COMPLETE | `/platform/auth/login`、0007 platform session | 独立平台会话 |
| 用户管理 | MISSING | `platform.controller.ts` 无用户/角色 CRUD 路由 | 仅有 bootstrap 脚本 |
| 商户管理 | PARTIAL | `/platform/merchants/*`、`merchant_review`、状态变更 API | 读与暂停可用，KYB 身份资料脱节 |
| 商品管理 | COMPLETE | `/platform/products` | 真实读面 |
| 订单管理 | COMPLETE | `/platform/orders/*` | 真实读面 + 详情 |
| 退款管理 | PARTIAL | `/platform/refunds/*` | 冻结状态机完整；resolve-unknown 依赖 0026 权限位运行态核验 |
| 风险 | PARTIAL | `/platform/risk`、0026 权限位 | 组合式索引，无独立 risk case/rule/score |
| 客服 | MISSING | 未发现 support/ticket controller/table | 完全缺失 |
| 财务观察 | COMPLETE | `/platform/ledger`、`/platform/ledger/projection` | observation-only，不产生真实资金事实 |
| 权限 | COMPLETE/PARTIAL | PlatformGuard、CommercialPlatformGuard、权限位、step-up | 平台侧完整；商户细粒度 RBAC 缺失 |
| 审计 | COMPLETE | `/platform/audit`、`platform_audit_log` | 平台审计读取存在 |
| 系统配置 | MISSING | 无 config/system_config 表或 API | 仅有费用_policy 局部配置 |

### 2.4 身份合规系统

| 功能 | 状态 | 证据 | 判断 |
|---|---|---|---|
| KYB | PARTIAL/BLOCKED_EXTERNAL | `merchant-kyb.controller.ts`、`identity.repository.ts:111`、0026 `merchant_review` | 提交 API 存在，但进程内存，平台读 DB，二者脱节 |
| KYC | PARTIAL/BLOCKED_EXTERNAL | `identity/cases`、`identity.types.ts:237` | case 状态机存在，资料非持久 |
| UBO | PARTIAL | `identity.types.ts` 关系模型包含角色语义 | 无独立 UBO 穿透数据表 |
| 董事/法定代表人/授权代表 | PARTIAL | 同上 | 类型/关系层存在，不持久化 |
| 资料管理 | MISSING | `identity.repository.ts:349-374` 返回 `NOT_SUPPORTED_IN_SOURCE_IMPL` | 文档下载/导出未实现 |
| 审核工作流 | PARTIAL | `identity.service.ts` 有状态流转 | 无平台 API 暴露完整工作流 |
| 人工复核 | PARTIAL/MISSING | `recordVerificationDecision` 仅 service 存在；平台 merchant review 为另一套 DB 流程 | 身份 case 人工复核 API 缺失 |

### 2.5 平台基础能力

| 能力 | 状态 | 证据 | 判断 |
|---|---|---|---|
| RBAC | PARTIAL | 平台权限位完整；商户侧只有 owner 断言 | 平台完整，商户分级不足 |
| 多语言 | MISSING | 无 i18n/locale 文件，`layout.tsx:15 lang="zh-Hant"` 但 UI 为简体中文 | 未实现且语义错误 |
| 多币种 | PARTIAL | 8 币种字段、`approved_currency`；无汇率表 | 能标价，不能跨币种换算 |
| 通知 | MISSING/BLOCKED_EXTERNAL | `NoopBuyerClaimNotifier`、`AlertOutboxRelay` 未接线 | 无通用投递 |
| 文件管理 | COMPLETE | `files/*` + 0003/0005 + scan queue | 上传、确认、重扫、下载真实 |
| 搜索 | PARTIAL | 订单/商品筛选，无全局搜索 | 局部可用 |
| 日志 | PARTIAL | `platform_audit_log`、request-id、异常过滤器 | 审计日志有，统一应用日志/检索不足 |
| 监控 | PARTIAL/MISSING | `/health/ready` 中 DB/Redis 为 `skipped` | 健康检查假阳性 |
| 风控 | PARTIAL | buyer risk_state、platform risk 读面、退款索引 | 无独立规则/案件/评分引擎 |
| 数据分析 | PARTIAL/MISSING | Overview 与财务投影存在 | 无可配置报表/分析模型 |
| UI 全局错误边界 | MISSING | 无 `loading.tsx`/`error.tsx`/`not-found.tsx`/`global-error.tsx` | 异常态不完整 |
| 响应式与设计系统 | COMPLETE | `globals.css`、三端 shell、UI primitives | 基础品质良好 |
| Worker/调度 | PARTIAL | Worker 仅 health + file scan；支付恢复仅手动 HTTP | 后台任务不完整 |
| 测试覆盖 | PARTIAL | API 68、Web 12、Worker 1、contracts 6、shared 5 | 页面/Worker/部分财务服务测试不足 |
| CI/发布门禁 | NEEDS_VERIFICATION | `ci.yml` 无 PG16/E2E/Worker；`GCOS_M0_BASELINE_MANIFEST.md` 缺失 | 门禁不完整 |

---

## 3. 页面—API—数据模型—测试对应关系

| 业务域 | 页面证据 | API 证据 | 数据模型/Migration | 测试证据 | 综合判断 |
|---|---|---|---|---|---|
| Auth/租户 | `register/login/platform/login` | `/auth/*`、`/platform/auth/*` | 0001、0007–0010 | API auth/session 测试存在 | COMPLETE |
| 公开店铺/商品 | `s/[slug]/*` | `/public/stores/*` | 0002、0004、0006 public index | API 订单/商品测试 | COMPLETE |
| Cart/Quote/Checkout | `checkout/[slug]/[productId]` 仅接 `/public/orders` | `/carts/*`、`/quotes/*`、`/buyer/checkout` 存在 | 0013、0014、0018、0019、0020、0021 | Buyer checkout/quote/cart 测试存在 | 后端 COMPLETE，前端 PARTIAL |
| 订单交付 | `order/[orderNo]` | `/public/orders/:orderNo/query|download-url` | 0006、0021、0022 | Order/Entitlement 测试存在 | COMPLETE |
| 退款 | 商户/平台退款页 | `/orders/:id/refund-requests`、`/buyer/refunds/*`、`/platform/refunds/*` | 0025、0026 | Refund 7 组测试、PG16 102 项矩阵历史证据 | COMPLETE，冻结 |
| 争议 | 无 | 无 | 无 | 无 | MISSING |
| 客服 | 无 | 无 | 无 | 无 | MISSING |
| 身份合规 | `dashboard/settings` | `/merchant/kyb/*`、`/merchant/identity/*` | 0017、0026 仅部分状态 | identity service/domain 测试存在 | PARTIAL/BLOCKED_EXTERNAL |
| 文件 | `dashboard/files` | `/files/*` | 0003、0005 | file.service、clamav-timeout 测试 | COMPLETE |
| Website | `dashboard/website`、`w/[slug]` | `/website/*`、`/public/websites/*` | 0011、0012 | website lib/editor 测试存在 | PARTIAL |
| 财务观察 | `platform/ledger` | `/platform/ledger*`、`/merchant/transactions` | 0024、0026、0027 | ledger posting/recovery 测试存在 | COMPLETE，observation-only |
| 风控 | `platform/risk` | `/platform/risk` | 0016 risk_state、0026 权限位 | 无独立风险测试 | PARTIAL |
| 监控 | 无统一监控页 | `/health/live|ready` | 无 metrics 表 | 无运行态门禁 | PARTIAL/MISSING |
| 通知 | 无用户通知中心 | Noop notifier、未接线 relay | `alert_outbox` 部分存在 | relay 仅测试实例化 | BLOCKED_EXTERNAL |

---

## 4. 缺陷登记册

路径均以工作区根目录为基准。优先级按对内部功能完整性与商业运营的影响排序。

| ID | 功能/模块 | 当前实现 | 证据路径 | 缺失内容与根因 | 影响 | 建议修复 | 优先级 | 前置依赖/外部服务 |
|---|---|---|---|---|---|---|---|---|
| F-01 | 争议系统 | 完全缺失 | `apps/api/src` 无 dispute 文件；数据库无 dispute 表 | 未建立争议单、证据、状态机、平台裁决 | 买家纠纷无法进入系统，平台无法追责 | 新建独立 dispute bounded context、表、API、页面 | P1 | 产品规则；新 Migration 授权；无外部服务 |
| F-02 | 客服工单 | 完全缺失 | 无 support/ticket controller/table | 客服能力未建模 | 用户求助、平台分派与回复无闭环 | 新建 ticket API、后台工作台、状态机 | P1 | 产品规则；新 Migration 授权 |
| F-03 | Buyer Claim 通知 | Noop notifier 直接失败 | `apps/api/src/buyer/buyer.module.ts:25`、`buyer-claim.service.ts:32-41` | 邮件/短信投递未接线且 fail-closed | Guest→账户认领不可用 | 接入授权 notifier，保持失败不泄露验证码 | P1 | 邮件/短信 Provider |
| F-04 | KYB/KYC/UBO 持久化 | 进程内存 Mock | `identity.repository.ts:111`、`identity.types.ts:237` | 无正式资料表、文档存储、UBO 穿透结构 | 重启丢数据，无法合规审计 | 设计独立持久化模型与审计链 | P1 | 合规/法务；新 Migration 授权 |
| F-05 | 商户 KYB 与平台复核桥接 | 商户写内存，平台读 PG `merchant_review` | `identity/*` 与 `platform-operations.service.ts:99-120` | 两套状态未桥接 | 商户提交后平台不可见 | 建立统一 case/review 契约 | P1 | 依赖 F-04 |
| F-06 | 身份人工复核 API | service 有 `recordVerificationDecision`，controller 无路由 | `identity.service.ts:410-424` | Controller 层未暴露 | 身份 case 无法人工裁决 | 增加平台受控路由与审计 | P1 | 依赖 F-04/F-05 |
| F-07 | 身份资料下载/导出 | 显式 NOT_SUPPORTED | `identity.repository.ts:349-374` | source-only 阶段未实现 | 无法取得审计材料 | 受控对象存储 + 审计导出 | P2 | 对象存储权限、合规确认 |
| F-08 | AlertOutboxRelay 未接线 | 类与测试存在，生产未注册 | `alert-outbox.relay.ts:26-75`、`payment-intake.module.ts` | 有 outbox 无投递执行者 | 支付告警只落库不投递 | 定义调度入口并接线 relay | P1 | 通知 transport；调度授权 |
| F-09 | 通用后台调度 | 无 cron/repeatable job | `apps/worker/src/main.ts`、`worker.ts:14-18` | Worker 只接 health + file scan | 支付恢复/账本恢复/告警无法自动执行 | 建立 scheduler 或外部 job 调用边界 | P1 | 部署/调度环境授权 |
| F-10 | LedgerRecoveryWorker 无入口 | provider 注册但无调用点 | `financial-ledger.module.ts:40-42` | 无调度、无专门行为测试 | 账本恢复任务可能滞留 | 明确外部触发或常驻 worker | P1 | 调度授权；不改冻结语义 |
| F-11 | 支付恢复仅手动触发 | 仅内部 HTTP tick/treap | `payment-internal.controller.ts:37-47` | 无自动调度 | UNKNOWN 恢复任务长期滞留 | 定义调度责任方和可观测性 | P2 | 调度授权 |
| F-12 | ReconciliationService 未注册 | 服务文件存在但未进 module | `financial-ledger/services/reconciliation.service.ts:5` | 无 adapter、无 UI、无测试 | 对账能力不可运营 | 注册并补 adapter/差异工作台 | P2 | 设计授权；财务规则 |
| F-13 | 真实支付 Provider | Mock-only，明确未授权 | `payment-internal.controller.ts:12-16`、`order.service.ts` mock 限制 | Provider Retrieve、合同、签名、密钥轮换未闭合 | 无法真实收款、退款、结算 | 保持冻结；另行授权 Provider 合同链 | P1 | 支付 Provider、合同、API |
| F-14 | Webhook 验签/轮换 | 内部仅 header token | `payment-internal.controller.ts:49-58` | 无 Provider 签名验证与密钥轮换 | 真实事件不可信 | 另行任务闭合 Provider 安全链 | P0 | Provider 合同 |
| F-15 | Provider 权威证据 Retrieve | 默认 fail-closed adapter | `fail-closed-unknown-recovery-evidence.adapter.ts` | Provider Retrieve API 与字段未定义 | P0-A 无法完整关闭 | 授权 Provider 权威证据链任务 | P0 | Provider 合同/API |
| F-16 | 文件扫描最终判定 | 外部 Worker 写 PG | `files/scan-queue.ts:17-20` | API 内无最终扫描 Worker | 外部 Worker 不运行时文件永久 quarantine | 核实 Worker 部署与运行态 | P2 | ClamAV/MinIO/Redis 运行环境 |
| F-17 | Cart/Quote/Checkout 前端未接通 | 后端完整，Web 用 `/public/orders` | `apps/web/src/lib/order-api.ts:124-140`；无 `/carts`、`/quotes` 调用 | 前端流程未消费冻结 Checkout | 冻结 D-7 链路无法形成用户可见闭环 | 将买家下单页接入 `/buyer/checkout` 或明确产品选择 | P1 | 认证边界复核；无外部服务 |
| F-18 | Cart/Quote 认证边界 | Cart/Quote 用 SessionGuard，Buyer Checkout 用 BuyerSession+CSRF | `cart.controller.ts:45-46`、`buyer.controller.ts` | Guest 购物车链路边界不清 | 匿名购物车不可闭环 | 重新界定 Cart/Quote 的 buyer/guest token | P2 | 设计授权，不改冻结 Checkout 语义 |
| F-19 | Merchant overview 虚报模块 | 静态清单将 account/settings 标为 implemented | `merchant.service.ts:125-134` | 清单未同步真实路由 | 前端入口可能误导或 404 | 按真实能力生成清单 | P3 | 无 |
| F-20 | Health ready 假阳性 | DB/Redis 恒 `skipped` 但整体 ready | `health.service.ts:22-29` | 未实现依赖探测 | 编排器无法发现依赖故障 | 实现真实探针或只称 liveness | P2 | 无 |
| F-21 | Swagger 描述陈旧 | 仍称 only health endpoints | `main.ts:27` | 文档未随业务更新 | 集成方被误导 | 更新接口描述 | P3 | 无 |
| F-22 | Quote Access A4 | 明确未实现 | `quote.controller.ts:30-31` | 设计上由 `/quotes` 原子创建 | 既有 Quote 无法单独增发凭证 | 仅登记，不改冻结语义 | P3 | 无 |
| F-23 | 全局 UI 错误边界 | 无 loading/error/not-found/global-error | `apps/web/src/app/**` 未发现 | 全局异常态未建设 | 错误时可能白屏或闪烁 | 增加根级和分段边界 | P1 | 无 |
| F-24 | i18n | 无 i18n/locale 文件，`lang="zh-Hant"` 与 UI 不符 | `apps/web/src/app/layout.tsx:15` | 未做本地化体系 | SEO/无障碍语义错误 | 改 `zh-CN` 或引入 i18n | P2 | 无 |
| F-25 | Website 发布文案陈旧 | 弹窗称公开页未开放，但 `/w/[slug]` 已上线 | `publish-dialog.tsx:55,91`、`app/w/[slug]/page.tsx` | 文案未同步 | 用户误判功能不可用 | 更新文案与可访问 URL | P2 | 无 |
| F-26 | 未消费 API | KYB history、Website rollback/releases 定义但未用 | `auth-api.ts:408`、`website-api.ts:143,149` | UI 未接入口 | 审核历史/版本回滚不可用 | 接入页面或删除误导性声明 | P2 | 部分依赖 F-04 |
| F-27 | 平台前端路由保护 | middleware 只保护 `/dashboard` | `apps/web/src/middleware.ts:18` | 平台靠 API 与 layout 过滤 | 可能闪烁，非安全边界漏洞 | 增加 UX guard | P3 | 无 |
| F-28 | 平台用户/角色/配置管理 | 无 API/表 | `platform.controller.ts`、数据库无 config 表 | bootstrap 脚本态，缺管理界面 | 平台不能自助运维 | 新增用户/角色/配置域 | P2 | 无外部服务；新 Migration |
| F-29 | 商户细粒度 RBAC | 仅 owner 断言 | `identity.service.ts:661-668`；其他 merchant controller 未校验角色 | 同租户任意成员可操作全部 API | 内部越权风险 | 增加商户角色守卫 | P2 | 无 |
| F-30 | Web 页面/组件无测试 | 12 个 Web 测试均在 `lib` | `apps/web/src/**` | 页面和 Website Editor 无测试 | UI 回归不可控 | 补关键页面 E2E/组件测试 | P1 | 无 |
| F-31 | Worker 测试不足 | `worker.test.ts` 只测 redisConfig | `apps/worker/src/worker.test.ts:1-10` | 未测队列注册、关闭、扫描回写 | Worker 回归不可控 | 补行为测试 | P1 | 无 |
| F-32 | scan-core 零测试 | package 声明 test 但无测试文件 | `packages/scan-core` | 测试寄生在 API 层 | 包级回归缺证据 | 建包内测试或显式声明边界 | P2 | 无 |
| F-33 | CI 与制度不一致 | `verify:baseline` 因 manifest 缺失必然失败 | `.github/workflows/ci.yml`、`verify-baseline.mjs:12-15`、根目录无 `GCOS_M0_BASELINE_MANIFEST.md` | 基线资产缺失 | 门禁不可信 | 恢复/重建基线 manifest 并纳入 CI | P1 | 需授权 |
| F-34 | CI 覆盖不足 | 无 PG16/E2E/Worker/credgen | `.github/workflows/ci.yml:1-35` | CI 仅 Node 基础链路 | 关键链路依赖人工执行 | 分层补 CI job | P2 | 运行环境授权 |
| F-35 | 0023–0027 未入权威 Migration registry | 源码存在，权威 registry seed 只到 0022 | `0023:12-13`、`0024:11-12`、`postgres_migration_ledger_control_v2.sql:665-713` | 独立/隔离注册策略未统一 | 权威控制面无法表达真实状态 | 建独立扩展 registry 并对账 | P0 | 执行授权；不改冻结控制 SQL |
| F-36 | DEFINER 验收基线过期 | 现有基线断言 27/30 个 DEFINER，新增迁移含大量 DEFINER | `postgres_security_acceptance.sql:61-63`、`postgres_security_acceptance_def30.sql:54-57` | 阶段基线未覆盖 0023–0027 | 当前权限矩阵无充分验收证据 | 建新独立验收脚本 | P0 | 授权；不改冻结脚本 |
| F-37 | 重复构建产物目录 | 多份 `dist_pre_*`、`.next_pre_*` 存在 | `apps/api/dist_pre_*`、`apps/web/.next_pre_*` | 历史安全对齐与构建归档并存 | 证据污染/误启动风险 | 只确保 package.json 启动入口引用正式 dist；不擅自删除备份 | P2 | POLICY-004，不删历史备份 |
| F-38 | 文档声明与源码不一致 | Capability Registry、M8 门禁、Provider adapter、E2E 等仅在文档声明 | `POST_E_SECURITY_AUDIT_GAP_REGISTER.md`、源码未找到 | 设计/治理文档未落地 | 不得据文档判 PASS | 维持 NEEDS_VERIFICATION/BLOCKED，授权后逐项实施 | P1 | 多为外部/治理授权 |

---

## 5. 重复模块与可复用基础设施

发现以下高价值基础设施，后续集中开发应优先复用，避免重复实现：

1. **三端 Shell 与 UI Primitives**  
   `apps/web/src/components/buyer-shell.tsx`、`merchant-shell.tsx`、`platform-shell.tsx`、`merchant-ui.tsx`。  
   已统一导航、状态徽标、表格、空态、Modal、Toast、图表。

2. **统一 API Result 模式**  
   `apps/web/src/lib/auth-api.ts`、`order-api.ts`、`platform-api.ts`、`website-api.ts`。  
   可继续承载争议、客服、通知等新页面 API client。

3. **筛选与 CSV 导出**  
   `apps/web/src/lib/order-filters.ts`。  
   可扩展到争议、工单、商户审核列表。

4. **Website BlockRenderer/AutosaveQueue**  
   `apps/web/src/components/website-editor/block-renderer.tsx`、`use-editor.ts`。  
   可作为内容型页面与草稿自动保存范式。

5. **多租户事务与 RLS**  
   `apps/api/src/db/database.module.ts:56-105`：  
   `withTenant` / `withAuthenticatedTenant`、`SET LOCAL`、ULID 校验、回滚。

6. **平台 DEFINER 权限位与 step-up**  
   `platform.guard.ts`、`commercial-platform.guard.ts`、`platform.service.ts`。  
   可用于用户管理、系统配置、争议裁决、客服分派。

7. **Outbox/Worker 骨架**  
   0023 `alert_outbox`、`worker_task`；  
   `apps/api/src/payment-intake/alert-outbox.relay.ts:26-75`；  
   `payment-worker.ts:21-77`。  
   可直接复用于通知、客服、争议、风险任务。

8. **状态机范式**  
   `refund/refund.state-machine.ts`、`product/product.service.ts`、`identity/identity.types.ts`。  
   显式转移白名单 + 审计 + fail-closed 可直接复用。

9. **不可变追加表与摘要约束**  
   0023/0024/0025/0027 中的 append-only trigger、摘要 CHECK、幂等键。  
   新争议证据、客服回复、身份材料应按此模式设计。

10. **PG16 隔离验证资产**  
   历史退款矩阵、credgen fencing 测试、migration ledger脚本族。  
   可作为后续新域验收基线。

---

## 6. 可以不依赖外部服务完成的开发清单

以下工作不需要真实 Provider、真实资金、真实身份核验或生产部署即可实施，但仍需新任务授权和 POLICY-004 前置备份：

1. 争议系统内部闭环：数据表、状态机、买家提交、平台裁决、证据摘要、审计。
2. 客服工单内部闭环：工单、分类、状态、分派、回复、平台工作台。
3. 通知领域内部骨架：`notification_outbox`、模板、用户通知中心、失败重试；真实邮件/短信 transport 后接。
4. 统一身份资料持久化模型：KYC/KYB/UBO/董事/法代/授权代表关系、材料元数据、审核 case、人工复核 API；真实 Provider 后接。
5. 平台用户/角色/系统配置管理 API 与页面。
6. 商户细粒度 RBAC。
7. Cart/Quote/Checkout 前端接通或产品路径澄清。
8. 全局 `loading/error/not-found/global-error` 页面。
9. i18n 基础：`lang="zh-CN"` 或正式 locale 方案。
10. `merchant overview` 静态清单改为真实能力清单。
11. Website 发布文案、KYB history、Website rollback/releases UI。
12. AlertOutboxRelay、LedgerRecoveryWorker、支付恢复任务的调度入口与可观测性。
13. ReconciliationService 注册、adapter、差异工作台。
14. Worker 行为测试、scan-core 测试、Web 页面/组件测试。
15. CI 门禁修复：基线 manifest、PG16、Worker、E2E 分层 job。
16. Health ready 探针或降级为 liveness-only 的诚实语义。
17. DEFINER 与 Migration 控制平面的独立验收资产。

---

## 7. 必须等待外部服务或外部授权的事项

| 事项 | 阻断原因 | 当前状态 |
|---|---|---|
| 真实支付 Provider 收款/退款/结算 | Provider 合同、API、密钥、Webhook 验签与轮换未闭合 | BLOCKED_EXTERNAL |
| Provider Retrieve 权威证据链 | P0-A 完整关闭依赖真实权威字段/状态/签名 | BLOCKED_BY_PROVIDER_CONTRACT |
| 真实 KYC/KYB 身份核验 | 合规 Provider、法务政策、资料留存规则未授权 | BLOCKED_EXTERNAL |
| 邮件/短信验证码与通知投递 | Notifier 未授权/未接线 | BLOCKED_EXTERNAL |
| ClamAV 扫描 Worker 部署 | API 只入队，最终判定由外部 Worker 写 PG | NEEDS_VERIFICATION |
| 生产数据库、Redis、对象存储、云部署 | 未授权 | NOT_AUTHORIZED |
| 真实资金、钱包、余额、payout | 未授权；Ledger v1 仍 observation-only | NOT_AUTHORIZED |
| 0023–0027 权威控制面对账 | 需要独立执行/验收授权 | NEEDS_VERIFICATION |
| F/G/H、P0-B/C/D | 未授权 | NOT_AUTHORIZED |
| 应用级跨进程并发、响应丢失、服务中断恢复 | 尚未执行授权验证 | NOT_TESTED |

---

## 8. 推荐集中开发顺序

### 第 1 工作包：前台体验与真实路径纠偏（无外部依赖）

目标：先把用户可见的空壳、陈旧文案、错误态、前后端未接通修正。

- 补全局 error/loading/not-found/global-error。
- 修正 `lang` 与 i18n 基础。
- 修正 Website 发布文案。
- 接通 KYB history 与 Website rollback/releases。
- 明确并接通 Cart/Quote/Checkout 前端路径，或明确当前公开单品下单为唯一产品路径。
- 修正 `merchant overview` 虚假 implemented 清单。

### 第 2 工作包：内部运营闭环（无外部 Provider）

目标：补齐“平台能运营”的核心业务域。

- 争议系统。
- 客服工单。
- 通知内部 outbox 与用户通知中心。
- 平台用户/角色/系统配置。
- 商户细粒度 RBAC。
- 独立风险案件/规则骨架。

### 第 3 工作包：身份合规内部骨架（不上真实 KYC/KYB）

目标：让身份资料与人工审核不再依赖进程内存。

- KYC/KYB case 持久化。
- UBO/董事/法代/授权代表关系表。
- 材料元数据与审计导出。
- 平台人工复核 API。
- 与 `merchant_review` 建立明确桥接。
- 真实 Provider 仅保留接口位置，不实现真实核验。

### 第 4 工作包：后台任务、测试与 CI 门禁

目标：消除“有类无入口、有代码无证据”。

- AlertOutboxRelay / LedgerRecoveryWorker / 支付恢复调度入口。
- ReconciliationService 注册与差异工作台。
- Worker 行为测试、scan-core 测试、Web 页面测试。
- 修复 CI baseline manifest 与门禁覆盖。
- 新增 DEFINER/Migration 控制面验收资产。

### 第 5 工作包：外部服务闭合（暂缓，需合同与授权）

目标：只在合同/授权完成后推进。

- Provider Retrieve API 与权威证据字段。
- Webhook 验签、密钥轮换。
- 真实支付、退款、结算。
- 真实 KYC/KYB Provider。
- 邮件/短信通知 Provider。
- PG16 运行态、应用级并发、故障恢复验证。
- 生产部署与 M8 Go/No-Go。

---

## 9. 冻结成果保护记录

本审计未修改、未建议修改以下冻结语义：

- `PAY-SM`：`packages/contracts/src/payment-state-machine.ts`。
- `PAY-EI`：`apps/api/src/payment-intake/**` 与 0023 已冻结语义。
- `Financial Ledger v1`：0024、observation-only、不可变账本与幂等约束。
- `Refund R2`：0025、退款状态机、P0-A UNKNOWN fail-closed 语义。
- Buyer/Guest Checkout：D-7 单事务冻结、AUTO-RESUME DISABLED。
- Phase 3.1 E：0027、`MOCK_ONLY_ORDER_BINDING`、FinancialEvent/FinancialObservation 证据模型。
- P0-A 安全修复：默认 `FailClosedUnknownRecoveryEvidenceAdapter`、依赖注入修复、模块可见性修复。
- 权威 Migration V2 控制 SQL、0006/0013/0014/finalize 签名/intent 白名单。

所有新能力均应在独立 bounded context / 新 Migration / 新 API 中实现，不得反向改写冻结对象。

---

## 10. 本次审计执行记录

### 10.1 已执行

- 只读扫描前端路由、组件、API client、middleware、全局样式。
- 只读扫描 API module/controller/service/guard/adapter/worker。
- 只读扫描 Migration 0001–0027、控制 SQL、RLS、DEFINER、角色与权限位。
- 只读核对测试文件分布与关键测试覆盖。
- 只读核对 Worker、CI、脚本与关键 docs 声明。
- 对照文档声明与源码实现，标出“文档有、源码无”的项目。

### 10.2 未执行

- 未修改源码、页面、API、Migration、SQL、测试或配置。
- 未执行构建、测试、lint、format。
- 未连接数据库、Redis、MinIO、Provider。
- 未执行任何资金操作、真实退款、结算或 Payout。
- 未部署生产环境。
- 未删除、清理或 prune 任何备份。
- 未进入 P0-B/C/D、F/G/H。

### 10.3 证据边界

- 历史 PASS/测试结果仅作为既有证据引用，本轮未复跑。
- `NEEDS_VERIFICATION`、`BLOCKED_EXTERNAL`、`NOT_TESTED` 未被推断为 PASS。
- Mock、内存态、Noop、未注册服务均未被描述为真实能力。

---

## 11. 最终结论

当前 GCOS 已经具备真实电商交易骨架、冻结的资金安全核心、真实 API 与 Postgres 持久化，并且前端并非静态原型。但从“内部功能完整平台”标准看，仍有明显缺口：

```text
PLATFORM_FUNCTIONAL_COMPLETENESS: PARTIAL
INTERNAL_PLATFORM_COMPLETE: NO
COMMERCIAL_RELEASE_STATUS: NOT READY
```

下一轮应集中实施的内部工作包为：

1. 前台体验与真实路径纠偏；
2. 争议、客服、通知、平台用户/角色/配置；
3. 身份合规持久化与人工复核内部骨架；
4. Worker、Outbox、Reconciliation、测试与 CI 门禁；
5. Provider 合同闭合及真实服务接入暂缓，等待外部授权。

可以立即开发的，是第 1–4 工作包中不依赖真实 Provider、真实资金、真实 KYC/KYB、生产数据库和生产部署的部分；但必须先有新任务授权，并按 POLICY-004 在代码变更前完成正式完整备份。

必须暂缓的，是真实支付、真实 Provider 权威证据、真实身份核验、邮件/短信外部投递、生产部署、F/G/H 以及任何触碰真实资金的操作。

本报告不改变任何既有授权边界，不构成源码实施授权，也不构成商业发布就绪声明。
