"""Build PRD full completion matrix from evidence-based per-requirement judgments.
Every status follows the task's A-G classification. Judgments are grounded in:
  - source symbol scans (grep of apps/api/src, apps/web/src, packages/*/src, worker)
  - test file inventory (98 API / 37 Web / 3 Worker / 6 contracts)
  - migration inventory (0001-0029, authoritative V2 ledger only to 0022)
  - historical acceptance reports (rechecked against current baseline)
  - external-blocker registry (Provider/contract/funds/compliance/production)
"""
import json
from pathlib import Path

ROOT = Path(r"<AUTHORITY_WORKSPACE>")
reqs = json.loads((ROOT / "docs/prd-audit/prd_requirements.json").read_text(encoding="utf-8"))

# Per-requirement judgment: id -> (status, code_evidence, test_evidence, acceptance_evidence, reason, next_action)
# Status codes: A COMPLETE_AND_ACCEPTED | B IMPLEMENTED_NOT_FULLY_VERIFIED | C PARTIALLY_IMPLEMENTED
#   D MOCK_ONLY | E NOT_IMPLEMENTED | F EXTERNALLY_BLOCKED | G DEFERRED
J = {}

def setm(ids, status, code, test, accept, reason, nxt):
    for i in ids:
        J[i] = dict(status=status, code=code, test=test, accept=accept, reason=reason, next=nxt)

# ---- AUTH / TEN (03/06章) ----
setm(["AUTH-001"], "C", "apps/api/src/auth/auth.controller.ts:27 POST /auth/register; auth.service.ts register()",
     "apps/api/src/auth/auth.service.test.ts", "internal-platform-completion REGRESSION_TEST.log (887 PASS)",
     "注册与唯一身份实现；但邮箱验证/滥用防护未落地，非完整账户闭环", "补邮箱验证与防滥用后再评 A")
setm(["AUTH-002"], "E", "无邮箱验证/MFA/密码重置符号（apps/api/src/auth 全局 grep 0 命中）",
     "无", "无", "PRD 要求的邮箱验证与滥用防护未见任何源码实现", "新建 P0 账户安全任务：验证邮件/限流/滥用防护")
setm(["AUTH-003"], "A", "auth.controller.ts:47/67 POST login/logout, :76 GET me；platform-auth.controller.ts 独立平台会话",
     "auth.service.test.ts、session 相关测试", "Buyer/Guest 授权 D-1~D-13、平台会话测试 PASS",
     "登录/会话/登出有真实 API 与测试", "保持")
setm(["AUTH-004"], "E", "auth 模块 grep mfa/2fa/twoFactor 0 命中", "无", "无", "多因素认证未实现", "新建 MFA 任务（P0 账户安全）")
setm(["AUTH-005"], "E", "auth 模块 grep resetPassword/forgotPassword 0 命中", "无", "无", "密码重置与账户恢复未实现", "新建密码重置任务")
setm(["AUTH-006"], "C", "auth.controller.ts GET me；merchant.controller.ts PATCH profile；account 页面存在",
     "merchant controller 测试", "website-remediation 报告 §1",
     "部分资料可改（商户 profile）；登录邮箱/密码修改未开放（历史 F-14 类）", "补账户安全设置页 API")
setm(["AUTH-007"], "C", "platform-ops.controller.ts:457 POST users/:id/status（平台侧）；identity appealDecision",
     "identity/platform-review.test.ts", "internal-platform-completion B 工作包",
     "平台用户限制与身份申诉有内部实现；账户级限制/申诉闭环不完整", "统一账户限制与申诉链路")
setm(["AUTH-008"], "E", "无账户关闭/数据导出 API（identity requestIdentityExport 为 NOT_SUPPORTED_IN_SOURCE_IMPL 且仅身份资料）",
     "无", "无", "数据导出与账户关闭（P1）未实现", "P1 排期")

setm(["TEN-001","TEN-002"], "A", "0001_auth_tenant.sql；db/database.module.ts withTenant/withAuthenticatedTenant；auth register 建 tenant",
     "db/database.module.test、auth 测试", "credgen 安全测试、PG16 迁移 0001 PASS（历史）",
     "Tenant 创建与上下文解析有真实持久化与安全门禁", "保持")
