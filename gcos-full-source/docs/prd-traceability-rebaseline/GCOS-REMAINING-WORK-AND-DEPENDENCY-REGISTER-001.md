# GCOS-REMAINING-WORK-AND-DEPENDENCY-REGISTER-001

任务：`GCOS-PRD-POST-PHASE123-TRACEABILITY-REBASELINE-001`　基线：PRD v2.2 FULL　性质：只读清单

从矩阵自动抽取所有当前状态非 A 的需求（B/C/D/E/F/G），以及附带的明确缺口/决策项。每项含风险等级、前置依赖、创始人决策标记、外部阻断、推荐阶段、可并行事项、验收标准。

## 0. 剩余工作统计（口径1，136 项）

- B IMPLEMENTED_NOT_FULLY_VERIFIED：34 项（实现有, 缺完整运行态/集成/验收）
- C PARTIALLY_IMPLEMENTED：18 项（明确功能缺口）
- D MOCK_ONLY：1 项（仅模拟）
- E NOT_IMPLEMENTED：20 项（未实现）
- F EXTERNALLY_BLOCKED：3 项（外部依赖）
- G DEFERRED：8 项（正式延期）
- 合计非A项：136-52=84 项（含已延期G与纯外部阻断F, 不等于"待开发量"）。

## 1. 逐项剩余工作清单

