# PRD 需求实施映射

任务性质：只读联合盘点。状态基线来自 `docs/internal-readiness/phase20/P20_REQUIREMENT_TRACEABILITY_MATRIX.json`（136 条）并与 `docs/prd-audit/matrix_136.json` 原始 A–G 状态并列保存。Phase24 报告确认 PRD 原始矩阵 SHA-256 未变、完成率仍 51/136。

```text
PRD DOCX SHA-256  : 771f4cd711d13868645b787e0607fc5b5ad3578b93d7c0a130556557c2c132fd
MATRIX SHA-256    : 0a5257998e946a86a915699e7a4ed7c1c3f0ac0fbec9778de28ced2a51c4cd97
DONE 51 | PARTIAL 53 | NOT_IMPLEMENTED 15 | BLOCKED_EXTERNAL 8 | BLOCKED_AUTH 9
```

状态别名：`BLOCKED_AUTH` = 证据源中的 `BLOCKED_AUTHORIZATION`；本次按用户任务书统一称为 `BLOCKED_AUTH`，不修改任何原始状态字段。源码路径核对只证明文件引用是否存在，不证明测试或运行态 PASS。

## 1. 53 条 PARTIAL：已完成与真正缺失

| 需求ID | 模块 | 功能 | 已完成（源码/接口证据） | 真正缺失 | 当前源码路径核对 | 证据等级 |
| --- | --- | --- | --- | --- | --- | --- |
| ADM-002 | 平台管理 | 商户与账户管理 | platform.controller.ts merchants CRUD/status；merchant-reviews；0026 | 商户/账户管理读与状态变更实现；KYB 资料桥接不完整；后续：按缺口清单补齐并复验 | BASENAME_MATCH platform.controller.ts -> apps/api/src/platform/platform.controller.ts | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH platform.controller.ts -> apps/api/src/platform/platform.controller.ts) |
| ADM-003 | 平台管理 | 国家与费率政策台 | 国家与费率政策台：feePolicy 有实现；国家政策台缺独立界面（GEO 符号 0） | 费率政策部分实现；国家政策台与 capability registry 缺失；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| ADM-005 | 平台管理 | 运营看板和风险队列 | platform.controller.ts dashboard/orders/risk；financial-observation；ops 风险队列 | 运营看板与风险队列有读面；独立风险规则/评分缺失；后续：按缺口清单补齐并复验 | BASENAME_MATCH platform.controller.ts -> apps/api/src/platform/platform.controller.ts | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH platform.controller.ts -> apps/api/src/platform/platform.controller.ts) |
| ADM-006 | 平台管理 | 功能开关与紧急关闭 | deployment-environment gate；平台设置 platform-ops PUT settings/:key | 功能开关与紧急关闭部分实现；无统一开关中心；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| AN-001 | 分析报表 | 业务事件分析 | 业务事件概念 + ops 读面；无完整分析模型 | 业务事件分析部分实现；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| AN-002 | 分析报表 | 商户经营报表 | merchant overview 数据来自订单（曾虚报模块） | 商户经营报表部分实现；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| AN-003 | 分析报表 | 平台运营报表 | platform dashboard + financial projection；无配置报表 | 平台运营报表部分实现；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| AUTH-001 | 身份认证与账户安全 | 邮箱注册与唯一身份 | apps/api/src/auth/auth.controller.ts:27 POST /auth/register; auth.service.ts register() | 注册与唯一身份实现；但邮箱验证/滥用防护未落地，非完整账户闭环；后续：按缺口清单补齐并复验 | PATH_EXISTS 1/1 | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(PATH_EXISTS 1/1) |
| AUTH-002 | 身份认证与账户安全 | 邮箱验证与滥用防护 | apps/api/src/auth/account-security.controller.ts:58/76 email-verification/request\|confirm；account-security.service.ts issueEmailVerification/verifyEmail | 历史矩阵标 NOT_IMPLEMENTED 系失真：account-security.controller.ts 实际提供 email-verification/request(58) 与 confirm(76)，service 含 issueEmailVerification/verifyEmail；但滥用防护限流覆盖与生产邮件投递未授权，故 PARTIAL；后续：按缺口清单补齐并复验 | PATH_EXISTS 1/1 | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(PATH_EXISTS 1/1) |
| AUTH-004 | 身份认证与账户安全 | 多因素认证 | apps/api/src/auth/account-security.controller.ts:130/138/156/179/201 mfa enroll\|confirm\|unbind\|recovery/request\|recovery/complete；mfa-policy.ts；mfa-enforcement.interceptor.ts | 历史矩阵标 NOT_IMPLEMENTED 系失真：account-security.controller.ts 提供 mfa/enroll(130)/confirm(138)/unbind(156)/recovery/request(179)/recovery/complete(201)，并有 mfa-policy.ts、mfa-enforcement.interceptor.ts 与 recovery 测试；商业 MFA enforce=shadow 未授权上线，故 PARTIAL；后续：按缺口清单补齐并复验 | PATH_EXISTS 1/1 | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(PATH_EXISTS 1/1) |
| AUTH-005 | 身份认证与账户安全 | 密码重置与账户恢复 | apps/api/src/auth/account-security.controller.ts:94/112 password-reset/request\|confirm；account-security.service.ts issuePasswordReset/resetPassword | 历史矩阵标 NOT_IMPLEMENTED 系失真：password-reset/request(94)/confirm(112) 与 issuePasswordReset/resetPassword 已实现；生产邮件送达链路未授权，故 PARTIAL；后续：按缺口清单补齐并复验 | PATH_EXISTS 1/1 | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(PATH_EXISTS 1/1) |
| AUTH-006 | 身份认证与账户安全 | 账户资料与联系方式变更 | auth.controller.ts GET me；merchant.controller.ts PATCH profile；account 页面存在 | 部分资料可改（商户 profile）；登录邮箱/密码修改未开放（历史 F-14 类）；后续：按缺口清单补齐并复验 | BASENAME_AMBIGUOUS auth.controller.ts (2); BASENAME_MATCH merchant.controller.ts -> apps/api/src/merchant/merchant.controller.ts | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_AMBIGUOUS auth.controller.ts (2); BASENAME_MATCH merchant.controller.ts -> apps/api/src/merchant/merchant.controller.ts) |
| AUTH-007 | 身份认证与账户安全 | 账号限制与申诉 | platform-ops.controller.ts:457 POST users/:id/status（平台侧）；identity appealDecision | 平台用户限制与身份申诉有内部实现；账户级限制/申诉闭环不完整；后续：按缺口清单补齐并复验 | BASENAME_MATCH platform-ops.controller.ts -> apps/api/src/ops/platform-ops.controller.ts | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH platform-ops.controller.ts -> apps/api/src/ops/platform-ops.controller.ts) |
| AUTH-008 | 身份认证与账户安全 | 数据导出与账户关闭 | 无账户关闭/数据导出 API（identity requestIdentityExport 为 NOT_SUPPORTED_IN_SOURCE_IMPL 且仅身份资料） | account-lifecycle 提供身份导出/删除编排，但 requestIdentityExport 源实现为 NOT_SUPPORTED_IN_SOURCE_IMPL 且仅身份资料；账户关闭与全量数据导出未闭合；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| BUY-010 | 买家结账 | 本地化显示 | site-i18n 五语言官网；checkout 本地化显示有限 | 官网本地化实现；买家交易链路本地化不完整；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| CAT-004 | 商品目录 | 数字商品文件关联 | file.assertAttachable；product 文件关联；0003/0005 | 数字商品文件关联有实现；深层授权校验依赖文件模块；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| CAT-005 | 商品目录 | 委托服务需求表单 | fulfillment.service-profiles；quote 委托报价；product form | 委托需求表单元数据实现；完整委托表单体验有限；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| FEE-006 | 费率引擎 | 退款、取消与费用冲回 | refund 费用冲回矩阵；financial-ledger postRefundSucceeded | 退款冲回有源码与测试；真实资金冲回受 Provider 阻断；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| FILE-003 | 文件与数字交付 | 隔离区与恶意软件扫描 | file.service.ts QUARANTINED + scan-queue.enqueue（ioredis 加固）；外部 Worker 写 PG | API 侧隔离与入队实现；最终扫描判定依赖外部 ClamAV Worker 运行态；后续：按缺口清单补齐并复验 | BASENAME_MATCH file.service.ts -> apps/api/src/files/file.service.ts | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH file.service.ts -> apps/api/src/files/file.service.ts) |
| FILE-006 | 文件与数字交付 | 容量与滥用保护 | 容量字段存在；滥用保护部分 | P1 容量滥用保护不完整；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| FIN-003 | 财务账本 | 三方对账 | reconciliation.service.ts（未注册 module）；financial-observation.controller.ts GET reconciliation | reconciliation 相关实现 28 文件命中，但 reconciliation.service.ts 未注册 module，仅 financial-observation 读面，三方对账未形成完整闭环；后续：按缺口清单补齐并复验 | BASENAME_MATCH reconciliation.service.ts -> apps/api/src/financial-ledger/services/reconciliation.service.ts; BASENAME_MATCH financial-observation.controller.ts -> apps/api/src/financial-ledger/observation/financial-observation.controller.ts | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH reconciliation.service.ts -> apps/api/src/financial-ledger/services/reconciliation.service.ts; BASENAME_MATCH financial-observation.controller.ts -> apps/api/src/financial-ledger/observation/financial-observation.controller.ts) |
| FIN-004 | 财务账本 | 财务审批与职责分离 | platform guard step-up；financial approval 职责分离语义 | 财务审批与职责分离部分实现（平台权限），完整审批流未验证；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| FIN-006 | 财务账本 | 差异工单与升级 | reconciliation case 设计（0024）；ops 差异工单可能为 dispute/ticket 复用 | 差异工单有设计；独立升级流程未运营化；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| GEO-006 | 地区与合规 | 语言、币种与时间本地化 | site-i18n 五语言官网；多币种字段；无汇率/FX Quote 实现（grep fxQuote=0） | 语言/币种本地化部分实现；FX 未实现；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| NOT-001 | 通知消息 | 通知模板和渠道 | ops/ops.notification.ts enqueueAndDeliver/deliver/retryOutbox；Noop sink | 通知模板/outbox 内部实现；真实渠道（邮件/短信）未接；后续：按缺口清单补齐并复验 | BASENAME_MATCH ops.notification.ts -> apps/api/src/ops/ops.notification.ts | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH ops.notification.ts -> apps/api/src/ops/ops.notification.ts) |
| NOT-002 | 通知消息 | 通知队列与送达日志 | ops.notification.ts enqueue/listOutbox/retryOutbox/relayOutbox；platform outbox 端点 | 通知队列与送达日志（内存 outbox）实现；重启丢失（历史 F-06 类）；后续：按缺口清单补齐并复验 | BASENAME_MATCH ops.notification.ts -> apps/api/src/ops/ops.notification.ts | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH ops.notification.ts -> apps/api/src/ops/ops.notification.ts) |
| ONB-001 | 商户准入 | 商户资料表单 | merchant-operations.service.ts getProfile/patchProfile；dashboard/settings 表单 | 商户资料表单存在，但部分字段/审核联动不完整；后续：按缺口清单补齐并复验 | BASENAME_MATCH merchant-operations.service.ts -> apps/api/src/merchant/merchant-operations.service.ts | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH merchant-operations.service.ts -> apps/api/src/merchant/merchant-operations.service.ts) |
| ONB-002 | 商户准入 | 平台审核工作流 | platform/platform-operations.service.ts merchant-reviews/decide；0007/0026 merchant_review 表；merchant-kyb.controller | 平台审核工作流有源码与测试；运行态 PG16 与真实审核数据未验证；后续：按缺口清单补齐并复验 | BASENAME_MATCH platform-operations.service.ts -> apps/api/src/platform/platform-operations.service.ts | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH platform-operations.service.ts -> apps/api/src/platform/platform-operations.service.ts) |
| ONB-004 | 商户准入 | 商品类别准入 | product 分类字段 category；无独立准入规则引擎 | 商品类别字段存在，准入政策判定未建模；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| ONB-005 | 商户准入 | 复审与申诉 | identity-lifecycle.controller.ts:152 appeal；platform review decision | 身份申诉有内部实现；商户复审申诉完整流程未闭合；后续：按缺口清单补齐并复验 | BASENAME_MATCH identity-lifecycle.controller.ts -> apps/api/src/identity/identity-lifecycle.controller.ts | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH identity-lifecycle.controller.ts -> apps/api/src/identity/identity-lifecycle.controller.ts) |
| OPS-001 | 运维可靠性 | 应用与基础设施监控 | health.controller.ts live/ready；health.service.ts DB/Redis 恒 skipped | 监控与告警基础存在但 ready 探针假阳性；后续：按缺口清单补齐并复验 | BASENAME_MATCH health.controller.ts -> apps/api/src/health/health.controller.ts; BASENAME_MATCH health.service.ts -> apps/api/src/health/health.service.ts | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH health.controller.ts -> apps/api/src/health/health.controller.ts; BASENAME_MATCH health.service.ts -> apps/api/src/health/health.service.ts) |
| OPS-002 | 运维可靠性 | 关键业务告警 | health.controller.ts live/ready；health.service.ts DB/Redis 恒 skipped | 监控与告警基础存在但 ready 探针假阳性；后续：按缺口清单补齐并复验 | BASENAME_MATCH health.controller.ts -> apps/api/src/health/health.controller.ts; BASENAME_MATCH health.service.ts -> apps/api/src/health/health.service.ts | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH health.controller.ts -> apps/api/src/health/health.controller.ts; BASENAME_MATCH health.service.ts -> apps/api/src/health/health.service.ts) |
| OPS-004 | 运维可靠性 | 备份和恢复演练 | POLICY-004 备份制度 + gcos_backup.py（verify PASS 30521 文件） | 备份制度与工具实现；恢复演练未执行（历史未演练）；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| ORD-005 | 订单履约 | 委托履约阶段 | fulfillment.controller.ts service-profiles/orders/events；FulfillmentModule；0021 bridge | 委托履约阶段有源码与测试；完整里程碑为 P0.5 降级且运行态未验证；后续：按缺口清单补齐并复验 | BASENAME_MATCH fulfillment.controller.ts -> apps/api/src/fulfillment/fulfillment.controller.ts | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH fulfillment.controller.ts -> apps/api/src/fulfillment/fulfillment.controller.ts) |
| ORD-009 | 订单履约 | 退款申请与售后入口 | refund-buyer.controller.ts refund-requests；订单详情退款入口 | 退款申请入口实现；真实退款受 Provider 阻断；后续：按缺口清单补齐并复验 | BASENAME_MATCH refund-buyer.controller.ts -> apps/api/src/refund/refund-buyer.controller.ts | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH refund-buyer.controller.ts -> apps/api/src/refund/refund-buyer.controller.ts) |
| ORD-010 | 订单履约 | 订单沟通与争议 | ops dispute + ticket API（buyer/merchant/platform）；OrderMessage 部分 | 订单沟通与争议内部实现；运行态与订单级消息关联未完全验证；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| PAY-003 | 支付退款 | 商户支付资格闸门 | order.service.ts mockPaymentAllowed；deployment-environment.ts 环境闸门 | 商户支付资格闸门部分实现（环境级）；Provider 能力级资格未建模；后续：按缺口清单补齐并复验 | BASENAME_AMBIGUOUS order.service.ts (2); BASENAME_MATCH deployment-environment.ts -> apps/api/src/common/deployment-environment.ts | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_AMBIGUOUS order.service.ts (2); BASENAME_MATCH deployment-environment.ts -> apps/api/src/common/deployment-environment.ts) |
| PAY-008 | 支付退款 | 部分退款与全额退款 | refund 模块全额/部分退款状态机 + 0025 | 退款源码+隔离 PG16 通过；真实 Provider 退款受阻断；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| PAY-014 | 支付退款 | 支付密钥和环境隔离 | deployment-environment.ts；.env.example 密钥配置边界；无硬编码密钥（安全扫描 PASS） | 环境隔离与密钥管理边界部分实现；Provider 密钥轮换未闭合；后续：按缺口清单补齐并复验 | BASENAME_MATCH deployment-environment.ts -> apps/api/src/common/deployment-environment.ts | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH deployment-environment.ts -> apps/api/src/common/deployment-environment.ts) |
| SEC-001 | 安全隐私 | 安全开发生命周期 | AGENTS.md 安全规则；deployment-environment；静态扫描；安全测试资产 | 安全开发生命周期部分落地（规则+扫描）；无 S SDL 完整门禁；后续：按缺口清单补齐并复验 | BASENAME_NOT_FOUND AGENTS.md | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_NOT_FOUND AGENTS.md) |
| SEC-002 | 安全隐私 | 认证和授权防护 | platform guard + BuyerSessionGuard + CSRF；identity 权限 | 认证授权防护部分实现；Provider 权威回查子项缺失；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| SEC-003 | 安全隐私 | 输入、输出与网络安全 | DTO 校验、React 转义、全局异常过滤器；无跨源 fetch（安全扫描 PASS） | 输入输出与网络安全部分实现；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| SEC-004 | 安全隐私 | 密钥、加密与敏感资料 | env 配置、无硬编码密钥、identity 加密文档存储 | 密钥加密部分实现；Provider 状态模型缺失；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| SEC-005 | 安全隐私 | 审计、防篡改与安全监控 | platform_audit_log、request-id、异常过滤器；identity_access_audit 表 | 审计与监控部分实现；统一日志检索不足；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| SEC-006 | 安全隐私 | 隐私与数据主体权利 | identity requestIdentityDelete/Export（导出 NOT_SUPPORTED）；数据留存表 | 隐私与数据主体权利部分实现；导出未支持；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| SEC-007 | 安全隐私 | 风险管理与滥用防护 | buyer risk_state、platform risk 读面、退款索引；无独立评分引擎 | 风控部分实现（内部模拟）；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| STORE-006 | 店铺与建站 | SEO 与搜索 | website SEO generateMetadata；sitemap.ts/robots.ts 未生成 | generateMetadata SEO 已实现；robots 有 2 文件命中，sitemap 全库 0 命中，SEO/search 未闭合；后续：按缺口清单补齐并复验 | BASENAME_NOT_FOUND sitemap.ts; BASENAME_NOT_FOUND robots.ts | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_NOT_FOUND sitemap.ts; BASENAME_NOT_FOUND robots.ts) |
| STORE-007 | 店铺与建站 | 品牌主题 | website theme-presets 路由 + settings；品牌主题字段 | 主题预设与站点设置实现；深度品牌定制有限；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| SUP-001 | 客服支持 | 支持工单 | ops ticket API 三端（buyer/merchant/platform create/list/reply/close/reopen）+ ticket 状态机 | 支持工单与客服受控访问内部实现；SLA 自动升级不完整；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| SUP-002 | 客服支持 | 客服角色和受控访问 | ops ticket API 三端（buyer/merchant/platform create/list/reply/close/reopen）+ ticket 状态机 | 支持工单与客服受控访问内部实现；SLA 自动升级不完整；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| SUP-003 | 客服支持 | 工单 SLA 与升级 | ops ticket API 三端（buyer/merchant/platform create/list/reply/close/reopen）+ ticket 状态机 | 支持工单与客服受控访问内部实现；SLA 自动升级不完整；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| TEN-003 | 多租户与团队 | 团队邀请 | 0001 membership 表；platform-ops users/:id/role；商户侧仅 owner 断言 | 平台用户角色可管理；团队邀请与商户细粒度 RBAC 不完整（历史 F-29）；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |
| TEN-004 | 多租户与团队 | 角色分配和撤销 | 0001 membership 表；platform-ops users/:id/role；商户侧仅 owner 断言 | 平台用户角色可管理；团队邀请与商户细粒度 RBAC 不完整（历史 F-29）；后续：按缺口清单补齐并复验 | NO_SOURCE_FILE_CLAIM_UNVERIFIED | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED) |