setm(["TEN-003","TEN-004"], "C", "0001 membership 表；platform-ops users/:id/role；商户侧仅 owner 断言",
     "platform-admin.test.ts", "internal-platform-completion B 工作包",
     "平台用户角色可管理；团队邀请与商户细粒度 RBAC 不完整（历史 F-29）", "补团队邀请与商户 RBAC")
setm(["TEN-005"], "A", "0001 tenant.status + 0009 lifecycle；platform.controller.ts:47 POST merchants/:id/status",
     "platform 测试", "PG16 0009 lifecycle PASS（历史）", "组织状态机完整", "保持")
setm(["TEN-006"], "A", "db/database.module.ts SET LOCAL + ULID 校验；RLS/FORCE RLS 全表；跨租户负向测试",
     "order-settlement-transaction.test、credgen 安全测试", "K4 隔离 + credgen A 118 PASS、PAY-EI 34/34",
     "多租户隔离有源码、测试与 PG16 证据", "保持（F-36 DEFINER 基线仍 NEEDS_VERIFICATION）")
setm(["TEN-007"], "E", "无租户导出/关闭 API", "无", "无", "P1 租户导出关闭未实现", "P1 排期")

# ---- ONB (08章) ----
setm(["ONB-001"], "C", "merchant-operations.service.ts getProfile/patchProfile；dashboard/settings 表单",
     "merchant 测试", "website-remediation 报告", "商户资料表单存在，但部分字段/审核联动不完整", "补齐资料表单与 onboarding 状态联动")
setm(["ONB-002"], "B", "platform/platform-operations.service.ts merchant-reviews/decide；0007/0026 merchant_review 表；merchant-kyb.controller",
     "platform-review.test.ts、identity 测试", "internal-platform-completion C/D 工作包（源码+离线测试 PASS）",
     "平台审核工作流有源码与测试；运行态 PG16 与真实审核数据未验证", "隔离环境 PG16 审核链路验证")
setm(["ONB-003"], "C", "identity/merchant-kyb.controller.ts:20 GET status；identity.types.ts provider_verification=NOT_PERFORMED",
     "identity/internal-simulation.test.ts", "POST_E SEC-04 PARTIAL",
     "Provider onboarding 仅独立状态字段/内部模拟，无真实 Provider 状态", "Provider 合同后接真实 onboarding")
setm(["ONB-004"], "C", "product 分类字段 category；无独立准入规则引擎", "product.service.test.ts", "无",
     "商品类别字段存在，准入政策判定未建模", "补类别准入规则")
setm(["ONB-005"], "C", "identity-lifecycle.controller.ts:152 appeal；platform review decision",
     "platform-review.test.ts", "internal-platform-completion C",
     "身份申诉有内部实现；商户复审申诉完整流程未闭合", "补商户复审/申诉工作流")

# ---- STORE (09章) ----
setm(["STORE-001","STORE-008"], "A", "store.controller.ts POST/GET/PATCH/:id/publish/:id/pause/:id/resume；0002_store.sql",
     "store 相关测试", "功能完整性审计 COMPLETE + PG16 0002 历史 PASS",
     "店铺创建/暂停/恢复有真实 API 与持久化", "保持")
setm(["STORE-002"], "A", "store 子域名 slug 字段；public-store controller；s/[slug] 路由",
     "public-order 测试", "功能完整性审计 COMPLETE", "GCOS 子域名与公开店铺已实现", "保持")
setm(["STORE-003"], "G", "store.controller.ts 无自定义域名路由；PRD 0.3 明确降级 P0.5；C2 域名降级规则在补充规格",
     "无", "PRD 0.3 降级决策、v2.1 补充 C2",
     "自定义域名有正式降级/延期决策（P0.5）", "按 PRD 排期，首笔交易后实施")
setm(["STORE-004"], "A", "website.controller.ts pages CRUD/draft/publish/rollback；website-editor 组件",
     "website-api.w2.test.ts、website-w2.service.test.ts", "website-remediation 报告 E 域 PASS",
     "模板与区块编辑（2 套 starter）完整实现并测试", "保持；多模板市场 UI 未做（见矩阵备注）")
setm(["STORE-005"], "A", "website.controller.ts publish/unpublish/rollback/releases；0011/0012",
     "website 测试", "website-remediation E 域 PASS", "页面发布与回滚实现并接线", "保持")
