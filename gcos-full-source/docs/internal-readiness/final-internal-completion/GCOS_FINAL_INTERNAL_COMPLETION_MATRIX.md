# GCOS 最终内部完成矩阵（136 + 7）— 汇总与可内部完成缺口清单

TASK: `GCOS-FINAL-INTERNAL-COMPLETION-AND-RELEASE-READINESS-001` / 工作流 1
性质：**只读核验**。未改源码/DB/配置，未做 Git / I 盘 / 生产；仅新增本报告、配套 CSV 与生成脚本（脚本为一次性工具，非业务源码）。
唯一权威源：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
配套逐行矩阵：`GCOS_FINAL_INTERNAL_COMPLETION_MATRIX.csv`（143 行数据 + 1 表头；21 列）

## 1. 输入（真实读取）
- `next-platform-completion-commercial-closure/PRD_136_REAL_COMPLETION_MATRIX.csv`（136 PRD136 + 7 NEW_GAP；new_status 实测 136：DONE57/PARTIAL60/NOT2/BLOCKED_EXT8/BLOCKED_AUTH9；NEW_GAP：005/006/007 DONE、001-004 PARTIAL）
- `UNRESOLVED_REQUIREMENTS_REGISTER.csv`（84 行；提供 priority/module/blocker_type/external_condition/suggested_action）
- `GCOS_FULL_PLATFORM_IMPLEMENTATION_REPORT.md`（终态判定 PARTIALLY_IMPLEMENTED/PASS_WITH_GAPS、商业发布 NOT_READY；136 终态计数；NEW_GAP 005/006/007 修复）
- `GCOS_FINAL_REMAINING_GAPS.md`（G-01…G-17；G-01/G-02 需 ChatGPT 架构决策，G-07/F5-F6 BLOCKED_AUTH，G-17 测试资产债务）
- `GCOS_COMMERCE_END_TO_END_REPORT.md`、`GCOS_BROWSER_E2E_REPORT.md`、`GCOS_W1_W2_W3_IMPLEMENTATION_REPORT.md`、`GCOS_MERCHANT_PLATFORM_ADMIN_REPORT.md`、`GCOS_MEDIA_IMPLEMENTATION_REPORT.md`（本轮修复与 E2E 结论交叉核对）
- `docs/frontend-handoff/02_ROUTE_AND_PAGE_MANIFEST.csv`、`docs/prd-audit/PRD_V22_SOURCE.md`
- 当前源码 `apps/api/src`、`apps/web/src`、`infrastructure/db`（抽样核验 Controller/Service/测试路径真实性）

## 2. 状态映射口径（源 5 状态 → 目标 8 状态）
| 源 new_status | 目标状态 | 规则 |
|---|---|---|
| DONE + 测试文件实证 | DONE | 源码+测试均在（55 项 PRD136 + 3 NEW_GAP 本轮真实 PG16/HTTP E2E） |
| DONE + 仅 MANUAL_PATH（测试路径存在但未实测归档） | IMPLEMENTED_UNVERIFIED | TEN-005/STORE-002/ORD-004/PAY-007/ADM-007 共 5 项 |
| PARTIAL | PARTIAL | 源码/领域存在但未闭环 |
| NOT_IMPLEMENTED | NOT_IMPLEMENTED | 无实证 |
| BLOCKED_EXTERNAL | BLOCKED_EXTERNAL | 需外部 Provider/Corridor/KYC/法律/Sandbox |
| BLOCKED_AUTH | BLOCKED_AUTH | 需创始人授权或 PRD 0.3 降级解锁 |
| DEFECT / DEPRECATED | （0 项） | 本轮缺陷已修复（NEW_GAP 005/006/007 升 DONE；AN-001~003、ORD-007 报表/状态 fail-open 已修），无证据支持标 DEFECT/DEPRECATED，诚实留 0 |