## 2. 15 条 NOT_IMPLEMENTED：实施要求

| 需求ID | 模块 | 功能 | 优先级 | 实施要求（来自缺口/下一步，不补造） | 当前证据 | 解除条件 |
| --- | --- | --- | --- | --- | --- | --- |
| FEE-007 | 费率引擎 | 费率模拟与审计 | P1 | 围绕“费率模拟与审计”建立真实实现；P1 费率模拟审计未实现；后续：纳入 P16-F 后续实施阶段 | 无费率模拟与审计 API | 纳入 P16-F 后续实施阶段 |
| FIN-005 | 财务账本 | 财务导出与期间锁定 | P1 | 围绕“财务导出与期间锁定”建立真实实现；P1 财务导出期间锁定未实现；后续：纳入 P16-F 后续实施阶段；Phase24 仅出现财务审批/期间锁定增量，FIN-005 的完整导出与 PRD 状态仍未闭合 | 无财务导出与期间锁定 API | 纳入 P16-F 后续实施阶段 |
| NOT-003 | 通知消息 | 通知偏好与退订 | P1 | 围绕“通知偏好与退订”建立真实实现；P1 通知偏好退订未实现；后续：纳入 P16-F 后续实施阶段 | 无通知偏好/退订 API | 纳入 P16-F 后续实施阶段 |
| OPS-003 | 运维可靠性 | 事故管理 | P0 | 围绕“事故管理”建立真实实现；事故管理未实现；后续：纳入 P16-F 后续实施阶段 | 无事故管理流程/工具 | 纳入 P16-F 后续实施阶段 |
| OPS-005 | 运维可靠性 | 灾备与服务连续性 | P1 | 围绕“灾备与服务连续性”建立真实实现；P1 灾备未实现；后续：纳入 P16-F 后续实施阶段 | 无灾备服务连续性实现 | 纳入 P16-F 后续实施阶段 |
| OPS-006 | 运维可靠性 | 容量与成本管理 | P1 | 围绕“容量与成本管理”建立真实实现；P1 容量成本未实现；后续：纳入 P16-F 后续实施阶段 | 无容量成本管理工具 | 纳入 P16-F 后续实施阶段 |
| ORD-007 | 订单履约 | 验收与自动完成 | P1 | 围绕“验收与自动完成”建立真实实现；P1 自动完成未实现；后续：纳入 P16-F 后续实施阶段 | 无验收自动完成定时器/规则 | 纳入 P16-F 后续实施阶段 |
| SUB-001 | 订阅套餐 | 套餐与功能 entitlement | P0 | 围绕“套餐与功能 entitlement”建立真实实现；SaaS 订阅与 entitlement 未实现（entitlement 符号属数字交付，非套餐）；后续：纳入 P16-F 后续实施阶段 | apps/api/src 无 subscription 模块/符号（全局 grep subscription=0）；entitlement 仅为订单交付权益，非 SaaS 订阅 | 纳入 P16-F 后续实施阶段 |
| SUB-002 | 订阅套餐 | 订阅生命周期与账单 | P0 | 围绕“订阅生命周期与账单”建立真实实现；SaaS 订阅与 entitlement 未实现（entitlement 符号属数字交付，非套餐）；后续：纳入 P16-F 后续实施阶段 | apps/api/src 无 subscription 模块/符号（全局 grep subscription=0）；entitlement 仅为订单交付权益，非 SaaS 订阅 | 纳入 P16-F 后续实施阶段 |
| SUB-003 | 订阅套餐 | 套餐升级／降级／取消 | P1 | 围绕“套餐升级／降级／取消”建立真实实现；SaaS 订阅与 entitlement 未实现（entitlement 符号属数字交付，非套餐）；后续：纳入 P16-F 后续实施阶段 | apps/api/src 无 subscription 模块/符号（全局 grep subscription=0）；entitlement 仅为订单交付权益，非 SaaS 订阅 | 纳入 P16-F 后续实施阶段 |
| SUB-004 | 订阅套餐 | 套餐权限执行 | P0 | 围绕“套餐权限执行”建立真实实现；SaaS 订阅与 entitlement 未实现（entitlement 符号属数字交付，非套餐）；后续：纳入 P16-F 后续实施阶段 | apps/api/src 无 subscription 模块/符号（全局 grep subscription=0）；entitlement 仅为订单交付权益，非 SaaS 订阅 | 纳入 P16-F 后续实施阶段 |
| TEN-007 | 多租户与团队 | 租户导出与关闭 | P1 | 围绕“租户导出与关闭”建立真实实现；全库无 tenant export/close API；account-lifecycle 仅限个人账户生命周期；后续：纳入 P16-F 后续实施阶段 | 无租户导出/关闭 API | 纳入 P16-F 后续实施阶段 |
| USAGE-001 | 用量计量 | 资源事件计量 | P0 | 围绕“资源事件计量”建立真实实现；资源事件计量/额度/账单未实现；后续：纳入 P16-F 后续实施阶段 | 无 usageEvent/metering/quota 符号（全局 grep=0） | 纳入 P16-F 后续实施阶段 |
| USAGE-002 | 用量计量 | 额度、警告与超额 | P1 | 围绕“额度、警告与超额”建立真实实现；资源事件计量/额度/账单未实现；后续：纳入 P16-F 后续实施阶段 | 无 usageEvent/metering/quota 符号（全局 grep=0） | 纳入 P16-F 后续实施阶段 |
| USAGE-003 | 用量计量 | 资源费用账单 | P1 | 围绕“资源费用账单”建立真实实现；资源事件计量/额度/账单未实现；后续：纳入 P16-F 后续实施阶段 | 无 usageEvent/metering/quota 符号（全局 grep=0） | 纳入 P16-F 后续实施阶段 |