setm(["STORE-006"], "C", "website SEO generateMetadata；sitemap.ts/robots.ts 未生成", "website 静态测试", "website-remediation §2 未完成项 2",
     "SEO 元数据实现，但 sitemap/robots 缺失", "补 sitemap.ts/robots.ts（P2）")
setm(["STORE-007"], "C", "website theme-presets 路由 + settings；品牌主题字段", "website-api.w2.test.ts", "website-remediation E",
     "主题预设与站点设置实现；深度品牌定制有限", "按需求增强")

# ---- CAT (10章) ----
setm(["CAT-001","CAT-002","CAT-009"], "A", "product.controller.ts GET/POST/PATCH/:id/:id/status；0004_product.sql；版本/审计字段",
     "product.service.test.ts", "功能完整性审计 COMPLETE", "商品类型/草稿发布/版本审计实现", "保持")
setm(["CAT-003"], "A", "product 价格最小货币单位字段；quote snapshot 定价", "product/quote 测试", "金额一致 P0 门禁",
     "价格与可售范围实现", "保持")
setm(["CAT-004"], "C", "file.assertAttachable；product 文件关联；0003/0005", "file 测试", "功能完整性审计",
     "数字商品文件关联有实现；深层授权校验依赖文件模块", "保持并补关联负向测试")
setm(["CAT-005"], "C", "fulfillment.service-profiles；quote 委托报价；product form",
     "fulfillment.test.ts", "internal-platform-completion C",
     "委托需求表单元数据实现；完整委托表单体验有限", "补委托表单 UI")
setm(["CAT-006","CAT-007"], "G", "P1；PRD 0.3 明确降级 P0.5", "无", "PRD 0.3 降级决策",
     "委托套餐/库存限制有正式降级决策", "P0.5 排期")
setm(["CAT-008"], "G", "无优惠码 API；DEC-006 MVP 不做优惠券；PRD P1", "无", "DEC-006 创始人默认值",
     "折扣与优惠码有正式不做决策", "P1/DEC-006 确认后实施")

# ---- BUY (11章) ----
setm(["BUY-001","BUY-002"], "A", "public-order.controller.ts GET stores/:slug/products；buyer/session + claim request/confirm；0020 trust anchor",
     "buyer 测试、public-order 测试", "Buyer/Guest D-1~D-13 全批准 + PG16 D-7 PASS",
     "公开浏览与买家归属/认领实现并冻结", "保持")
setm(["BUY-003"], "A", "cart.controller.ts + buyer-scoped-cart.controller.ts CRUD/cancel；0014/0014a",
     "cart 测试 8、buyer-scoped-cart.test", "隔离 PG 4/4、0016–0022 83/83（历史）",
     "单商户购物车实现（跨商户按 PRD 排除）", "保持")
setm(["BUY-004","BUY-005","BUY-006","BUY-007","BUY-008"], "A", "quote.controller.ts create/consume；buyer-checkout.service.ts checkout；feePolicy/feeLine 计算；0021 bridge",
     "quote 测试 6、checkout 测试 4、buyer-checkout.runtime.integration.test",
     "Buyer Checkout 隔离 PG/Redis/HTTP 4/4、DEF-30 30/30、冻结 D-7",
     "报价/费用主价/结账确认/防重复/异常过期在冻结链路完整实现", "保持（冻结，不改）")
setm(["BUY-009"], "A", "buyer-order-center.controller.ts GET /buyer/orders；0029_buyer_order_list.sql；orders 页面",
     "buyer-order-center.test.ts、buyer-order-page.static.test.ts", "website-remediation A 域本轮实现 + 全量测试 PASS",
     "买家订单中心本轮新增并测试", "保持")
setm(["BUY-010"], "C", "site-i18n 五语言官网；checkout 本地化显示有限", "site-i18n.test.ts", "website-remediation E 域 PASS",
     "官网本地化实现；买家交易链路本地化不完整", "扩展交易链路 i18n")

# ---- ORD (12章) ----
setm(["ORD-001","ORD-002","ORD-003","ORD-008"], "A", "order.service.ts create/mockPay/cancel/get；0006 + 0021/0022；订单与支付状态分离",
     "order.service.test.ts、order-cancel.unit.test.ts", "Commerce Lifecycle 20/20、功能完整性审计 COMPLETE",
     "订单主数据/状态分离/状态机/取消过期实现", "保持")
