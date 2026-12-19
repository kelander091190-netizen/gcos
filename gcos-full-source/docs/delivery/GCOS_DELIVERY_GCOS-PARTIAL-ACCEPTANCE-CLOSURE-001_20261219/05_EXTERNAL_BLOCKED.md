# 交付 5 — 内部通过但外部阻塞的需求及原因

共 20 项。内部能力已按验收条件验收通过，**不重新开发内部部分**；外部条件（真实 Provider / schema 授权 / DEC 决策）单独记录。

| ID | 描述 | 外部阻塞类别 | 具体原因 | 内部能力证据 |
|---|---|---|---|---|
| ORD-005 | 委托履约阶段 | DEC 决策/数据库授权 | 委托履约阶段源码+测试齐备，但完整里程碑为P0.5降级且需ChatGPT决策；运行态未验证 | fulfillment.controller.ts:24; fulfillment.test.ts(PASS) |
| ORD-009 | 退款申请与售后入口 | 真实 Provider/外部服务 | 退款申请入口已实现且测试PASS；真实退款资金受Provider阻断(EXT-02)，内部能力验收通过 | refund-buyer.controller.ts:1; phase20-http-contracts.test.ts(PASS) |
| FEE-006 | 退款、取消与费用冲回 | 真实 Provider/外部服务 | 退款/取消费用冲回内部状态机+测试PASS；真实资金冲回受Provider阻断，内部能力验收通过 | ledger-posting.port.ts:64; financial-observation.test.ts(PASS) |
| PAY-008 | 部分退款与全额退款 | 真实 Provider/外部服务 | 部分/全额退款源码+隔离PG16通过；真实Provider退款受阻断，内部能力验收通过 | app.module.ts:26; phase20-http-contracts.test.ts(PASS) |
| SUB-001 | 套餐与功能 entitlement | schema 授权/外部基础设施 | PlanSnapshot/entitlement domain+Repository(内存/PG)+Controller已接线且测试PASS；subscription表/API生产运行受schema授权(DEC)约束，内部能力验收通过 | subscription.ts; unified.module.ts:59-65; unified-domain.test.ts:61(PASS) |
| SUB-002 | 订阅生命周期与账单 | schema 授权/外部基础设施 | 生命周期状态机domain+repo+controller已实现测试PASS；persistence/billing生产受schema授权约束 | subscription.ts; subscription.controller.ts; unified-domain.test.ts:62(PASS) |
| SUB-003 | 套餐升级／降级／取消 | schema 授权/外部基础设施 | 升降级preview标记lost entitlements且INTERNAL_SIMULATION；商业价格未决策(DEC)，不虚构价格 | unified-domain.test.ts:94(PASS) |
| SUB-004 | 套餐权限执行 | schema 授权/外部基础设施 | entitlement检查domain+controller已实现测试PASS；API enforcement/persistence生产受schema授权约束 | unified.module.ts:46; unified-domain.test.ts:73(PASS) |
| USAGE-001 | 资源事件计量 | schema 授权/外部基础设施 | 事件幂等+校验domain已实现测试PASS；durable repository注入生产受schema授权约束 | usage.repository.ts; unified-domain.test.ts:105(PASS) |
| USAGE-002 | 额度、警告与超额 | schema 授权/外部基础设施 | 配额评估domain已实现测试PASS；alert持久化/阈值未接线(受schema约束) | unified-domain.test.ts:106(PASS) |
| USAGE-003 | 资源费用账单 | schema 授权/外部基础设施 | 用量账单domain已实现(NOT_PRICED/monetaryEffect NONE)测试PASS；计费策略未决策(DEC)，不虚构价格 | unified-domain.test.ts:121(PASS) |
| FILE-003 | 隔离区与恶意软件扫描 | 真实 Provider/外部服务 | API侧隔离+入队+扫描状态机已实现测试PASS；最终判定依赖外部ClamAV Worker运行态(EXT-04) | clamav-timeout.test.ts(SKIP); scan-queue.test.ts(PASS); phase20-buyer-services.test.ts(PASS) |
| NOT-001 | 通知模板和渠道 | 真实 Provider/外部服务 | 通知模板+outbox内部实现测试PASS；真实邮件/短信渠道未接(EXT-06) | ops.notification.ts:105; phase14-ops-atomic-mutation.test.ts(PASS) |
| NOT-003 | 通知偏好与退订 | 真实 Provider/外部服务 | 偏好/退订domain已实现测试PASS，安全通知不可退订；模板投递NOOP+外部渠道未授权(EXT-06) | notification-preferences.controller.ts:113-121; unified-domain.test.ts:307(PASS) |
| SEC-002 | 认证和授权防护 | DEC 决策/数据库授权 | 认证授权防护部分实现(测试SKIP)，Provider权威回查子项缺失且需ChatGPT决策 | auth.service.test.ts(SKIP); high-risk-operation.registry.ts |
| SEC-004 | 密钥、加密与敏感资料 | 真实 Provider/外部服务 | TOTP/加密/HMAC密钥部分实现测试PASS；Provider密钥状态模型缺失(EXT) | phase1-crypto.ts; phase20-persistence.test.ts(PASS) |
| NEW_GAP-001 | 租户上下文 GUC 可由 gcos_app 伪造（app.tenant_id 非 DB 边界） | DEC 决策/数据库授权 | 租户GUC可被gcos_app伪造，属数据库安全边界需DEC-02决策；不擅自改RLS/迁移 | DB_ROLE_AND_RLS_AUDIT.md §10.4; db_role_rls_audit_post0066.log |
| NEW_GAP-002 | 16 个 SECURITY DEFINER 函数 owner 仍为超级用户 migadmin | DEC 决策/数据库授权 | 16个SECURITY DEFINER函数owner为migadmin，属DEC-01决策(0067/0068冻结)，不擅改owner | 0066_phase_platform_security_boundary.sql; db_role_rls_audit.log |
| NEW_GAP-003 | ops_sla_rule / media_channel_provider 存在 USING true 全域读策略 | DEC 决策/数据库授权 | ops_sla_rule/media_channel_provider存在USING true全域读，属DEC-02 RLS决策，不擅改策略 | 0058_phase_automation_outbox_sla.sql:239-240 |
| NEW_GAP-004 | gcos_reconciliation_case_list_v2 仍可被 gcos_app EXECUTE 且函数体读平台 GUC | DEC 决策/数据库授权 | gcos_reconciliation_case_list_v2可被gcos_app EXECUTE且读平台GUC，属DEC-01/02函数权限决策 | financial-ledger/; db_role_rls_audit.log |