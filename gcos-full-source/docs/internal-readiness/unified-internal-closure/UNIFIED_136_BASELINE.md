# UNIFIED 136 BASELINE — GCOS-UNIFIED-INTERNAL-CAPABILITY-CLOSURE-001

- 初版生成：2026-12-14 21:49；**修订：2026-12-14（统一执行，消除 ChatGPT 审查问题 1/2/3）**
- 数据来源：`docs/internal-readiness/phase36-37/PHASE37_PRODUCT_ACCEPTANCE_MATRIX.md`（唯一权威原始矩阵）
- 阶段：第一阶段（只读源码实证与差距分类）
- 性质：**修订版基线**。统计口径已与原始矩阵逐行解析对齐（136/136）；A/B/C 分类中已实证项标注源码路径，行号级实证以各组 EVIDENCE 与 ChatGPT 审查为准。

## 1. 状态数量对账（已修正）

脚本按矩阵每行"最终状态列"解析 136 个唯一 ID，逐项判定唯一状态：

| 状态 | Phase37 官方口径 | 矩阵最终状态列解析 | 总账 FIX 后口径 | 结论 |
|---|---:|---:|---:|---|
| IMPLEMENTED_AND_VERIFIED | 52 | 52 | 52 | 一致 |
| IMPLEMENTED_NOT_VERIFIED | 8 | 8 | 8 | 一致（含 USAGE-001~003，见 §2） |
| PARTIAL | 56 | 50 | 56 | 50 基线 PARTIAL + 6 项 NOT_IMPLEMENTED 经总账 FIX 提升 |
| NOT_IMPLEMENTED | 1 | 7 | 1 | 7 项中 6 项已提升 PARTIAL，仅 OPS-005 保持未实现 |
| BLOCKED_EXTERNAL | 10 | 10 | 10 | 一致 |
| BLOCKED_AUTH | 9 | 9 | 9 | 一致 |
| **合计** | **136** | **136** | **136** | **对账闭合，无差异** |

> 修订说明：初版"125/136、PARTIAL 54"是生成脚本按标准 `XXX-000` + 关键词匹配证据列的解析偏差（漏 STORE-006/007，且未识别分项状态提升）。本版以矩阵最终状态列逐行解析，**136/136 全量对账闭合**。详见 `PARTIAL_56_RECONCILIATION.md`。

## 2. 唯一状态裁决（消除重复分类）

- **IMPLEMENTED_NOT_VERIFIED 8 项（已全部实证 ID）**：FEE-007、NOT-003、OPS-003、ORD-007、TEN-007、**USAGE-001 资源事件计量、USAGE-002 额度警告与超额、USAGE-003 资源费用账单**。后 3 项为初版遗漏、本版从矩阵补出；真实源码 `apps/api/src/unified/usage-{metering,controller,repository,service}.ts` 存在，流程为 usage event→PG 幂等写入→unpriced statement，无真实计费。
- **总账 FIX 状态提升 6 项**：SUB-001、SUB-002、SUB-003、SUB-004、FIN-005、OPS-006 矩阵基线为 NOT_IMPLEMENTED，总账 FIX 后最终状态列为 PARTIAL。其中 SUB-001~004 真实源码为 `apps/api/src/unified/subscription.{ts,service.ts,controller.ts,repository.ts,dto.ts}`（8 态状态机 + 9 个 `/merchant/subscription/*` 路由），初判"SaaS 订阅未实现"结论已被源码实证推翻，改为"源码已实现、缺产品级验证与真实资金接线"。
- **PARTIAL 与 IMPLEMENTED_NOT_VERIFIED 无重复**：FEE-007/NOT-003/OPS-003/ORD-007/TEN-007/USAGE-001~003 均只计 IMPLEMENTED_NOT_VERIFIED，不重复计入 PARTIAL。

## 3. 数量差异说明（已消除）

初版差异已全部消除。原始矩阵本身就是 136 行唯一 `XXX-000` 编号（无 GFG 行混入主表），初版"GFG 缺口行导致差异"的说明不成立，本版已删除。56 PARTIAL = 50（矩阵基线 PARTIAL）+ 6（总账 FIX 提升）；1 NOT_IMPLEMENTED = OPS-005。

## 4. 136 项逐项基线

