# GCOS Phase 16 全量 PRD Requirement Traceability Matrix

权威源：`baseline/m0/01_PRD/GCOS_Core_Product_Production_PRD_v2.2.docx`（SHA-256 `771f4cd711d13868645b787e0607fc5b5ad3578b93d7c0a130556557c2c132fd`，已独立核对）。

状态口径（仅允许六种）：`DONE` / `PARTIAL` / `NOT_IMPLEMENTED` / `BLOCKED_EXTERNAL` / `BLOCKED_AUTHORIZATION` / `NOT_VERIFIED`。
**PARTIAL、NOT_VERIFIED、BLOCKED_* 一律不计入 DONE 完成率。**

## 状态汇总
| 状态 | 数量 | 占比 | 计入完成 |
| --- | ---: | ---: | --- |
| DONE | 51 | 37.5% | 是 |
| PARTIAL | 53 | 39.0% | 否 |
| NOT_IMPLEMENTED | 15 | 11.0% | 否 |
| BLOCKED_EXTERNAL | 8 | 5.9% | 否 |
| BLOCKED_AUTHORIZATION | 9 | 6.6% | 否 |
| NOT_VERIFIED | 0 | 0.0% | 否 |
| **合计** | **136** | **100%** | DONE=51 (37.5%) |

## 逐项矩阵
| Req ID | 需求 | 模块 | 端 | 优先级 | 状态 | 代码/API 引用 | 测试 | 证据 | 缺口/阻塞 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AUTH-001 | 邮箱注册与唯一身份 | 身份认证与账户安全 | 三端 | P0 | PARTIAL | apps/api/src/auth/auth.controller.ts:27 POST /auth/register; auth.service.ts register() | apps/api/src/auth/auth.service.test.ts | internal-platform-completion REGRESSION_TEST.log (887 PASS) | 注册与唯一身份实现；但邮箱验证/滥用防护未落地，非完整账户闭环 |
| AUTH-002 | 邮箱验证与滥用防护 | 身份认证与账户安全 | 三端 | P0 | PARTIAL | apps/api/src/auth/account-security.controller.ts:58/76 email-verification/request\|confirm；account-security.service.ts issueEmailVerification/verifyEmail | apps/api/src/auth/account-security.service.test.ts | 无 | 历史矩阵标 NOT_IMPLEMENTED 系失真：account-security.controller.ts 实际提供 email-verification/request(58) 与 confirm(76)，service 含 issueEmailVerification/verifyEmail；但滥用防护限流覆 |
| AUTH-003 | 登录、会话和登出 | 身份认证与账户安全 | 三端 | P0 | DONE | auth.controller.ts:47/67 POST login/logout, :76 GET me；platform-auth.controller.ts 独立平台会话 | auth.service.test.ts、session 相关测试 | Buyer/Guest 授权 D-1~D-13、平台会话测试 PASS | 登录/会话/登出有真实 API 与测试 |
| AUTH-004 | 多因素认证 | 身份认证与账户安全 | 三端 | P0 | PARTIAL | apps/api/src/auth/account-security.controller.ts:130/138/156/179/201 mfa enroll\|confirm\|unbind\|recovery/request\|recovery/complete；mfa-policy.ts；mfa-enforcem | apps/api/src/auth/account-security.service.test.ts；mfa-real-flow.runtime.integration.test.ts；phase9-mfa-recovery.static.test.ts | 无 | 历史矩阵标 NOT_IMPLEMENTED 系失真：account-security.controller.ts 提供 mfa/enroll(130)/confirm(138)/unbind(156)/recovery/request(179)/recovery/complete(201)，并有 mfa-policy. |
| AUTH-005 | 密码重置与账户恢复 | 身份认证与账户安全 | 三端 | P0 | PARTIAL | apps/api/src/auth/account-security.controller.ts:94/112 password-reset/request\|confirm；account-security.service.ts issuePasswordReset/resetPassword | apps/api/src/auth/account-security.service.test.ts | 无 | 历史矩阵标 NOT_IMPLEMENTED 系失真：password-reset/request(94)/confirm(112) 与 issuePasswordReset/resetPassword 已实现；生产邮件送达链路未授权，故 PARTIAL |
| AUTH-006 | 账户资料与联系方式变更 | 身份认证与账户安全 | 三端 | P0 | PARTIAL | auth.controller.ts GET me；merchant.controller.ts PATCH profile；account 页面存在 | merchant controller 测试 | website-remediation 报告 §1 | 部分资料可改（商户 profile）；登录邮箱/密码修改未开放（历史 F-14 类） |
| AUTH-007 | 账号限制与申诉 | 身份认证与账户安全 | 三端 | P0 | PARTIAL | platform-ops.controller.ts:457 POST users/:id/status（平台侧）；identity appealDecision | identity/platform-review.test.ts | internal-platform-completion B 工作包 | 平台用户限制与身份申诉有内部实现；账户级限制/申诉闭环不完整 |
| AUTH-008 | 数据导出与账户关闭 | 身份认证与账户安全 | 三端 | P1 | PARTIAL | 无账户关闭/数据导出 API（identity requestIdentityExport 为 NOT_SUPPORTED_IN_SOURCE_IMPL 且仅身份资料） | 无 | 无 | account-lifecycle 提供身份导出/删除编排，但 requestIdentityExport 源实现为 NOT_SUPPORTED_IN_SOURCE_IMPL 且仅身份资料；账户关闭与全量数据导出未闭合 |
| TEN-001 | Tenant 创建 | 多租户与团队 | 平台/商户 | P0 | DONE | 0001_auth_tenant.sql；db/database.module.ts withTenant/withAuthenticatedTenant；auth register 建 tenant | db/database.module.test、auth 测试 | credgen 安全测试、PG16 迁移 0001 PASS（历史） | Tenant 创建与上下文解析有真实持久化与安全门禁 |
| TEN-002 | Tenant 上下文解析 | 多租户与团队 | 平台/商户 | P0 | DONE | 0001_auth_tenant.sql；db/database.module.ts withTenant/withAuthenticatedTenant；auth register 建 tenant | db/database.module.test、auth 测试 | credgen 安全测试、PG16 迁移 0001 PASS（历史） | Tenant 创建与上下文解析有真实持久化与安全门禁 |
| TEN-003 | 团队邀请 | 多租户与团队 | 平台/商户 | P0 | PARTIAL | 0001 membership 表；platform-ops users/:id/role；商户侧仅 owner 断言 | platform-admin.test.ts | internal-platform-completion B 工作包 | 平台用户角色可管理；团队邀请与商户细粒度 RBAC 不完整（历史 F-29） |
| TEN-004 | 角色分配和撤销 | 多租户与团队 | 平台/商户 | P0 | PARTIAL | 0001 membership 表；platform-ops users/:id/role；商户侧仅 owner 断言 | platform-admin.test.ts | internal-platform-completion B 工作包 | 平台用户角色可管理；团队邀请与商户细粒度 RBAC 不完整（历史 F-29） |
| TEN-005 | 组织状态 | 多租户与团队 | 平台/商户 | P0 | DONE | 0001 tenant.status + 0009 lifecycle；platform.controller.ts:47 POST merchants/:id/status | platform 测试 | PG16 0009 lifecycle PASS（历史） | 组织状态机完整 |
| TEN-006 | 多租户隔离 | 多租户与团队 | 平台/商户 | P0 | DONE | db/database.module.ts SET LOCAL + ULID 校验；RLS/FORCE RLS 全表；跨租户负向测试 | order-settlement-transaction.test、credgen 安全测试 | K4 隔离 + credgen A 118 PASS、PAY-EI 34/34 | 多租户隔离有源码、测试与 PG16 证据 |
| TEN-007 | 租户导出与关闭 | 多租户与团队 | 平台/商户 | P1 | NOT_IMPLEMENTED | 无租户导出/关闭 API | 无 | 无 | 全库无 tenant export/close API；account-lifecycle 仅限个人账户生命周期 |
| ONB-001 | 商户资料表单 | 商户准入 | 商户/平台 | P0 | PARTIAL | merchant-operations.service.ts getProfile/patchProfile；dashboard/settings 表单 | merchant 测试 | website-remediation 报告 | 商户资料表单存在，但部分字段/审核联动不完整 |
| ONB-002 | 平台审核工作流 | 商户准入 | 商户/平台 | P0 | PARTIAL | platform/platform-operations.service.ts merchant-reviews/decide；0007/0026 merchant_review 表；merchant-kyb.controller | platform-review.test.ts、identity 测试 | internal-platform-completion C/D 工作包（源码+离线测试 PASS） | 平台审核工作流有源码与测试；运行态 PG16 与真实审核数据未验证 |
| ONB-003 | Provider onboarding 独立状态 | 商户准入 | 商户/平台 | P0 | BLOCKED_EXTERNAL | identity/merchant-kyb.controller.ts:20 GET status；identity.types.ts provider_verification=NOT_PERFORMED | identity/internal-simulation.test.ts | POST_E SEC-04 PARTIAL | Provider onboarding 真实状态依赖 Provider 合同与 Sandbox；当前仅独立状态字段与内部模拟 |
| ONB-004 | 商品类别准入 | 商户准入 | 商户/平台 | P0 | PARTIAL | product 分类字段 category；无独立准入规则引擎 | product.service.test.ts | 无 | 商品类别字段存在，准入政策判定未建模 |
| ONB-005 | 复审与申诉 | 商户准入 | 商户/平台 | P1 | PARTIAL | identity-lifecycle.controller.ts:152 appeal；platform review decision | platform-review.test.ts | internal-platform-completion C | 身份申诉有内部实现；商户复审申诉完整流程未闭合 |
| STORE-001 | 店铺创建和标识 | 店铺与建站 | 商户 | P0 | DONE | store.controller.ts POST/GET/PATCH/:id/publish/:id/pause/:id/resume；0002_store.sql | store 相关测试 | 功能完整性审计 COMPLETE + PG16 0002 历史 PASS | 店铺创建/暂停/恢复有真实 API 与持久化 |
| STORE-002 | GCOS 子域名 | 店铺与建站 | 商户 | P0 | DONE | store 子域名 slug 字段；public-store controller；s/[slug] 路由 | public-order 测试 | 功能完整性审计 COMPLETE | GCOS 子域名与公开店铺已实现 |
| STORE-003 | 自定义域名 | 店铺与建站 | 商户 | P1 | BLOCKED_AUTHORIZATION | store.controller.ts 无自定义域名路由；PRD 0.3 明确降级 P0.5；C2 域名降级规则在补充规格 | 无 | PRD 0.3 降级决策、v2.1 补充 C2 | 自定义域名 PRD 0.3 明确降级 P0.5；C2 降级规则已在补充规格，工程实现待授权 |
| STORE-004 | 模板和区块编辑 | 店铺与建站 | 商户 | P0 | DONE | website.controller.ts pages CRUD/draft/publish/rollback；website-editor 组件 | website-api.w2.test.ts、website-w2.service.test.ts | website-remediation 报告 E 域 PASS | 模板与区块编辑（2 套 starter）完整实现并测试 |
| STORE-005 | 页面发布和回滚 | 店铺与建站 | 商户 | P0 | DONE | website.controller.ts publish/unpublish/rollback/releases；0011/0012 | website 测试 | website-remediation E 域 PASS | 页面发布与回滚实现并接线 |
| STORE-006 | SEO 与搜索 | 店铺与建站 | 商户 | P1 | PARTIAL | website SEO generateMetadata；sitemap.ts/robots.ts 未生成 | website 静态测试 | website-remediation §2 未完成项 2 | generateMetadata SEO 已实现；robots 有 2 文件命中，sitemap 全库 0 命中，SEO/search 未闭合 |
| STORE-007 | 品牌主题 | 店铺与建站 | 商户 | P1 | PARTIAL | website theme-presets 路由 + settings；品牌主题字段 | website-api.w2.test.ts | website-remediation E | 主题预设与站点设置实现；深度品牌定制有限 |
| STORE-008 | 店铺暂停 | 店铺与建站 | 商户 | P0 | DONE | store.controller.ts POST/GET/PATCH/:id/publish/:id/pause/:id/resume；0002_store.sql | store 相关测试 | 功能完整性审计 COMPLETE + PG16 0002 历史 PASS | 店铺创建/暂停/恢复有真实 API 与持久化 |
| CAT-001 | 商品类型与分类 | 商品目录 | 商户/买家 | P0 | DONE | product.controller.ts GET/POST/PATCH/:id/:id/status；0004_product.sql；版本/审计字段 | product.service.test.ts | 功能完整性审计 COMPLETE | 商品类型/草稿发布/版本审计实现 |
| CAT-002 | 商品草稿与发布 | 商品目录 | 商户/买家 | P0 | DONE | product.controller.ts GET/POST/PATCH/:id/:id/status；0004_product.sql；版本/审计字段 | product.service.test.ts | 功能完整性审计 COMPLETE | 商品类型/草稿发布/版本审计实现 |
| CAT-003 | 价格与可售范围 | 商品目录 | 商户/买家 | P0 | DONE | product 价格最小货币单位字段；quote snapshot 定价 | product/quote 测试 | 金额一致 P0 门禁 | 价格与可售范围实现 |
| CAT-004 | 数字商品文件关联 | 商品目录 | 商户/买家 | P0 | PARTIAL | file.assertAttachable；product 文件关联；0003/0005 | file 测试 | 功能完整性审计 | 数字商品文件关联有实现；深层授权校验依赖文件模块 |
| CAT-005 | 委托服务需求表单 | 商品目录 | 商户/买家 | P0 | PARTIAL | fulfillment.service-profiles；quote 委托报价；product form | fulfillment.test.ts | internal-platform-completion C | 委托需求表单元数据实现；完整委托表单体验有限 |
| CAT-006 | 委托套餐与加购项 | 商品目录 | 商户/买家 | P1 | BLOCKED_AUTHORIZATION | P1；PRD 0.3 明确降级 P0.5 | 无 | PRD 0.3 降级决策 | PRD 0.3 明确 P1 降级 P0.5 |
| CAT-007 | 商品库存与购买限制 | 商品目录 | 商户/买家 | P1 | BLOCKED_AUTHORIZATION | P1；PRD 0.3 明确降级 P0.5 | 无 | PRD 0.3 降级决策 | PRD 0.3 明确 P1 降级 P0.5 |
| CAT-008 | 折扣与优惠码 | 商品目录 | 商户/买家 | P1 | BLOCKED_AUTHORIZATION | 无优惠码 API；DEC-006 MVP 不做优惠券；PRD P1 | 无 | DEC-006 创始人默认值 | DEC-006 MVP 不做优惠券；PRD P1 |
| CAT-009 | 商品版本与审计 | 商品目录 | 商户/买家 | P0 | DONE | product.controller.ts GET/POST/PATCH/:id/:id/status；0004_product.sql；版本/审计字段 | product.service.test.ts | 功能完整性审计 COMPLETE | 商品类型/草稿发布/版本审计实现 |
| BUY-001 | 公开店铺浏览 | 买家结账 | 买家 | P0 | DONE | public-order.controller.ts GET stores/:slug/products；buyer/session + claim request/confirm；0020 trust anchor | buyer 测试、public-order 测试 | Buyer/Guest D-1~D-13 全批准 + PG16 D-7 PASS | 公开浏览与买家归属/认领实现并冻结 |
| BUY-002 | 买家账户与订单归属 | 买家结账 | 买家 | P0 | DONE | public-order.controller.ts GET stores/:slug/products；buyer/session + claim request/confirm；0020 trust anchor | buyer 测试、public-order 测试 | Buyer/Guest D-1~D-13 全批准 + PG16 D-7 PASS | 公开浏览与买家归属/认领实现并冻结 |
| BUY-003 | 购物车范围 | 买家结账 | 买家 | P0 | DONE | cart.controller.ts + buyer-scoped-cart.controller.ts CRUD/cancel；0014/0014a | cart 测试 8、buyer-scoped-cart.test | 隔离 PG 4/4、0016–0022 83/83（历史） | 单商户购物车实现（跨商户按 PRD 排除） |
| BUY-004 | 结账前报价 | 买家结账 | 买家 | P0 | DONE | quote.controller.ts create/consume；buyer-checkout.service.ts checkout；feePolicy/feeLine 计算；0021 bridge | quote 测试 6、checkout 测试 4、buyer-checkout.runtime.integration.test | Buyer Checkout 隔离 PG/Redis/HTTP 4/4、DEF-30 30/30、冻结 D-7 | 报价/费用主价/结账确认/防重复/异常过期在冻结链路完整实现 |
| BUY-005 | 强制费用主价展示 | 买家结账 | 买家 | P0 | DONE | quote.controller.ts create/consume；buyer-checkout.service.ts checkout；feePolicy/feeLine 计算；0021 bridge | quote 测试 6、checkout 测试 4、buyer-checkout.runtime.integration.test | Buyer Checkout 隔离 PG/Redis/HTTP 4/4、DEF-30 30/30、冻结 D-7 | 报价/费用主价/结账确认/防重复/异常过期在冻结链路完整实现 |
| BUY-006 | 结账身份、条款与确认 | 买家结账 | 买家 | P0 | DONE | quote.controller.ts create/consume；buyer-checkout.service.ts checkout；feePolicy/feeLine 计算；0021 bridge | quote 测试 6、checkout 测试 4、buyer-checkout.runtime.integration.test | Buyer Checkout 隔离 PG/Redis/HTTP 4/4、DEF-30 30/30、冻结 D-7 | 报价/费用主价/结账确认/防重复/异常过期在冻结链路完整实现 |
| BUY-007 | 订单创建与防重复提交 | 买家结账 | 买家 | P0 | DONE | quote.controller.ts create/consume；buyer-checkout.service.ts checkout；feePolicy/feeLine 计算；0021 bridge | quote 测试 6、checkout 测试 4、buyer-checkout.runtime.integration.test | Buyer Checkout 隔离 PG/Redis/HTTP 4/4、DEF-30 30/30、冻结 D-7 | 报价/费用主价/结账确认/防重复/异常过期在冻结链路完整实现 |
| BUY-008 | 结账异常及过期 | 买家结账 | 买家 | P0 | DONE | quote.controller.ts create/consume；buyer-checkout.service.ts checkout；feePolicy/feeLine 计算；0021 bridge | quote 测试 6、checkout 测试 4、buyer-checkout.runtime.integration.test | Buyer Checkout 隔离 PG/Redis/HTTP 4/4、DEF-30 30/30、冻结 D-7 | 报价/费用主价/结账确认/防重复/异常过期在冻结链路完整实现 |
| BUY-009 | 买家订单中心 | 买家结账 | 买家 | P0 | DONE | buyer-order-center.controller.ts GET /buyer/orders；0029_buyer_order_list.sql；orders 页面 | buyer-order-center.test.ts、buyer-order-page.static.test.ts | website-remediation A 域本轮实现 + 全量测试 PASS | 买家订单中心本轮新增并测试 |
| BUY-010 | 本地化显示 | 买家结账 | 买家 | P1 | PARTIAL | site-i18n 五语言官网；checkout 本地化显示有限 | site-i18n.test.ts | website-remediation E 域 PASS | 官网本地化实现；买家交易链路本地化不完整 |
| ORD-001 | 订单主数据与快照 | 订单履约 | 商户/买家 | P0 | DONE | order.service.ts create/mockPay/cancel/get；0006 + 0021/0022；订单与支付状态分离 | order.service.test.ts、order-cancel.unit.test.ts | Commerce Lifecycle 20/20、功能完整性审计 COMPLETE | 订单主数据/状态分离/状态机/取消过期实现 |
| ORD-002 | 订单与付款状态分离 | 订单履约 | 商户/买家 | P0 | DONE | order.service.ts create/mockPay/cancel/get；0006 + 0021/0022；订单与支付状态分离 | order.service.test.ts、order-cancel.unit.test.ts | Commerce Lifecycle 20/20、功能完整性审计 COMPLETE | 订单主数据/状态分离/状态机/取消过期实现 |
| ORD-003 | 订单状态机 | 订单履约 | 商户/买家 | P0 | DONE | order.service.ts create/mockPay/cancel/get；0006 + 0021/0022；订单与支付状态分离 | order.service.test.ts、order-cancel.unit.test.ts | Commerce Lifecycle 20/20、功能完整性审计 COMPLETE | 订单主数据/状态分离/状态机/取消过期实现 |
| ORD-004 | 商户工作队列 | 订单履约 | 商户/买家 | P0 | DONE | order.controller.ts listMerchantOrdersPage；merchant dashboard/orders | order 测试 | 功能完整性审计 COMPLETE | 商户工作队列实现 |
| ORD-005 | 委托履约阶段 | 订单履约 | 商户/买家 | P0 | PARTIAL | fulfillment.controller.ts service-profiles/orders/events；FulfillmentModule；0021 bridge | fulfillment.test.ts | internal-platform-completion C 源码 + 离线测试 PASS | 委托履约阶段有源码与测试；完整里程碑为 P0.5 降级且运行态未验证 |
| ORD-006 | 数字交付 | 订单履约 | 商户/买家 | P0 | DONE | order.service.ts getBuyerDownload + entitlement；file download-url；0006 | entitlement 测试、order 测试 | 功能完整性审计 COMPLETE | 数字交付实现 |
| ORD-007 | 验收与自动完成 | 订单履约 | 商户/买家 | P1 | NOT_IMPLEMENTED | 无验收自动完成定时器/规则 | 无 | 无 | P1 自动完成未实现 |
| ORD-008 | 取消与过期 | 订单履约 | 商户/买家 | P0 | DONE | order.service.ts create/mockPay/cancel/get；0006 + 0021/0022；订单与支付状态分离 | order.service.test.ts、order-cancel.unit.test.ts | Commerce Lifecycle 20/20、功能完整性审计 COMPLETE | 订单主数据/状态分离/状态机/取消过期实现 |
| ORD-009 | 退款申请与售后入口 | 订单履约 | 商户/买家 | P0 | PARTIAL | refund-buyer.controller.ts refund-requests；订单详情退款入口 | refund 测试 7 | R2 REFUND PASS（源码+PG16 隔离） | 退款申请入口实现；真实退款受 Provider 阻断 |
| ORD-010 | 订单沟通与争议 | 订单履约 | 商户/买家 | P1 | PARTIAL | ops dispute + ticket API（buyer/merchant/platform）；OrderMessage 部分 | dispute/ticket 测试 2+1 | internal-platform-completion B | 订单沟通与争议内部实现；运行态与订单级消息关联未完全验证 |
| FEE-001 | 四类收入独立建模 | 费率引擎 | 平台 | P0 | DONE | financial-ledger/domain/policy.ts、quote-snapshot-v2.ts；quote.dto.ts feeLine；platformFee/commission 符号 16/24 命中 | quote 测试、financial-ledger domain.test | 冻结费率语义 + 金额一致门禁 | 四类收入/买家服务费/抽成/精度/政策命中实现（observation-only 账本） |
| FEE-002 | 买家端平台服务费 | 费率引擎 | 平台 | P0 | DONE | financial-ledger/domain/policy.ts、quote-snapshot-v2.ts；quote.dto.ts feeLine；platformFee/commission 符号 16/24 命中 | quote 测试、financial-ledger domain.test | 冻结费率语义 + 金额一致门禁 | 四类收入/买家服务费/抽成/精度/政策命中实现（observation-only 账本） |
| FEE-003 | 商户订单抽成 | 费率引擎 | 平台 | P0 | DONE | financial-ledger/domain/policy.ts、quote-snapshot-v2.ts；quote.dto.ts feeLine；platformFee/commission 符号 16/24 命中 | quote 测试、financial-ledger domain.test | 冻结费率语义 + 金额一致门禁 | 四类收入/买家服务费/抽成/精度/政策命中实现（observation-only 账本） |
| FEE-004 | 计价与精度 | 费率引擎 | 平台 | P0 | DONE | financial-ledger/domain/policy.ts、quote-snapshot-v2.ts；quote.dto.ts feeLine；platformFee/commission 符号 16/24 命中 | quote 测试、financial-ledger domain.test | 冻结费率语义 + 金额一致门禁 | 四类收入/买家服务费/抽成/精度/政策命中实现（observation-only 账本） |
| FEE-005 | 费率优先级与政策命中 | 费率引擎 | 平台 | P0 | DONE | financial-ledger/domain/policy.ts、quote-snapshot-v2.ts；quote.dto.ts feeLine；platformFee/commission 符号 16/24 命中 | quote 测试、financial-ledger domain.test | 冻结费率语义 + 金额一致门禁 | 四类收入/买家服务费/抽成/精度/政策命中实现（observation-only 账本） |
| FEE-006 | 退款、取消与费用冲回 | 费率引擎 | 平台 | P0 | PARTIAL | refund 费用冲回矩阵；financial-ledger postRefundSucceeded | refund 测试、posting-services.test | R2 REFUND PASS（隔离） | 退款冲回有源码与测试；真实资金冲回受 Provider 阻断 |
| FEE-007 | 费率模拟与审计 | 费率引擎 | 平台 | P1 | NOT_IMPLEMENTED | 无费率模拟与审计 API | 无 | 无 | P1 费率模拟审计未实现 |
| PAY-001 | Provider Adapter 标准接口 | 支付退款 | 买家/平台 | P0 | DONE | payment-intake 模块 + 冻结 PAY-SM(payment-state-machine.ts)；Mock Provider；order mockPay | contracts 76/76、payment-intake 测试 | PAY-EI Mock/Sandbox PASS；PAY-SM 冻结；PAYMENT-EVENT-PERSISTENCE 34/34 | Provider Adapter 接口/Mock/Intent 生命周期/幂等/金额校验/settlement 展示/方式开关/超时迟到在 Mock+冻结范围完整实现 |
| PAY-002 | Mock Provider | 支付退款 | 买家/平台 | P0 | DONE | payment-intake 模块 + 冻结 PAY-SM(payment-state-machine.ts)；Mock Provider；order mockPay | contracts 76/76、payment-intake 测试 | PAY-EI Mock/Sandbox PASS；PAY-SM 冻结；PAYMENT-EVENT-PERSISTENCE 34/34 | Provider Adapter 接口/Mock/Intent 生命周期/幂等/金额校验/settlement 展示/方式开关/超时迟到在 Mock+冻结范围完整实现 |
| PAY-003 | 商户支付资格闸门 | 支付退款 | 买家/平台 | P0 | PARTIAL | order.service.ts mockPaymentAllowed；deployment-environment.ts 环境闸门 | deployment-environment.test.ts | SEC-05 PARTIAL | 商户支付资格闸门部分实现（环境级）；Provider 能力级资格未建模 |
| PAY-004 | Payment Intent 生命周期 | 支付退款 | 买家/平台 | P0 | DONE | payment-intake 模块 + 冻结 PAY-SM(payment-state-machine.ts)；Mock Provider；order mockPay | contracts 76/76、payment-intake 测试 | PAY-EI Mock/Sandbox PASS；PAY-SM 冻结；PAYMENT-EVENT-PERSISTENCE 34/34 | Provider Adapter 接口/Mock/Intent 生命周期/幂等/金额校验/settlement 展示/方式开关/超时迟到在 Mock+冻结范围完整实现 |
| PAY-005 | 支付创建幂等与金额校验 | 支付退款 | 买家/平台 | P0 | DONE | payment-intake 模块 + 冻结 PAY-SM(payment-state-machine.ts)；Mock Provider；order mockPay | contracts 76/76、payment-intake 测试 | PAY-EI Mock/Sandbox PASS；PAY-SM 冻结；PAYMENT-EVENT-PERSISTENCE 34/34 | Provider Adapter 接口/Mock/Intent 生命周期/幂等/金额校验/settlement 展示/方式开关/超时迟到在 Mock+冻结范围完整实现 |
| PAY-006 | Webhook 验签与重放保护 | 支付退款 | 买家/平台 | P0 | BLOCKED_EXTERNAL | payment-internal.controller.ts:10-13 明确无 Provider 验签；仅内部 token SHA-256 常量比较 | contracts webhook types（CANDIDATE） | POST_E SEC-07 FAIL | Webhook 真实验签依赖 Provider signing secret 与 Sandbox；当前仅内部 token SHA-256，不可冒充商业验签 |
| PAY-007 | 买家支付返回页 | 支付退款 | 买家/平台 | P0 | DONE | app/pay/[orderNo]/page.tsx、pay/[orderNo]/dispute | web 静态测试 | 功能完整性审计 | 买家支付返回页实现 |
| PAY-008 | 部分退款与全额退款 | 支付退款 | 买家/平台 | P0 | PARTIAL | refund 模块全额/部分退款状态机 + 0025 | refund 测试 7、PG16 102/102（历史） | R2 REFUND PASS（隔离 PG16） | 退款源码+隔离 PG16 通过；真实 Provider 退款受阻断 |
| PAY-009 | 拒付／争议 | 支付退款 | 买家/平台 | P1 | BLOCKED_EXTERNAL | ops dispute 状态机（内部）；PAY-009 拒付为 P1 | dispute-state-machine.test | POST_E 记录拒付为外部依赖 | 真实拒付/争议依赖 Provider dispute Webhook 与合同；当前仅内部 ops dispute 状态机 |
| PAY-010 | Provider settlement 状态展示 | 支付退款 | 买家/平台 | P0 | DONE | payment-intake 模块 + 冻结 PAY-SM(payment-state-machine.ts)；Mock Provider；order mockPay | contracts 76/76、payment-intake 测试 | PAY-EI Mock/Sandbox PASS；PAY-SM 冻结；PAYMENT-EVENT-PERSISTENCE 34/34 | Provider Adapter 接口/Mock/Intent 生命周期/幂等/金额校验/settlement 展示/方式开关/超时迟到在 Mock+冻结范围完整实现 |
| PAY-011 | 付款方式开关 | 支付退款 | 买家/平台 | P0 | DONE | payment-intake 模块 + 冻结 PAY-SM(payment-state-machine.ts)；Mock Provider；order mockPay | contracts 76/76、payment-intake 测试 | PAY-EI Mock/Sandbox PASS；PAY-SM 冻结；PAYMENT-EVENT-PERSISTENCE 34/34 | Provider Adapter 接口/Mock/Intent 生命周期/幂等/金额校验/settlement 展示/方式开关/超时迟到在 Mock+冻结范围完整实现 |
| PAY-012 | 支付超时与迟到结果 | 支付退款 | 买家/平台 | P0 | DONE | payment-intake 模块 + 冻结 PAY-SM(payment-state-machine.ts)；Mock Provider；order mockPay | contracts 76/76、payment-intake 测试 | PAY-EI Mock/Sandbox PASS；PAY-SM 冻结；PAYMENT-EVENT-PERSISTENCE 34/34 | Provider Adapter 接口/Mock/Intent 生命周期/幂等/金额校验/settlement 展示/方式开关/超时迟到在 Mock+冻结范围完整实现 |
| PAY-013 | 真实 Provider 上线审批 | 支付退款 | 买家/平台 | P0 | BLOCKED_AUTHORIZATION | .env.example PROVIDER_MODE=mock/B_PATH_ENABLED=false 仅配置；无真实 Provider adapter | deployment-environment.test | POST_E SEC-05/06 PARTIAL | 真实 Provider 上线需创始人另行授权 + 合同/Sandbox/KYB 闭合，明确未授权 |
| PAY-014 | 支付密钥和环境隔离 | 支付退款 | 买家/平台 | P0 | PARTIAL | deployment-environment.ts；.env.example 密钥配置边界；无硬编码密钥（安全扫描 PASS） | deployment-environment.test | website-remediation 安全扫描 PASS | 环境隔离与密钥管理边界部分实现；Provider 密钥轮换未闭合 |
| FIN-001 | 不可变事件账本 | 财务账本 | 平台 | P0 | DONE | financial-ledger 0024 + append-only + 幂等；posting services | financial-ledger tests 7 | FINAL SOURCE GATE PASS + PG16 Runtime PASS | 不可变账本与收入确认 records 实现并验收（observation-only） |
| FIN-002 | GCOS 收入确认记录 | 财务账本 | 平台 | P0 | DONE | financial-ledger 0024 + append-only + 幂等；posting services | financial-ledger tests 7 | FINAL SOURCE GATE PASS + PG16 Runtime PASS | 不可变账本与收入确认 records 实现并验收（observation-only） |
| FIN-003 | 三方对账 | 财务账本 | 平台 | P0 | PARTIAL | reconciliation.service.ts（未注册 module）；financial-observation.controller.ts GET reconciliation | migration-0024.static.test | POST_E SEC-08 PARTIAL（服务未注册） | reconciliation 相关实现 28 文件命中，但 reconciliation.service.ts 未注册 module，仅 financial-observation 读面，三方对账未形成完整闭环 |
| FIN-004 | 财务审批与职责分离 | 财务账本 | 平台 | P0 | PARTIAL | platform guard step-up；financial approval 职责分离语义 | commercial-platform 测试 | POST_E FIN 相关 | 财务审批与职责分离部分实现（平台权限），完整审批流未验证 |
| FIN-005 | 财务导出与期间锁定 | 财务账本 | 平台 | P1 | NOT_IMPLEMENTED | 无财务导出与期间锁定 API | 无 | 无 | P1 财务导出期间锁定未实现 |
| FIN-006 | 差异工单与升级 | 财务账本 | 平台 | P0 | PARTIAL | reconciliation case 设计（0024）；ops 差异工单可能为 dispute/ticket 复用 | migration static test | POST_E SEC-08 PARTIAL | 差异工单有设计；独立升级流程未运营化 |
| SUB-001 | 套餐与功能 entitlement | 订阅套餐 | 平台 | P0 | NOT_IMPLEMENTED | apps/api/src 无 subscription 模块/符号（全局 grep subscription=0）；entitlement 仅为订单交付权益，非 SaaS 订阅 | 无 | 无 | SaaS 订阅与 entitlement 未实现（entitlement 符号属数字交付，非套餐） |
| SUB-002 | 订阅生命周期与账单 | 订阅套餐 | 平台 | P0 | NOT_IMPLEMENTED | apps/api/src 无 subscription 模块/符号（全局 grep subscription=0）；entitlement 仅为订单交付权益，非 SaaS 订阅 | 无 | 无 | SaaS 订阅与 entitlement 未实现（entitlement 符号属数字交付，非套餐） |
| SUB-003 | 套餐升级／降级／取消 | 订阅套餐 | 平台 | P1 | NOT_IMPLEMENTED | apps/api/src 无 subscription 模块/符号（全局 grep subscription=0）；entitlement 仅为订单交付权益，非 SaaS 订阅 | 无 | 无 | SaaS 订阅与 entitlement 未实现（entitlement 符号属数字交付，非套餐） |
| SUB-004 | 套餐权限执行 | 订阅套餐 | 平台 | P0 | NOT_IMPLEMENTED | apps/api/src 无 subscription 模块/符号（全局 grep subscription=0）；entitlement 仅为订单交付权益，非 SaaS 订阅 | 无 | 无 | SaaS 订阅与 entitlement 未实现（entitlement 符号属数字交付，非套餐） |
| USAGE-001 | 资源事件计量 | 用量计量 | 平台 | P0 | NOT_IMPLEMENTED | 无 usageEvent/metering/quota 符号（全局 grep=0） | 无 | 无 | 资源事件计量/额度/账单未实现 |
| USAGE-002 | 额度、警告与超额 | 用量计量 | 平台 | P1 | NOT_IMPLEMENTED | 无 usageEvent/metering/quota 符号（全局 grep=0） | 无 | 无 | 资源事件计量/额度/账单未实现 |
| USAGE-003 | 资源费用账单 | 用量计量 | 平台 | P1 | NOT_IMPLEMENTED | 无 usageEvent/metering/quota 符号（全局 grep=0） | 无 | 无 | 资源事件计量/额度/账单未实现 |
| FILE-001 | 私有对象存储 | 文件与数字交付 | 商户/买家 | P0 | DONE | file.controller.ts upload-intent/confirm/download-url；0003/0005；MinIO 预签名 + entitlement | file 测试 6、scan-queue.test | 功能完整性审计 COMPLETE | 私有存储/上传授权/安全下载/版本固定/保留删除实现 |
| FILE-002 | 上传授权与预签名 | 文件与数字交付 | 商户/买家 | P0 | DONE | file.controller.ts upload-intent/confirm/download-url；0003/0005；MinIO 预签名 + entitlement | file 测试 6、scan-queue.test | 功能完整性审计 COMPLETE | 私有存储/上传授权/安全下载/版本固定/保留删除实现 |
| FILE-003 | 隔离区与恶意软件扫描 | 文件与数字交付 | 商户/买家 | P0 | PARTIAL | file.service.ts QUARANTINED + scan-queue.enqueue（ioredis 加固）；外部 Worker 写 PG | scan-queue.test 3 | F-16 外部 Worker 运行态 NEEDS_VERIFICATION | API 侧隔离与入队实现；最终扫描判定依赖外部 ClamAV Worker 运行态 |
| FILE-004 | 安全下载授权 | 文件与数字交付 | 商户/买家 | P0 | DONE | file.controller.ts upload-intent/confirm/download-url；0003/0005；MinIO 预签名 + entitlement | file 测试 6、scan-queue.test | 功能完整性审计 COMPLETE | 私有存储/上传授权/安全下载/版本固定/保留删除实现 |
| FILE-005 | 文件版本与交付固定 | 文件与数字交付 | 商户/买家 | P0 | DONE | file.controller.ts upload-intent/confirm/download-url；0003/0005；MinIO 预签名 + entitlement | file 测试 6、scan-queue.test | 功能完整性审计 COMPLETE | 私有存储/上传授权/安全下载/版本固定/保留删除实现 |
| FILE-006 | 容量与滥用保护 | 文件与数字交付 | 商户/买家 | P1 | PARTIAL | 容量字段存在；滥用保护部分 | 无专门测试 | 无 | P1 容量滥用保护不完整 |
| FILE-007 | 保留、删除与法律保全 | 文件与数字交付 | 商户/买家 | P0 | DONE | file.controller.ts upload-intent/confirm/download-url；0003/0005；MinIO 预签名 + entitlement | file 测试 6、scan-queue.test | 功能完整性审计 COMPLETE | 私有存储/上传授权/安全下载/版本固定/保留删除实现 |
| NOT-001 | 通知模板和渠道 | 通知消息 | 三端 | P0 | PARTIAL | ops/ops.notification.ts enqueueAndDeliver/deliver/retryOutbox；Noop sink | notification-outbox.test 3 | internal-platform-completion B（LOCAL_DELIVERED） | 通知模板/outbox 内部实现；真实渠道（邮件/短信）未接 |
| NOT-002 | 通知队列与送达日志 | 通知消息 | 三端 | P0 | PARTIAL | ops.notification.ts enqueue/listOutbox/retryOutbox/relayOutbox；platform outbox 端点 | outbox-platform.test 8、outbox-security-static.test | internal-platform-completion B | 通知队列与送达日志（内存 outbox）实现；重启丢失（历史 F-06 类） |
| NOT-003 | 通知偏好与退订 | 通知消息 | 三端 | P1 | NOT_IMPLEMENTED | 无通知偏好/退订 API | 无 | 无 | P1 通知偏好退订未实现 |
| SUP-001 | 支持工单 | 客服支持 | 三端 | P1 | PARTIAL | ops ticket API 三端（buyer/merchant/platform create/list/reply/close/reopen）+ ticket 状态机 | ticket-state-machine.test、platform-admin.test | internal-platform-completion B | 支持工单与客服受控访问内部实现；SLA 自动升级不完整 |
| SUP-002 | 客服角色和受控访问 | 客服支持 | 三端 | P0 | PARTIAL | ops ticket API 三端（buyer/merchant/platform create/list/reply/close/reopen）+ ticket 状态机 | ticket-state-machine.test、platform-admin.test | internal-platform-completion B | 支持工单与客服受控访问内部实现；SLA 自动升级不完整 |
| SUP-003 | 工单 SLA 与升级 | 客服支持 | 三端 | P1 | PARTIAL | ops ticket API 三端（buyer/merchant/platform create/list/reply/close/reopen）+ ticket 状态机 | ticket-state-machine.test、platform-admin.test | internal-platform-completion B | 支持工单与客服受控访问内部实现；SLA 自动升级不完整 |
| CMS-001 | 官方内容管理 | 官方内容 | 平台 | P1 | BLOCKED_AUTHORIZATION | 无独立 CMS 模块；PRD 0.3 明确 CMS-001~003 高级工作流降级 P0.5；官网内容为代码静态 | site-i18n.test（官网内容） | PRD 0.3 降级决策 | PRD 0.3 明确 CMS 高级工作流降级 P0.5，官网内容为代码静态 |
| CMS-002 | 多语言内容回退 | 官方内容 | 平台 | P1 | BLOCKED_AUTHORIZATION | 无独立 CMS 模块；PRD 0.3 明确 CMS-001~003 高级工作流降级 P0.5；官网内容为代码静态 | site-i18n.test（官网内容） | PRD 0.3 降级决策 | PRD 0.3 明确 CMS 高级工作流降级 P0.5 |
| CMS-003 | 公告与维护页面 | 官方内容 | 平台 | P1 | BLOCKED_AUTHORIZATION | 无独立 CMS 模块；PRD 0.3 明确 CMS-001~003 高级工作流降级 P0.5；官网内容为代码静态 | site-i18n.test（官网内容） | PRD 0.3 降级决策 | PRD 0.3 明确 CMS 高级工作流降级 P0.5 |
| ADM-001 | 平台管理权限 | 平台管理 | 平台 | P0 | DONE | platform.guard.ts、commercial-platform.guard.ts、权限位 step-up | platform-admin.test.ts | 功能完整性审计 COMPLETE | 平台管理权限实现 |
| ADM-002 | 商户与账户管理 | 平台管理 | 平台 | P0 | PARTIAL | platform.controller.ts merchants CRUD/status；merchant-reviews；0026 | platform 测试 | 功能完整性审计 PARTIAL | 商户/账户管理读与状态变更实现；KYB 资料桥接不完整 |
| ADM-003 | 国家与费率政策台 | 平台管理 | 平台 | P0 | PARTIAL | 国家与费率政策台：feePolicy 有实现；国家政策台缺独立界面（GEO 符号 0） | quote 测试 | POST_E SEC-03 PARTIAL | 费率政策部分实现；国家政策台与 capability registry 缺失 |
| ADM-004 | Provider Capability 管理 | 平台管理 | 平台 | P0 | BLOCKED_EXTERNAL | 无 capability registry（grep=0）；.env 仅配置声明 | 无 | POST_E SEC-03 FAIL | Provider Capability Registry 十项 PENDING_PROVIDER_CONFIRMATION（Phase 11），依赖真实 Provider 合同与 Sandbox 确认 |
| ADM-005 | 运营看板和风险队列 | 平台管理 | 平台 | P1 | PARTIAL | platform.controller.ts dashboard/orders/risk；financial-observation；ops 风险队列 | platform 测试 | internal-platform-completion D | 运营看板与风险队列有读面；独立风险规则/评分缺失 |
| ADM-006 | 功能开关与紧急关闭 | 平台管理 | 平台 | P0 | PARTIAL | deployment-environment gate；平台设置 platform-ops PUT settings/:key | deployment-environment.test、platform-admin.test | website-remediation 安全扫描 | 功能开关与紧急关闭部分实现；无统一开关中心 |
| ADM-007 | 审计搜索与导出 | 平台管理 | 平台 | P0 | DONE | platform.controller.ts audit；platform_audit_log；platform-ops GET audit | platform 测试 | 功能完整性审计 COMPLETE | 审计搜索与导出实现 |
| GEO-001 | 国家／地区准入对象 | 地区与合规 | 平台 | P0 | BLOCKED_EXTERNAL | 无国家准入对象/corridor policy 实现（grep countryPolicy/geoPolicy=0；taxPolicy 仅静态文案） | 无 | 无 | 国家准入/corridor policy 依赖 Corridor 决策与法律税务确认，全库 countryPolicy/geoPolicy 0 命中 |
| GEO-002 | 亚洲优先扩张计划 | 地区与合规 | 平台 | P1 | BLOCKED_AUTHORIZATION | 亚洲优先扩张计划为规划项；PRD P1 | 无 | PRD 0.5/GEO-002 | 亚洲优先扩张为规划项 P1，待商业决策 |
| GEO-003 | 商户准入与市场资格 | 地区与合规 | 平台 | P0 | BLOCKED_EXTERNAL | 无国家准入对象/corridor policy 实现（grep countryPolicy/geoPolicy=0；taxPolicy 仅静态文案） | 无 | 无 | 商户市场资格依赖 Corridor/KYB/法律决策，非纯工程可闭合 |
| GEO-004 | 价格展示与费用披露政策 | 地区与合规 | 平台 | P0 | BLOCKED_EXTERNAL | 无国家准入对象/corridor policy 实现（grep countryPolicy/geoPolicy=0；taxPolicy 仅静态文案） | 无 | 无 | 价格展示与费用披露政策依赖 Corridor 决策与当地法规 |
| GEO-005 | 税费与税务职责 | 地区与合规 | 平台 | P0 | BLOCKED_EXTERNAL | 无国家准入对象/corridor policy 实现（grep countryPolicy/geoPolicy=0；taxPolicy 仅静态文案） | 无 | 无 | 税费与税务职责依赖法律税务决策；taxPolicy 仅静态文案 |
| GEO-006 | 语言、币种与时间本地化 | 地区与合规 | 平台 | P1 | PARTIAL | site-i18n 五语言官网；多币种字段；无汇率/FX Quote 实现（grep fxQuote=0） | site-i18n.test | website-remediation E | 语言/币种本地化部分实现；FX 未实现 |
| SEC-001 | 安全开发生命周期 | 安全隐私 | 三端 | P0 | PARTIAL | AGENTS.md 安全规则；deployment-environment；静态扫描；安全测试资产 | 安全静态扫描 log | POST_E SEC 审计 | 安全开发生命周期部分落地（规则+扫描）；无 S SDL 完整门禁 |
| SEC-002 | 认证和授权防护 | 安全隐私 | 三端 | P0 | PARTIAL | platform guard + BuyerSessionGuard + CSRF；identity 权限 | platform-admin.test、安全测试 | POST_E SEC-02 PARTIAL | 认证授权防护部分实现；Provider 权威回查子项缺失 |
| SEC-003 | 输入、输出与网络安全 | 安全隐私 | 三端 | P0 | PARTIAL | DTO 校验、React 转义、全局异常过滤器；无跨源 fetch（安全扫描 PASS） | 安全静态扫描 log | website-remediation 安全扫描 | 输入输出与网络安全部分实现 |
| SEC-004 | 密钥、加密与敏感资料 | 安全隐私 | 三端 | P0 | PARTIAL | env 配置、无硬编码密钥、identity 加密文档存储 | 安全扫描、identity-document-store.test | POST_E SEC-04 PARTIAL | 密钥加密部分实现；Provider 状态模型缺失 |
| SEC-005 | 审计、防篡改与安全监控 | 安全隐私 | 三端 | P0 | PARTIAL | platform_audit_log、request-id、异常过滤器；identity_access_audit 表 | platform 测试 | POST_E SEC-05 PARTIAL | 审计与监控部分实现；统一日志检索不足 |
| SEC-006 | 隐私与数据主体权利 | 安全隐私 | 三端 | P0 | PARTIAL | identity requestIdentityDelete/Export（导出 NOT_SUPPORTED）；数据留存表 | identity 测试 | 功能完整性审计 F-07 | 隐私与数据主体权利部分实现；导出未支持 |
| SEC-007 | 风险管理与滥用防护 | 安全隐私 | 三端 | P1 | PARTIAL | buyer risk_state、platform risk 读面、退款索引；无独立评分引擎 | commercial-v1.test | 功能完整性审计 PARTIAL | 风控部分实现（内部模拟） |
| OPS-001 | 应用与基础设施监控 | 运维可靠性 | 平台 | P0 | PARTIAL | health.controller.ts live/ready；health.service.ts DB/Redis 恒 skipped | health 测试 | F-20 Health ready 假阳性 | 监控与告警基础存在但 ready 探针假阳性 |
| OPS-002 | 关键业务告警 | 运维可靠性 | 平台 | P0 | PARTIAL | health.controller.ts live/ready；health.service.ts DB/Redis 恒 skipped | health 测试 | F-20 Health ready 假阳性 | 监控与告警基础存在但 ready 探针假阳性 |
| OPS-003 | 事故管理 | 运维可靠性 | 平台 | P0 | NOT_IMPLEMENTED | 无事故管理流程/工具 | 无 | 无 | 事故管理未实现 |
| OPS-004 | 备份和恢复演练 | 运维可靠性 | 平台 | P0 | PARTIAL | POLICY-004 备份制度 + gcos_backup.py（verify PASS 30521 文件） | gcos_backup.py selftest | POLICY-004 制度 + 本轮备份验证 PASS | 备份制度与工具实现；恢复演练未执行（历史未演练） |
| OPS-005 | 灾备与服务连续性 | 运维可靠性 | 平台 | P1 | NOT_IMPLEMENTED | 无灾备服务连续性实现 | 无 | 无 | P1 灾备未实现 |
| OPS-006 | 容量与成本管理 | 运维可靠性 | 平台 | P1 | NOT_IMPLEMENTED | 无容量成本管理工具 | 无 | 无 | P1 容量成本未实现 |
| AN-001 | 业务事件分析 | 分析报表 | 商户/平台 | P1 | PARTIAL | 业务事件概念 + ops 读面；无完整分析模型 | commercial-v1.test | 功能完整性审计 PARTIAL | 业务事件分析部分实现 |
| AN-002 | 商户经营报表 | 分析报表 | 商户/平台 | P1 | PARTIAL | merchant overview 数据来自订单（曾虚报模块） | merchant 测试 | F-19 已整改（website-remediation） | 商户经营报表部分实现 |
| AN-003 | 平台运营报表 | 分析报表 | 商户/平台 | P1 | PARTIAL | platform dashboard + financial projection；无配置报表 | platform 测试 | 功能完整性审计 PARTIAL | 平台运营报表部分实现 |

## 独立核实说明
- 每条需求的源码路径引用经脚本逐文件验证：`P16_path_verification.json`（69 条含路径引用中 68 条全命中）。
- 历史矩阵 23 条 `NOT_IMPLEMENTED` 经全库符号重扫，20 条存在源码命中，其中 AUTH-002/004/005 经人工确认为真实 API 实现（9 个路由），已从 NOT_IMPLEMENTED 上调为 PARTIAL 并登记历史失真。
- `subscription/usageEvent/fxQuote/countryPolicy/capabilityRegistry/periodLock/incident/disaster` 全库 0 命中，相关 NOT_IMPLEMENTED 判定成立。
- 本矩阵不把隔离 PG16、Mock Provider、虚构账号 E2E 解释为生产验证或商业运营完成。