# DR-REF Decision Status Register — G0 Signed Update

生成时间：2026-12-03  
性质：决策状态与 ADR 签署状态更新版；保留前态与后态，不静默覆盖。  
Supersedes：`GCOS_MVP05_REFUND_FOUNDER_DECISION_ARCHIVE_001/DR_REF_DECISION_STATUS.md`，SHA-256 `9b5382859cdf62ba377c8db65ba1018be78e58ba93e70402cf7572f0fd1f2396`  
权威依据：`FOUNDER_DECISION_ARCHIVE_G0_ADDENDUM.md` + `G0_SIGNATURE_EVIDENCE.md`

## 状态枚举

- `OPEN`：待裁定（上一轮 `DECISION_REQUESTS.md` 中的状态）
- `APPROVED`：创始人已批准
- `PENDING IMPLEMENTATION`：已批准但实施待单独授权
- `SIGNED`：ADR 已具备正式签署依据（仅指 ADR-REF-010）

## 逐项状态（前态 → G0 后态）

| 编号 | 前态 | G0 后态 | 批准选项 | 关键限定（原文保留） | 实施授权 |
|---|---|---|---|---|---|
| DR-REF-001 | OPEN | **APPROVED** | A | 仅平台审批退款 | PENDING |
| DR-REF-002 | OPEN | **APPROVED** | C | 仅全额退款成功后撤销全部 entitlement；部分退款不撤销 | PENDING |
| DR-REF-003 | OPEN | **APPROVED** | A | 独立退款业务通道，不修改 PAY-SM | PENDING |
| DR-REF-004 | OPEN | **APPROVED** | A | v1 仅 Mock 退款 | PENDING |
| DR-REF-005 | OPEN | **APPROVED（保持 OPEN 的政策契约）** | — | DR-M1A2-002 保持 OPEN，不启用费用/佣金/收入确认/结算政策变更 | PENDING |
| DR-REF-006 | OPEN | **APPROVED（带限定）** | — | 平台专属人员恢复；权威证据 + SHA-256；24h 为处理目标，不自动改变状态 | PENDING |
| DR-REF-007 | OPEN | **APPROVED（接受限制）** | — | 接受已下载文件不可收回、presigned URL ≤900s；不得虚假承诺远程收回 | PENDING |
| DR-REF-008 | OPEN | **APPROVED** | A | 维持现有权威 V2 Migration 控制源，不修改冻结控制 SQL | PENDING |
| DR-REF-009 | OPEN | **APPROVED（本阶段不支持）** | — | 不支持自动反向冲回；entitlement 恢复与账务反向冲回分开处理 | PENDING |
| DR-REF-010 | OPEN | **APPROVED + ADR-REF-010 SIGNED** | A | 复用 PAY-008；ADR-REF-010 解决与 M1-A.2 冲突；契约分层解释，非解冻；`BLOCKER-ADR-REF-010-SIGNOFF` 已解除 | PENDING |
| DR-REF-011 | OPEN | **APPROVED** | A | 服务端基于持久化退款记录计算累计额；调用方只传 refundId | PENDING |
| DR-REF-012 | OPEN | **APPROVED** | A | 退款强制 v1 posting policy，禁止绕过 observation-only | PENDING |
| DR-REF-013 | OPEN | **APPROVED** | A | 幂等纳入 digest；同键不同证据→EVENT_ID_CONFLICT/needs_review；observation 记增量、累计单独记录；补 reversal evidence | PENDING |

## DR-REF-010 签署依据索引

| 依据 | 内容 |
|---|---|
| 已批准决策 | DR-REF-010 = A；见原 `FOUNDER_DECISION_ARCHIVE.md` §3、§4 |
| 本次创始人确认 | 2026-12-03 明确确认“DR-REF-010 的创始人批准即构成 ADR-REF-010 的正式签署依据，无需额外重复签署” |
| 原 ADR | `ADR_REF_010_PAY008_M1A2_CONFLICT.md`，SHA-256 `6c89872bd2de7d5ab862a86eb60c750a1fea2c76531f23395ad448dc010ac5b5` |
| SIGNED 更新版 ADR | `ADR_REF_010_PAY008_M1A2_CONFLICT_SIGNED.md`，SHA-256 `456251010726beb8d86dda87c0015d72bb735a41329ffde503040b96fb403cfa` |
| 阻断项 | `BLOCKER-ADR-REF-010-SIGNOFF`: `RESOLVED / CLOSED` |

## 与原推荐的一致性核对

| 编号 | 上一轮设计默认 | 批准结果 | 一致性 |
|---|---|---|---|
| 001 | A（仅平台） | A | ✓ |
| 002 | A（任何成功退款均撤销） | C（仅全额成功才撤销） | 批准覆盖原默认，规格按 C 更新 |
| 003 | A（独立通道） | A | ✓ |
| 004 | A（仅 Mock） | A | ✓ |
| 005 | 不关闭 DR-M1A2-002 | 保持 OPEN | ✓ |
| 006 | 仅平台 + evidence，无 SLA 数值 | 平台专属 + SHA-256 + 24h 目标 | 批准增补 24h 目标，规格更新 |
| 007 | 明示限制，不改代码收回 | 接受限制 + 禁止虚假承诺 | ✓ |
| 008 | A（维持现状） | A | ✓ |
| 009 | 未设计反向冲回 | 本阶段不支持 + 分开处理 | ✓ |
| 010 | 倾向 A（复用 PAY-008） | A + ADR SIGNED | ✓ |
| 011 | A（服务端 SUM） | A | ✓ |
| 012 | A（强制 v1 policy） | A | ✓ |
| 013 | A（扩展 digest） | A | ✓ |

## 声明

```text
DR REF STATUS: ALL 13 APPROVED / ALL IMPLEMENTATION PENDING
ADR-REF-010: SIGNED
BLOCKER-ADR-REF-010-SIGNOFF: RESOLVED / CLOSED
```

本状态更新不代表退款业务已实现，不代表获得 R1/R2、数据库或资金操作授权。