## 3. 8 条 BLOCKED_EXTERNAL：外部依赖与可实施替代部分

| 需求ID | 功能 | 外部依赖 | 可实施替代部分（不等于已完成） | 禁止扩大 |
| --- | --- | --- | --- | --- |
| ADM-004 | Provider Capability 管理 | Provider Capability Registry 十项 PENDING_PROVIDER_CONFIRMATION（Phase 11），依赖真实 Provider 合同与 Sandbox 确认 | 可实施 Capability Registry 数据结构与 PENDING_PROVIDER_CONFIRMATION 安全投影；不得把能力位标记为已确认。 | 不得连接真实 Provider、真实资金、真实 KYC/KYB、真实税务决策或生产环境 |
| GEO-001 | 国家／地区准入对象 | 国家准入/corridor policy 依赖 Corridor 决策与法律税务确认，全库 countryPolicy/geoPolicy 0 命中 | 可实施国家准入政策草案模型与 UNCONFIRMED 状态；不得自行定义市场准入结论。 | 不得连接真实 Provider、真实资金、真实 KYC/KYB、真实税务决策或生产环境 |
| GEO-003 | 商户准入与市场资格 | 商户市场资格依赖 Corridor/KYB/法律决策，非纯工程可闭合 | 可实施商户市场资格字段与审计留痕；不得自行判定准入或拒绝市场。 | 不得连接真实 Provider、真实资金、真实 KYC/KYB、真实税务决策或生产环境 |
| GEO-004 | 价格展示与费用披露政策 | 价格展示与费用披露政策依赖 Corridor 决策与当地法规 | 可实施费用披露文案与政策草案视图；不得自行确定当地法定披露口径。 | 不得连接真实 Provider、真实资金、真实 KYC/KYB、真实税务决策或生产环境 |
| GEO-005 | 税费与税务职责 | 税费与税务职责依赖法律税务决策；taxPolicy 仅静态文案 | 可实施税费职责字段与资料清单；不得自行决定税务职责或税率。 | 不得连接真实 Provider、真实资金、真实 KYC/KYB、真实税务决策或生产环境 |
| ONB-003 | Provider onboarding 独立状态 | Provider onboarding 真实状态依赖 Provider 合同与 Sandbox；当前仅独立状态字段与内部模拟 | 可实施 Provider onboarding 状态投影、审计字段与内部模拟闭环；不得声称真实 Provider/KYB 状态。 | 不得连接真实 Provider、真实资金、真实 KYC/KYB、真实税务决策或生产环境 |
| PAY-006 | Webhook 验签与重放保护 | Webhook 真实验签依赖 Provider signing secret 与 Sandbox；当前仅内部 token SHA-256，不可冒充商业验签 | 可实施 Webhook envelope 校验、nonce/重放防护表、签名适配器接口与 Mock 密钥测试；不得声称真实 Provider 验签。 | 不得连接真实 Provider、真实资金、真实 KYC/KYB、真实税务决策或生产环境 |
| PAY-009 | 拒付／争议 | 真实拒付/争议依赖 Provider dispute Webhook 与合同；当前仅内部 ops dispute 状态机 | 可实施内部 ops dispute 证据、状态机与平台处理流程；不得声称真实 Provider 拒付/争议已受理。 | 不得连接真实 Provider、真实资金、真实 KYC/KYB、真实税务决策或生产环境 |

