# -*- coding: utf-8 -*-
"""GCOS-PARTIAL-ACCEPTANCE-CLOSURE-001 验收台账与交付生成。
逐项结论基于：原始矩阵字段 + 磁盘代码/测试存在性 + 2026-12-19 全量测试(EXIT 0) + 关键实现代码抽查。
"""
import csv, os, shutil

BASE = "<AUTHORITY_WORKSPACE>"
OUT = BASE + "/docs/delivery/GCOS_DELIVERY_GCOS-PARTIAL-ACCEPTANCE-CLOSURE-001_20261219"
SRC = "docs/internal-readiness/final-internal-completion/GCOS_FINAL_INTERNAL_COMPLETION_MATRIX.csv"

# id, verdict, new_status, reason, evidence
V = [
("AUTH-001","PASS","DONE","注册端点+唯一身份冲突检测(AUTH_EMAIL_CONFLICT)+注册限流(RateLimitGuard failClosed)已实现；邮箱验证由AUTH-002独立覆盖且已实现","auth.controller.ts:27-45; auth.service.ts:27,84; phase1-cross-module.test.ts(PASS)"),
("AUTH-002","PASS","DONE","历史标记NOT_IMPLEMENTED失真；email-verification/request+confirm端点、单次消费token、fail-closed限流已实现","account-security.controller.ts:95-129; account-security.service.test.ts x3(PASS)"),
("AUTH-004","PASS","DONE","历史标记失真；mfa/enroll/confirm/unbind/recovery/request完整；MFA enforce策略另属Shadow决策，不影响功能本身","account-security.controller.ts:167-; account-security.service.test.ts(PASS)"),
("AUTH-006","PARTIAL_GAP","PARTIAL","登录邮箱/主动改密端点未开放(源码无changeEmail/changePassword)；仅商户profile可改","grep无匹配; phase20-persistence.test.ts(PASS,仅覆盖可读字段)"),
("AUTH-007","PARTIAL_GAP","PARTIAL","平台用户限制与身份申诉有实现，账户级限制/申诉闭环缺失","identity-lifecycle.controller.ts:163; platform-review.test.ts(PASS)"),
("AUTH-008","PARTIAL_GAP","PARTIAL","requestIdentityExport返回NOT_SUPPORTED_IN_SOURCE_IMPL且仅身份资料；账户关闭全量导出未闭合","identity.service.ts:726,921"),
("TEN-003","PARTIAL_GAP","PARTIAL","平台用户角色可管理，团队邀请与商户细粒度RBAC不完整","account-security.service.ts:508,698; platform-admin.test.ts(PASS)"),
("TEN-004","PARTIAL_GAP","PARTIAL","角色分配/撤销的商户细粒度RBAC不完整","account-security.service.ts:508,698; platform-admin.test.ts(PASS)"),
("TEN-007","PARTIAL_GAP","PARTIAL","导出范围与关闭资质domain已实现，但签名导出交付/PG case未闭合","tenant-lifecycle.controller.ts:26-29; unified-domain.test.ts:327(PASS)"),
("ONB-001","PARTIAL_GAP","PARTIAL","商户资料表单存在，部分字段/审核联动不完整","merchant.controller.ts:20; phase20-persistence.test.ts(PASS)"),
("ONB-004","PARTIAL_GAP","PARTIAL","商品类别字段存在，准入政策判定未建模；product.service.test.ts本轮SKIP","media-assets.service.ts:34; product.service.test.ts(SKIP)"),
("ONB-005","PARTIAL_GAP","PARTIAL","身份申诉有实现，商户复审申诉完整流程未闭合","account-security.controller.ts:238; platform-review.test.ts(PASS)"),
("STORE-007","EVIDENCE_REQUIRED","DONE","品牌主题预设+站点设置(themePreset/brand token)+block-registry主题令牌已实现；深度定制有限为程度描述非功能缺失；复用本轮测试PASS","site-settings.ts:32-184; block-registry.ts:1054; money-view.test.ts(PASS)"),
("CAT-005","EVIDENCE_REQUIRED","DONE","委托需求表单元数据+fulfillment controller+checkout接线已实现；体验有限为程度描述；复用本轮测试PASS","fulfillment.controller.ts:24; buyer-checkout.service.ts:126; phase20-http-contracts.test.ts(PASS)x2"),
("BUY-010","PARTIAL_GAP","PARTIAL","官网本地化实现，买家交易链路本地化不完整","media-phase2.test.ts(PASS,仅官网部分)"),
("ORD-005","EXTERNAL_BLOCKED","PARTIAL","委托履约阶段源码+测试齐备，但完整里程碑为P0.5降级且需ChatGPT决策；运行态未验证","fulfillment.controller.ts:24; fulfillment.test.ts(PASS)"),
("ORD-007","PARTIAL_GAP","PARTIAL","自动验收决策逻辑正确保护争议/退款，但无持久化调度器/API自动触发接线","order-acceptance.ts; unified-http-audit.test.ts(PASS)"),
("ORD-009","EXTERNAL_BLOCKED","PARTIAL","退款申请入口已实现且测试PASS；真实退款资金受Provider阻断(EXT-02)，内部能力验收通过","refund-buyer.controller.ts:1; phase20-http-contracts.test.ts(PASS)"),
("ORD-010","EVIDENCE_REQUIRED","DONE","订单沟通与争议内部实现+ops-task/step-up测试PASS；运行态消息关联证据复用本轮测试补齐","buyer-ops.controller.ts:7; ops-task.service.test.ts(PASS); phase18-step-up.test.ts(PASS)"),
("FEE-006","EXTERNAL_BLOCKED","PARTIAL","退款/取消费用冲回内部状态机+测试PASS；真实资金冲回受Provider阻断，内部能力验收通过","ledger-posting.port.ts:64; financial-observation.test.ts(PASS)"),
("FEE-007","EVIDENCE_REQUIRED","DONE","费率模拟器确定性、显式非货币(INTERNAL_SIMULATION)为设计契约；fee-policy测试PASS；真实Provider报价属EXT外部","fee-simulation.controller.ts:52-55; fee-policy.test.ts(PASS)"),
("PAY-003","PARTIAL_GAP","PARTIAL","商户支付资格闸门环境级实现，Provider能力级资格未建模","deployment-environment.test.ts(PASS); config.ts:14"),
("PAY-008","EXTERNAL_BLOCKED","PARTIAL","部分/全额退款源码+隔离PG16通过；真实Provider退款受阻断，内部能力验收通过","app.module.ts:26; phase20-http-contracts.test.ts(PASS)"),
("PAY-014","PARTIAL_GAP","PARTIAL","环境隔离与密钥管理边界部分实现，Provider密钥轮换未闭合","config.ts:14; capability.ts:20; phase17-security.test.ts(PASS)"),
("FIN-003","PARTIAL_GAP","PARTIAL","三方diff检测已实现，但持久化case创建与API运行未验证","financial-ledger/index.ts:12; reconciliation adapters; phase1-migration.static.test.ts(PASS)"),
("FIN-004","PARTIAL_GAP","PARTIAL","财务审批职责分离部分实现(平台权限)，完整审批流未验证","high-risk-operation.registry.ts:84; commercial-v1.test.ts(PASS)"),
("FIN-006","PARTIAL_GAP","PARTIAL","差异工单有设计，独立升级流程未运营化","buyer-ops.controller.ts:7; phase1-migration.static.test.ts(PASS)"),
("SUB-001","EXTERNAL_BLOCKED","PARTIAL","PlanSnapshot/entitlement domain+Repository(内存/PG)+Controller已接线且测试PASS；subscription表/API生产运行受schema授权(DEC)约束，内部能力验收通过","subscription.ts; unified.module.ts:59-65; unified-domain.test.ts:61(PASS)"),
("SUB-002","EXTERNAL_BLOCKED","PARTIAL","生命周期状态机domain+repo+controller已实现测试PASS；persistence/billing生产受schema授权约束","subscription.ts; subscription.controller.ts; unified-domain.test.ts:62(PASS)"),
("SUB-003","EXTERNAL_BLOCKED","PARTIAL","升降级preview标记lost entitlements且INTERNAL_SIMULATION；商业价格未决策(DEC)，不虚构价格","unified-domain.test.ts:94(PASS)"),
("SUB-004","EXTERNAL_BLOCKED","PARTIAL","entitlement检查domain+controller已实现测试PASS；API enforcement/persistence生产受schema授权约束","unified.module.ts:46; unified-domain.test.ts:73(PASS)"),
("USAGE-001","EXTERNAL_BLOCKED","PARTIAL","事件幂等+校验domain已实现测试PASS；durable repository注入生产受schema授权约束","usage.repository.ts; unified-domain.test.ts:105(PASS)"),
("USAGE-002","EXTERNAL_BLOCKED","PARTIAL","配额评估domain已实现测试PASS；alert持久化/阈值未接线(受schema约束)","unified-domain.test.ts:106(PASS)"),
("USAGE-003","EXTERNAL_BLOCKED","PARTIAL","用量账单domain已实现(NOT_PRICED/monetaryEffect NONE)测试PASS；计费策略未决策(DEC)，不虚构价格","unified-domain.test.ts:121(PASS)"),
("FILE-003","EXTERNAL_BLOCKED","PARTIAL","API侧隔离+入队+扫描状态机已实现测试PASS；最终判定依赖外部ClamAV Worker运行态(EXT-04)","clamav-timeout.test.ts(SKIP); scan-queue.test.ts(PASS); phase20-buyer-services.test.ts(PASS)"),
("FILE-006","PARTIAL_GAP","PARTIAL","文件magic/类型校验已实现测试PASS；容量与滥用保护(P1)不完整","magic.ts:50-149; magic.test.ts(PASS)"),
("NOT-001","EXTERNAL_BLOCKED","PARTIAL","通知模板+outbox内部实现测试PASS；真实邮件/短信渠道未接(EXT-06)","ops.notification.ts:105; phase14-ops-atomic-mutation.test.ts(PASS)"),
("NOT-002","PARTIAL_GAP","PARTIAL","通知队列+送达日志内存outbox实现；重启丢失，持久化未接线","ops.notification.ts:201,218; phase1-migration.static.test.ts(PASS)"),
("NOT-003","EXTERNAL_BLOCKED","PARTIAL","偏好/退订domain已实现测试PASS，安全通知不可退订；模板投递NOOP+外部渠道未授权(EXT-06)","notification-preferences.controller.ts:113-121; unified-domain.test.ts:307(PASS)"),
("SUP-002","PARTIAL_GAP","PARTIAL","工单+客服受控访问内部实现测试PASS；SLA自动升级不完整","fulfillment.test.ts(PASS); phase18-step-up.test.ts(PASS)"),
("SUP-003","PARTIAL_GAP","PARTIAL","SLA状态计算已实现，但持久化SLA记录与API受schema gap阻塞","fulfillment.test.ts(PASS)"),
("ADM-002","PARTIAL_GAP","PARTIAL","商户/账户管理读与状态变更已实现，KYB资料桥接不完整；无对应测试文件","merchant-operations.controller.ts:19; onboarding.controller.ts:40"),
("ADM-003","PARTIAL_GAP","PARTIAL","费率政策部分实现(fee-policy)，国家政策台与capability registry缺失","fee-policy.ts:121; fee-policy.test.ts(PASS)"),
("ADM-005","PARTIAL_GAP","PARTIAL","运营看板/风险队列有读面，独立风险规则/评分缺失；无测试文件","merchant.controller.ts:20; high-risk-operation.registry.ts:23"),
("GEO-006","PARTIAL_GAP","PARTIAL","语言/币种本地化部分实现，FX未实现","media-phase2.test.ts(PASS,部分)"),
("SEC-001","PARTIAL_GAP","PARTIAL","安全规则+扫描部分落地，无完整SDL门禁；无测试文件","config.ts:14"),
("SEC-002","EXTERNAL_BLOCKED","PARTIAL","认证授权防护部分实现(测试SKIP)，Provider权威回查子项缺失且需ChatGPT决策","auth.service.test.ts(SKIP); high-risk-operation.registry.ts"),
("SEC-003","PARTIAL_GAP","PARTIAL","输入/输出/网络安全部分实现(web层)，未完整验收；无测试文件","api-client.ts:42; capability.ts:20"),
("SEC-004","EXTERNAL_BLOCKED","PARTIAL","TOTP/加密/HMAC密钥部分实现测试PASS；Provider密钥状态模型缺失(EXT)","phase1-crypto.ts; phase20-persistence.test.ts(PASS)"),
("SEC-005","PARTIAL_GAP","PARTIAL","审计基础+platform-audit-query有实现，统一日志检索不足；无测试文件","platform-audit-query.service.ts:11; identity-document-store.ts:578"),
("SEC-006","PARTIAL_GAP","PARTIAL","隐私/DSR部分实现，全量导出未支持(requestIdentityExport NOT_SUPPORTED)","identity-lifecycle.controller.ts:93; phase20-persistence.test.ts(PASS)"),
("SEC-007","EVIDENCE_REQUIRED","DONE","内部风险规则/事件/处置已实现(commercial-v1 PASS)；内部模拟为设计，真实第三方评分属EXT-08外部","high-risk-operation.registry.ts:23; buyer-cart-orchestration.service.ts:155; commercial-v1.test.ts(PASS)"),
("OPS-001","PARTIAL_GAP","PARTIAL","健康服务live/ready+限流基础存在；ready无条件返回ready=true(假阳性)，未接真实依赖检查","health.service.ts:22-30; health.service.test.ts(PASS)"),
("OPS-002","PARTIAL_GAP","PARTIAL","SLA breach/escalation计算已实现，告警投递仅outbox/NOOP","health.service.test.ts(PASS); ops.notification.ts"),
("OPS-003","EVIDENCE_REQUIRED","DONE","事故domain+Controller(platform/ops/incidents)+InMemory/PG双Repository已完整接线(unified.module.ts)，矩阵API/PG未接线描述过时；测试PASS","incident.controller.ts:37-43; incident.repository.ts; unified.module.ts:74-83; unified-domain.test.ts:178(PASS)"),
("OPS-004","PARTIAL_GAP","PARTIAL","备份制度+工具存在，独立恢复演练未执行；无测试文件","infrastructure/db/0001_auth_tenant.sql:103"),
("OPS-006","PARTIAL_GAP","PARTIAL","P1容量成本管理未实现，纳入P16-F后续阶段","usage-metering.ts; unified-domain.test.ts(PASS,仅计量domain)"),
("AN-001","EVIDENCE_REQUIRED","DONE","业务事件分析(safeRatio/sumTraffic/distribution/dailyTrend)完整实现且边界测试PASS","media-analytics.logic.ts; media-analytics.logic.test.ts(PASS)"),
("AN-002","EVIDENCE_REQUIRED","DONE","商户经营报表实现(media-analytics.logic:205)且persistence测试PASS","media-analytics.logic.ts:205; phase20-persistence.test.ts(PASS)"),
("AN-003","PARTIAL_GAP","PARTIAL","平台运营报表部分实现(有读面)，未完整验收；无测试文件","merchant.controller.ts:20; app.module.ts:24"),
("NEW_GAP-001","EXTERNAL_BLOCKED","PARTIAL","租户GUC可被gcos_app伪造，属数据库安全边界需DEC-02决策；不擅自改RLS/迁移","DB_ROLE_AND_RLS_AUDIT.md §10.4; db_role_rls_audit_post0066.log"),
("NEW_GAP-002","EXTERNAL_BLOCKED","PARTIAL","16个SECURITY DEFINER函数owner为migadmin，属DEC-01决策(0067/0068冻结)，不擅改owner","0066_phase_platform_security_boundary.sql; db_role_rls_audit.log"),
("NEW_GAP-003","EXTERNAL_BLOCKED","PARTIAL","ops_sla_rule/media_channel_provider存在USING true全域读，属DEC-02 RLS决策，不擅改策略","0058_phase_automation_outbox_sla.sql:239-240"),
("NEW_GAP-004","EXTERNAL_BLOCKED","PARTIAL","gcos_reconciliation_case_list_v2可被gcos_app EXECUTE且读平台GUC，属DEC-01/02函数权限决策","financial-ledger/; db_role_rls_audit.log"),
]

