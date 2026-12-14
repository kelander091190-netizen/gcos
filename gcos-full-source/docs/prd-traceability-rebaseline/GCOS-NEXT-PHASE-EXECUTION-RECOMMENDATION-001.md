# GCOS-NEXT-PHASE-EXECUTION-RECOMMENDATION-001

任务：`GCOS-PRD-POST-PHASE123-TRACEABILITY-REBASELINE-001`　基线：PRD v2.2 FULL（唯一）　性质：只读建议
配套：`GCOS-PRD-CURRENT-TRACEABILITY-MATRIX-001`、`GCOS-PRD-POST-PHASE123-COMPLETION-REPORT-001`、`GCOS-PHASE123-REQUIREMENT-MAPPING-REPORT-001`、`GCOS-REMAINING-WORK-AND-DEPENDENCY-REGISTER-001`

---

## 0. 唯一推荐方案（不拆成大量重复审批的小任务）

```text
下一阶段 = 一个综合工作包：
  GCOS-PHASE-4-COMMERCIAL-GATE-UNBLOCKING-001
  目标：解除「商业可用硬 Gate」，把 P0 内部缺口收敛到可验证，
        同时一次性提交全部创始人决策项供裁决。
  内部工作（本包授权后执行） + 外部硬 Gate（仅准备材料, 不擅自接入）
  不重复 Phase1/2/3 已验收成果；不改任何冻结语义。
COMMERCIAL_RELEASE: 仍 NOT READY, 直到 LTP + corridor + Provider 全部闭合。
```

**为什么是一个包而不是多个**：所有 P0 剩余项（账户安全收尾、运行态补齐、平台角色配置、Outbox 接线）共享同一隔离 PG16 环境与同一批创始人决策；拆分会导致重复备份、重复环境准备与重复审批。合并为一个综合包，按 4 条工作流内部并行，一次授权、一次验收。

---

## 1. 当前基线速览（分口径，来自统计报告）

| 口径 | A | B | C | D | E | F | G | 合计 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 136 标准需求 | 52 | 34 | 18 | 1 | 20 | 3 | 8 | 136 |
| 28 附录项 | 3 | 0 | 1 | 7 | 7 | 2 | 8 | 28 |
| v2.2 补充 27 项 | 9 | 8 | 3 | 0 | 7 | 0 | 0 | 27 |

- 136 项 A 类 38.2%（原 37.5%，本期 +1）；已实现(A+B+C+D) 77.2%。
- **商业硬 Gate 全部未启动**：Mock E2E PASS；LTP / Commercial Pilot Exit / corridor 决策 NOT_STARTED / NOT_DONE。

---

## 2. 真正阻碍商业可用的事项（按阻断强度排序）

| # | 阻断项 | 类型 | 关联 ID | 为何是硬 Gate |
|---|---|---|---|---|
| 1 | 首发 corridor 七字段未决策 | 创始人决策（最高） | V22-0.5, GEO-001/003/004/005 | 未决则 Live 一律 fail-closed，不得签支付/商户资金协议（PRD 0.5） |
| 2 | 真实 Provider 合同/API/Webhook 验签/权威 Retrieve | 外部合同 | PAY-006, PAY-013, ADM-004, PMF-005/006 | P0-A 无法无保留关闭；真实资金事件不可信 |
| 3 | LTP 真交易证明 + Commercial Pilot Exit | 外部资金/运营 | V22-0.4, 附录M | 商业闭环不可替代证据；Mock 不得冒充 |
| 4 | 账户安全收尾（强制 MFA 映射、邮件投递、邮箱变更） | 内部+决策 | AUTH-002/004/005, V22-B2-1 | 平台高权限身份无强制 MFA；真实邮件未接 |
| 5 | 真实 KYC/KYB + 法律税务合规 | 外部资质 | ONB-003, GEO-001/003/004/005 | 无真实 Provider onboarding 与 corridor 合规意见 |
| 6 | 三方对账 Platform Scope + 退款新数据端到端 | 内部环境 | FIN-003/006, PAY-008, FEE-006 | 隔离集群缺可登录平台财务角色；退款无新数据链验收 |

**结论**：即使把 136 项内部功能全部做到 A，只要 #1/#2/#3/#5 未解除，GCOS 仍不可商业发布。内部工作与硬 Gate 必须并行推进，而非等内部做完再启动外部。

---

## 3. 下一阶段工作包：GCOS-PHASE-4-COMMERCIAL-GATE-UNBLOCKING-001

### 工作流 A — 创始人决策包（先提交，一次裁决）
一次性提交以下决策项，附已完成的调查材料，不重复索要：
1. 首发 corridor 七字段（PRD 0.5 表）——V22-0.5 / GEO 系列；
2. AUTH-004 平台强制 MFA 的 platform_user↔app_user 身份映射（已有 `AUTH004_PLATFORM_MFA_IDENTITY_MAPPING_INVESTIGATION.md`，推荐方案 A+C 阈值，未代决）；
3. restricted 类别存量交易政策（PRD 未定义 restricted 具体行为，现实现"拒新发布/许存量结账"，需裁决是否延续）；
4. AUTH-008 数据导出/关闭的法定保留规则边界；
5. SUB/USAGE 按 PRD 0.3"按量计费降级"口径澄清；
6. API→PG Outbox enqueue 接线的单独授权（本任务书禁止擅自接线）；
7. F-35/F-36/Registry/M0 Manifest 治理授权。