## 4. 9 条 BLOCKED_AUTH：所需授权与禁止扩大范围

| 需求ID | 功能 | 所需授权 | 当前证据 | 边界 |
| --- | --- | --- | --- | --- |
| CAT-006 | 委托套餐与加购项 | 需创始人授权解除 PRD 0.3 对 P1→P0.5 的降级限制，确认委托套餐与加购项范围；不得自行扩大到真实库存/外部履约承诺。 | P1；PRD 0.3 明确降级 P0.5 | 未获授权不得实施；不得修改 PRD 原始状态；不得以 Maslow/服务/后台任务通知替代创始人授权 |
| CAT-007 | 商品库存与购买限制 | 需创始人授权解除 PRD 0.3 对 P1→P0.5 的降级限制，确认库存与购买限制边界；不得接外部库存系统或改变资金语义。 | P1；PRD 0.3 明确降级 P0.5 | 未获授权不得实施；不得修改 PRD 原始状态；不得以 Maslow/服务/后台任务通知替代创始人授权 |
| CAT-008 | 折扣与优惠码 | 需创始人撤销/调整 DEC-006“MVP 不做优惠券”决策并授权优惠码实现；不得自行启用真实补贴、税费或资金冲减。 | 无优惠码 API；DEC-006 MVP 不做优惠券；PRD P1 | 未获授权不得实施；不得修改 PRD 原始状态；不得以 Maslow/服务/后台任务通知替代创始人授权 |
| CMS-001 | 官方内容管理 | 需创始人授权解除 CMS-001~003 高级工作流 P0.5 降级并实现内容管理；不得修改 PRD 状态或把静态官网冒充 CMS。 | 无独立 CMS 模块；PRD 0.3 明确 CMS-001~003 高级工作流降级 P0.5；官网内容为代码静态 | 未获授权不得实施；不得修改 PRD 原始状态；不得以 Maslow/服务/后台任务通知替代创始人授权 |
| CMS-002 | 多语言内容回退 | 需创始人授权解除 CMS-001~003 高级工作流 P0.5 降级并实现多语言回退；不得修改 PRD 状态或虚构语言覆盖。 | 无独立 CMS 模块；PRD 0.3 明确 CMS-001~003 高级工作流降级 P0.5；官网内容为代码静态 | 未获授权不得实施；不得修改 PRD 原始状态；不得以 Maslow/服务/后台任务通知替代创始人授权 |
| CMS-003 | 公告与维护页面 | 需创始人授权解除 CMS-001~003 高级工作流 P0.5 降级并实现公告/维护工作流；不得修改 PRD 状态或接入真实外部通知。 | 无独立 CMS 模块；PRD 0.3 明确 CMS-001~003 高级工作流降级 P0.5；官网内容为代码静态 | 未获授权不得实施；不得修改 PRD 原始状态；不得以 Maslow/服务/后台任务通知替代创始人授权 |
| GEO-002 | 亚洲优先扩张计划 | 需创始人作出亚洲优先扩张的商业决策授权；不得自行进入市场、承担 MoR 或承诺合规结论。 | 亚洲优先扩张计划为规划项；PRD P1 | 未获授权不得实施；不得修改 PRD 原始状态；不得以 Maslow/服务/后台任务通知替代创始人授权 |
| PAY-013 | 真实 Provider 上线审批 | 需创始人书面批准真实 Provider 上线，并完成合同、Sandbox/KYB、corridor 与法律税务确认；本次不得连接真实 Provider 或执行真实资金。 | .env.example PROVIDER_MODE=mock/B_PATH_ENABLED=false 仅配置；无真实 Provider adapter | 未获授权不得实施；不得修改 PRD 原始状态；不得以 Maslow/服务/后台任务通知替代创始人授权 |
| STORE-003 | 自定义域名 | 需创始人明确授权启用 PRD 0.3 降级至 P0.5 的自定义域名工程实现，并确认 C2 域名降级规则；不授权真实 DNS/证书/生产域名。 | store.controller.ts 无自定义域名路由；PRD 0.3 明确降级 P0.5；C2 域名降级规则在补充规格 | 未获授权不得实施；不得修改 PRD 原始状态；不得以 Maslow/服务/后台任务通知替代创始人授权 |