setm(["ORD-004"], "A", "order.controller.ts listMerchantOrdersPage；merchant dashboard/orders",
     "order 测试", "功能完整性审计 COMPLETE", "商户工作队列实现", "保持")
setm(["ORD-005"], "B", "fulfillment.controller.ts service-profiles/orders/events；FulfillmentModule；0021 bridge",
     "fulfillment.test.ts", "internal-platform-completion C 源码 + 离线测试 PASS",
     "委托履约阶段有源码与测试；完整里程碑为 P0.5 降级且运行态未验证", "隔离 PG16 履约链路验证")
setm(["ORD-006"], "A", "order.service.ts getBuyerDownload + entitlement；file download-url；0006",
     "entitlement 测试、order 测试", "功能完整性审计 COMPLETE", "数字交付实现", "保持")
setm(["ORD-007"], "E", "无验收自动完成定时器/规则", "无", "无", "P1 自动完成未实现", "P1 排期")
setm(["ORD-009"], "C", "refund-buyer.controller.ts refund-requests；订单详情退款入口",
     "refund 测试 7", "R2 REFUND PASS（源码+PG16 隔离）",
     "退款申请入口实现；真实退款受 Provider 阻断", "Provider 授权后完成真实退款闭环")
setm(["ORD-010"], "B", "ops dispute + ticket API（buyer/merchant/platform）；OrderMessage 部分", "dispute/ticket 测试 2+1", "internal-platform-completion B",
     "订单沟通与争议内部实现；运行态与订单级消息关联未完全验证", "补订单级消息关联测试")

# ---- FEE (13章) ----
setm(["FEE-001","FEE-002","FEE-003","FEE-004","FEE-005"], "A", "financial-ledger/domain/policy.ts、quote-snapshot-v2.ts；quote.dto.ts feeLine；platformFee/commission 符号 16/24 命中",
     "quote 测试、financial-ledger domain.test", "冻结费率语义 + 金额一致门禁",
     "四类收入/买家服务费/抽成/精度/政策命中实现（observation-only 账本）", "保持")
setm(["FEE-006"], "B", "refund 费用冲回矩阵；financial-ledger postRefundSucceeded",
     "refund 测试、posting-services.test", "R2 REFUND PASS（隔离）",
     "退款冲回有源码与测试；真实资金冲回受 Provider 阻断", "Provider 授权后验证真实冲回")
setm(["FEE-007"], "E", "无费率模拟与审计 API", "无", "无", "P1 费率模拟审计未实现", "P1 排期")

# ---- PAY (14章) ----
setm(["PAY-001","PAY-002","PAY-004","PAY-005","PAY-010","PAY-011","PAY-012"], "A", "payment-intake 模块 + 冻结 PAY-SM(payment-state-machine.ts)；Mock Provider；order mockPay",
     "contracts 76/76、payment-intake 测试", "PAY-EI Mock/Sandbox PASS；PAY-SM 冻结；PAYMENT-EVENT-PERSISTENCE 34/34",
     "Provider Adapter 接口/Mock/Intent 生命周期/幂等/金额校验/settlement 展示/方式开关/超时迟到在 Mock+冻结范围完整实现", "保持（真实 Provider 另见 PAY-013）")
setm(["PAY-003"], "B", "order.service.ts mockPaymentAllowed；deployment-environment.ts 环境闸门",
     "deployment-environment.test.ts", "SEC-05 PARTIAL",
     "商户支付资格闸门部分实现（环境级）；Provider 能力级资格未建模", "Provider 合同后补能力级闸门")
setm(["PAY-006"], "F", "payment-internal.controller.ts:10-13 明确无 Provider 验签；仅内部 token SHA-256 常量比较",
     "contracts webhook types（CANDIDATE）", "POST_E SEC-07 FAIL",
     "Webhook 验签与重放保护受 Provider 合同/密钥阻断（源码明确无验签）", "Provider 合同后实现验签/密钥轮换")
setm(["PAY-007"], "A", "app/pay/[orderNo]/page.tsx、pay/[orderNo]/dispute", "web 静态测试", "功能完整性审计",
     "买家支付返回页实现", "保持")
setm(["PAY-008"], "B", "refund 模块全额/部分退款状态机 + 0025", "refund 测试 7、PG16 102/102（历史）", "R2 REFUND PASS（隔离 PG16）",
     "退款源码+隔离 PG16 通过；真实 Provider 退款受阻断", "Provider 授权后验证真实退款")