## 3. 八状态统计（PRD136 与 NEW_GAP 分列，不混算完成率）
| 状态 | 全部(143) | PRD136(136) | NEW_GAP(7) |
|---|---:|---:|---:|
| DONE | 55 | 52 | 3 |
| IMPLEMENTED_UNVERIFIED | 5 | 5 | 0 |
| PARTIAL | 64 | 60 | 4 |
| NOT_IMPLEMENTED | 2 | 2 | 0 |
| BLOCKED_EXTERNAL | 8 | 8 | 0 |
| BLOCKED_AUTH | 9 | 9 | 0 |
| DEFECT | 0 | 0 | 0 |
| DEPRECATED | 0 | 0 | 0 |
| **合计** | **143** | **136** | **7** |

> 源矩阵 `new_status` 为 136：DONE 57；本表 PRD136 DONE 52 + IMPLEMENTED_UNVERIFIED 5 = 57，一一对应、未丢项。**PRD136 内部完成率（DONE/136）= 38.2%**；若把已实现但未实测的 5 项单列，不并入完成率。**NEW_GAP 完成率（DONE/7）= 42.9%**。两类不混算。

## 4. 可内部完成的真实缺口清单（63 项）
口径：状态 ∈ {PARTIAL, IMPLEMENTED_UNVERIFIED, NOT_IMPLEMENTED} 且 `是否外部依赖=NO` 且 `是否需ChatGPT决策=NO`。其余 8 BLOCKED_EXTERNAL / 9 BLOCKED_AUTH / 4 NEW_GAP(001-004 需授权决策) 不列入。
每项给出**建议责任文件**与**最小实施范围**（均基于现有源码落点，不重写已通过验收模块）。

### 4.1 交易（9）
| ID | 描述 | 状态 | 建议责任文件 | 最小实施范围 |
|---|---|---|---|---|
| CAT-005 | 委托服务需求表单 | PARTIAL | `apps/api/src/fulfillment/fulfillment.controller.ts`、`fulfillment.dto.ts`；`apps/web/src/components/domain/ProductForm.tsx` | 补齐委托服务需求字段 DTO 与表单校验，接现有 quote 链路，不新增状态机 |
| BUY-010 | 本地化显示 | PARTIAL | `apps/api/src/buyer/buyer-cart-orchestration.service.ts`、`packages/shared/src/money.ts` | 买家交易页金额/日期统一走 presentMoney + locale，补展示测试 |
| ORD-004 | 商户工作队列 | IMPL_UNVERIFIED | `apps/api/src/ops/ops-task.service.ts`、`ops-task.permissions.test.ts` | 仅补真实 DB/HTTP 运行证据归档，源码不改 |
| ORD-007 | 验收与自动完成 | PARTIAL | `apps/api/src/order/order.service.ts` | 在保护未结争议/待退款前提下，补自动验收 scheduler（PROPOSED，需 frozen 决策对齐） |
| ORD-010 | 订单沟通与争议 | PARTIAL | `apps/api/src/ops/buyer-ops.controller.ts`、`ops.dispute.service.ts` | 补订单级消息关联字段与列表过滤，复用现有 ticket/dispute |
| FEE-007 | 费率模拟与审计 | PARTIAL | `apps/api/src/unified/fee-simulation.controller.ts`、`fees/fee-policy.test.ts` | 暴露只读模拟 API 审计日志，保持 INTERNAL_SIMULATION 标记 |
| PAY-003 | 商户支付资格闸门 | PARTIAL | `apps/api/src/buyer/buyer-order.service.ts`、`providers/capability-declaration.ts` | 在环境级闸门上叠加 capability 级只读判定（不接真实 Provider） |
| PAY-007 | 买家支付返回页 | IMPL_UNVERIFIED | `apps/web/src/app/(buyer)/pay/[orderNo]/page.tsx`、`__tests__/phaseF-checkout-and-delivery.test.ts` | 仅补浏览器/HTTP 实测证据归档 |
| PAY-014 | 支付密钥和环境隔离 | PARTIAL | `apps/api/src/config.ts`、`common/deployment-environment.ts` | 补 Provider 密钥占位与轮换检查项的 fail-closed 校验（不存真实密钥） |