| Requirement ID | 优先级 | 当前状态 | 缺口 | 风险 | 前置依赖 | 创始人决策 | 外部阻断 | 推荐阶段 | 可并行 | 验收标准 |
|---|---|---|---|---|---|---|---|---|---|---|
| AUTH-002 | P0-A | B IMPLEMENTED_NOT_FULLY_VERIFIED | P1报告§2: 一次性令牌(32B摘要存储/30min/单次/FOR UPDATE)+限流+防枚举+审计齐全; 真实邮件投递未接→非A。原E→B | 中 | 无硬外部依赖(内部可推进) | 否 | 是(真实Provider/邮件/资金) | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 AUTH-002 达到 A: 新建 P0 账户安全任务：验证邮件/限流/滥用防护 |
| AUTH-003 | P0-A | B IMPLEMENTED_NOT_FULLY_VERIFIED | P1报告§2: 登录/登出/me+rate-limit+Secure/HttpOnly/SameSite+7d绝对寿命+全设备撤销; 但refresh令牌轮换/重用检测、闲置超时未实现→B。【冲突登记: 原审计矩阵=A, P1报告'审计时'=C, P1本轮=B; 本矩阵原审计状态列取A(matrix_136.json权威), 当前取B(严格复核)】 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 AUTH-003 达到 A: 保持 |
| AUTH-004 | P0-A | B IMPLEMENTED_NOT_FULLY_VERIFIED | P1报告§2: RFC6238 TOTP+AES-256-GCM种子加密+8个单次恢复码+确认/校验; 平台强制MFA门禁未接线(platform_user↔app_user映射需决策)→B。P2提交只读调查, 未实施 | 中 | 无硬外部依赖(内部可推进) | 是(平台强制MFA: platform_user↔app_user是否共享因子, 强制范围) | 决策依赖(创始人) | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 AUTH-004 达到 A: 新建 MFA 任务（P0 账户安全） |
| AUTH-005 | P0-A | B IMPLEMENTED_NOT_FULLY_VERIFIED | P1报告§2: 重置令牌(摘要/30min/单次)+成功后撤销全部会话+审计; 真实邮件未接→B。原E→B | 中 | 无硬外部依赖(内部可推进) | 否 | 是(真实Provider/邮件/资金) | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 AUTH-005 达到 A: 新建密码重置任务 |
| AUTH-006 | P0-A | C PARTIALLY_IMPLEMENTED | 部分资料可改（商户 profile）；登录邮箱/密码修改未开放（历史 F-14 类） | 高 | 无硬外部依赖(内部可推进) | 否 | 否 | 功能缺口补齐+接线 | 视依赖 | 使 AUTH-006 达到 A: 补账户安全设置页 API |
| AUTH-007 | P0-A | B IMPLEMENTED_NOT_FULLY_VERIFIED | P1报告§2: 登录失败5次/15min锁定+全设备撤销+平台状态变更+安全事件审计; 限制用户可见状态说明和申诉入口未实现→B。原C→B | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 AUTH-007 达到 A: 统一账户限制与申诉链路 |
| AUTH-008 | P1 | E NOT_IMPLEMENTED | 数据导出与账户关闭（P1）未实现 | 中 | 无硬外部依赖(内部可推进) | 是(P1数据导出/账户关闭的法定保留规则) | 决策依赖(创始人) | P1/P2排期 | 独立域可并行(需各自授权) | 使 AUTH-008 达到 A: P1 排期 |
| TEN-003 | P0-A | C PARTIALLY_IMPLEMENTED | 平台用户角色可管理；团队邀请与商户细粒度 RBAC 不完整（历史 F-29） | 高 | 无硬外部依赖(内部可推进) | 否 | 否 | 功能缺口补齐+接线 | 视依赖 | 使 TEN-003 达到 A: 补团队邀请与商户 RBAC |
| TEN-004 | P0-A | C PARTIALLY_IMPLEMENTED | 平台用户角色可管理；团队邀请与商户细粒度 RBAC 不完整（历史 F-29） | 高 | 无硬外部依赖(内部可推进) | 否 | 否 | 功能缺口补齐+接线 | 视依赖 | 使 TEN-004 达到 A: 补团队邀请与商户 RBAC |
| TEN-007 | P1 | E NOT_IMPLEMENTED | P1 租户导出关闭未实现 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | P1/P2排期 | 独立域可并行(需各自授权) | 使 TEN-007 达到 A: P1 排期 |
| ONB-001 | P0-A | B IMPLEMENTED_NOT_FULLY_VERIFIED | P1报告§2: 草稿保存/提交校验(legalName+country必填)+公开/敏感分离(sensitive_ref引用); 0030运行态P2已补, 但真实审核数据链未验证→B。原C→B | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 ONB-001 达到 A: 补齐资料表单与 onboarding 状态联动 |
| ONB-002 | P0-A | B IMPLEMENTED_NOT_FULLY_VERIFIED | 平台审核工作流有源码与测试；运行态 PG16 与真实审核数据未验证 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 ONB-002 达到 A: 隔离环境 PG16 审核链路验证 |
| ONB-003 | P0-A | B IMPLEMENTED_NOT_FULLY_VERIFIED | P1报告§2: 独立provider状态对象(8态/来源/更新时间)+双闸门能力检查(未approved+enabled一律DENY)+display-only声明; 真实Provider未接→B。原C→B | 中 | 无硬外部依赖(内部可推进) | 否 | 是(真实Provider/邮件/资金) | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 ONB-003 达到 A: Provider 合同后接真实 onboarding |
| ONB-004 | P0-A | A COMPLETE_AND_ACCEPTED | P1骨架(B)→P2服务端接线(发布changeStatus前+Quote create插入前双闸门, 14 tests, 报告判A)→P3 HTTP+PG16运行态验收(allowed发布成功, restricted/prohibited/review/缺/未知Forbidden, Quote同类闸门, 表缺失fail-closed)。证据链完整→A; P4公开访问路径增加类别策略JOIN纵深防御(异常类别不可绕过, restricted可见不变)→A。原C→A | 低 | 无硬外部依赖(内部可推进) | 是(restricted类别存量交易政策需创始人裁决; 本矩阵不改现有fail-closed) | 决策依赖(创始人) | 保持 | 视依赖 | 使 ONB-004 达到 A: 补类别准入规则 |
| ONB-005 | P1 | B IMPLEMENTED_NOT_FULLY_VERIFIED | P1报告§2: 申诉+审核人分离校验+append-only事件; 运行态PG16未验证→B。原C→B | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 ONB-005 达到 A: 补商户复审/申诉工作流 |
| STORE-003 | P0.5 | G DEFERRED | 自定义域名有正式降级/延期决策（P0.5） | 低 | 无硬外部依赖(内部可推进) | 否 | 否 | 按创始人决策排期 | 视依赖 | 使 STORE-003 达到 A: 按 PRD 排期，首笔交易后实施 |
| STORE-006 | P1 | C PARTIALLY_IMPLEMENTED | SEO 元数据实现，但 sitemap/robots 缺失 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 功能缺口补齐+接线 | 视依赖 | 使 STORE-006 达到 A: 补 sitemap.ts/robots.ts（P2） |
| STORE-007 | P1 | C PARTIALLY_IMPLEMENTED | 主题预设与站点设置实现；深度品牌定制有限 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 功能缺口补齐+接线 | 视依赖 | 使 STORE-007 达到 A: 按需求增强 |
| CAT-004 | P0-B | C PARTIALLY_IMPLEMENTED | 数字商品文件关联有实现；深层授权校验依赖文件模块 | 高 | 无硬外部依赖(内部可推进) | 否 | 否 | 功能缺口补齐+接线 | 视依赖 | 使 CAT-004 达到 A: 保持并补关联负向测试 |
| CAT-005 | P0-B | C PARTIALLY_IMPLEMENTED | 委托需求表单元数据实现；完整委托表单体验有限 | 高 | 无硬外部依赖(内部可推进) | 否 | 否 | 功能缺口补齐+接线 | 视依赖 | 使 CAT-005 达到 A: 补委托表单 UI |
| CAT-006 | P0.5 | G DEFERRED | 委托套餐/库存限制有正式降级决策 | 低 | 无硬外部依赖(内部可推进) | 否 | 否 | 按创始人决策排期 | 视依赖 | 使 CAT-006 达到 A: P0.5 排期 |
| CAT-007 | P0.5 | G DEFERRED | 委托套餐/库存限制有正式降级决策 | 低 | 无硬外部依赖(内部可推进) | 否 | 否 | 按创始人决策排期 | 视依赖 | 使 CAT-007 达到 A: P0.5 排期 |
| CAT-008 | P1(DEC-006不做) | G DEFERRED | 折扣与优惠码有正式不做决策 | 低 | 无硬外部依赖(内部可推进) | 否 | 否 | 按创始人决策排期 | 视依赖 | 使 CAT-008 达到 A: P1/DEC-006 确认后实施 |
| BUY-010 | P1 | C PARTIALLY_IMPLEMENTED | 官网本地化实现；买家交易链路本地化不完整 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 功能缺口补齐+接线 | 视依赖 | 使 BUY-010 达到 A: 扩展交易链路 i18n |
| ORD-005 | P0.5 | B IMPLEMENTED_NOT_FULLY_VERIFIED | 委托履约阶段有源码与测试；完整里程碑为 P0.5 降级且运行态未验证 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 ORD-005 达到 A: 隔离 PG16 履约链路验证 |
| ORD-007 | P1 | E NOT_IMPLEMENTED | P1 自动完成未实现 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | P1/P2排期 | 独立域可并行(需各自授权) | 使 ORD-007 达到 A: P1 排期 |
| ORD-009 | P0-F | C PARTIALLY_IMPLEMENTED | 退款申请入口实现；真实退款受 Provider 阻断 | 高 | 无硬外部依赖(内部可推进) | 否 | 否 | 功能缺口补齐+接线 | 视依赖 | 使 ORD-009 达到 A: Provider 授权后完成真实退款闭环 |
| ORD-010 | P0-F | B IMPLEMENTED_NOT_FULLY_VERIFIED | 订单沟通与争议内部实现；运行态与订单级消息关联未完全验证 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 ORD-010 达到 A: 补订单级消息关联测试 |
| FEE-006 | P0-D | B IMPLEMENTED_NOT_FULLY_VERIFIED | P4新数据退款事件+observation-only+无reversal journal PASS(MOCK_ONLY); 真实资金冲回受 Provider 阻断 | 中 | 无硬外部依赖(内部可推进) | 否 | 是(真实Provider/邮件/资金) | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 FEE-006 达到 A: Provider 授权后验证真实冲回 |
| FEE-007 | P1 | E NOT_IMPLEMENTED | P1 费率模拟审计未实现 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | P1/P2排期 | 独立域可并行(需各自授权) | 使 FEE-007 达到 A: P1 排期 |
| PAY-003 | P0-D | B IMPLEMENTED_NOT_FULLY_VERIFIED | 商户支付资格闸门部分实现（环境级）；Provider 能力级资格未建模 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 PAY-003 达到 A: Provider 合同后补能力级闸门 |
| PAY-006 | P0-D | F EXTERNALLY_BLOCKED | Webhook 验签与重放保护受 Provider 合同/密钥阻断（源码明确无验签） | 高 | Provider合同/资金/合规 | 是(Provider合同/签名文档/密钥轮换) | 是(外部Provider/法律/税务/合同) | 外部Gate解除后实施 | 受外部Gate串行, 内部准备可并行 | 使 PAY-006 达到 A: Provider 合同后实现验签/密钥轮换 |
| PAY-008 | P0-F | B IMPLEMENTED_NOT_FULLY_VERIFIED | P4新数据端到端PASS(MOCK_ONLY, 30 steps, paid order→refund SUCCEEDED→entitlement revoked→observation-only journal); 真实 Provider 退款受阻断 | 中 | 无硬外部依赖(内部可推进) | 否 | 是(真实Provider/邮件/资金) | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 PAY-008 达到 A: Provider 授权后验证真实退款 |
| PAY-009 | P0-F | F EXTERNALLY_BLOCKED | 拒付/争议内部实现；真实拒付依赖 Provider dispute 事件 | 高 | Provider合同/资金/合规 | 否 | 是(外部Provider/法律/税务/合同) | 外部Gate解除后实施 | 受外部Gate串行, 内部准备可并行 | 使 PAY-009 达到 A: Provider 合同后接真实拒付 |
| PAY-013 | P0-D | F EXTERNALLY_BLOCKED | 真实 Provider 上线审批受合同/API/书面批准阻断 | 高 | Provider合同/资金/合规 | 是(Provider合同+书面批准+corridor) | 是(外部Provider/法律/税务/合同) | 外部Gate解除后实施 | 受外部Gate串行, 内部准备可并行 | 使 PAY-013 达到 A: 创始人授权 + Provider 合同 + corridor 决策 |
| PAY-014 | P0-D | B IMPLEMENTED_NOT_FULLY_VERIFIED | 环境隔离与密钥管理边界部分实现；Provider 密钥轮换未闭合 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 PAY-014 达到 A: Provider 合同后补密钥轮换 |
| FIN-003 | P0-F | B IMPLEMENTED_NOT_FULLY_VERIFIED | P2: ReconciliationService接write adapter(read接0024只读fail-closed), 源码接线报告判A; P3: Tenant scope开案运行态PASS(OPEN/TENANT/diff=100); P4: Platform scope隔离PG16 PASS(OPEN/PLATFORM/diff=300, 14 steps, gcos_app+platform reader), 真实Provider三方对账未接。按商业闭环严格口径主状态B(实现+部分运行态, 完整三方对账未完成) | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 FIN-003 达到 A: 注册 ReconciliationService + adapter + 差异工作台 |
| FIN-004 | P0-F | B IMPLEMENTED_NOT_FULLY_VERIFIED | 财务审批与职责分离部分实现（平台权限），完整审批流未验证 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 FIN-004 达到 A: 补财务审批工作流 |
| FIN-005 | P1 | E NOT_IMPLEMENTED | P1 财务导出期间锁定未实现 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | P1/P2排期 | 独立域可并行(需各自授权) | 使 FIN-005 达到 A: P1 排期 |
| FIN-006 | P0-F | B IMPLEMENTED_NOT_FULLY_VERIFIED | P2: 差异case只调gcos_financial_open_reconciliation SECURITY DEFINER不改历史账本; P3: Tenant scope开案运行态PASS, 负金额CHECK拒绝; P4: Platform scope隔离PG16 PASS(PLATFORM/TENANT边界与权限fail-closed)。独立升级流程未运营化→B | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 FIN-006 达到 A: 补差异 case 工单与升级 |
| SUB-001 | P0(待澄清0.3) | E NOT_IMPLEMENTED | SaaS 订阅与 entitlement 未实现（entitlement 符号属数字交付，非套餐） | 高 | 无硬外部依赖(内部可推进) | 是(PRD 0.3按量计费降级口径澄清) | 决策依赖(创始人) | P0新建域(需先决策) | 独立域可并行(需各自授权) | 使 SUB-001 达到 A: 新建订阅域任务（P0，但 PRD 0.3 按量计费降级需澄清） |
| SUB-002 | P0(待澄清0.3) | E NOT_IMPLEMENTED | SaaS 订阅与 entitlement 未实现（entitlement 符号属数字交付，非套餐） | 高 | 无硬外部依赖(内部可推进) | 是(同上) | 决策依赖(创始人) | P0新建域(需先决策) | 独立域可并行(需各自授权) | 使 SUB-002 达到 A: 新建订阅域任务（P0，但 PRD 0.3 按量计费降级需澄清） |
| SUB-003 | P1 | E NOT_IMPLEMENTED | SaaS 订阅与 entitlement 未实现（entitlement 符号属数字交付，非套餐） | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | P1/P2排期 | 独立域可并行(需各自授权) | 使 SUB-003 达到 A: 新建订阅域任务（P0，但 PRD 0.3 按量计费降级需澄清） |
| SUB-004 | P0(待澄清0.3) | E NOT_IMPLEMENTED | SaaS 订阅与 entitlement 未实现（entitlement 符号属数字交付，非套餐） | 高 | 无硬外部依赖(内部可推进) | 是(同上) | 决策依赖(创始人) | P0新建域(需先决策) | 独立域可并行(需各自授权) | 使 SUB-004 达到 A: 新建订阅域任务（P0，但 PRD 0.3 按量计费降级需澄清） |
| USAGE-001 | P0.5(待澄清) | E NOT_IMPLEMENTED | 资源事件计量/额度/账单未实现 | 高 | 无硬外部依赖(内部可推进) | 是(PRD 0.3计量降级口径澄清) | 决策依赖(创始人) | P0新建域(需先决策) | 独立域可并行(需各自授权) | 使 USAGE-001 达到 A: 新建计量域任务（P0.5/P1 按 PRD 0.3） |
| USAGE-002 | P1 | E NOT_IMPLEMENTED | 资源事件计量/额度/账单未实现 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | P1/P2排期 | 独立域可并行(需各自授权) | 使 USAGE-002 达到 A: 新建计量域任务（P0.5/P1 按 PRD 0.3） |
| USAGE-003 | P1 | E NOT_IMPLEMENTED | 资源事件计量/额度/账单未实现 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | P1/P2排期 | 独立域可并行(需各自授权) | 使 USAGE-003 达到 A: 新建计量域任务（P0.5/P1 按 PRD 0.3） |
| FILE-003 | P0-E | B IMPLEMENTED_NOT_FULLY_VERIFIED | API 侧隔离与入队实现；最终扫描判定依赖外部 ClamAV Worker 运行态 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 FILE-003 达到 A: 核实 ClamAV Worker 部署与运行 |
| FILE-006 | P1 | C PARTIALLY_IMPLEMENTED | P1 容量滥用保护不完整 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 功能缺口补齐+接线 | 视依赖 | 使 FILE-006 达到 A: P1 排期 |
| NOT-001 | P0-E | B IMPLEMENTED_NOT_FULLY_VERIFIED | 通知模板/outbox 内部实现；真实渠道（邮件/短信）未接 | 中 | 无硬外部依赖(内部可推进) | 否 | 是(真实Provider/邮件/资金) | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 NOT-001 达到 A: Provider 授权后接真实 transport |
| NOT-002 | P0-E | C PARTIALLY_IMPLEMENTED | P2: 0031 FILE CREATION ONLY+PG source/relay实现+13 tests; P3: 0031 PG16 Up/Down/Up PASS, Worker跨进程PG16验收(claim/fencing/dead-letter/去重/重启恢复)完整; P4: 安全专项隔离PG16 21/21 PASS, 证明gcos_app最小权限+DEFINER+fencing有效且不伪造tenant_id; API→PG Outbox enqueue仍未授权接线(API侧in-memory), 主状态C。原B→C | 高 | 无硬外部依赖(内部可推进) | 是(API→PG Outbox enqueue接线需单独授权, 本任务禁止擅自接线) | 决策依赖(创始人) | 功能缺口补齐+接线 | 视依赖 | 使 NOT-002 达到 A: 持久化 outbox（PG） |
| NOT-003 | P1 | E NOT_IMPLEMENTED | P1 通知偏好退订未实现 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | P1/P2排期 | 独立域可并行(需各自授权) | 使 NOT-003 达到 A: P1 排期 |
| SUP-001 | P1 | B IMPLEMENTED_NOT_FULLY_VERIFIED | 支持工单与客服受控访问内部实现；SLA 自动升级不完整 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 SUP-001 达到 A: 补 SLA 升级规则 |
| SUP-002 | P0-F | B IMPLEMENTED_NOT_FULLY_VERIFIED | 支持工单与客服受控访问内部实现；SLA 自动升级不完整 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 SUP-002 达到 A: 补 SLA 升级规则 |
| SUP-003 | P1 | B IMPLEMENTED_NOT_FULLY_VERIFIED | 支持工单与客服受控访问内部实现；SLA 自动升级不完整 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 SUP-003 达到 A: 补 SLA 升级规则 |
| CMS-001 | P0.5 | G DEFERRED | 官方内容管理高级工作流有正式降级决策；当前以静态内容实现 | 低 | 无硬外部依赖(内部可推进) | 否 | 否 | 按创始人决策排期 | 视依赖 | 使 CMS-001 达到 A: P0.5 排期 |
| CMS-002 | P0.5 | G DEFERRED | 官方内容管理高级工作流有正式降级决策；当前以静态内容实现 | 低 | 无硬外部依赖(内部可推进) | 否 | 否 | 按创始人决策排期 | 视依赖 | 使 CMS-002 达到 A: P0.5 排期 |
| CMS-003 | P0.5 | G DEFERRED | 官方内容管理高级工作流有正式降级决策；当前以静态内容实现 | 低 | 无硬外部依赖(内部可推进) | 否 | 否 | 按创始人决策排期 | 视依赖 | 使 CMS-003 达到 A: P0.5 排期 |
| ADM-002 | P0-A | B IMPLEMENTED_NOT_FULLY_VERIFIED | 商户/账户管理读与状态变更实现；KYB 资料桥接不完整 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 ADM-002 达到 A: 补 KYB 资料桥接 |
| ADM-003 | P0-A | C PARTIALLY_IMPLEMENTED | 费率政策部分实现；国家政策台与 capability registry 缺失 | 高 | 无硬外部依赖(内部可推进) | 否 | 否 | 功能缺口补齐+接线 | 视依赖 | 使 ADM-003 达到 A: 补国家政策台 |
| ADM-004 | P0-D | D MOCK_ONLY | Provider Capability 管理未实现（配置声明非能力） | 高 | 无硬外部依赖(内部可推进) | 否 | 否 | Mock升级或保持降级 | 视依赖 | 使 ADM-004 达到 A: Provider 合同后实现 registry |
| ADM-005 | P0-A | B IMPLEMENTED_NOT_FULLY_VERIFIED | 运营看板与风险队列有读面；独立风险规则/评分缺失 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 ADM-005 达到 A: 补独立风控 case/rule |
| ADM-006 | P0-A | C PARTIALLY_IMPLEMENTED | 功能开关与紧急关闭部分实现；无统一开关中心 | 高 | 无硬外部依赖(内部可推进) | 否 | 否 | 功能缺口补齐+接线 | 视依赖 | 使 ADM-006 达到 A: 补统一 feature flag 中心 |
| GEO-001 | P0(0.5 corridor) | E NOT_IMPLEMENTED | 国家准入/资格/价格披露/税务政策未实现（PRD 0.5 corridor 待决策） | 高 | 无硬外部依赖(内部可推进) | 是(首发corridor决策, PRD 0.5) | 决策依赖(创始人) | P0新建域(需先决策) | 独立域可并行(需各自授权) | 使 GEO-001 达到 A: 创始人 corridor 决策后实现政策域 |
| GEO-002 | P1 | G DEFERRED | 扩张计划属规划，非工程功能 | 低 | 无硬外部依赖(内部可推进) | 否 | 否 | 按创始人决策排期 | 视依赖 | 使 GEO-002 达到 A: 按商业计划推进 |
| GEO-003 | P0(0.5 corridor) | E NOT_IMPLEMENTED | 国家准入/资格/价格披露/税务政策未实现（PRD 0.5 corridor 待决策） | 高 | 无硬外部依赖(内部可推进) | 是(同上) | 决策依赖(创始人) | P0新建域(需先决策) | 独立域可并行(需各自授权) | 使 GEO-003 达到 A: 创始人 corridor 决策后实现政策域 |
| GEO-004 | P0(0.5 corridor) | E NOT_IMPLEMENTED | 国家准入/资格/价格披露/税务政策未实现（PRD 0.5 corridor 待决策） | 高 | 无硬外部依赖(内部可推进) | 是(同上) | 决策依赖(创始人) | P0新建域(需先决策) | 独立域可并行(需各自授权) | 使 GEO-004 达到 A: 创始人 corridor 决策后实现政策域 |
| GEO-005 | P0(0.5 corridor) | E NOT_IMPLEMENTED | 国家准入/资格/价格披露/税务政策未实现（PRD 0.5 corridor 待决策） | 高 | 无硬外部依赖(内部可推进) | 是(同上) | 决策依赖(创始人) | P0新建域(需先决策) | 独立域可并行(需各自授权) | 使 GEO-005 达到 A: 创始人 corridor 决策后实现政策域 |
| GEO-006 | P1 | C PARTIALLY_IMPLEMENTED | 语言/币种本地化部分实现；FX 未实现 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 功能缺口补齐+接线 | 视依赖 | 使 GEO-006 达到 A: 补 FX Quote 与币种 registry |
| SEC-001 | P0 | B IMPLEMENTED_NOT_FULLY_VERIFIED | 安全开发生命周期部分落地（规则+扫描）；无 S SDL 完整门禁 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 SEC-001 达到 A: 补 SDL 流程门禁 |
| SEC-002 | P0 | B IMPLEMENTED_NOT_FULLY_VERIFIED | 认证授权防护部分实现；Provider 权威回查子项缺失 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 SEC-002 达到 A: Provider 合同后闭合回查 |
| SEC-003 | P0 | B IMPLEMENTED_NOT_FULLY_VERIFIED | 输入输出与网络安全部分实现 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 SEC-003 达到 A: 补独立渗透测试 |
| SEC-004 | P0 | B IMPLEMENTED_NOT_FULLY_VERIFIED | 密钥加密部分实现；Provider 状态模型缺失 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 SEC-004 达到 A: 补 Provider 能力状态模型 |
| SEC-005 | P0 | B IMPLEMENTED_NOT_FULLY_VERIFIED | 审计与监控部分实现；统一日志检索不足 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 SEC-005 达到 A: 补集中日志 |
| SEC-006 | P0 | B IMPLEMENTED_NOT_FULLY_VERIFIED | 隐私与数据主体权利部分实现；导出未支持 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 SEC-006 达到 A: 实现受控导出 |
| SEC-007 | P1 | B IMPLEMENTED_NOT_FULLY_VERIFIED | 风控部分实现（内部模拟） | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 SEC-007 达到 A: 补独立风控引擎 |
| OPS-001 | P0 | C PARTIALLY_IMPLEMENTED | 监控与告警基础存在但 ready 探针假阳性 | 高 | 无硬外部依赖(内部可推进) | 否 | 否 | 功能缺口补齐+接线 | 视依赖 | 使 OPS-001 达到 A: 实现真实依赖探针 |
| OPS-002 | P0 | C PARTIALLY_IMPLEMENTED | 监控与告警基础存在但 ready 探针假阳性 | 高 | 无硬外部依赖(内部可推进) | 否 | 否 | 功能缺口补齐+接线 | 视依赖 | 使 OPS-002 达到 A: 实现真实依赖探针 |
| OPS-003 | P1 | E NOT_IMPLEMENTED | 事故管理未实现 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | P1/P2排期 | 独立域可并行(需各自授权) | 使 OPS-003 达到 A: P1 排期 |
| OPS-004 | P0 | B IMPLEMENTED_NOT_FULLY_VERIFIED | 备份制度与工具实现；恢复演练未执行（历史未演练） | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 OPS-004 达到 A: 执行恢复演练并留证 |
| OPS-005 | P1 | E NOT_IMPLEMENTED | P1 灾备未实现 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | P1/P2排期 | 独立域可并行(需各自授权) | 使 OPS-005 达到 A: P1 排期 |
| OPS-006 | P1 | E NOT_IMPLEMENTED | P1 容量成本未实现 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | P1/P2排期 | 独立域可并行(需各自授权) | 使 OPS-006 达到 A: P1 排期 |
| AN-001 | P1 | B IMPLEMENTED_NOT_FULLY_VERIFIED | 业务事件分析部分实现 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 运行态/集成验收补齐(把B推进到A) | 可与同类需求的隔离PG16验证批次并行 | 使 AN-001 达到 A: 补分析模型 |
| AN-002 | P1 | C PARTIALLY_IMPLEMENTED | 商户经营报表部分实现 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 功能缺口补齐+接线 | 视依赖 | 使 AN-002 达到 A: 补真实报表口径 |
| AN-003 | P1 | C PARTIALLY_IMPLEMENTED | 平台运营报表部分实现 | 中 | 无硬外部依赖(内部可推进) | 否 | 否 | 功能缺口补齐+接线 | 视依赖 | 使 AN-003 达到 A: 补可配置报表 |

