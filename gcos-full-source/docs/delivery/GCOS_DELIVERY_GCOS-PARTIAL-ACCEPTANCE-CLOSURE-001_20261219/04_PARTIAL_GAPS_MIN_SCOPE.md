# 交付 4 — 真实功能缺口与最小补齐范围

共 33 项。均保留已有实现，仅列出最小补齐范围；本轮不推倒重做、不虚标 DONE。

| ID | 描述 | 缺口性质 | 最小补齐范围 | 可追溯证据 |
|---|---|---|---|---|
| AUTH-006 | 账户资料与联系方式变更 | 登录邮箱/主动改密端点未开放(源码无changeEmail/changePassword)；仅商户profile可改 | 见验收依据所述缺口 | grep无匹配; phase20-persistence.test.ts(PASS,仅覆盖可读字段) |
| AUTH-007 | 账号限制与申诉 | 平台用户限制与身份申诉有实现，账户级限制/申诉闭环缺失 | 见验收依据所述缺口 | identity-lifecycle.controller.ts:163; platform-review.test.ts(PASS) |
| AUTH-008 | 数据导出与账户关闭 | requestIdentityExport返回NOT_SUPPORTED_IN_SOURCE_IMPL且仅身份资料；账户关闭全量导出未闭合 | 见验收依据所述缺口 | identity.service.ts:726,921 |
| TEN-003 | 团队邀请 | 平台用户角色可管理，团队邀请与商户细粒度RBAC不完整 | 见验收依据所述缺口 | account-security.service.ts:508,698; platform-admin.test.ts(PASS) |
| TEN-004 | 角色分配和撤销 | 角色分配/撤销的商户细粒度RBAC不完整 | 见验收依据所述缺口 | account-security.service.ts:508,698; platform-admin.test.ts(PASS) |
| TEN-007 | 租户导出与关闭 | 导出范围与关闭资质domain已实现，但签名导出交付/PG case未闭合 | 见验收依据所述缺口 | tenant-lifecycle.controller.ts:26-29; unified-domain.test.ts:327(PASS) |
| ONB-001 | 商户资料表单 | 商户资料表单存在，部分字段/审核联动不完整 | 见验收依据所述缺口 | merchant.controller.ts:20; phase20-persistence.test.ts(PASS) |
| ONB-004 | 商品类别准入 | 商品类别字段存在，准入政策判定未建模；product.service.test.ts本轮SKIP | 见验收依据所述缺口 | media-assets.service.ts:34; product.service.test.ts(SKIP) |
| ONB-005 | 复审与申诉 | 身份申诉有实现，商户复审申诉完整流程未闭合 | 见验收依据所述缺口 | account-security.controller.ts:238; platform-review.test.ts(PASS) |
| BUY-010 | 本地化显示 | 官网本地化实现，买家交易链路本地化不完整 | 见验收依据所述缺口 | media-phase2.test.ts(PASS,仅官网部分) |
| ORD-007 | 验收与自动完成 | 自动验收决策逻辑正确保护争议/退款，但无持久化调度器/API自动触发接线 | 见验收依据所述缺口 | order-acceptance.ts; unified-http-audit.test.ts(PASS) |
| PAY-003 | 商户支付资格闸门 | 商户支付资格闸门环境级实现，Provider能力级资格未建模 | 见验收依据所述缺口 | deployment-environment.test.ts(PASS); config.ts:14 |
| PAY-014 | 支付密钥和环境隔离 | 环境隔离与密钥管理边界部分实现，Provider密钥轮换未闭合 | 见验收依据所述缺口 | config.ts:14; capability.ts:20; phase17-security.test.ts(PASS) |
| FIN-003 | 三方对账 | 三方diff检测已实现，但持久化case创建与API运行未验证 | 见验收依据所述缺口 | financial-ledger/index.ts:12; reconciliation adapters; phase1-migration.static.test.ts(PASS) |
| FIN-004 | 财务审批与职责分离 | 财务审批职责分离部分实现(平台权限)，完整审批流未验证 | 见验收依据所述缺口 | high-risk-operation.registry.ts:84; commercial-v1.test.ts(PASS) |
| FIN-006 | 差异工单与升级 | 差异工单有设计，独立升级流程未运营化 | 见验收依据所述缺口 | buyer-ops.controller.ts:7; phase1-migration.static.test.ts(PASS) |
| FILE-006 | 容量与滥用保护 | 文件magic/类型校验已实现测试PASS；容量与滥用保护(P1)不完整 | 见验收依据所述缺口 | magic.ts:50-149; magic.test.ts(PASS) |
| NOT-002 | 通知队列与送达日志 | 通知队列+送达日志内存outbox实现；重启丢失，持久化未接线 | 见验收依据所述缺口 | ops.notification.ts:201,218; phase1-migration.static.test.ts(PASS) |
| SUP-002 | 客服角色和受控访问 | 工单+客服受控访问内部实现测试PASS；SLA自动升级不完整 | 见验收依据所述缺口 | fulfillment.test.ts(PASS); phase18-step-up.test.ts(PASS) |
| SUP-003 | 工单 SLA 与升级 | SLA状态计算已实现，但持久化SLA记录与API受schema gap阻塞 | 见验收依据所述缺口 | fulfillment.test.ts(PASS) |
| ADM-002 | 商户与账户管理 | 商户/账户管理读与状态变更已实现，KYB资料桥接不完整；无对应测试文件 | 见验收依据所述缺口 | merchant-operations.controller.ts:19; onboarding.controller.ts:40 |
| ADM-003 | 国家与费率政策台 | 费率政策部分实现(fee-policy)，国家政策台与capability registry缺失 | 见验收依据所述缺口 | fee-policy.ts:121; fee-policy.test.ts(PASS) |
| ADM-005 | 运营看板和风险队列 | 运营看板/风险队列有读面，独立风险规则/评分缺失；无测试文件 | 见验收依据所述缺口 | merchant.controller.ts:20; high-risk-operation.registry.ts:23 |
| GEO-006 | 语言、币种与时间本地化 | 语言/币种本地化部分实现，FX未实现 | 见验收依据所述缺口 | media-phase2.test.ts(PASS,部分) |
| SEC-001 | 安全开发生命周期 | 安全规则+扫描部分落地，无完整SDL门禁；无测试文件 | 见验收依据所述缺口 | config.ts:14 |
| SEC-003 | 输入、输出与网络安全 | 输入/输出/网络安全部分实现(web层)，未完整验收；无测试文件 | 见验收依据所述缺口 | api-client.ts:42; capability.ts:20 |
| SEC-005 | 审计、防篡改与安全监控 | 审计基础+platform-audit-query有实现，统一日志检索不足；无测试文件 | 见验收依据所述缺口 | platform-audit-query.service.ts:11; identity-document-store.ts:578 |
| SEC-006 | 隐私与数据主体权利 | 隐私/DSR部分实现，全量导出未支持(requestIdentityExport NOT_SUPPORTED) | 见验收依据所述缺口 | identity-lifecycle.controller.ts:93; phase20-persistence.test.ts(PASS) |
| OPS-001 | 应用与基础设施监控 | 健康服务live/ready+限流基础存在；ready无条件返回ready=true(假阳性)，未接真实依赖检查 | 见验收依据所述缺口 | health.service.ts:22-30; health.service.test.ts(PASS) |
| OPS-002 | 关键业务告警 | SLA breach/escalation计算已实现，告警投递仅outbox/NOOP | 见验收依据所述缺口 | health.service.test.ts(PASS); ops.notification.ts |
| OPS-004 | 备份和恢复演练 | 备份制度+工具存在，独立恢复演练未执行；无测试文件 | 见验收依据所述缺口 | infrastructure/db/0001_auth_tenant.sql:103 |
| OPS-006 | 容量与成本管理 | P1容量成本管理未实现，纳入P16-F后续阶段 | 见验收依据所述缺口 | usage-metering.ts; unified-domain.test.ts(PASS,仅计量domain) |
| AN-003 | 平台运营报表 | 平台运营报表部分实现(有读面)，未完整验收；无测试文件 | 见验收依据所述缺口 | merchant.controller.ts:20; app.module.ts:24 |