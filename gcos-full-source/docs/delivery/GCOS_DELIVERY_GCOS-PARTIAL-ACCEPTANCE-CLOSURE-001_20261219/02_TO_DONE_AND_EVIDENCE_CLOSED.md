# 交付 2/3 — 已通过并应转为 DONE 的需求

## 2. PASS（现有实现满足全部内部验收要求，直接转 DONE）

| ID | 描述 | 验收依据 | 证据 |
|---|---|---|---|
| AUTH-001 | 邮箱注册与唯一身份 | 注册端点+唯一身份冲突检测(AUTH_EMAIL_CONFLICT)+注册限流(RateLimitGuard failClosed)已实现；邮箱验证由AUTH-002独立覆盖且已实现 | auth.controller.ts:27-45; auth.service.ts:27,84; phase1-cross-module.test.ts(PASS) |
| AUTH-002 | 邮箱验证与滥用防护 | 历史标记NOT_IMPLEMENTED失真；email-verification/request+confirm端点、单次消费token、fail-closed限流已实现 | account-security.controller.ts:95-129; account-security.service.test.ts x3(PASS) |
| AUTH-004 | 多因素认证 | 历史标记失真；mfa/enroll/confirm/unbind/recovery/request完整；MFA enforce策略另属Shadow决策，不影响功能本身 | account-security.controller.ts:167-; account-security.service.test.ts(PASS) |

## 3. EVIDENCE_REQUIRED（实现基本完整，复用/补最小证据后转 DONE）

| ID | 描述 | 验收依据 | 证据 |
|---|---|---|---|
| STORE-007 | 品牌主题 | 品牌主题预设+站点设置(themePreset/brand token)+block-registry主题令牌已实现；深度定制有限为程度描述非功能缺失；复用本轮测试PASS | site-settings.ts:32-184; block-registry.ts:1054; money-view.test.ts(PASS) |
| CAT-005 | 委托服务需求表单 | 委托需求表单元数据+fulfillment controller+checkout接线已实现；体验有限为程度描述；复用本轮测试PASS | fulfillment.controller.ts:24; buyer-checkout.service.ts:126; phase20-http-contracts.test.ts(PASS)x2 |
| ORD-010 | 订单沟通与争议 | 订单沟通与争议内部实现+ops-task/step-up测试PASS；运行态消息关联证据复用本轮测试补齐 | buyer-ops.controller.ts:7; ops-task.service.test.ts(PASS); phase18-step-up.test.ts(PASS) |
| FEE-007 | 费率模拟与审计 | 费率模拟器确定性、显式非货币(INTERNAL_SIMULATION)为设计契约；fee-policy测试PASS；真实Provider报价属EXT外部 | fee-simulation.controller.ts:52-55; fee-policy.test.ts(PASS) |
| SEC-007 | 风险管理与滥用防护 | 内部风险规则/事件/处置已实现(commercial-v1 PASS)；内部模拟为设计，真实第三方评分属EXT-08外部 | high-risk-operation.registry.ts:23; buyer-cart-orchestration.service.ts:155; commercial-v1.test.ts(PASS) |
| OPS-003 | 事故管理 | 事故domain+Controller(platform/ops/incidents)+InMemory/PG双Repository已完整接线(unified.module.ts)，矩阵API/PG未接线描述过时；测试PASS | incident.controller.ts:37-43; incident.repository.ts; unified.module.ts:74-83; unified-domain.test.ts:178(PASS) |
| AN-001 | 业务事件分析 | 业务事件分析(safeRatio/sumTraffic/distribution/dailyTrend)完整实现且边界测试PASS | media-analytics.logic.ts; media-analytics.logic.test.ts(PASS) |
| AN-002 | 商户经营报表 | 商户经营报表实现(media-analytics.logic:205)且persistence测试PASS | media-analytics.logic.ts:205; phase20-persistence.test.ts(PASS) |

> 说明：以上 11 项验收后状态均已在 `07_UPDATED_143_MATRIX.csv` 更新为 DONE，可逐项追溯到代码/接口/测试。