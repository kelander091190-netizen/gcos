# P0–P3 风险及缺口清单

审计编号：`GCOS-PHASE16-FULL-PLATFORM-AUDIT-AND-PRD-TRACEABILITY-001`
口径：风险等级按"对商业发布与资金安全的影响"分级；缺口按 PRD Requirement ID 追踪。共登记 85 条未闭合需求 + 6 类治理风险。

## 1. 分级定义

| 等级 | 定义 | 处置原则 |
| --- | --- | --- |
| P0 | 阻断商业发布：资金安全、真实 Provider、法律合规、核心账户闭环 | 未关闭前 `COMMERCIAL_RELEASE: NOT_READY` |
| P1 | 影响产品完整度或运营效率，可在隔离环境补齐 | 按阶段实施，需复验 |
| P2 | 质量/体验/可维护性缺口，不阻断核心交易 | 排期优化 |
| P3 | 规划项或 PRD 已降级的可延后需求 | 授权后启动 |

## 2. P0 风险与缺口（阻断商业发布）

| ID | 类别 | 缺口/风险 | 需求 ID | 证据 | 影响 | 修复/解锁路径 |
| --- | --- | --- | --- | --- | --- | --- |
| RISK-P0-01 | 外部依赖 | 真实 Provider 合同/Sandbox/KYB 未闭合，支付/退款/Webhook 验签/拒付不可商业运行 | PAY-006, PAY-013, ONB-003, ADM-004 | PAY-006 仅内部 token SHA-256；能力矩阵十项 PENDING_PROVIDER_CONFIRMATION | 无真实资金闭环，商业发布不可行 | 等待 Provider 合同+Sandbox 凭据+能力确认，另行授权；不得 Mock 冒充 DONE |
| RISK-P0-02 | 外部依赖 | Corridor、国家准入、税费与费用披露政策未决策 | GEO-001, GEO-003, GEO-004, GEO-005 | 全库 countryPolicy/geoPolicy 0 命中；taxPolicy 仅静态文案 | 跨境交易与合规无法启动 | 创始人 Corridor 决策 + 法律税务意见 |
| RISK-P0-03 | 授权阻塞 | 商业 MFA enforce 未授权，当前 shadow；生产邮件投递未启用 | AUTH-004, AUTH-005, AUTH-002 | account-security.controller.ts 9 路由存在，但 MFA_ENFORCEMENT_MODE=shadow；生产邮件未授权 | 账户安全无法达到商业级 | 需创始人授权 enforce + 生产邮件服务 |
| RISK-P0-04 | 订阅商业模型 | 订阅套餐/entitlement/用量计量全缺，P0 三条 + P1 多条 | SUB-001~004, USAGE-001~003 | 全库 subscription/usageEvent 0 命中 | 若商业模式依赖订阅，则整块不可用 | 需先确认 PRD 中订阅是否为首发必须；若是，新建实施阶段 |
| RISK-P0-05 | 运维 | 事故管理、灾备连续性、容量成本管理缺失 | OPS-003, OPS-005, OPS-006 | incident/disaster/capacity 符号 0；备份制度存在但无演练工具 | 生产运维不可持续 | 建立 incident runbook + 灾备演练 + 容量基线 |
| RISK-P0-06 | 数据治理 | V2 Migration 控制表 19 项未登记（4 current/baseline 缺失、15 file-only） | GAP-15-01 | PHASE15_V2_MIGRATION_CONTROL_RECONCILIATION_REPORT.md；只读发现 | 控制表与实际 schema 不一致，审计链不完整 | 需新授权写入控制表；本阶段严格只读 |
| RISK-P0-07 | 运行时 | 生产 memory→PG 在线 cutover 未授权，默认 memory | GAP-15-08 | OPS_PERSISTENCE_MODE=memory；隔离验证 15/15 PASS | 生产重启丢数据风险 | 需新授权 + 非原子双写禁止约束下执行 cutover |
| RISK-P0-08 | 账户闭环 | 数据导出/账户关闭仅身份资料，非全量；租户导出关闭缺失 | AUTH-008, TEN-007 | requestIdentityExport 为 NOT_SUPPORTED_IN_SOURCE_IMPL；全库无 tenant export/close | 隐私合规与数据主体权利不完整 | 实现全量数据导出 + 租户归档/关闭流程 |
| RISK-P0-09 | 财务 | 三方对账未注册 module、财务审批职责分离与差异工单未闭合 | FIN-003, FIN-004, FIN-006 | reconciliation.service.ts 未注册 module；仅 financial-observation 读面 | 财务准确性与审计合规风险 | 注册对账模块 + 审批流 + 差异工单闭环 |
| RISK-P0-10 | 支付 | 部分退款、退款费用冲回、支付资格能力级闸门未完成 | PAY-008, FEE-006, PAY-003, ORD-009 | 全额/部分退款状态机存在，但能力级闸门未建模；依赖 Provider 确认 | 真实退款资金风险 | Provider 授权后完成能力级闸门 + 冲回复验 |
| RISK-P0-11 | 用户验收 | 三端 31 条流程中 27 条无浏览器点击证据、31/31 无完整交易链浏览器验收；买家 12/12、平台 9/9、商户 6/10 按浏览器口径 NOT_VERIFIED | P16-D 全部 31 条 | `P16_THREE_SIDE_E2E_AUDIT.md` §5/§6；Phase15 5/5 仅登录与只读页 | 无法证明真实用户可完成端到端流程 | 建立隔离虚构账号完整交易链浏览器 E2E（买家主链+商户履约+平台审批） |
| RISK-P0-12 | 数据治理 | Migration 账本计数证据冲突：报告 56/50/52 vs 当前 ledger 48 行 vs evidence 28/28；43 Up 中控制表仅覆盖 24 | CONF-16-06 | `P16_ARCHITECTURE_DEBT_REPORT.md` §3 | 审计链不完整，判定 FAIL_WITH_GAPS | 需授权后统一口径并补齐 19 项控制表登记 |
| RISK-P0-13 | 认证安全 | 邮箱验证/密码重置 token 由 HTTP 响应直接返回给任意请求者。**当前是隔离模拟设计**（controller 明确标注 `INTERNAL_SIMULATION: token returned to caller; no real email sent`），但生产化时若沿用即账号接管漏洞 | 安全审计 P0-01 | `account-security.controller.ts:58-74,94-110`；`account-security.service.ts:97-126,191-216`，本次独立复核确认 | 生产可达则任意人可重置任意账号密码 | 商业发布前必须改为真实邮件投递 + token 仅存哈希 + 响应不返回 token；生产邮件未授权前保持 shadow |
| RISK-P0-14 | 认证安全 | MFA 恢复完成仅校验 email token 的 hash 与 user_id，未比对 `mfa_recovery_request.email_token_hash`（SELECT 未取该列），任意同用户有效 email token 可替代 | 安全审计 P0-02 | `account-security.service.ts:631-663`，全库 grep 该字段仅写不读，本次独立复核确认 | 生产可达则 MFA 恢复可被绕过 | 商业发布前在 recovery 完成事务中比对请求绑定的 email_token_hash |

