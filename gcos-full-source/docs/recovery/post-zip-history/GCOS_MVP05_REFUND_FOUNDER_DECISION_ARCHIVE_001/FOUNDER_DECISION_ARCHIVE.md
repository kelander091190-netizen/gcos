# Founder Decision Archive — DR-REF-001…013 正式批准归档

| 字段 | 内容 |
|---|---|
| 任务编号 | `GCOS-MVP05-REFUND-FOUNDER-DECISION-ARCHIVE-001` |
| 文档版本 | `ARCHIVE-1.0`（追加式，append-only） |
| 归档日期 | `2026-12-03` |
| 文件性质 | `FOUNDER DECISION ARCHIVE / ADR FORMALIZATION / DOCUMENTATION ONLY` |
| 批准来源 | 创始人于 2026-12-03 对 DR-REF-001…013 推荐决策组合的明确批准（任务书 `GCOS-MVP05-REFUND-FOUNDER-DECISION-ARCHIVE-001` 所载） |
| 决策状态 | `DR-REF-001…013: APPROVED` |
| 实施授权 | `PENDING — SEPARATE WRITTEN AUTHORIZATION REQUIRED` |
| 冻结豁免 | `NONE GRANTED`（除 ADR-REF-010 的**契约分层解释**，见 §4） |
| 签署处理 | 本任务未提供签名栏、签名人或签名图像；据书面批准归档，**不伪造签名、不代签、不补造签署信息** |
| 原始决策请求保留 | `GCOS_MVP05_REFUND_LIFECYCLE_DESIGN_AND_CHANGE_PROPOSAL_001/DECISION_REQUESTS.md` 不覆盖、不删除、不改写，SHA-256 `5c89eb8d0533b1431bbda1a31cffe20bc086ca86970215aea6e314635c644ff9` |

---

## 0. 官方状态

```text
FOUNDER DECISIONS DR-REF-001…013: APPROVED
ADR-REF-010 (PAY-008 / M1-A.2 CONFLICT): FORMALIZED — CONTRACT-LAYER RESOLUTION
REFUND IMPLEMENTATION AUTHORIZATION: PENDING (NOT GRANTED BY THIS ARCHIVE)
DATABASE / SQL / MIGRATION / RLS / ROLE CHANGES: NOT AUTHORIZED
PROVIDER / REAL FUNDS / SETTLEMENT / PAYOUT: NOT AUTHORIZED
DR-M1A2-002: REMAINS OPEN
PAY-SM: REMAINS FROZEN — NO REFUND TRANSITIONS ADDED
0001–0024 / V2 CONTROL SQL: UNCHANGED
COMMERCIAL RELEASE: NOT READY
```

**本归档只记录已批准的决策与契约解释。批准 ≠ 实施授权。** 任何源码、SQL、Migration 0025 执行、数据库角色/权限/RLS 变更、真实 Provider 接入或资金操作均需另行书面授权。

---

## 1. 批准依据

创始人于 `2026-12-03` 明确批准 DR-REF-001 至 DR-REF-013 的推荐决策组合，批准内容逐项列于 §3。依据来源为本任务书（授权依据一节）所载批准事实。

- 批准性质：决策层批准（业务规则、账务信任根、契约分层与实施边界）。
- 不存在本任务内的新的签署动作；若权威决策治理对 ADR-REF-010 的契约调整要求额外创始人签署，见 §4.6 阻断项，**本归档不自行代签**。
- 历史证据：全部原始设计文档、决策请求、上一轮验收报告保持原样，SHA 见 `HISTORY_PRESERVATION.md`。

---

## 2. 追加式归档原则（append-only）

1. 本文件及 `DR_REF_DECISION_STATUS.md`、`ADR_*.md` 一经写入不覆盖、不删除历史条目；修订以新版本文件 + 显式 `Supersedes` 关联实现。
2. 上一轮 `GCOS_MVP05_REFUND_LIFECYCLE_DESIGN_AND_CHANGE_PROPOSAL_001/` 目录整体作为**原始基线版本**保留，本目录的 6 份更新版规格均标注 `Supersedes` 与原始 SHA。
3. 决策状态从未决（OPEN）转为批准（APPROVED）的过程在 `DR_REF_DECISION_STATUS.md` 中保留前态与后态，不静默改写。
4. 不虚构、不重释、不扩大批准范围；批准的限定条件（如 DR-REF-006 的 24h 目标、DR-REF-009 的分开处理）按原文保留。

---

## 3. DR-REF-001…013 最终批准表