### 4.2 W3（2）
| ID | 描述 | 状态 | 建议责任文件 | 最小实施范围 |
|---|---|---|---|---|
| STORE-002 | GCOS 子域名 | IMPL_UNVERIFIED | `apps/api/src/media/media-public.controller.ts`、`web/__tests__/phaseE-currency-and-trust.test.ts` | 仅补公开店铺/子域路由实测证据归档 |
| STORE-007 | 品牌主题 | PARTIAL | `apps/api/src/website/site-settings.ts`、`website/block-registry.ts` | 增补主题 preset 白名单字段与 DTO 校验，不引入任意 CSS |

### 4.3 SaaS（7）
| ID | 描述 | 状态 | 建议责任文件 | 最小实施范围 |
|---|---|---|---|---|
| SUB-001 | 套餐与功能 entitlement | PARTIAL | `apps/api/src/unified/subscription.ts`、`subscription.controller.ts`、`infrastructure/db/0044…sql` | 以现有 0044 表为准接通 PG 仓储 + 只读 API，feature 由服务端快照裁决，保持 NOT_PRICED |
| SUB-002 | 订阅生命周期与账单 | PARTIAL | `subscription.service.ts`、`0053_phase33_subscription_lifecycle.sql` | 8 态状态机 PG 持久化验证 + 账单只读视图（无真实扣费） |
| SUB-003 | 套餐升级／降级／取消 | PARTIAL | `subscription.ts`（preview/change）、`0053…sql` | 接通 preview/change 的仓储持久化与事件审计，保持 no price invention |
| SUB-004 | 套餐权限执行 | PARTIAL | `subscription.service.ts:entitlement`、`subscription.controller.ts` | 在受保护路由挂 entitlement 守卫（内部判定，默认 memory 明确标注） |
| USAGE-001 | 资源事件计量 | PARTIAL | `unified/postgres-unified.repository.ts`、`usage-metering.ts` | PG `UNIQUE(tenant_id,event_id)` 幂等写实测 + 只读事件 API |
| USAGE-002 | 额度、警告与超额 | PARTIAL | `usage.service.ts`、`usage-metering.ts:quota` | 阈值/告警落库与只读 quota API，limit 由服务端套餐提供（当前请求方传入需收敛） |
| USAGE-003 | 资源费用账单 | PARTIAL | `usage-metering.ts:buildBill` | 只读未计价账单（NOT_PRICED/monetaryEffect NONE），禁止定价 |

### 4.4 后台（12）
| ID | 描述 | 状态 | 建议责任文件 | 最小实施范围 |
|---|---|---|---|---|
| TEN-003 | 团队邀请 | PARTIAL | `apps/api/src/auth/account-security.service.ts`、`merchant/merchant-team.controller.ts` | 复用现有 membership 邀请，补商户侧邀请/接受端点权限测试 |
| TEN-004 | 角色分配和撤销 | PARTIAL | `auth/merchant-role.guard.ts`、`merchant-permissions.ts` | 补细粒度能力位 ↔ 角色映射测试，不改平台角色词表 |
| TEN-005 | 组织状态 | IMPL_UNVERIFIED | `apps/api/src/platform/platform.controller.ts`、`platform.service.test.ts` | 仅补商户状态机运行证据归档 |
| TEN-007 | 租户导出与关闭 | PARTIAL | `unified/tenant-lifecycle.controller.ts`、`identity/account-lifecycle.controller.ts` | 接通导出 scope/关闭 eligibility 的 PG 仓储与只读 API（真实全量导出/关闭仍需授权） |
| ONB-001 | 商户资料表单 | PARTIAL | `apps/api/src/merchant/merchant.controller.ts`、`merchant/merchant.service.ts` | 补资料字段 DTO 与审核联动校验 |
| ONB-004 | 商品类别准入 | PARTIAL | `apps/api/src/product/category-policy.service.ts` | 在现有 category 字段上加准入判定函数与测试 |
| ONB-005 | 复审与申诉 | PARTIAL | `apps/api/src/identity/identity-lifecycle.controller.ts:152` | 复用 identity appeal 流程补商户复审入口 |
| ADM-002 | 商户与账户管理 | PARTIAL | `apps/api/src/merchant/merchant-operations.controller.ts` | 补 KYB 资料只读桥接与列表过滤 |
| ADM-003 | 国家与费率政策台 | PARTIAL | `apps/api/src/fees/fee-policy.ts`、`platform/platform-operations.controller.ts` | 补国家政策只读台（不引入未授权费率），capability registry 仍 BLOCKED_EXTERNAL |
| ADM-005 | 运营看板和风险队列 | PARTIAL | `apps/api/src/merchant/merchant.controller.ts`、`platform/platform-operations.controller.ts` | 补风险规则只读评分视图（明确 INTERNAL_SIMULATION） |
| ADM-007 | 审计搜索与导出 | IMPL_UNVERIFIED | `apps/api/src/platform/platform-audit-query.service.ts`、测试 | 仅补运行/HTTP 实测证据归档 |
| GEO-006 | 语言、币种与时间本地化 | PARTIAL | `apps/api/src/auth/phase1-crypto.ts`、`main.ts:46`、`apps/web/src/lib/media-format.ts` | 本地化展示统一 presentMoney，不实现 FX（外部决策） |