## 3. P1 风险与缺口（产品完整度/运营）

- **通知与客服**：NOT-001/002（通知模板/队列仅 Noop+Outbox）、NOT-003（偏好退订缺失）、SUP-001/002/003（工单 API 存在但 SLA/角色受控不完整）。
- **商户准入**：ONB-001/002/004/005 资料、审核、类别准入、复审申诉均为 PARTIAL。
- **履约与退款**：ORD-005/009/010、FEE-006 委托履约阶段、退款入口、订单争议部分实现。
- **报表分析**：AN-001/002/003 仅有基础读面，无完整分析模型；ADM-005 运营看板 PARTIAL。
- **权限与租户**：TEN-003/004 团队邀请与细粒度 RBAC 不完整；ADM-002 商户管理 PARTIAL。
- **安全**：SEC-001~007 全部 PARTIAL——SDLC/防护/密钥/审计/隐私/风控有资产但无完整闭环验收。安全审计另发现 5 项 P1：`mfa-policy.ts:7-13` 强制角色集合含 DB 不存在的角色（enforce 后有角色空档）；`@RequireMfaStepUp` 未挂任何生产 handler（11 项高风险操作无 step-up）；商户 Provider 账户 upsert 无 MerchantRoleGuard 且状态由客户端提交影响结算闸门；`platform:merchant:review`/`platform:provider:status` 权限位未在 DB 角色矩阵定义致 onboarding 审批路由不可达；平台退款列表 `tenantId` 查询参数未与可见商户集合校验。详见 `P16_SECURITY_DB_AUDIT.md`。
- **站点与商品**：STORE-006（sitemap 缺）、STORE-007（品牌主题有限）、CAT-004/005（文件关联/委托表单）。
- **财务辅助**：FEE-007（费率模拟审计）、FIN-005（财务导出期间锁定）。
- **订单辅助**：ORD-007（验收自动完成）、TEN-007（租户导出关闭）。