### 工作流 B — 内部 B→A 运行态验收（可与 A/C/D 并行）
把已有实现的 B 类用隔离 PG16 + 浏览器 E2E 补齐为可验收：
- ONB-002/005 审核申诉运行态；ORD-005 履约 PG16；FIN-004 审批流；
- SUP-001~003 工单 SLA；ADM-002 KYB 桥接；ADM-005 风控 case/rule；
- FILE-003 ClamAV Worker 运行态核实（需环境）；OPS-004 恢复演练；
- AUTH-006 邮箱变更验证；SEC-002 既有写路径 CSRF 前端 wiring。
验收标准：每项达到 A 定义（实现+集成+运行态+验收证据齐备），隔离 PG16 证据标注为隔离环境。

### 工作流 C — 内部 C/E 功能缺口补齐（可与 A/B/D 并行）
- NOT-002：API→PG Outbox enqueue（**需工作流 A 第 6 项授权后**），并给 `ops_outbox_entry` 启用 RLS/FORCE RLS，补公开店铺类别纵深防御过滤；
- AUTH-008（**需决策后**）：数据导出/账户关闭；
- SEC-006 身份资料受控导出；OPS-001/002 Health ready 真实依赖探针（消除 Phase3 观察到的 skipped 假阳性）；
- V22 补充条款中的 C/E 项：B2 账户合并/Owner 转移、C1 slug 冷却、C3 委托表单 Schema、D1 版本不可变、F1 通知保留、H4 OpenAPI 契约门禁。
验收标准：补齐明确功能缺口，对应需求从 C/E 至少推进到 B。

### 工作流 D — 外部 Gate 准备材料（仅准备, 不擅自接入）
- 整理 Provider 合同/API 字段清单与 Webhook 签名文档需求（PAY-006/013、PMF-005/006、ADM-004）；
- 准备 LTP Runbook 与 corridor 资金归属三方对账模板（附录M）；
- 准备 ClamAV/MinIO/邮件 Provider 的受控测试环境申请。
**边界**：本工作流只产出材料与申请，不接真实 Provider、不发起真实资金、不连生产。

---

## 4. 明确不做（延续冻结边界）

- 不改 PAY-SM / PAY-EI / Ledger v1 / Refund R2 / Buyer Checkout / D-7 / FeeLine ZERO_HASH / ONB-004 现有 fail-closed 语义；
- 不建 GCOS 商户钱包、代收代付、可提现余额；
- 不连生产库、不执行生产 Migration、不接真实 Provider、不发起真实资金；
- 不擅自决定 restricted 政策、不擅自做 API→PG Outbox 接线；
- 不为完成率放宽任何验收标准，不把 Mock/隔离测试冒充真实商业能力。

---

## 5. 本工作包的验收标准（Phase-4 Exit）

```text
DECISION_PACKAGE_SUBMITTED:    YES(7项决策一次提交, 不代决)
B_TO_A_ITEMS_VERIFIED:         逐项隔离PG16/浏览器E2E证据, 未达A不强行升
C_E_GAPS_CLOSED_OR_AUTHORIZED: 缺口补齐或明确授权延后
OPS_OUTBOX_RLS:                ENABLED(若获接线授权)
HEALTH_READY_PROBE:            REAL(无skipped假阳性)
FROZEN_BOUNDARY:               PRESERVED
FULL_TEST/TYPECHECK/LINT/BUILD: PASS
COMMERCIAL_RELEASE:            NOT READY(除非corridor+Provider+LTP全部闭合)
```

---

## 6. 不建议的做法（避免浪费）

- 不建议先做 SUB/USAGE/FX/Payout 全量开发再谈 corridor——这些在 corridor 未决时无法验收，且 PRD 0.3 已降级；
- 不建议为提升 A 类百分比而把 B 类批量改标 A——统计报告百分比由矩阵自动复算，任何改标必须附证据；
- 不建议拆分 7 项决策为 7 次审批——一次决策包裁决更符合"综合优先级方案"要求；
- 不建议重复 Phase1/2/3 已验收的 13 项状态变化（见统计报告 §状态变化逐项）。

---

## 附：唯一推荐执行路径

```text
提交决策包(工作流A)
   ├─并行→ 内部B→A运行态验收(工作流B)
   ├─并行→ 内部C/E缺口补齐(工作流C, 接线类待A授权)
   └─并行→ 外部Gate材料准备(工作流D, 不接入)
        ↓
   一次集中验收 → Phase-4 Exit → 视决策结果进入 LTP 准备
```