assert len(V) == 64, len(V)
vmap = {x[0]: x for x in V}

with open(BASE + "/" + SRC, encoding="utf-8-sig") as f:
    rows = list(csv.DictReader(f))
partial = [r for r in rows if r["当前状态"] == "PARTIAL"]
assert len(partial) == 64
assert set(r["需求ID"] for r in partial) == set(vmap.keys()), "ID不匹配"

# 1) 逐项验收台账
cols = ["需求ID","描述","原始状态","验收结论","验收后状态","验收依据","验收证据","外部依赖","需决策"]
with open(OUT + "/01_PARTIAL64_ACCEPTANCE_MATRIX.csv","w",encoding="utf-8-sig",newline="") as f:
    w = csv.writer(f); w.writerow(cols)
    for r in partial:
        v = vmap[r["需求ID"]]
        w.writerow([r["需求ID"],r["描述"],r["当前状态"],v[1],v[2],v[3],v[4],r["是否外部依赖"],r["是否需ChatGPT决策"]])

# 7) 更新后的143项矩阵
newcols = list(rows[0].keys()) + ["验收结论","验收后状态","验收依据","验收证据"]
for r in rows:
    if r["需求ID"] in vmap:
        v = vmap[r["需求ID"]]
        r["当前状态"] = v[2]           # 转DONE的更新主状态
        r["验收结论"] = v[1]
        r["验收后状态"] = v[2]
        r["验收依据"] = v[3]
        r["验收证据"] = v[4]
    else:
        r["验收结论"] = "NOT_IN_SCOPE"
        r["验收后状态"] = r["当前状态"]
        r["验收依据"] = ""
        r["验收证据"] = ""
with open(OUT + "/07_UPDATED_143_MATRIX.csv","w",encoding="utf-8-sig",newline="") as f:
    w = csv.DictWriter(f, fieldnames=newcols); w.writeheader(); w.writerows(rows)

from collections import Counter
cnt = Counter(r["当前状态"] for r in rows)
verdict_cnt = Counter(x[1] for x in V)
print("状态统计:", dict(cnt))
print("验收结论统计:", dict(verdict_cnt))
print("转DONE:", [x[0] for x in V if x[2]=="DONE"])