## 5. 51 条 DONE：实现位置与回归依据

| 需求ID | 模块 | 功能 | 实现位置（源码证据） | 测试证据 | 运行/验收依据 |
| --- | --- | --- | --- | --- | --- |
| ADM-001 | 平台管理 | 平台管理权限 | platform.guard.ts、commercial-platform.guard.ts、权限位 step-up | platform-admin.test.ts | 功能完整性审计 COMPLETE |
| ADM-007 | 平台管理 | 审计搜索与导出 | platform.controller.ts audit；platform_audit_log；platform-ops GET audit | platform 测试 | 功能完整性审计 COMPLETE |
| AUTH-003 | 身份认证与账户安全 | 登录、会话和登出 | auth.controller.ts:47/67 POST login/logout, :76 GET me；platform-auth.controller.ts 独立平台会话 | auth.service.test.ts、session 相关测试 | Buyer/Guest 授权 D-1~D-13、平台会话测试 PASS |
| BUY-001 | 买家结账 | 公开店铺浏览 | public-order.controller.ts GET stores/:slug/products；buyer/session + claim request/confirm；0020 trust anchor | buyer 测试、public-order 测试 | Buyer/Guest D-1~D-13 全批准 + PG16 D-7 PASS；P17: P17_BROWSER_E2E_SUMMARY.json PASS (buyer 11, merchant 14, platform 16; 0 5xx) |
| BUY-002 | 买家结账 | 买家账户与订单归属 | public-order.controller.ts GET stores/:slug/products；buyer/session + claim request/confirm；0020 trust anchor | buyer 测试、public-order 测试 | Buyer/Guest D-1~D-13 全批准 + PG16 D-7 PASS |
| BUY-003 | 买家结账 | 购物车范围 | cart.controller.ts + buyer-scoped-cart.controller.ts CRUD/cancel；0014/0014a | cart 测试 8、buyer-scoped-cart.test | 隔离 PG 4/4、0016–0022 83/83（历史）；P17: P17_BROWSER_E2E_SUMMARY.json PASS (buyer 11, merchant 14, platform 16; 0 5xx) |
| BUY-004 | 买家结账 | 结账前报价 | quote.controller.ts create/consume；buyer-checkout.service.ts checkout；feePolicy/feeLine 计算；0021 bridge | quote 测试 6、checkout 测试 4、buyer-checkout.runtime.integration.test | Buyer Checkout 隔离 PG/Redis/HTTP 4/4、DEF-30 30/30、冻结 D-7；P17: P17_BROWSER_E2E_SUMMARY.json PASS (buyer 11, merchant 14, platform 16; 0 5xx) |
| BUY-005 | 买家结账 | 强制费用主价展示 | quote.controller.ts create/consume；buyer-checkout.service.ts checkout；feePolicy/feeLine 计算；0021 bridge | quote 测试 6、checkout 测试 4、buyer-checkout.runtime.integration.test | Buyer Checkout 隔离 PG/Redis/HTTP 4/4、DEF-30 30/30、冻结 D-7 |
| BUY-006 | 买家结账 | 结账身份、条款与确认 | quote.controller.ts create/consume；buyer-checkout.service.ts checkout；feePolicy/feeLine 计算；0021 bridge | quote 测试 6、checkout 测试 4、buyer-checkout.runtime.integration.test | Buyer Checkout 隔离 PG/Redis/HTTP 4/4、DEF-30 30/30、冻结 D-7 |
| BUY-007 | 买家结账 | 订单创建与防重复提交 | quote.controller.ts create/consume；buyer-checkout.service.ts checkout；feePolicy/feeLine 计算；0021 bridge | quote 测试 6、checkout 测试 4、buyer-checkout.runtime.integration.test | Buyer Checkout 隔离 PG/Redis/HTTP 4/4、DEF-30 30/30、冻结 D-7；P17: P17_BROWSER_E2E_SUMMARY.json PASS (buyer 11, merchant 14, platform 16; 0 5xx) |
| BUY-008 | 买家结账 | 结账异常及过期 | quote.controller.ts create/consume；buyer-checkout.service.ts checkout；feePolicy/feeLine 计算；0021 bridge | quote 测试 6、checkout 测试 4、buyer-checkout.runtime.integration.test | Buyer Checkout 隔离 PG/Redis/HTTP 4/4、DEF-30 30/30、冻结 D-7 |
| BUY-009 | 买家结账 | 买家订单中心 | buyer-order-center.controller.ts GET /buyer/orders；0029_buyer_order_list.sql；orders 页面 | buyer-order-center.test.ts、buyer-order-page.static.test.ts | website-remediation A 域本轮实现 + 全量测试 PASS |
| CAT-001 | 商品目录 | 商品类型与分类 | product.controller.ts GET/POST/PATCH/:id/:id/status；0004_product.sql；版本/审计字段 | product.service.test.ts | 功能完整性审计 COMPLETE |
| CAT-002 | 商品目录 | 商品草稿与发布 | product.controller.ts GET/POST/PATCH/:id/:id/status；0004_product.sql；版本/审计字段 | product.service.test.ts | 功能完整性审计 COMPLETE |
| CAT-003 | 商品目录 | 价格与可售范围 | product 价格最小货币单位字段；quote snapshot 定价 | product/quote 测试 | 金额一致 P0 门禁 |
| CAT-009 | 商品目录 | 商品版本与审计 | product.controller.ts GET/POST/PATCH/:id/:id/status；0004_product.sql；版本/审计字段 | product.service.test.ts | 功能完整性审计 COMPLETE |
| FEE-001 | 费率引擎 | 四类收入独立建模 | financial-ledger/domain/policy.ts、quote-snapshot-v2.ts；quote.dto.ts feeLine；platformFee/commission 符号 16/24 命中 | quote 测试、financial-ledger domain.test | 冻结费率语义 + 金额一致门禁 |
| FEE-002 | 费率引擎 | 买家端平台服务费 | financial-ledger/domain/policy.ts、quote-snapshot-v2.ts；quote.dto.ts feeLine；platformFee/commission 符号 16/24 命中 | quote 测试、financial-ledger domain.test | 冻结费率语义 + 金额一致门禁 |
| FEE-003 | 费率引擎 | 商户订单抽成 | financial-ledger/domain/policy.ts、quote-snapshot-v2.ts；quote.dto.ts feeLine；platformFee/commission 符号 16/24 命中 | quote 测试、financial-ledger domain.test | 冻结费率语义 + 金额一致门禁 |
| FEE-004 | 费率引擎 | 计价与精度 | financial-ledger/domain/policy.ts、quote-snapshot-v2.ts；quote.dto.ts feeLine；platformFee/commission 符号 16/24 命中 | quote 测试、financial-ledger domain.test | 冻结费率语义 + 金额一致门禁 |
| FEE-005 | 费率引擎 | 费率优先级与政策命中 | financial-ledger/domain/policy.ts、quote-snapshot-v2.ts；quote.dto.ts feeLine；platformFee/commission 符号 16/24 命中 | quote 测试、financial-ledger domain.test | 冻结费率语义 + 金额一致门禁 |
| FILE-001 | 文件与数字交付 | 私有对象存储 | file.controller.ts upload-intent/confirm/download-url；0003/0005；MinIO 预签名 + entitlement | file 测试 6、scan-queue.test | 功能完整性审计 COMPLETE |
| FILE-002 | 文件与数字交付 | 上传授权与预签名 | file.controller.ts upload-intent/confirm/download-url；0003/0005；MinIO 预签名 + entitlement | file 测试 6、scan-queue.test | 功能完整性审计 COMPLETE |
| FILE-004 | 文件与数字交付 | 安全下载授权 | file.controller.ts upload-intent/confirm/download-url；0003/0005；MinIO 预签名 + entitlement | file 测试 6、scan-queue.test | 功能完整性审计 COMPLETE |
| FILE-005 | 文件与数字交付 | 文件版本与交付固定 | file.controller.ts upload-intent/confirm/download-url；0003/0005；MinIO 预签名 + entitlement | file 测试 6、scan-queue.test | 功能完整性审计 COMPLETE |
| FILE-007 | 文件与数字交付 | 保留、删除与法律保全 | file.controller.ts upload-intent/confirm/download-url；0003/0005；MinIO 预签名 + entitlement | file 测试 6、scan-queue.test | 功能完整性审计 COMPLETE |
| FIN-001 | 财务账本 | 不可变事件账本 | financial-ledger 0024 + append-only + 幂等；posting services | financial-ledger tests 7 | FINAL SOURCE GATE PASS + PG16 Runtime PASS |
| FIN-002 | 财务账本 | GCOS 收入确认记录 | financial-ledger 0024 + append-only + 幂等；posting services | financial-ledger tests 7 | FINAL SOURCE GATE PASS + PG16 Runtime PASS |
| ORD-001 | 订单履约 | 订单主数据与快照 | order.service.ts create/mockPay/cancel/get；0006 + 0021/0022；订单与支付状态分离 | order.service.test.ts、order-cancel.unit.test.ts | Commerce Lifecycle 20/20、功能完整性审计 COMPLETE |
| ORD-002 | 订单履约 | 订单与付款状态分离 | order.service.ts create/mockPay/cancel/get；0006 + 0021/0022；订单与支付状态分离 | order.service.test.ts、order-cancel.unit.test.ts | Commerce Lifecycle 20/20、功能完整性审计 COMPLETE |
| ORD-003 | 订单履约 | 订单状态机 | order.service.ts create/mockPay/cancel/get；0006 + 0021/0022；订单与支付状态分离 | order.service.test.ts、order-cancel.unit.test.ts | Commerce Lifecycle 20/20、功能完整性审计 COMPLETE |
| ORD-004 | 订单履约 | 商户工作队列 | order.controller.ts listMerchantOrdersPage；merchant dashboard/orders | order 测试 | 功能完整性审计 COMPLETE |
| ORD-006 | 订单履约 | 数字交付 | order.service.ts getBuyerDownload + entitlement；file download-url；0006 | entitlement 测试、order 测试 | 功能完整性审计 COMPLETE；P17: P17_BROWSER_E2E_SUMMARY.json PASS (buyer 11, merchant 14, platform 16; 0 5xx) |
| ORD-008 | 订单履约 | 取消与过期 | order.service.ts create/mockPay/cancel/get；0006 + 0021/0022；订单与支付状态分离 | order.service.test.ts、order-cancel.unit.test.ts | Commerce Lifecycle 20/20、功能完整性审计 COMPLETE |
| PAY-001 | 支付退款 | Provider Adapter 标准接口 | payment-intake 模块 + 冻结 PAY-SM(payment-state-machine.ts)；Mock Provider；order mockPay | contracts 76/76、payment-intake 测试 | PAY-EI Mock/Sandbox PASS；PAY-SM 冻结；PAYMENT-EVENT-PERSISTENCE 34/34 |
| PAY-002 | 支付退款 | Mock Provider | payment-intake 模块 + 冻结 PAY-SM(payment-state-machine.ts)；Mock Provider；order mockPay | contracts 76/76、payment-intake 测试 | PAY-EI Mock/Sandbox PASS；PAY-SM 冻结；PAYMENT-EVENT-PERSISTENCE 34/34 |
| PAY-004 | 支付退款 | Payment Intent 生命周期 | payment-intake 模块 + 冻结 PAY-SM(payment-state-machine.ts)；Mock Provider；order mockPay | contracts 76/76、payment-intake 测试 | PAY-EI Mock/Sandbox PASS；PAY-SM 冻结；PAYMENT-EVENT-PERSISTENCE 34/34 |
| PAY-005 | 支付退款 | 支付创建幂等与金额校验 | payment-intake 模块 + 冻结 PAY-SM(payment-state-machine.ts)；Mock Provider；order mockPay | contracts 76/76、payment-intake 测试 | PAY-EI Mock/Sandbox PASS；PAY-SM 冻结；PAYMENT-EVENT-PERSISTENCE 34/34 |
| PAY-007 | 支付退款 | 买家支付返回页 | app/pay/[orderNo]/page.tsx、pay/[orderNo]/dispute | web 静态测试 | 功能完整性审计 |
| PAY-010 | 支付退款 | Provider settlement 状态展示 | payment-intake 模块 + 冻结 PAY-SM(payment-state-machine.ts)；Mock Provider；order mockPay | contracts 76/76、payment-intake 测试 | PAY-EI Mock/Sandbox PASS；PAY-SM 冻结；PAYMENT-EVENT-PERSISTENCE 34/34 |
| PAY-011 | 支付退款 | 付款方式开关 | payment-intake 模块 + 冻结 PAY-SM(payment-state-machine.ts)；Mock Provider；order mockPay | contracts 76/76、payment-intake 测试 | PAY-EI Mock/Sandbox PASS；PAY-SM 冻结；PAYMENT-EVENT-PERSISTENCE 34/34 |
| PAY-012 | 支付退款 | 支付超时与迟到结果 | payment-intake 模块 + 冻结 PAY-SM(payment-state-machine.ts)；Mock Provider；order mockPay | contracts 76/76、payment-intake 测试 | PAY-EI Mock/Sandbox PASS；PAY-SM 冻结；PAYMENT-EVENT-PERSISTENCE 34/34 |
| STORE-001 | 店铺与建站 | 店铺创建和标识 | store.controller.ts POST/GET/PATCH/:id/publish/:id/pause/:id/resume；0002_store.sql | store 相关测试 | 功能完整性审计 COMPLETE + PG16 0002 历史 PASS |
| STORE-002 | 店铺与建站 | GCOS 子域名 | store 子域名 slug 字段；public-store controller；s/[slug] 路由 | public-order 测试 | 功能完整性审计 COMPLETE |
| STORE-004 | 店铺与建站 | 模板和区块编辑 | website.controller.ts pages CRUD/draft/publish/rollback；website-editor 组件 | website-api.w2.test.ts、website-w2.service.test.ts | website-remediation 报告 E 域 PASS；P17: docs/internal-readiness/phase17/evidence/P17_W3_RESPONSIVE_A11Y_REPORT.md; phase17-responsive.test.ts |
| STORE-005 | 店铺与建站 | 页面发布和回滚 | website.controller.ts publish/unpublish/rollback/releases；0011/0012 | website 测试 | website-remediation E 域 PASS；P17: docs/internal-readiness/phase17/evidence/P17_W3_RESPONSIVE_A11Y_REPORT.md; docs/internal-readiness/phase17/evidence/P17_BROWSER_E2E_SUMMARY.json |
| STORE-008 | 店铺与建站 | 店铺暂停 | store.controller.ts POST/GET/PATCH/:id/publish/:id/pause/:id/resume；0002_store.sql | store 相关测试 | 功能完整性审计 COMPLETE + PG16 0002 历史 PASS |
| TEN-001 | 多租户与团队 | Tenant 创建 | 0001_auth_tenant.sql；db/database.module.ts withTenant/withAuthenticatedTenant；auth register 建 tenant | db/database.module.test、auth 测试 | credgen 安全测试、PG16 迁移 0001 PASS（历史） |
| TEN-002 | 多租户与团队 | Tenant 上下文解析 | 0001_auth_tenant.sql；db/database.module.ts withTenant/withAuthenticatedTenant；auth register 建 tenant | db/database.module.test、auth 测试 | credgen 安全测试、PG16 迁移 0001 PASS（历史） |
| TEN-005 | 多租户与团队 | 组织状态 | 0001 tenant.status + 0009 lifecycle；platform.controller.ts:47 POST merchants/:id/status | platform 测试 | PG16 0009 lifecycle PASS（历史） |
| TEN-006 | 多租户与团队 | 多租户隔离 | db/database.module.ts SET LOCAL + ULID 校验；RLS/FORCE RLS 全表；跨租户负向测试 | order-settlement-transaction.test、credgen 安全测试 | K4 隔离 + credgen A 118 PASS、PAY-EI 34/34 |

## 6. 判定

```text
STATUS_TOTAL: 136
PRD_ORIGINAL_STATUS_MODIFIED: NO
PARTIAL_DETAIL_ROWS: 53
NOT_IMPLEMENTED_DETAIL_ROWS: 15
BLOCKED_EXTERNAL_DETAIL_ROWS: 8
BLOCKED_AUTH_DETAIL_ROWS: 9
DONE_DETAIL_ROWS: 51
UNVERIFIED_ITEMS: 路径无法解析或仅静态引用者已在逐行“当前源码路径核对”列标明
```