### 4.5 账户（6）
| ID | 描述 | 状态 | 建议责任文件 | 最小实施范围 |
|---|---|---|---|---|
| AUTH-001 | 邮箱注册与唯一身份 | PARTIAL | `auth/auth.service.ts`、`account-security.service.ts` | 补邮箱验证限流/滥用防护内部规则（真实邮件投递属外部） |
| AUTH-002 | 邮箱验证与滥用防护 | PARTIAL | `auth/account-security.controller.ts:58,76` | 补验证尝试次数限流与审计（复用 rate-limit 模块） |
| AUTH-004 | 多因素认证 | PARTIAL | `auth/mfa-policy.ts`、`mfa-enforcement.interceptor.ts` | 内部 enforce 规则测试补齐；真实上线 mode 保持未授权 |
| AUTH-006 | 账户资料与联系方式变更 | PARTIAL | `auth/account-security.service.ts`、`auth/auth.service.ts:195` | 补登录邮箱/密码变更的 step-up 编排（历史 F-14） |
| AUTH-007 | 账号限制与申诉 | PARTIAL | `identity/identity-lifecycle.controller.ts:163` | 补账户级限制状态与申诉只读闭环 |
| AUTH-008 | 数据导出与账户关闭 | PARTIAL | `identity/identity.service.ts:726`、`identity-document-store.ts:475` | 将 NOT_SUPPORTED_IN_SOURCE_IMPL 导出改为明确的受限实现 + 测试，全量导出仍受授权约束 |

### 4.6 运营（8）
| ID | 描述 | 状态 | 建议责任文件 | 最小实施范围 |
|---|---|---|---|---|
| NOT-001 | 通知模板和渠道 | PARTIAL | `ops/ops.notification.ts`、`auth/token-delivery.ts` | 模板内部渲染与渠道枚举落地，投递 sink 保持 NOOP 且显式标注 |
| NOT-002 | 通知队列与送达日志 | PARTIAL | `ops/ops.notification.ts`、`ops/adapters/postgres-outbox-writer.ts`、`apps/worker/src/notification-relay.ts` | 用 0031 PG outbox + worker relay 替换重启丢失的内存 outbox（NOOP sink 不变） |
| NOT-003 | 通知偏好与退订 | PARTIAL | `unified/notification-preferences.controller.ts` | 接通偏好/退订持久化与安全通知锁定（外部投递仍阻断） |
| SUP-002 | 客服角色和受控访问 | PARTIAL | `ops/merchant-ops.controller.ts`、`auth/merchant-role.guard.ts` | 补客服受控访问与 SLA 只读视图测试 |
| SUP-003 | 工单 SLA 与升级 | PARTIAL | `unified/sla.ts`、`infrastructure/db/0058…sql` | 补 SLA 记录持久化和升级事件（当前仅计算） |
| AN-001 | 业务事件分析 | PARTIAL | `apps/api/src/media/media-analytics.service.ts`、`logic.test.ts` | 收敛事件分析模型与去重，保持与 media 事件边界一致 |
| AN-002 | 商户经营报表 | PARTIAL | `apps/api/src/reporting/reporting.service.ts` | 维持已修平台池回归，补商户报表只读测试 |
| AN-003 | 平台运营报表 | PARTIAL | `apps/api/src/reporting/reporting.controller.ts` | 平台 dashboard 只读视图实测；14 token 自认证函数授权待 0067（决策项） |