## 2. 专项缺口（来自 Phase3 报告, 需登记但不改需求状态）

| 缺口 | 关联 ID | 责任边界 | 是否需创始人决策 |
|---|---|---|---|
| restricted 存量交易政策 | ONB-004 | 产品政策(PRD未定义restricted具体行为) | 是(需裁决是否允许存量成交) |
| ops_outbox_entry 未启用 RLS/FORCE RLS | NOT-002 | P4安全专项决定保持无RLS: 表无tenant_id, 不伪造租户归属; 用最小权限+DEFINER+fencing; 未来多主体读取用scope/principal_id范围函数 | 否(不为形式启用RLS) |
| 公开店铺商品类别纵深防御过滤 | ONB-004/CAT | P4已修复: 公开列表/详情JOIN product_category_policy, 异常类别隐藏, 策略表缺失fail-closed, restricted可见不变 | 否(restricted政策仍待裁决) |
| API→PG Outbox enqueue 接线 | NOT-002 | 工程(同步port改async) | 是(任务书禁止擅自接线) |
| 平台财务可登录角色缺失 | FIN-003/006 | P4已在隔离PG16用gcos_app+gcos_financial_platform_reader验证Platform Scope; 生产角色未授予 | 否(生产配置仍需授权) |
| 旧dist保留GCOS_CASH_CLEARING分支 | P0-A遗留 | 已归档dist无启动入口引用(R1已对齐正式dist) | 否(已关闭L-01) |