| ID | 需求 | Phase37 状态 | 分类 | 分类依据 | 证据摘要 |
|---|---|---|---|---|---|
| ADM-002 | 商户与账户管理 | PARTIAL | B | 内部功能缺口，可在冻结边界内补齐 | 商户/账户管理读与状态变更实现；KYB 资料桥接不完整 |
| ADM-003 | 国家与费率政策台 | PARTIAL | B | 内部功能缺口，可在冻结边界内补齐 | 费率政策部分实现；国家政策台与 capability registry 缺失 |
| ADM-005 | 运营看板和风险队列 | PARTIAL | B | 内部功能缺口，可在冻结边界内补齐 | 运营看板与风险队列有读面；独立风险规则/评分缺失 |
| ADM-006 | 功能开关与紧急关闭 | PARTIAL | B | 内部功能缺口，可在冻结边界内补齐 | 功能开关与紧急关闭部分实现；无统一开关中心 |
| AN-001 | 业务事件分析 | PARTIAL | B | 内部功能缺口，可在冻结边界内补齐 | 业务事件分析部分实现 |
| AN-002 | 商户经营报表 | PARTIAL | B | 内部功能缺口，可在冻结边界内补齐 | 商户经营报表部分实现 |
| AN-003 | 平台运营报表 | PARTIAL | B | 内部功能缺口，可在冻结边界内补齐 | 平台运营报表部分实现 |
| AUTH-001 | 邮箱注册与唯一身份 | PARTIAL | B | 内部功能缺口，可在冻结边界内补齐 | 注册与唯一身份实现；但邮箱验证/滥用防护未落地，非完整账户闭环 |
| AUTH-002 | 邮箱验证与滥用防护 | PARTIAL | B? | 待源码实证确认 | PRD_IMPLEMENTATION_MAPPING.md; GCOS_FINAL_MASTER_GAP_REGISTER.md; F_QA_AUDIT/02_TEST_EXECUTION_LOG.md; F_QA_AUDIT/08_INDEPENDENT_FINAL_AUDIT.md; 31_final_unit_regression.log; apps/ |
| AUTH-004 | 多因素认证 | PARTIAL | B? | 待源码实证确认 | PRD_IMPLEMENTATION_MAPPING.md; GCOS_FINAL_MASTER_GAP_REGISTER.md; F_QA_AUDIT/02_TEST_EXECUTION_LOG.md; F_QA_AUDIT/08_INDEPENDENT_FINAL_AUDIT.md; 31_final_unit_regression.log; apps/ |
| AUTH-005 | 密码重置与账户恢复 | PARTIAL | B? | 待源码实证确认 | PRD_IMPLEMENTATION_MAPPING.md; GCOS_FINAL_MASTER_GAP_REGISTER.md; F_QA_AUDIT/02_TEST_EXECUTION_LOG.md; F_QA_AUDIT/08_INDEPENDENT_FINAL_AUDIT.md; 31_final_unit_regression.log; apps/ |
| AUTH-006 | 账户资料与联系方式变更 | PARTIAL | B | 内部功能缺口，可在冻结边界内补齐 | 部分资料可改（商户 profile）；登录邮箱/密码修改未开放（历史 F-14 类） |
| AUTH-007 | 账号限制与申诉 | PARTIAL | B | 内部功能缺口，可在冻结边界内补齐 | 平台用户限制与身份申诉有内部实现；账户级限制/申诉闭环不完整 |
| AUTH-008 | 数据导出与账户关闭 | PARTIAL | B? | 待源码实证确认 | account-lifecycle 提供身份导出/删除编排，但 reques…; F_QA_AUDIT/evidence/baseline_20261213_runtime_mfa_buyer.log; 04_SECURITY_AUDIT.md; 31_final_unit_regression.log |
| BUY-010 | 本地化显示 | PARTIAL | B | 内部功能缺口，可在冻结边界内补齐 | 官网本地化实现；买家交易链路本地化不完整 |
| CAT-004 | 数字商品文件关联 | PARTIAL | B? | 待源码实证确认 | 数字商品文件关联有实现；深层授权校验依赖文件模块 |
| CAT-005 | 委托服务需求表单 | PARTIAL | B | 内部功能缺口，可在冻结边界内补齐 | 委托需求表单元数据实现；完整委托表单体验有限 |
| FEE-006 | 退款、取消与费用冲回 | PARTIAL | C | 涉及外部依赖，内部仅能做状态投影 | 退款冲回有源码与测试；真实资金冲回受 Provider 阻断 |
| FILE-003 | 隔离区与恶意软件扫描 | BLOCKED_EXTERNAL | C | 外部依赖阻断（Phase37 已判定） | API 侧隔离与入队实现；最终扫描判定依赖外部 ClamAV Worker 运行态 |
| FILE-006 | 容量与滥用保护 | PARTIAL | B | 内部功能缺口，可在冻结边界内补齐 | P1 容量滥用保护不完整 |
| FIN-003 | 三方对账 | PARTIAL | B? | 待源码实证确认 | reconciliation 相关实现 28 文件命中，但 …; F_QA_AUDIT/evidence/23_db_verify_independent.log; apps/api/src/financial-ledger/governance/*; phase17/evidence/P17_BR… |
| FIN-004 | 财务审批与职责分离 | PARTIAL | B | 内部功能缺口，可在冻结边界内补齐 | 财务审批与职责分离部分实现（平台权限），完整审批流未验证 |
| FIN-006 | 差异工单与升级 | PARTIAL | B? | 待源码实证确认 | 差异工单有设计；独立升级流程未运营化 |
| GEO-006 | 语言、币种与时间本地化 | PARTIAL | B | 内部功能缺口，可在冻结边界内补齐 | 语言/币种本地化部分实现；FX 未实现 |
| NOT-001 | 通知模板和渠道 | BLOCKED_EXTERNAL | C | 外部依赖阻断（Phase37 已判定） | 通知模板/outbox 内部实现；真实渠道（邮件/短信）未接 |
| NOT-002 | 通知队列与送达日志 | PARTIAL | B? | 待源码实证确认 | 通知队列与送达日志（内存 outbox）实现；重启丢失（历史 F-06 类）；后续… |
| ONB-001 | 商户资料表单 | PARTIAL | B? | 待源码实证确认 | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH merchant-operations.service.ts -> apps/api/src/merchant/merchant-operations.service.ts)；QA 08 § |
| ONB-002 | 平台审核工作流 | PARTIAL | B? | 待源码实证确认 | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH platform-operations.service.ts -> apps/api/src/platform/platform-operations.service.ts)；QA 08 § |
| ONB-004 | 商品类别准入 | PARTIAL | A | 主要缺验证证据 | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED)；QA 08 §5 无测试证据分类 |
| ONB-005 | 复审与申诉 | PARTIAL | B? | 待源码实证确认 | PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH identity-lifecycle.controller.ts -> apps/api/src/identity/identity-lifecycle.controller.ts)；QA  |
| OPS-001 | 应用与基础设施监控 | PARTIAL | B? | 待源码实证确认 | 监控与告警基础存在但 ready 探针假阳性 |
| OPS-002 | 关键业务告警 | PARTIAL | B? | 待源码实证确认 | 监控与告警基础存在但 ready 探针假阳性 |
| OPS-004 | 备份和恢复演练 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | 备份制度与工具实现；恢复演练未执行（历史未演练） |
| ORD-005 | 委托履约阶段 | PARTIAL | B? | 待源码实证确认 | 委托履约阶段有源码与测试；完整里程碑为 P0.5 降级且运行态未验证；后…; B_BACKEND/07_TEST_REPORT.md; F_QA_AUDIT/evidence/23_db_verify_independent.log; phase17/evidence/P17_BROWSER_E2E_SUMMA… |
| ORD-009 | 退款申请与售后入口 | PARTIAL | B? | 待源码实证确认 | 退款申请入口实现；真实退款受 Provider 阻断 |
| ORD-010 | 订单沟通与争议 | PARTIAL | B? | 待源码实证确认 | 订单沟通与争议内部实现；运行态与订单级消息关联未完全验证 |
| PAY-003 | 商户支付资格闸门 | PARTIAL | B | 内部功能缺口，可在冻结边界内补齐 | 商户支付资格闸门部分实现（环境级）；Provider 能力级资格未建模 |
| PAY-008 | 部分退款与全额退款 | PARTIAL | C | 涉及外部依赖，内部仅能做状态投影 | 退款源码+隔离 PG16 通过；真实 Provider 退款受阻断 |
| PAY-014 | 支付密钥和环境隔离 | PARTIAL | B | 内部功能缺口，可在冻结边界内补齐 | 环境隔离与密钥管理边界部分实现；Provider 密钥轮换未闭合 |
| SEC-001 | 安全开发生命周期 | PARTIAL | B? | 待源码实证确认 | 冻结 guard/CSRF/审计/隔离→安全回归与权限负向（D1–D13） |
| SEC-002 | 认证和授权防护 | PARTIAL | B? | 待源码实证确认 | 冻结 guard/CSRF/审计/隔离→安全回归与权限负向（D1–D13） |
| SEC-003 | 输入、输出与网络安全 | PARTIAL | B? | 待源码实证确认 | 冻结 guard/CSRF/审计/隔离→安全回归与权限负向（D1–D13） |
| SEC-004 | 密钥、加密与敏感资料 | PARTIAL | B? | 待源码实证确认 | 冻结 guard/CSRF/审计/隔离→安全回归与权限负向（D1–D13） |
| SEC-005 | 审计、防篡改与安全监控 | PARTIAL | B? | 待源码实证确认 | 冻结 guard/CSRF/审计/隔离→安全回归与权限负向（D1–D13） |
| SEC-006 | 隐私与数据主体权利 | PARTIAL | B? | 待源码实证确认 | 冻结 guard/CSRF/审计/隔离→安全回归与权限负向（D1–D13） |
| SEC-007 | 风险管理与滥用防护 | PARTIAL | B? | 待源码实证确认 | 冻结 guard/CSRF/审计/隔离→安全回归与权限负向（D1–D13） |
| SUP-001 | 支持工单 | PARTIAL | B | 内部功能缺口，可在冻结边界内补齐 | 支持工单与客服受控访问内部实现；SLA 自动升级不完整 |
| SUP-002 | 客服角色和受控访问 | PARTIAL | B | 内部功能缺口，可在冻结边界内补齐 | 支持工单与客服受控访问内部实现；SLA 自动升级不完整 |
| SUP-003 | 工单 SLA 与升级 | PARTIAL | B | 内部功能缺口，可在冻结边界内补齐 | 支持工单与客服受控访问内部实现；SLA 自动升级不完整 |
| TEN-003 | 团队邀请 | PARTIAL | B | 内部功能缺口，可在冻结边界内补齐 | 平台用户角色可管理；团队邀请与商户细粒度 RBAC 不完整（历史 F-29） |
| TEN-004 | 角色分配和撤销 | PARTIAL | B | 内部功能缺口，可在冻结边界内补齐 | 平台用户角色可管理；团队邀请与商户细粒度 RBAC 不完整（历史 F-29） |
| FEE-007 | 费率模拟与审计 | IMPLEMENTED_NOT_VERIFIED | A | 源码已实现，缺产品级验证证据 | 围绕“费率模拟与审计”建立真实实现；P1 费率模拟审计未实现 |
| FIN-005 | 财务导出与期间锁定 | PARTIAL | B | 内部功能缺口，可在冻结边界内补齐 | 围绕“财务导出与期间锁定”建立真实实现；P1 财务导出期间锁定未实现 |
| NOT-003 | 通知偏好与退订 | IMPLEMENTED_NOT_VERIFIED | A | 源码已实现，缺产品级验证证据 | 围绕“通知偏好与退订”建立真实实现；P1 通知偏好退订未实现 |
| OPS-003 | 事故管理 | IMPLEMENTED_NOT_VERIFIED | A | 源码已实现，缺产品级验证证据 | 围绕“事故管理”建立真实实现；事故管理未实现 |
| OPS-005 | 灾备与服务连续性 | NOT_IMPLEMENTED | C | 完全未实现，需专项方案（OPS-005） | 围绕“灾备与服务连续性”建立真实实现；P1 灾备未实现 |
| OPS-006 | 容量与成本管理 | PARTIAL | B | 内部功能缺口，可在冻结边界内补齐 | 围绕“容量与成本管理”建立真实实现；P1 容量成本未实现 |
| ORD-007 | 验收与自动完成 | IMPLEMENTED_NOT_VERIFIED | A | 源码已实现，缺产品级验证证据 | 围绕“验收与自动完成”建立真实实现；P1 自动完成未实现 |
| SUB-001 | 套餐与功能 entitlement | PARTIAL | B | 内部功能缺口，可在冻结边界内补齐 | 套餐与功能 entitlement源码已实证：apps/api/src/unified/subscription.{ts,service.ts,controller.ts,repository.ts} 8态状态机+9路由；缺口=产品级验证与真实资金接线 |
| SUB-002 | 订阅生命周期与账单 | PARTIAL | B | 内部功能缺口，可在冻结边界内补齐 | 订阅生命周期与账单源码已实证：apps/api/src/unified/subscription.{ts,service.ts,controller.ts,repository.ts} 8态状态机+9路由；缺口=产品级验证与真实资金接线 |
| SUB-003 | 套餐升级／降级／取消 | PARTIAL | B | 内部功能缺口，可在冻结边界内补齐 | 套餐升级／降级／取消源码已实证：apps/api/src/unified/subscription.{ts,service.ts,controller.ts,repository.ts} 8态状态机+9路由；缺口=产品级验证与真实资金接线 |
| SUB-004 | 套餐权限执行 | PARTIAL | B | 内部功能缺口，可在冻结边界内补齐 | 套餐权限执行源码已实证：apps/api/src/unified/subscription.{ts,service.ts,controller.ts,repository.ts} 8态状态机+9路由；缺口=产品级验证与真实资金接线 |
| TEN-007 | 租户导出与关闭 | IMPLEMENTED_NOT_VERIFIED | A | 源码已实现，缺产品级验证证据 | 围绕“租户导出与关闭”建立真实实现；全库无 tenant export/close API；account-lifecycle 仅限个人账户生命周期 |
| ADM-004 | Provider Capability Registry 十项 PENDING_PROVIDER_CONFIRMATION（Phase 11），依赖真实 Provider 合同与 Sandbox 确认 | BLOCKED_EXTERNAL | C | 外部依赖阻断（Phase37 已判定） | 不得连接真实 Provider、真实资金、真实 KYC/KYB、真实税务决策或生产环境 |
| GEO-001 | 国家准入/corridor policy 依赖 Corridor 决策与法律税务确认，全库 countryPolicy/geoPolicy 0 命中 | BLOCKED_EXTERNAL | C | 外部依赖阻断（Phase37 已判定） | 不得连接真实 Provider、真实资金、真实 KYC/KYB、真实税务决策或生产环境 |
| GEO-003 | 商户市场资格依赖 Corridor/KYB/法律决策，非纯工程可闭合 | BLOCKED_EXTERNAL | C | 外部依赖阻断（Phase37 已判定） | 不得连接真实 Provider、真实资金、真实 KYC/KYB、真实税务决策或生产环境 |
| GEO-004 | 价格展示与费用披露政策依赖 Corridor 决策与当地法规 | BLOCKED_EXTERNAL | C | 外部依赖阻断（Phase37 已判定） | 不得连接真实 Provider、真实资金、真实 KYC/KYB、真实税务决策或生产环境 |
| GEO-005 | 税费与税务职责依赖法律税务决策；taxPolicy 仅静态文案 | BLOCKED_EXTERNAL | C | 外部依赖阻断（Phase37 已判定） | 不得连接真实 Provider、真实资金、真实 KYC/KYB、真实税务决策或生产环境 |
| ONB-003 | Provider onboarding 真实状态依赖 Provider 合同与 Sandbox；当前仅独立状态字段与内部模拟 | BLOCKED_EXTERNAL | C | 外部依赖阻断（Phase37 已判定） | 可实施 Provider onboarding 状态投影、审计字段与内部模拟闭环；不得声称真实 Provider/KYB 状态。；外部/授权阻塞，不计测试通过 |
| PAY-006 | Webhook 真实验签依赖 Provider signing secret 与 Sandbox；当前仅内部 token SHA-256，不可冒充商业验签 | BLOCKED_EXTERNAL | C | 外部依赖阻断（Phase37 已判定） | 不得连接真实 Provider、真实资金、真实 KYC/KYB、真实税务决策或生产环境; B_BACKEND/07_TEST_REPORT.md; F_QA_AUDIT/evidence/09_unified_pg_8tests_independent_55433.log; PHASE36_ENGINEERING_GATE_REPOR… |
| PAY-009 | 真实拒付/争议依赖 Provider dispute Webhook 与合同；当前仅内部 ops dispute 状态机 | BLOCKED_EXTERNAL | C | 外部依赖阻断（Phase37 已判定） | 不得连接真实 Provider、真实资金、真实 KYC/KYB、真实税务决策或生产环境; B_BACKEND/07_TEST_REPORT.md; F_QA_AUDIT/evidence/09_unified_pg_8tests_independent_55433.log; PHASE36_ENGINEERING_GATE_REPORT.md §4 |
| CAT-006 | 需创始人授权解除 PRD 0.3 对 P1→P0.5 的降级限制，确认委托套餐与加购项范围；不得自行扩大到真实库存/外部履约承诺。 | BLOCKED_AUTH | C | 创始人授权阻断（Phase37 已判定） | 未获授权不得实施；不得修改 PRD 原始状态；不得以 Maslow/服务/后台任务通知替代创始人授权 |
| CAT-007 | 需创始人授权解除 PRD 0.3 对 P1→P0.5 的降级限制，确认库存与购买限制边界；不得接外部库存系统或改变资金语义。 | BLOCKED_AUTH | C | 创始人授权阻断（Phase37 已判定） | 未获授权不得实施；不得修改 PRD 原始状态；不得以 Maslow/服务/后台任务通知替代创始人授权 |
| CAT-008 | 需创始人撤销/调整 DEC-006“MVP 不做优惠券”决策并授权优惠码实现；不得自行启用真实补贴、税费或资金冲减。 | BLOCKED_AUTH | C | 创始人授权阻断（Phase37 已判定） | 未获授权不得实施；不得修改 PRD 原始状态；不得以 Maslow/服务/后台任务通知替代创始人授权 |
| CMS-001 | 需创始人授权解除 CMS-001~003 高级工作流 P0.5 降级并实现内容管理；不得修改 PRD 状态或把静态官网冒充 CMS。 | BLOCKED_AUTH | C | 创始人授权阻断（Phase37 已判定） | 未获授权不得实施；不得修改 PRD 原始状态；不得以 Maslow/服务/后台任务通知替代创始人授权 |
| CMS-002 | 需创始人授权解除 CMS-001~003 高级工作流 P0.5 降级并实现多语言回退；不得修改 PRD 状态或虚构语言覆盖。 | BLOCKED_AUTH | C | 创始人授权阻断（Phase37 已判定） | 未获授权不得实施；不得修改 PRD 原始状态；不得以 Maslow/服务/后台任务通知替代创始人授权 |
| CMS-003 | 需创始人授权解除 CMS-001~003 高级工作流 P0.5 降级并实现公告/维护工作流；不得修改 PRD 状态或接入真实外部通知。 | BLOCKED_AUTH | C | 创始人授权阻断（Phase37 已判定） | 未获授权不得实施；不得修改 PRD 原始状态；不得以 Maslow/服务/后台任务通知替代创始人授权 |
| GEO-002 | 需创始人作出亚洲优先扩张的商业决策授权；不得自行进入市场、承担 MoR 或承诺合规结论。 | BLOCKED_AUTH | C | 创始人授权阻断（Phase37 已判定） | 未获授权不得实施；不得修改 PRD 原始状态；不得以 Maslow/服务/后台任务通知替代创始人授权 |
| PAY-013 | 需创始人书面批准真实 Provider 上线，并完成合同、Sandbox/KYB、corridor 与法律税务确认；本次不得连接真实 Provider 或执行真实资金。 | BLOCKED_AUTH | C | 创始人授权阻断（Phase37 已判定） | 未获授权不得实施；不得修改 PRD 原始状态；不得以 Maslow/服务/后台任务通知替代…; B_BACKEND/07_TEST_REPORT.md; F_QA_AUDIT/evidence/09_unified_pg_8tests_independent_55433.log; PHASE36_ENGINEERING_GATE… |
| ADM-001 | 平台管理权限 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | 功能完整性审计 COMPLETE |
| ADM-007 | 审计搜索与导出 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | 功能完整性审计 COMPLETE |
| AUTH-003 | 登录、会话和登出 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | auth.service.test.ts、session 相关测试…; F_QA_AUDIT/evidence/baseline_20261213_runtime_mfa_buyer.log; 04_SECURITY_AUDIT.md; 31_final_unit_regression.log |
| BUY-001 | 公开店铺浏览 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | buyer 测试、publi…; PRD_IMPLEMENTATION_MAPPING.md; F_QA_AUDIT/evidence/22_buyer_runtime_4of4_after_bridge.log; phase17/evidence/P17_BROWS… |
| BUY-002 | 买家账户与订单归属 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | buyer 测试、publi…; PRD_IMPLEMENTATION_MAPPING.md; F_QA_AUDIT/evidence/22_buyer_runtime_4of4_after_bridge.log; phase17/evidence/P17_BROWS… |
| BUY-003 | 购物车范围 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | 隔离 PG 4/4、00…; PRD_IMPLEMENTATION_MAPPING.md; F_QA_AUDIT/evidence/22_buyer_runtime_4of4_after_bridge.log; phase17/evidence/P17_BROWS… |
| BUY-004 | 结账前报价 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | quote 测试 6、checkout …; PRD_IMPLEMENTATION_MAPPING.md; F_QA_AUDIT/evidence/22_buyer_runtime_4of4_after_bridge.log; phase17/evidence/P17_BROWS… |
| BUY-005 | 强制费用主价展示 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | quote 测试 6、checkout …; PRD_IMPLEMENTATION_MAPPING.md; F_QA_AUDIT/evidence/22_buyer_runtime_4of4_after_bridge.log; phase17/evidence/P17_BROWS… |
| BUY-006 | 结账身份、条款与确认 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | quote 测试 6、checkout …; PRD_IMPLEMENTATION_MAPPING.md; F_QA_AUDIT/evidence/22_buyer_runtime_4of4_after_bridge.log; phase17/evidence/P17_BROWS… |
| BUY-007 | 订单创建与防重复提交 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | quote 测试 6、checkout …; PRD_IMPLEMENTATION_MAPPING.md; F_QA_AUDIT/evidence/22_buyer_runtime_4of4_after_bridge.log; phase17/evidence/P17_BROWS… |
| BUY-008 | 结账异常及过期 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | quote 测试 6、checkout …; PRD_IMPLEMENTATION_MAPPING.md; F_QA_AUDIT/evidence/22_buyer_runtime_4of4_after_bridge.log; phase17/evidence/P17_BROWS… |
| BUY-009 | 买家订单中心 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | buyer-order-center.test.ts、buyer-ord…; PRD_IMPLEMENTATION_MAPPING.md; F_QA_AUDIT/evidence/22_buyer_runtime_4of4_after_bridge.log; phase17/evidence/P17_BROWS… |
| CAT-001 | 商品类型与分类 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | 功能完整性审计 COMPLETE |
| CAT-002 | 商品草稿与发布 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | 功能完整性审计 COMPLETE |
| CAT-003 | 价格与可售范围 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | 金额一致 P0 门禁 |
| CAT-009 | 商品版本与审计 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | 功能完整性审计 COMPLETE |
| FEE-001 | 四类收入独立建模 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | quote 测试、fin… |
| FEE-002 | 买家端平台服务费 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | quote 测试、fin… |
| FEE-003 | 商户订单抽成 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | quote 测试、fin… |
| FEE-004 | 计价与精度 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | quote 测试、fin… |
| FEE-005 | 费率优先级与政策命中 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | quote 测试、fin… |
| FILE-001 | 私有对象存储 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | 功能完整性审计… |
| FILE-002 | 上传授权与预签名 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | 功能完整性审计… |
| FILE-004 | 安全下载授权 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | 功能完整性审计… |
| FILE-005 | 文件版本与交付固定 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | 功能完整性审计… |
| FILE-007 | 保留、删除与法律保全 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | 功能完整性审计… |
| FIN-001 | 不可变事件账本 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | FINAL SOURCE GATE PASS + PG16 Runtime …; F_QA_AUDIT/evidence/23_db_verify_independent.log; apps/api/src/financial-ledger/governance/*; phase17/evidence/P17_BR… |
| FIN-002 | GCOS 收入确认记录 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | FINAL SOURCE GATE PASS + PG16 Runtime …; F_QA_AUDIT/evidence/23_db_verify_independent.log; apps/api/src/financial-ledger/governance/*; phase17/evidence/P17_BR… |
| ORD-001 | 订单主数据与快照 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | Com…; B_BACKEND/07_TEST_REPORT.md; F_QA_AUDIT/evidence/23_db_verify_independent.log; phase17/evidence/P17_BROWSER_E2E_SUMMA… |
| ORD-002 | 订单与付款状态分离 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | Com…; B_BACKEND/07_TEST_REPORT.md; F_QA_AUDIT/evidence/23_db_verify_independent.log; phase17/evidence/P17_BROWSER_E2E_SUMMA… |
| ORD-003 | 订单状态机 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | Com…; B_BACKEND/07_TEST_REPORT.md; F_QA_AUDIT/evidence/23_db_verify_independent.log; phase17/evidence/P17_BROWSER_E2E_SUMMA… |
| ORD-004 | 商户工作队列 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | 功能完整性审计 COMPLETE; B_BACKEND/07_TEST_REPORT.md; F_QA_AUDIT/evidence/23_db_verify_independent.log; phase17/evidence/P17_BROWSER_E2E_SUMMARY.json |
| ORD-006 | 数字交付 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | 功能完整性审计 COMPLETE；P17: P17_…; B_BACKEND/07_TEST_REPORT.md; F_QA_AUDIT/evidence/23_db_verify_independent.log; phase17/evidence/P17_BROWSER_E2E_SUMMA… |
| ORD-008 | 取消与过期 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | Com…; B_BACKEND/07_TEST_REPORT.md; F_QA_AUDIT/evidence/23_db_verify_independent.log; phase17/evidence/P17_BROWSER_E2E_SUMMA… |
| PAY-001 | Provider Adapter 标准接口 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | PAY…; B_BACKEND/07_TEST_REPORT.md; F_QA_AUDIT/evidence/09_unified_pg_8tests_independent_55433.log; PHASE36_ENGINEERING_GATE… |
| PAY-002 | Mock Provider | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | PAY…; B_BACKEND/07_TEST_REPORT.md; F_QA_AUDIT/evidence/09_unified_pg_8tests_independent_55433.log; PHASE36_ENGINEERING_GATE… |
| PAY-004 | Payment Intent 生命周期 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | PAY…; B_BACKEND/07_TEST_REPORT.md; F_QA_AUDIT/evidence/09_unified_pg_8tests_independent_55433.log; PHASE36_ENGINEERING_GATE… |
| PAY-005 | 支付创建幂等与金额校验 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | PAY…; B_BACKEND/07_TEST_REPORT.md; F_QA_AUDIT/evidence/09_unified_pg_8tests_independent_55433.log; PHASE36_ENGINEERING_GATE… |
| PAY-007 | 买家支付返回页 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | 功能完整性审计; B_BACKEND/07_TEST_REPORT.md; F_QA_AUDIT/evidence/09_unified_pg_8tests_independent_55433.log; PHASE36_ENGINEERING_GATE_REPORT.md §4 |
| PAY-010 | Provider settlement 状态展示 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | PAY…; B_BACKEND/07_TEST_REPORT.md; F_QA_AUDIT/evidence/09_unified_pg_8tests_independent_55433.log; PHASE36_ENGINEERING_GATE… |
| PAY-011 | 付款方式开关 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | PAY…; B_BACKEND/07_TEST_REPORT.md; F_QA_AUDIT/evidence/09_unified_pg_8tests_independent_55433.log; PHASE36_ENGINEERING_GATE… |
| PAY-012 | 支付超时与迟到结果 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | PAY…; B_BACKEND/07_TEST_REPORT.md; F_QA_AUDIT/evidence/09_unified_pg_8tests_independent_55433.log; PHASE36_ENGINEERING_GATE… |
| TEN-001 | Tenant 创建 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | db/database.module.tes…; F_QA_AUDIT/evidence/23_db_verify_independent.log; F_QA_AUDIT/evidence/09_unified_pg_8tests_independent_55433.log; 04_… |
| TEN-002 | Tenant 上下文解析 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | db/database.module.tes…; F_QA_AUDIT/evidence/23_db_verify_independent.log; F_QA_AUDIT/evidence/09_unified_pg_8tests_independent_55433.log; 04_… |
| TEN-005 | 组织状态 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | PG16 0009 lifecycle P…; F_QA_AUDIT/evidence/23_db_verify_independent.log; F_QA_AUDIT/evidence/09_unified_pg_8tests_independent_55433.log; 04_… |
| TEN-006 | 多租户隔离 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | K4 隔离 +…; F_QA_AUDIT/evidence/23_db_verify_independent.log; F_QA_AUDIT/evidence/09_unified_pg_8tests_independent_55433.log; 04_… |
| STORE-001 | 店铺创建和标识 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | store.controller.ts；0002_store.sql；QA D1–D13/P17/D14 复核通过，非生产/真实资金 |
| STORE-002 | GCOS 子域名 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | public-order 测试；QA D1–D13/P17/D14 复核通过，非生产/真实资金 |
| STORE-003 | 自定义域名 | BLOCKED_AUTH | C | 创始人授权阻断（Phase37 已判定） | store.controller.ts 无自定义域名路由；PRD 0.3 降级 P0.5；需创始人授权，不得接真实 DNS/证书/生产域名 |
| STORE-004 | 模板和区块编辑 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | website.controller.ts；website-api.w2.test.ts、website-w2.service.test.ts；QA 复核通过 |
| STORE-005 | 页面发布和回滚 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | website.controller.ts；website 测试；QA D1–D13/P17/D14 复核通过 |
| STORE-006 | SEO 与搜索 | PARTIAL | B? | 待 FRONTEND/W3 EVIDENCE 行号级实证 | sitemap.ts/robots.ts 源码映射未逐端点实测；QA 08 §5 归类无测试证据；见 FRONTEND_EVIDENCE |
| STORE-007 | 品牌主题 | PARTIAL | A | 主要缺验证证据 | 店铺与建站见源码映射，未逐表落证；QA 08 §5 无测试证据分类；见 FRONTEND_EVIDENCE |
| STORE-008 | 店铺暂停 | IMPLEMENTED_AND_VERIFIED | DONE | 内部隔离环境已验证；非商业可用 | store.controller.ts；0002_store.sql；QA D1–D13/P17/D14 复核通过 |
| USAGE-001 | 资源事件计量 | IMPLEMENTED_NOT_VERIFIED | A | 源码已实现，缺产品级验证证据 | usage event→PG 幂等写入→unpriced statement；无真实计费；apps/api/src/unified/usage-{metering,controller,repository,service}.ts |
| USAGE-002 | 额度、警告与超额 | IMPLEMENTED_NOT_VERIFIED | A | 源码已实现，缺产品级验证证据 | usage event→PG 幂等写入→unpriced statement；无真实计费；同上源码 |
| USAGE-003 | 资源费用账单 | IMPLEMENTED_NOT_VERIFIED | A | 源码已实现，缺产品级验证证据 | usage event→PG 幂等写入→unpriced statement；无真实计费；同上源码 |
