# GCOS 剩余工作清单（GCOS-REMAINING-WORK-REGISTER）

任务：`GCOS-PRD-FULL-SCOPE-TRACEABILITY-AND-REMAINING-WORK-AUDIT-001`　基线：`GCOS_BACKUP_20261206_015053`　只读

类别说明：**内部可直接完成**（无需外部条件，仅需新任务授权+POLICY-004 备份）/ **需创始人决策**（涉及优先级澄清、corridor、基线资产、调度环境）/ **外部条件阻断**（Provider/合同/资金/法务/运行环境）。

## P0 — 影响核心交易、安全或数据可靠性

| ID | 工作项 | 类别 | 前置依赖 | 证据 | 备注 |
|---|---|---|---|---|---|
| P0-01 | AUTH-002/004/005 邮箱验证、MFA、密码重置账户安全三件套 | 内部可直接完成 | 无外部服务；新任务授权 | 源码 grep=0；functional audit F-01 类 | 账户安全硬缺口 |
| P0-02 | F-35 0023–0027 入权威 V2 migration registry 对账 | 需创始人决策 | 执行授权；不改冻结控制 SQL | POST_E/functional audit F-35 | 权威控制面无法表达真实状态 |
| P0-03 | F-36 DEFINER 基线刷新（27/30 → 覆盖 0023–0027） | 需创始人决策 | 授权；不改冻结验收脚本 | verify-definer-baseline.log | 当前权限矩阵 NEEDS_VERIFICATION |
| P0-04 | PAY-006 Webhook 验签与密钥轮换 | 外部条件阻断 | Provider 合同/API/签名文档 | POST_E SEC-07 FAIL；payment-internal.controller.ts:10-13 | 真实事件不可信，P0-A 无法无保留关闭 |
| P0-05 | PAY-013 Provider Retrieve 权威证据链（P0-A 完整关闭前置） | 外部条件阻断 | Provider 合同/API | POST_E SEC-02 PARTIAL；fail-closed adapter | BLOCKED_BY_PROVIDER_CONTRACT |
| P0-06 | FIN-003 ReconciliationService 注册 + adapter + 三方对账运行态 | 内部可直接完成 + 部分外部 | 调度授权；Provider settlement 报告（外部） | financial-ledger.module.ts 未注册；SEC-08 PARTIAL | 内部骨架可先做，真实对账待 Provider |
| P0-07 | SUB-001~004 SaaS 订阅与 entitlement 域 | 需创始人决策（PRD 0.3 降级澄清） | 订阅定价/账单规则；新 Migration | SUB 模块 grep=0 | P0 但 0.3 称按量计费降级，需澄清口径 |
| P0-08 | USAGE-001~003 资源事件计量 | 需创始人决策（P0.5 降级澄清） | 计量规则/额度；新 Migration | USAGE grep=0 | 同上 |
| P0-09 | GCOS_M0_BASELINE_MANIFEST.md 缺失导致 verify:baseline 失败 | 需创始人决策 | 授权重建基线资产 | ci.yml + verify-baseline.mjs | CI 门禁不可信 |
| P0-10 | GEO-001/003/004/005 首发 corridor 决策 + 国家准入政策域 | 需创始人决策 + 外部条件 | 创始人 corridor 决策 + 法务/税务意见 | geoPolicy grep=0；PRD 0.5 表空白 | 未决策则 Live fail-closed |

## P1 — 影响主要业务闭环

| ID | 工作项 | 类别 | 前置依赖 | 证据 | 备注 |
|---|---|---|---|---|---|
| P1-01 | C/D 类部分功能补齐：ONB-002 审核运行态、ORD-005 履约 PG16、FIN-004 审批流 | 内部可直接完成 | 隔离 PG16 验证授权 | 各 B 类测试证据 | 把已实现提升到可验证 |
| P1-02 | NOT-001/002 通知持久化 outbox（替代内存态） | 内部可直接完成 | 新 Migration 授权 | ops.notification.ts 内存 outbox | 重启丢失 |
| P1-03 | SUP-003 工单 SLA 升级 + NOT-002 送达日志 | 内部可直接完成 | 无 | ticket 状态机存在 | 内部运营闭环 |
| P1-04 | ADM-002 KYB 资料与平台复核桥接（商户写内存/平台读 PG 脱节） | 内部可直接完成 | 依赖身份持久化已落地 | 0028 identity 表；functional audit F-05 | 状态不一致 |
| P1-05 | ADM-005 独立风控 case/rule/score 骨架 | 内部可直接完成 | 产品规则 | platform/risk 只读 | 当前仅组合索引 |
| P1-06 | GEO-006 FX Quote 与币种 registry（FX-001~007） | 需创始人决策 | 汇率来源/价差治理；新 Migration | fxQuote grep=0 | 四币种 PRD 详细规格未实现 |
| P1-07 | PAY-008/FEE-006 真实退款与费用冲回 | 外部条件阻断 | Provider 退款 API + 资金授权 | R2 REFUND 隔离 PASS | 源码就绪，真实资金待授权 |
| P1-08 | PAY-009 拒付真实事件接入 | 外部条件阻断 | Provider dispute 事件 | 内部 dispute 状态机存在 | — |
| P1-09 | FILE-003 ClamAV 最终扫描 Worker 运行态核实 | 外部条件阻断 | ClamAV/MinIO/Redis 运行环境 | scan-queue.test；F-16 | 文件永久 quarantine 风险 |
| P1-10 | BUY-010 交易链路本地化扩展 | 内部可直接完成 | 无 | 官网五语言已 PASS | 交易链路未本地化 |
| P1-11 | Web 页面/组件 E2E、Worker 行为测试、scan-core 测试缺口 | 内部可直接完成 | 浏览器自动化环境 | functional audit F-30/31/32；本轮仅 Edge CDP 冒烟 | E2E BLOCKED 于环境 |
| P1-12 | CI 门禁补 PG16/Worker/E2E 分层 job | 需创始人决策 | 运行环境授权 | ci.yml 覆盖不足；F-34 | — |
| P1-13 | Health ready 真实依赖探针（消除假阳性） | 内部可直接完成 | 无 | health.service.ts:22-29 恒 skipped | 编排器误判 |