| 编号 | 决策项 | 批准结果 | 批准内容（原文要点） | 实施授权 |
|---|---|---|---|---|
| DR-REF-001 | 退款审批权限主体 | **A — APPROVED** | 仅平台审批退款；商户侧退款决策端点不开放 | PENDING |
| DR-REF-002 | 部分退款后权限语义 | **C — APPROVED** | **仅全额退款成功后**撤销全部 entitlement；部分退款不撤销 | PENDING |
| DR-REF-003 | PAY-SM 是否解禁 | **A — APPROVED** | 独立退款业务通道；**不修改 PAY-SM**、不解禁冻结退款事件 | PENDING |
| DR-REF-004 | Provider 通道 | **A — APPROVED** | v1 仅 Mock 退款；真实 Provider 未授权 | PENDING |
| DR-REF-005 | DR-M1A2-002 费用政策 | **保持 OPEN — APPROVED** | 不启用费用、佣金、收入确认或结算政策变更；DR-M1A2-002 不关闭 | PENDING |
| DR-REF-006 | UNKNOWN 恢复 | **APPROVED（带限定）** | 平台专属人员恢复；必须有权威证据及 SHA-256；**24 小时为处理目标，不自动改变状态** | PENDING |
| DR-REF-007 | 已下载文件 / presigned URL 限制 | **APPROVED（接受限制）** | 接受已下载文件不可收回、presigned URL 最长 900 秒有效；**不得虚假承诺远程收回** | PENDING |
| DR-REF-008 | 权威 V2 台账 | **A — APPROVED** | 维持现有权威 V2 Migration 控制源；**不修改冻结控制 SQL** | PENDING |
| DR-REF-009 | 撤销后反向冲回 | **APPROVED（本阶段不支持）** | 本阶段不支持自动反向冲回；entitlement 恢复与账务反向冲回**分开处理** | PENDING |
| DR-REF-010 | PAY-008 契约 | **A — APPROVED（附 ADR 解决方案）** | 复用 PAY-008；必须通过 ADR 解决其与冻结 M1-A.2"不实现退款"声明的冲突（见 §4 与 `ADR_REF_010.md`） | PENDING |
| DR-REF-011 | 累计退款额来源 | **A — APPROVED** | 服务端基于持久化退款记录计算累计额；**调用方只传 refundId，不接受 caller 提供的累计金额** | PENDING |
| DR-REF-012 | v1 policy 覆盖退款 | **A — APPROVED** | 退款强制经过 v1 posting policy；**禁止绕过 observation-only 规则** | PENDING |
| DR-REF-013 | 幂等/observation/evidence | **A — APPROVED** | 幂等纳入 evidence digest；同键不同证据→`EVENT_ID_CONFLICT`/`needs_review`；observation 记本次增量、累计额单独记录；补齐 reversal evidence | PENDING |

所有 13 项状态详细前后态见 `DR_REF_DECISION_STATUS.md`。

---

## 4. PAY-008 / M1-A.2 冲突的正式解决方案（DR-REF-010）

完整 ADR 见 `ADR_REF_010_PAY008_M1A2_CONFLICT.md`。摘要：

### 4.1 冲突事实（一手核对）
- `docs/07_OPENAPI_P0.yaml:326-341` 定义 `POST /orders/{orderId}/refund-requests`，`operationId: processPayment_008`（PAY-008），`RefundRequest={reason, amount}`，响应 202/422，带 `IdempotencyKey`。
- `docs/07_OPENAPI_P0.yaml` 头部自述 `P0 Contract (M0 design)`、`version: 0.1.0-m0`、**`NOT final: endpoints, fields, enums and errors must be completed before M1`**。
- `packages/contracts/openapi.m1a2.yaml:6-12` 声明 M1-A.2 是**独立子集契约**，"NOT a diff of the frozen M0 skeleton docs/07_OPENAPI_P0.yaml, which is unchanged"；"Explicitly NOT declared: refund schemas/APIs (DR-M1A2-002 OPEN)"。
- `packages/contracts/src/payment.ts:16-17`：`refund_*` 词汇仅用于表达冻结状态机词表；M1-A.2 不实现其 transitions/events/APIs。

### 4.2 解决方案（契约分层解释，非解冻）
1. PAY-008 存在于 **M0 骨架**（`docs/07`），该骨架本身标注 NOT final，不是 M1-A.2 冻结文件。
2. M1-A.2 冻结范围是**它自己的独立数据契约**（`openapi.m1a2.yaml` / `payment.ts`），其"不实现退款"声明仅约束 M1-A.2 阶段范围，不覆盖 M0 骨架中的 PAY-008。
3. 因此**启用 PAY-008 = 在 M0 骨架层启用一个既有端点定义，走独立退款业务通道**；不修改、不解冻 M1-A.2 文件，不在 PAY-SM 增加退款状态转换。
4. 请求进入独立退款业务状态机：PAY-008 只做**退款申请受理**（202 → `REQUESTED`），后续 `UNDER_REVIEW/APPROVED/PROCESSING/SUCCEEDED/...` 由退款业务状态机与平台审批驱动，与 PAY-SM 完全解耦。
5. 原始冻结文件（M1-A.2、`payment.ts`、`payment-state-machine.ts`）**保持原样，不直接修改冻结历史文档**。

### 4.3 阻断项（如需额外签署）
若权威决策治理要求对 ADR-REF-010 的契约调整执行额外的创始人签署动作，本归档**列为阻断项**，不自行代签、不宣称已完成；须获明确签署后才可将 ADR 从 `FORMALIZED` 升级为 `SIGNED`。

---

## 5. 归档边界重申

- DR-M1A2-002 继续 OPEN（DR-REF-005）。
- 不启用真实 Provider（DR-REF-004）；不改变真实资金/退款/结算/Payout 政策。
- PAY-SM / PAY-EI 冻结语义不变（DR-REF-003/010）。
- 0001–0024、权威 V2 控制 SQL 不改（DR-REF-008）。
- 本任务不执行 Migration 0025、不连库/SQL、不改角色/权限/RLS、不实施退款 API/表/revoke 源码。

## 6. 结论

本归档将创始人 2026-12-03 批准的 DR-REF-001…013 正式记录为 APPROVED，并完成 PAY-008/M1-A.2 冲突的契约层 ADR 解决方案。实施仍待下一阶段书面授权。