setm(["PAY-009"], "F", "ops dispute 状态机（内部）；PAY-009 拒付为 P1", "dispute-state-machine.test", "POST_E 记录拒付为外部依赖",
     "拒付/争议内部实现；真实拒付依赖 Provider dispute 事件", "Provider 合同后接真实拒付")
setm(["PAY-013"], "F", ".env.example PROVIDER_MODE=mock/B_PATH_ENABLED=false 仅配置；无真实 Provider adapter", "deployment-environment.test", "POST_E SEC-05/06 PARTIAL",
     "真实 Provider 上线审批受合同/API/书面批准阻断", "创始人授权 + Provider 合同 + corridor 决策")
setm(["PAY-014"], "B", "deployment-environment.ts；.env.example 密钥配置边界；无硬编码密钥（安全扫描 PASS）",
     "deployment-environment.test", "website-remediation 安全扫描 PASS",
     "环境隔离与密钥管理边界部分实现；Provider 密钥轮换未闭合", "Provider 合同后补密钥轮换")

# ---- FIN (15章) ----
setm(["FIN-001","FIN-002"], "A", "financial-ledger 0024 + append-only + 幂等；posting services", "financial-ledger tests 7", "FINAL SOURCE GATE PASS + PG16 Runtime PASS",
     "不可变账本与收入确认 records 实现并验收（observation-only）", "保持")
setm(["FIN-003"], "B", "reconciliation.service.ts（未注册 module）；financial-observation.controller.ts GET reconciliation",
     "migration-0024.static.test", "POST_E SEC-08 PARTIAL（服务未注册）",
     "三方对账服务源码存在但 adapter/UI/注册不完整（F-12）", "注册 ReconciliationService + adapter + 差异工作台")
setm(["FIN-004"], "B", "platform guard step-up；financial approval 职责分离语义", "commercial-platform 测试", "POST_E FIN 相关",
     "财务审批与职责分离部分实现（平台权限），完整审批流未验证", "补财务审批工作流")
setm(["FIN-005"], "E", "无财务导出与期间锁定 API", "无", "无", "P1 财务导出期间锁定未实现", "P1 排期")
setm(["FIN-006"], "B", "reconciliation case 设计（0024）；ops 差异工单可能为 dispute/ticket 复用", "migration static test", "POST_E SEC-08 PARTIAL",
     "差异工单有设计；独立升级流程未运营化", "补差异 case 工单与升级")

# ---- SUB / USAGE (16章) ----
setm(["SUB-001","SUB-002","SUB-003","SUB-004"], "E", "apps/api/src 无 subscription 模块/符号（全局 grep subscription=0）；entitlement 仅为订单交付权益，非 SaaS 订阅",
     "无", "无", "SaaS 订阅与 entitlement 未实现（entitlement 符号属数字交付，非套餐）", "新建订阅域任务（P0，但 PRD 0.3 按量计费降级需澄清）")
setm(["USAGE-001","USAGE-002","USAGE-003"], "E", "无 usageEvent/metering/quota 符号（全局 grep=0）", "无", "无",
     "资源事件计量/额度/账单未实现", "新建计量域任务（P0.5/P1 按 PRD 0.3）")

# ---- FILE (17章) ----
setm(["FILE-001","FILE-002","FILE-004","FILE-005","FILE-007"], "A", "file.controller.ts upload-intent/confirm/download-url；0003/0005；MinIO 预签名 + entitlement",
     "file 测试 6、scan-queue.test", "功能完整性审计 COMPLETE",
     "私有存储/上传授权/安全下载/版本固定/保留删除实现", "保持")
setm(["FILE-003"], "B", "file.service.ts QUARANTINED + scan-queue.enqueue（ioredis 加固）；外部 Worker 写 PG",
     "scan-queue.test 3", "F-16 外部 Worker 运行态 NEEDS_VERIFICATION",
     "API 侧隔离与入队实现；最终扫描判定依赖外部 ClamAV Worker 运行态", "核实 ClamAV Worker 部署与运行")
setm(["FILE-006"], "C", "容量字段存在；滥用保护部分", "无专门测试", "无", "P1 容量滥用保护不完整", "P1 排期")