## 3. 风险分级说明

- **高**：P0 且状态 C/D/E/F，直接影响核心交易、安全、资金或数据可靠性。
- **中**：P0 的 B 类（实现有但验收不足），或非 P0 的 C/D/E/F。
- **低**：G 延期项或已有 A 但附带决策备注的项。
- 外部阻断 F 与创始人决策项不因内部开发推进而自动降级风险。

## 4. Phase 4 后的清单变更（2026-12-06）

本节仅更新缺口与证据，不改变第一节 A–G 数量统计；Phase 4 未把任何 B/C 需求提升为 A，因为真实 Provider、真实资金、生产运行态和创始人决策项均未关闭。

| 已关闭或降级的缺口 | Requirement ID | Phase 4 结果 | 剩余责任边界 |
|---|---|---|---|
| Refund 新数据端到端未验证 | PAY-008, FEE-006, ORD-009, V22-E2-M | 已关闭内部缺口：MOCK_ONLY 新数据 30 steps PASS，权益撤销与 observation-only journal 一致 | 真实退款/资金冲回仍外部阻断 |
| Reconciliation Platform Scope 环境阻断 | FIN-003, FIN-006 | 已关闭隔离环境阻断：14 steps PASS，平台/租户边界与 fail-closed 均验证 | 真实 Provider 三方对账、生产财务角色未授权 |
| 公开商品类别纵深防御缺失 | ONB-004, STORE-002 | 已修复并验证：单测 4/4、PG16 11/11、HTTP 7/7、浏览器 6/6 | restricted 存量政策仍待创始人裁决 |
| Outbox 安全专项未做 | NOT-002, V22-F1-D | 已关闭专项分析：21/21 PASS，最小权限+DEFINER+fencing 有效 | API→PG enqueue 仍需单独授权；180 天归档/保留策略仍未实现 |
| AUTH/ONB 剩余缺口调查 | AUTH-002/003/004/005/007/008, ONB-001/002/003/005 | 已完成源码核查与技术设计 | AUTH-008 实现仍需 P1 排期与法定保留决策；强制 MFA 仍需创始人决策 |