### 4.7 数据库（5）
| ID | 描述 | 状态 | 建议责任文件 | 最小实施范围 |
|---|---|---|---|---|
| FIN-003 | 三方对账 | PARTIAL | `financial-ledger/observation/reconciliation-difference.service.ts`、`postgres-reconciliation-write.adapter.ts` | 补差异 case 持久化 API 与只读列表，不改 silent correction 约束 |
| FIN-004 | 财务审批与职责分离 | PARTIAL | `auth/high-risk-operation.registry.ts`、`platform/platform-operations.controller.ts` | 补审批流只读记录与 step-up 边界测试 |
| FIN-005 | 财务导出与期间锁定 | NOT_IMPLEMENTED | `financial-ledger/`（无 periodLock/export API，grep 0） | 新建期间锁定 + 导出只读 API 最小实现与并发测试 |
| FIN-006 | 差异工单与升级 | PARTIAL | `ops/buyer-ops.controller.ts`、`financial-ledger/index.ts` | 复用 ticket 表补差异工单升级只读视图 |
| NEW_GAP-004 | gcos_reconciliation_case_list_v2 可执行 | PARTIAL | `apps/api/src/financial-ledger/`、`0067…sql` | 逐个函数评估并改为表驱动 actor 校验后撤销 gcos_app EXECUTE |

### 4.8 隐私（8）
| ID | 描述 | 状态 | 建议责任文件 | 最小实施范围 |
|---|---|---|---|---|
| FILE-003 | 隔离区与恶意软件扫描 | PARTIAL | `apps/api/src/files/file.service.ts`、`apps/worker/src/minio.ts` | 补 ClamAV Worker 最终判定落库与隔离状态实测（真实 ClamAV 运行属外部） |
| FILE-006 | 容量与滥用保护 | PARTIAL | `apps/api/src/files/magic.ts`、`file.dto.ts` | 容量治理/单日上传上限内部规则与测试 |
| SEC-001 | 安全开发生命周期 | PARTIAL | `AGENTS.md`、`package.json`、`scripts/verify-*.mjs` | 将既有扫描/门禁固化为 SDL 检查清单与 CI 门禁声明 |
| SEC-003 | 输入输出与网络安全 | PARTIAL | `apps/web/src/lib/api-client.ts`、`common/security-headers.ts` | 补输出编码/安全头集成测试 |
| SEC-004 | 密钥、加密与敏感资料 | PARTIAL | `identity/identity-document-store.ts`、`config.ts` | 补 Provider 状态模型占位与敏感资料脱敏测试 |
| SEC-005 | 审计、防篡改与安全监控 | PARTIAL | `platform/platform-audit-query.service.ts`、`identity-document-store.ts` | 补统一日志检索只读视图与防篡改测试 |
| SEC-006 | 隐私与数据主体权利 | PARTIAL | `identity/identity-lifecycle.controller.ts:93`、`website/website.controller.ts:301` | 将导出 NOT_SUPPORTED 改为受限实现 + 数据主体权利只读状态机 |
| SEC-007 | 风险管理与滥用防护 | PARTIAL | `auth/high-risk-operation.registry.ts`、`buyer/buyer-cart-orchestration.service.ts:155` | 将内部模拟风控落为只读规则命中记录，标注 INTERNAL_SIMULATION |

