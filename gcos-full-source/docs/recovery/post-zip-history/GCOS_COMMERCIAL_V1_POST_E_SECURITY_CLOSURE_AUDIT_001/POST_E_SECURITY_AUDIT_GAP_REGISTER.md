# Post-E 安全闭环审计缺口登记表

任务编号：`GCOS-COMMERCIAL-V1-POST-E-SECURITY-CLOSURE-AUDIT-001`  
登记时间：2026-12-05  
状态定义：所有缺口均为 `OPEN / NOT REPAIRED`。本轮审计没有实施修复。  
类型定义：`ENGINEERING` 工程实现缺口、`EXTERNAL` 外部依赖/合同/运行环境缺失、`GOVERNANCE` 治理与流程缺口、`TEST_DEBT` 测试证据债务。

---

## 1. P0 缺口

| Gap ID | SEC | 严重度 | 类型 | 缺口 | 证据 | 影响 | 建议修复 | 依赖 | 状态 |
|---|---|---:|---|---|---|---|---|---|---|
| GAP-P0-01 | SEC-11 | P0 | GOVERNANCE | 不存在可执行的 M8 Go/No-Go 上线证据门禁。 | `RELEASE_ACCEPTANCE_POLICY.md:39-87,119-123`；`.github/workflows/ci.yml:20-34`；E `FINAL_DELIVERY_REPORT.md:72-77`。 | F/G/H 无合法进入条件；不能证明浏览器验收、Git commit/tag、真实集成、创始人签核。 | 建立唯一 M8 清单与签核记录；CI 与制度对齐；补齐浏览器 E2E、Git tag、verify:baseline manifest。 | 阶段 0 治理编号；创始人任务授权。 | OPEN |
| GAP-P0-02 | SEC-07 | P0 | ENGINEERING | Webhook 无 Provider 签名验证、时间窗、防重放和 secret 轮换。 | `payment-internal.controller.ts:10-13,47-57`；`webhook.ts:2-3,24-43`；`AGENTS.md:31`。 | 真实 Provider 上线后，内部 token 无法证明事件来自 Provider，存在伪造事件风险。 | 实现 Provider 原生验签、timestamp tolerance、event id 去重、密钥版本与轮换、失败隔离。 | 真实 Provider 合同/官方文档；独立授权；POLICY-004 前置完整备份。 | OPEN |
| GAP-P0-03 | SEC-03 | P0 | ENGINEERING | Capability Registry 和全入口强制执行不存在。 | `PRD_LEDGER_RELEVANT_EXTRACT.txt:86-98,130-138,765-774,819-831`；apps/packages 检索无实现；`.env.example:40-41` 无消费点。 | B 路径关闭只靠代码缺席；无法证明任何入口对未批准能力 fail-closed。 | 建立 capability registry、证据引用与审批状态；所有支付/退款/Webhook/结算入口强制查询。 | Provider 合同与 capability 证据；SEC-04 状态模型。 | OPEN |
| GAP-P0-04 | SEC-02 + SEC-10 | P0（条件性） | ENGINEERING | `resolveUnknown` 缺少 Binding 权威核验即可设置 `GCOS_CASH_CLEARING`。 | `refund.service.ts:389-418`；当前尚无真实资金故不是已实现资金损失。 | Mock 范围内无真实资金影响；真实资金接入后可成为高危资金状态误判。 | UNKNOWN 解决必须读取订单 Binding/Provider 权威证据，校验租户、订单、金额、币种和摘要。 | SEC-02 Provider retrieve；E Binding 模型；独立授权。 | OPEN |

---

## 2. P1 缺口