## P2 — 影响产品完整性和用户体验

| ID | 工作项 | 类别 | 前置依赖 | 证据 | 备注 |
|---|---|---|---|---|---|
| P2-01 | CMS-001~003 官方内容管理高级工作流 | 需创始人决策 | PRD 0.3 已降级 P0.5 | PRD 0.3；DEC-006 | 有正式延期决策 |
| P2-02 | STORE-003 自定义域名 | 需创始人决策 | PRD 0.3 降级 P0.5 | PRD 0.3 + v2.1 C2 | 有正式延期决策 |
| P2-03 | CAT-006/007 委托套餐/库存、CAT-008 优惠码 | 需创始人决策 | PRD 0.3 + DEC-006 | PRD 0.3；DEC-006 | 有正式延期决策 |
| P2-04 | 模板市场 UI（2 套 starter 已有，无市场浏览/发布） | 内部可直接完成 | 无 | website-remediation §2 未完成 1 | — |
| P2-05 | 公开站点 sitemap.ts / robots.ts | 内部可直接完成 | 无 | website-remediation §2 未完成 2 | SEO P1 增强 |
| P2-06 | PC-001~007 Creator Payout Center 展示场景 | 外部条件阻断 | Provider payout/settlement 状态 | payout 仅文案/类型 | 无真实 payout |
| P2-07 | NOT-003 通知偏好退订、FILE-006 容量滥用保护 | 内部可直接完成 | 无 | 无 API 证据 | — |
| P2-08 | 登录邮箱/密码修改、账户导出/关闭（AUTH-006/008） | 内部可直接完成 | 无 | functional audit F-14 类 | — |
| P2-09 | SEC-006 身份资料受控导出（当前 NOT_SUPPORTED） | 内部可直接完成 | 对象存储权限+合规确认 | identity.repository.ts:444-461 | — |
| P2-10 | AN 分析报表（商户经营/平台运营口径） | 内部可直接完成 | 无 | merchant overview F-19 整改后 | — |

## P3 — 优化和后续增强

| ID | 工作项 | 类别 | 前置依赖 | 证据 | 备注 |
|---|---|---|---|---|---|
| P3-01 | 过时构建产物归档（约 460MB dist_pre_*/.next_pre_*） | 需创始人决策 | POLICY-004 不删历史备份 | F-37；du 统计 | 只确保启动入口引用正式 dist |
| P3-02 | SEC 编号冲突治理（治理语义 SEC-* vs 扫描规则 SEC-*） | 内部可直接完成 | 无 | POST_E 审计发现 | 拆分 SCAN-SEC-* / GOV-SEC-* |
| P3-03 | Swagger 描述陈旧、merchant overview 静态清单 | 内部可直接完成 | 无 | functional audit F-19/21 | 部分已整改 |
| P3-04 | Quote Access A4 未实现（设计由原子创建替代） | 内部可直接完成 | 不改冻结语义 | F-22 | 仅登记 |

## 统计汇总

| 优先级 | 项数 | 内部可直接完成 | 需创始人决策 | 外部条件阻断 |
|---|---:|---:|---:|---:|
| P | 0 | 0 | 0 | 0 |
| 0 | 0 | 0 | 0 | 0 |
| P | 0 | 0 | 0 | 0 |
| 1 | 0 | 0 | 0 | 0 |
| P | 0 | 0 | 0 | 0 |
| 2 | 0 | 0 | 0 | 0 |
| P | 0 | 0 | 0 | 0 |
| 3 | 0 | 0 | 0 | 0 |
| **合计** | **37** | | | |