最高优先级剩余项保持不变：真实 Provider 合同/corridor/KYB、API→PG Outbox 接线授权、AUTH-004 强制 MFA 决策、AUTH-008 数据导出/账户关闭法定保留决策、订阅/计量域澄清。

## 5. Phase 5 决策包登记（2026-12-06）

任务 `GCOS-PHASE5-COMMERCIAL-READINESS-AND-FOUNDER-DECISION-PACKAGE-001` 已产出完整商业准备度审查与 D-1～D-8 决策包。本轮不改源码、不执行 Migration、不连接生产或真实 Provider、不创建新备份，故第一节状态统计不变。

| Decision ID | 决策主题 | 当前结论 | 外部依赖 | 创始人决策 | 决策后边界 |
|---|---|---|---|---|---|
| D-1 | 首发 Corridor 七字段 | 新加坡商户 corridor 为首选调查方向；中国香港备选；中国台湾商户不建议首发；七字段均未正式填完 | Legal/Tax/Provider 合同 | 是 | 仅形成 Market Launch Record 草案与材料索取 |
| D-2 | Provider 与资金架构 | 推荐商户 Full Connected Account 为 MoR + Provider 批准费用分配；GCOS 不托管本金 | Provider 合同/KYB/费用/reserve/payout/法律 | 是 | 仅字段映射与合同差距表；不得接 Live |
| D-3 | KYB/KYC 统一合规架构 | 推荐 GCOS 统一合规域 + Provider-hosted KYC/KYB 混合模式 | Provider onboarding/数据保护 | 是 | 仅模型/状态机/权限矩阵；不处理真实证件 |
| D-4 | AUTH-004 MFA | 推荐平台高权限+商户 Owner/Admin 强制 MFA，step-up，共享根不等于共享因子 | 否 | 是 | 授权后才实现 gate；本任务未启用 |
| D-5 | AUTH-008 数据权利 | 推荐账户生命周期状态机；保留期限不得假设 | 法务/各 corridor 保留规则 | 是 | 授权后实现导出/关闭/legal hold |
| D-6 | API → PG Outbox | 推荐同事务 INSERT + DEFINER Worker；shadow→cutover→remove | 否（需工程授权） | 是 | 授权后才改 API enqueue；不改 0031 |
| D-7 | restricted 商品政策 | 推荐禁止新发布+有条件允许存量+复审截止日+kill switch | 否 | 是 | 裁决前不改现有行为；区分 PRD 明文与工程解释 |
| D-8 | Commercial Pilot Exit | 推荐分阶段 Sandbox→LTP→Pilot→Exit Gate；当前 NOT_STARTED | Provider/法律/财务/运营 | 是 | 仅准备 Runbook 与 Gate 材料；不执行真实资金 |

商业硬 Gate 仍未解除：`COMMERCIAL RELEASE: NOT READY`。W3/W2 建站路线保持 `W0 → W1 → W3 → W2`，W3/W2 共用 Page Schema、Block、Layout、Style、Data Binding、Renderer、Version / Release / Publish，不设计两套引擎。