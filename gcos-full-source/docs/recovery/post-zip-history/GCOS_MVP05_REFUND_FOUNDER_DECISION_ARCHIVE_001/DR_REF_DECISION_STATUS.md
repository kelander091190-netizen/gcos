# DR-REF Decision Status Register — GCOS-MVP05-REFUND-FOUNDER-DECISION-ARCHIVE-001

生成时间：2026-12-03
性质：决策状态正式更新（OPEN → APPROVED），**保留前态与后态，不静默覆盖**。
权威依据：`FOUNDER_DECISION_ARCHIVE.md` §1 批准依据。

## 状态枚举
- `OPEN`：待裁定（上一轮 `DECISION_REQUESTS.md` 中的状态）
- `APPROVED`：创始人已批准（本归档后态）
- `PENDING IMPLEMENTATION`：已批准但实施待单独授权

## 逐项状态（前态 → 后态）

| 编号 | 前态 | 后态 | 批准选项 | 关键限定（原文保留） | 实施授权 |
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
| DR-REF-010 | OPEN | **APPROVED（附 ADR）** | A | 复用 PAY-008；ADR-REF-010 解决与 M1-A.2 冲突；契约分层解释，非解冻 | PENDING |
| DR-REF-011 | OPEN | **APPROVED** | A | 服务端基于持久化退款记录计算累计额；调用方只传 refundId | PENDING |
| DR-REF-012 | OPEN | **APPROVED** | A | 退款强制 v1 posting policy，禁止绕过 observation-only | PENDING |
| DR-REF-013 | OPEN | **APPROVED** | A | 幂等纳入 digest；同键不同证据→EVENT_ID_CONFLICT/needs_review；observation 记增量、累计单独记录；补 reversal evidence | PENDING |

## 与原推荐的一致性核对

| 编号 | 上一轮设计默认 | 批准结果 | 一致性 |
|---|---|---|---|
| 001 | A（仅平台） | A | ✓ |
| 002 | A（任何成功退款均撤销） | C（仅全额成功才撤销） | **批准覆盖原默认**，规格按 C 更新 |
| 003 | A（独立通道） | A | ✓ |
| 004 | A（仅 Mock） | A | ✓ |
| 005 | 不关闭 DR-M1A2-002 | 保持 OPEN | ✓ |
| 006 | 仅平台 + evidence，无 SLA 数值 | 平台专属 + SHA-256 + 24h 目标 | 批准增补 24h 目标，规格更新 |
| 007 | 明示限制，不改代码收回 | 接受限制 + 禁止虚假承诺 | ✓（强化禁止虚假承诺） |
| 008 | A（维持现状） | A | ✓ |
| 009 | 未设计反向冲回 | 本阶段不支持 + 分开处理 | ✓（明确分开处理） |
| 010 | 倾向 A（复用 PAY-008） | A + ADR | ✓（ADR 已形成） |
| 011 | A（服务端 SUM） | A | ✓ |
| 012 | A（强制 v1 policy） | A | ✓ |
| 013 | A（扩展 digest） | A | ✓ |

说明：仅 DR-REF-002 的批准选项（C）与上一轮设计默认（A）不同——**以批准为准**，所有更新版规格已按 C 重写（部分退款不撤销 entitlement，仅全额退款成功触发全部 revoke）。DR-REF-006 的 24h 为目标非 SLA 承诺，且不自动改变状态。

## 声明

`DR REF STATUS: ALL 13 APPROVED / IMPLEMENTATION PENDING`
本状态更新不代表退款业务已实现，不代表获得数据库操作授权。