| Gap ID | SEC | 严重度 | 类型 | 缺口 | 证据 | 影响 | 建议修复 | 依赖 | 状态 |
|---|---|---:|---|---|---|---|---|---|---|
| GAP-P1-01 | SEC-02 | P1 | ENGINEERING | 无真实 Provider retrieve/query adapter；本地快照被标为 `is_authoritative: true`。 | `payment-intake.service.ts:249-267`；`order-expected-evidence.provider.ts:32-56`；PRD 摘录 `:169`。 | UNKNOWN/conflict 无法基于 Provider 权威状态恢复。 | 增加 Provider adapter retrieve；明确本地证据与权威证据分层；UNKNOWN 保持冻结直到权威回查。 | Provider API 授权；SEC-07 验签。 | OPEN |
| GAP-P1-02 | SEC-04 | P1 | ENGINEERING | 内存 KYB 与 0026 `merchant_review` 双轨；Provider onboarding/capability 状态缺失。 | `identity.service.ts:63-69,567-570`；`identity.repository.ts:110-114`；`0026_commercial_v1_operations.sql:76-107`；PRD 摘录 `:825,831`。 | KYB 决策无法证明持久化与权威一致性；无法与 Provider 启用状态独立 fail-closed。 | 统一 KYB 权威源；新增 Provider onboarding/capability 独立状态；支付资格读取双状态。 | POLICY-004 备份；数据库实施授权。 | OPEN |
| GAP-P1-03 | SEC-05 | P1 | ENGINEERING | `PROVIDER_MODE`/`B_PATH_ENABLED` 无运行时消费；Webhook/退款入口无统一环境 gate。 | `.env.example:39-41`；apps 源码检索；`payment-internal.controller.ts`；`refund.service.ts`。 | Mock/Live 隔离依赖代码缺席和人工流程，不是运行时强制。 | 建立单一 runtime mode guard，覆盖订单、支付接入、Webhook、退款、结算展示。 | Capability registry；M8 gate 定义。 | OPEN |
| GAP-P1-04 | SEC-06 | P1 | GOVERNANCE + ENGINEERING | Provider 字段映射、枚举冻结和状态变更管理缺失；Webhook 枚举仍是候选。 | `webhook.ts:24-43`；PRD 摘录 `:52-69,106-120`。 | 未来接入真实 Provider 时，字段/状态可能被臆测或漂移。 | 建立字段注册表、source doc、API version、scope、枚举审批与变更记录。 | Provider 官方文档；创始人裁决。 | OPEN |
| GAP-P1-05 | SEC-08 | P1 | ENGINEERING | 对账服务未接线；无 adapter、导入作业、差异检测、人工调查 UI。 | `reconciliation.service.ts:4-15`；`financial-ledger.module.ts:17-50`；源码检索。 | Provider 报表与 API/Webhook 无法三源互校，差异无法人工处理。 | 注册服务与 port adapter；实现 batch import、hash、差异 case、人工审批 UI。 | Provider settlement report 授权；SEC-02。 | OPEN |
| GAP-P1-06 | SEC-09 | P1 | EXTERNAL + GOVERNANCE | Live Capability 审批证据链只有 PRD 设计，无合同/官方文档/审批记录绑定。 | PRD 摘录 `:86-98,185,196`；源码无 registry。 | H 阶段无法证明 Live capability 已获批准。 | 建立 capability_id → evidence_refs → approver → decision → version 的不可变证据链。 | Provider 合同；创始人审批。 | OPEN |
| GAP-P1-07 | SEC-10 | P1（局部 P0） | GOVERNANCE | AI Agent 修改资金和安全 MUST 规则没有机器强制治理。 | `AGENTS.md:12-46`；`RELEASE_ACCEPTANCE_POLICY.md:119-123`；源码无 MUST registry。 | 当前依赖流程约束；真实资金化后可能绕过安全不变量。 | 建立 MUST 规则哈希清单、变更审批、冻结门禁与 Agent 权限边界。 | M8 gate；创始人授权。 | OPEN |
| GAP-P1-08 | 全局 | P1 | GOVERNANCE | `SEC-09/10/11` 编号语义冲突。 | `CLOSURE_B5_B9_IMPLEMENTATION_ACCEPTANCE_REV3.md:148-160`。 | 下游静态检查可能把治理 SEC-09/10/11 错配到 pgpass 扫描规则。 | 为两套规则分配独立命名空间，例如 `SCAN-SEC-*` 与 `GOV-SEC-*`；更新索引。 | 文档治理授权。 | OPEN |

---

## 3. P2 缺口

| Gap ID | SEC | 严重度 | 类型 | 缺口 | 证据 | 影响 | 建议修复 | 依赖 | 状态 |
|---|---|---:|---|---|---|---|---|---|---|
| GAP-P2-01 | SEC-11 | P2 | TEST_DEBT | 全仓 lint 3 个历史错误、format:check 大量历史告警。 | E `FINAL_DELIVERY_REPORT.md:72-76`。 | CI 无法干净 PASS；可能掩盖新错误。 | 单独授权历史债务清理，不混入本审计修复。 | 独立代码变更授权。 | OPEN |
| GAP-P2-02 | SEC-11 | P2 | ENGINEERING | `verify:baseline` 因 `GCOS_M0_BASELINE_MANIFEST.md` 缺失无法执行。 | E `FINAL_DELIVERY_REPORT.md:76`；`.github/workflows/ci.yml:21`。 | 发布制度要求的基线校验不可验证。 | 重建权威 baseline manifest 并纳入 CI。 | 基线授权。 | OPEN |
| GAP-P2-03 | SEC-11 | P2 | TEST_DEBT | 页面级 E2E / 真实浏览器验收证据缺失。 | `COMMERCIAL_GAP_MATRIX.md:91`；E 报告 `:72-77`。 | 无法证明主要用户流程真实可用。 | 建立最小买家下单、商户查看、平台处置 E2E 与截图/录屏归档。 | M8 gate；浏览器环境。 | OPEN |

---

## 4. 已通过但需条件复验的项目

| 项目 | 当前判定 | 复验触发条件 |
|---|---|---|
| SEC-01 Ledger/商户资金展示隔离 | PASS | 接入真实 Provider settlement/payout 展示、余额或钱包能力时。 |
| E Binding PG16 12/12 | PASS（E 范围） | 0027 之后的 Migration 改变 binding/refund 链路时。 |
| `mockPaymentAllowed()` 订单路径 | PASS（当前范围） | 新增支付/退款/Webhook 入口或引入 Live provider 时。 |

---

## 5. 关闭标准

任何缺口关闭必须同时满足：

1. 有明确创始人实施授权。
2. 代码变更前按 POLICY-004 创建并验证正式完整备份。
3. 修改后提供源码 diff、定向测试和全量回归证据。
4. 涉及数据库时提供隔离 PG16 Migration 生命周期与 fail-closed 证据。
5. 涉及 Provider 时提供官方文档/合同来源与只读核验，不得虚构字段或能力。
6. 由独立复审确认后更新本登记表；不得由实施者自行标记 PASS。

---

## 6. 当前登记汇总

```text
P0 OPEN: 4
P1 OPEN: 8
P2 OPEN: 3
TOTAL OPEN: 15
REPAIRED IN THIS AUDIT: 0
F/G/H STATUS: BLOCKED
COMMERCIAL RELEASE STATUS: NOT READY
```