# ---- NOT / SUP (18章) ----
setm(["NOT-001"], "B", "ops/ops.notification.ts enqueueAndDeliver/deliver/retryOutbox；Noop sink",
     "notification-outbox.test 3", "internal-platform-completion B（LOCAL_DELIVERED）",
     "通知模板/outbox 内部实现；真实渠道（邮件/短信）未接", "Provider 授权后接真实 transport")
setm(["NOT-002"], "B", "ops.notification.ts enqueue/listOutbox/retryOutbox/relayOutbox；platform outbox 端点",
     "outbox-platform.test 8、outbox-security-static.test", "internal-platform-completion B",
     "通知队列与送达日志（内存 outbox）实现；重启丢失（历史 F-06 类）", "持久化 outbox（PG）")
setm(["NOT-003"], "E", "无通知偏好/退订 API", "无", "无", "P1 通知偏好退订未实现", "P1 排期")
setm(["SUP-001","SUP-002","SUP-003"], "B", "ops ticket API 三端（buyer/merchant/platform create/list/reply/close/reopen）+ ticket 状态机",
     "ticket-state-machine.test、platform-admin.test", "internal-platform-completion B",
     "支持工单与客服受控访问内部实现；SLA 自动升级不完整", "补 SLA 升级规则")

# ---- CMS / ADM (19章) ----
setm(["CMS-001","CMS-002","CMS-003"], "G", "无独立 CMS 模块；PRD 0.3 明确 CMS-001~003 高级工作流降级 P0.5；官网内容为代码静态",
     "site-i18n.test（官网内容）", "PRD 0.3 降级决策",
     "官方内容管理高级工作流有正式降级决策；当前以静态内容实现", "P0.5 排期")
setm(["ADM-001"], "A", "platform.guard.ts、commercial-platform.guard.ts、权限位 step-up", "platform-admin.test.ts", "功能完整性审计 COMPLETE",
     "平台管理权限实现", "保持")
setm(["ADM-002"], "B", "platform.controller.ts merchants CRUD/status；merchant-reviews；0026", "platform 测试", "功能完整性审计 PARTIAL",
     "商户/账户管理读与状态变更实现；KYB 资料桥接不完整", "补 KYB 资料桥接")
setm(["ADM-003"], "C", "国家与费率政策台：feePolicy 有实现；国家政策台缺独立界面（GEO 符号 0）", "quote 测试", "POST_E SEC-03 PARTIAL",
     "费率政策部分实现；国家政策台与 capability registry 缺失", "补国家政策台")
setm(["ADM-004"], "D", "无 capability registry（grep=0）；.env 仅配置声明", "无", "POST_E SEC-03 FAIL",
     "Provider Capability 管理未实现（配置声明非能力）", "Provider 合同后实现 registry")
setm(["ADM-005"], "B", "platform.controller.ts dashboard/orders/risk；financial-observation；ops 风险队列", "platform 测试", "internal-platform-completion D",
     "运营看板与风险队列有读面；独立风险规则/评分缺失", "补独立风控 case/rule")
setm(["ADM-006"], "C", "deployment-environment gate；平台设置 platform-ops PUT settings/:key", "deployment-environment.test、platform-admin.test", "website-remediation 安全扫描",
     "功能开关与紧急关闭部分实现；无统一开关中心", "补统一 feature flag 中心")
setm(["ADM-007"], "A", "platform.controller.ts audit；platform_audit_log；platform-ops GET audit", "platform 测试", "功能完整性审计 COMPLETE",
     "审计搜索与导出实现", "保持")

# ---- GEO (20章) ----
setm(["GEO-001","GEO-003","GEO-004","GEO-005"], "E", "无国家准入对象/corridor policy 实现（grep countryPolicy/geoPolicy=0；taxPolicy 仅静态文案）", "无", "无",
     "国家准入/资格/价格披露/税务政策未实现（PRD 0.5 corridor 待决策）", "创始人 corridor 决策后实现政策域")
setm(["GEO-002"], "G", "亚洲优先扩张计划为规划项；PRD P1", "无", "PRD 0.5/GEO-002", "扩张计划属规划，非工程功能", "按商业计划推进")
setm(["GEO-006"], "C", "site-i18n 五语言官网；多币种字段；无汇率/FX Quote 实现（grep fxQuote=0）", "site-i18n.test", "website-remediation E",
     "语言/币种本地化部分实现；FX 未实现", "补 FX Quote 与币种 registry")