### 4.9 灾备（6）
| ID | 描述 | 状态 | 建议责任文件 | 最小实施范围 |
|---|---|---|---|---|
| OPS-001 | 应用与基础设施监控 | PARTIAL | `apps/api/src/health/health.service.ts` | 修 ready 探针假阳性（database/redis 由 skipped 改为真实探测或明确 fail-closed） |
| OPS-002 | 关键业务告警 | PARTIAL | `ops/ops.notification.ts`、`apps/worker/src/notification-relay.ts` | 将 SLA breach 计算接入 outbox 告警，投递仍 NOOP |
| OPS-003 | 事故管理 | PARTIAL | `unified/incident.controller.ts`、`incident.repository.ts` | 接通事故 PG 仓储与历史事件只读 API |
| OPS-004 | 备份和恢复演练 | PARTIAL | `scripts/*backup*`、`infrastructure/db/` | 补恢复演练脚本与验证日志归档（真实 prod 备份未授权） |
| OPS-005 | 灾备与服务连续性 | NOT_IMPLEMENTED | 当前无源码 | 建立最小灾备设计/演练清单 PROPOSED（P1，按 PRD 排期） |
| OPS-006 | 容量与成本管理 | PARTIAL | `unified/usage-metering.ts` | 容量治理只读视图 + 成本归集 INTERNAL_SIMULATION |

## 5. 明确不在可内部完成范围（不得伪装）
- BLOCKED_EXTERNAL 8：ONB-003 / PAY-006 / PAY-009 / ADM-004 / GEO-001 / GEO-003 / GEO-004 / GEO-005 —— 依赖真实 Provider/Corridor/KYC/法律/Sandbox。
- BLOCKED_AUTH 9：STORE-003 / CAT-006 / CAT-007 / CAT-008 / PAY-013 / CMS-001~003 / GEO-002 —— 需创始人授权或 PRD 0.3 降级解锁。
- NEW_GAP-001/002/003：需 team-lead/ChatGPT 架构决策（0067/0068 归属、平台/租户 GUC 与 USING true 收紧范围），标 `是否需ChatGPT决策=YES`；NEW_GAP-004 已在数据库组列内部可完成。
- 任何 Mock/Sandbox/InMemory/NOOP/INTERNAL_SIMULATION 能力不得标为真实生产或真实资金。

## 6. 局限与 UNKNOWN
- CSV 的 `Controller`/`Service` 两列：源矩阵未单列字段，统一填“见代码位置”，具体类名以 `代码位置` 列路径实读为准；未逐条展开 method 名（矩阵规模 143 行）。
- `前端页面/组件` 列仅对有实证的 7 项填具体路径，其余标“未核实/无实证”或“见前端路由清单”，不凭印象补路径。
- 本次未运行测试/构建/DB/HTTP；状态以源码+既有报告证据为准，所有无真实 DB/HTTP 证据项保持 PARTIAL/UNVERIFIED。
- 基线 HEAD `86b9750189a289ece6a569eb26e77f22946ae837`（team-lead 于 2026-12-18 用 `git ls-remote` 与本地 `git rev-parse` 双重复核；`main` = `aeeb3afde795c2aa420bf9b8df99c031f2bffa6c` 未变）。E 盘权威工作区无 `.git` 元数据，HEAD 由交付克隆只读核验；本矩阵基于当前磁盘源码与既有报告。原稿误记的 `1d5b58cd…` 为错误值，已更正，不修改任何测试或结果数据。

> 一句话：143 行矩阵已落盘（PRD136 136 行 DONE52/IMPL_UNVERIFIED5/PARTIAL60/NOT2/BLOCKED_EXT8/BLOCKED_AUTH9；NEW_GAP 7 行 DONE3/PARTIAL4），可内部完成真实缺口 63 项（交易9/W3 2/SaaS7/后台12/账户6/运营8/数据库5/隐私8/灾备6），其余 17 项为外部依赖或需授权/决策，不混算完成率、不伪造生产就绪。