## 4. P2 风险与缺口（质量/体验/可维护性）

- W3 高级编辑交互（多选、块组合、受控自由定位）与完整键盘 tab-order 审计未关闭（Phase 15 GAP-15-02/03）。`props.responsive` 可在属性面板编辑并持久化，但 renderer 从不读取该字段——响应式 token 实际不生效（P16-W3 发现）；画布区块无 tabIndex/键盘选择、Modal 无 aria-modal/焦点捕获，判定 `W3_KEYBOARD_TAB_ORDER: NOT_AUDITED / NOT_PASSED`。
- 前后端 Block Registry 各 54 类集合一致但为手工镜像；renderer 55 case 中有 1 个未注册 dead case `product_card_w3`。`ApiClient` 默认直连 `localhost:3001` 为边界死代码风险。
- 视觉报告称每模板 4 块，evidence 实际 5/6 块，文档数字过时；人工复核仅 6 张、无像素级 diff。
- 历史矩阵 67 条纯描述性证据引用，无法脚本复核（DIS-16-02）。
- 生产 Provider capability registry 十项待确认文件尚未归档为正式合同附件（Phase 11）。
- W3 视觉基线采用 DOM 指标 + PNG SHA-256 + 人工评审，无严格像素级自动 diff（GAP-15-04，ACCEPTED_WITH_GAP）。

## 5. P3 风险与缺口（PRD 已降级/规划项）

- STORE-003 自定义域名、CAT-006/007 委托套餐与库存、CAT-008 优惠码、CMS-001~003、GEO-002 亚洲扩张：PRD 0.3 明确降级 P0.5 或 P1；DEC-006 MVP 不做优惠券。需创始人授权后才启动，不视为缺陷。

## 6. 全局约束（不适用风险分级但必须遵守）

- GCOS 不做 MoR、不托管本金、不建钱包、不二次清算；资金状态三分离。
- `fact.to` 唯一履约出口；CANDIDATE 非授权。
- 冻结文件（PAY-SM、session.guard、platform.guard）哈希本次复核未变，后续禁改。
- 备份制度 `GCOS-INFRA-DUAL-AREA-BACKUP-POLICY-004`：`<BACKUP_ROOT>` 仅备份不得反向覆盖；无真实代码变更禁建备份。

## 7. 汇总

| 等级 | 主要缺口数 | 核心结论 |
| --- | ---: | --- |
| P0 | 10 类风险（覆盖约 32 条需求） | 商业发布阻断，外部依赖与授权为主 |
| P1 | 约 39 条 PARTIAL 需求 | 产品完整度缺口，隔离环境可补齐 |
| P2 | 4 类质量/证据缺口 | 可排期优化 |
| P3 | 9 条已降级/规划项 | 需授权后启动 |

`COMMERCIAL_RELEASE: NOT_READY` —— 全部 P0 风险关闭并完成生产验证前，此结论不变。