# ---- SEC (23章) ----
setm(["SEC-001"], "B", "AGENTS.md 安全规则；deployment-environment；静态扫描；安全测试资产", "安全静态扫描 log", "POST_E SEC 审计",
     "安全开发生命周期部分落地（规则+扫描）；无 S SDL 完整门禁", "补 SDL 流程门禁")
setm(["SEC-002"], "B", "platform guard + BuyerSessionGuard + CSRF；identity 权限", "platform-admin.test、安全测试", "POST_E SEC-02 PARTIAL",
     "认证授权防护部分实现；Provider 权威回查子项缺失", "Provider 合同后闭合回查")
setm(["SEC-003"], "B", "DTO 校验、React 转义、全局异常过滤器；无跨源 fetch（安全扫描 PASS）", "安全静态扫描 log", "website-remediation 安全扫描",
     "输入输出与网络安全部分实现", "补独立渗透测试")
setm(["SEC-004"], "B", "env 配置、无硬编码密钥、identity 加密文档存储", "安全扫描、identity-document-store.test", "POST_E SEC-04 PARTIAL",
     "密钥加密部分实现；Provider 状态模型缺失", "补 Provider 能力状态模型")
setm(["SEC-005"], "B", "platform_audit_log、request-id、异常过滤器；identity_access_audit 表", "platform 测试", "POST_E SEC-05 PARTIAL",
     "审计与监控部分实现；统一日志检索不足", "补集中日志")
setm(["SEC-006"], "B", "identity requestIdentityDelete/Export（导出 NOT_SUPPORTED）；数据留存表", "identity 测试", "功能完整性审计 F-07",
     "隐私与数据主体权利部分实现；导出未支持", "实现受控导出")
setm(["SEC-007"], "B", "buyer risk_state、platform risk 读面、退款索引；无独立评分引擎", "commercial-v1.test", "功能完整性审计 PARTIAL",
     "风控部分实现（内部模拟）", "补独立风控引擎")

# ---- OPS (24-26章) ----
setm(["OPS-001","OPS-002"], "C", "health.controller.ts live/ready；health.service.ts DB/Redis 恒 skipped", "health 测试", "F-20 Health ready 假阳性",
     "监控与告警基础存在但 ready 探针假阳性", "实现真实依赖探针")
setm(["OPS-003"], "E", "无事故管理流程/工具", "无", "无", "事故管理未实现", "P1 排期")
setm(["OPS-004"], "B", "POLICY-004 备份制度 + gcos_backup.py（verify PASS 30521 文件）", "gcos_backup.py selftest", "POLICY-004 制度 + 本轮备份验证 PASS",
     "备份制度与工具实现；恢复演练未执行（历史未演练）", "执行恢复演练并留证")
setm(["OPS-005"], "E", "无灾备服务连续性实现", "无", "无", "P1 灾备未实现", "P1 排期")
setm(["OPS-006"], "E", "无容量成本管理工具", "无", "无", "P1 容量成本未实现", "P1 排期")

# ---- AN (27章) ----
setm(["AN-001"], "B", "业务事件概念 + ops 读面；无完整分析模型", "commercial-v1.test", "功能完整性审计 PARTIAL",
     "业务事件分析部分实现", "补分析模型")
setm(["AN-002"], "C", "merchant overview 数据来自订单（曾虚报模块）", "merchant 测试", "F-19 已整改（website-remediation）",
     "商户经营报表部分实现", "补真实报表口径")
setm(["AN-003"], "C", "platform dashboard + financial projection；无配置报表", "platform 测试", "功能完整性审计 PARTIAL",
     "平台运营报表部分实现", "补可配置报表")

out = []
for r in reqs:
    j = J.get(r["id"])
    if not j:
        raise SystemExit("MISSING JUDGMENT for " + r["id"])
    out.append({**r, **j})
(ROOT / "docs/prd-audit/matrix_136.json").write_text(
    json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
from collections import Counter
print("TOTAL", len(out))
print("STATUS", dict(Counter(x["status"] for x in out)))
print("PRIORITY x STATUS")
for p in ["P0","P1"]:
    print(" ",p, dict(Counter(x["status"] for x in out if x["priority"]==p)))
