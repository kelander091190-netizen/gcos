# Refund Decision Implementation Baseline — G0 Signed Update

生成时间：2026-12-03  
性质：**实施规格基线（IMPLEMENTATION SPEC BASELINE）**。记录创始人已批准决策如何逐条转为实施约束。  
状态：`SPEC COMPLETE / ADR-REF-010 SIGNED / R1-R2 IMPLEMENTATION AUTHORIZATION PENDING`  
Supersedes：`GCOS_MVP05_REFUND_FOUNDER_DECISION_ARCHIVE_001/REFUND_DECISION_IMPLEMENTATION_BASELINE.md`，SHA-256 `67c75ccaa0e35d1d19af09d22eac6f4281ed6ab21f1abe5581d07c4ebe8af655`

## 0. 权威依据与边界

- 决策权威：`FOUNDER_DECISION_ARCHIVE.md`（DR-REF-001…013 全部 APPROVED）；`DR_REF_DECISION_STATUS.md`（前态 OPEN → 后态 APPROVED）；本目录 `FOUNDER_DECISION_ARCHIVE_G0_ADDENDUM.md` 与 `DR_REF_DECISION_STATUS_G0.md`。
- 契约冲突解决：`ADR_REF_010_PAY008_M1A2_CONFLICT_SIGNED.md`（**SIGNED**，契约分层，非解冻）。
- ADR-REF-010 原阻断项 `BLOCKER-ADR-REF-010-SIGNOFF`：`RESOLVED / CLOSED`。
- 本基线落实任务书全部技术约束，逐条如下（§1–§14）。
- 本基线不授权 R1/R2 实施；源码、SQL、Migration、数据库、Provider、资金操作均需下一阶段书面授权。

## 1. PROCESSING 与 UNKNOWN 占用可退款额度
- 可退余额 = 订单商品金额 − Σ(退款中/成功/已批准额度)；**PROCESSING 与 UNKNOWN 均计入占用**。
- 禁止因 UNKNOWN 超时或 PROCESSING 停滞自动释放额度；释放仅在可信终局（SUCCEEDED 转实际累计 / FAILED 带可信证据 / REJECTED / CANCELLED）。
- 依据：DR-REF-006 + 状态机 §5 + 业务规则 R-REF-25。

## 2. 退款额度服务端在可信事务边界内计算与锁定
- 累计额与可退余额由服务端基于持久化退款记录计算（DR-REF-011=A）；`SELECT ... FOR UPDATE` 锁定同一 order_item 的退款行集合；事务边界内 CAS + generation 乐观锁。
- **调用方只传 `refundId`，不接受 caller 提供累计金额/accepted cumulative**。`PostRefundSucceededInput.cumulativeRefundMinor` 由服务端派生覆盖。
- 锁序固定：`refund_request 行锁 → transition → audit`，与 0024 账务锁序（reversal_state→event→journal）不交叉持有（跨模块 outbox）。

## 3. FAILED 仅在可信失败证据后释放额度
- `FAILED` 终局必须携带可信失败证据（Provider 权威失败回执或 Mock 明确失败事实）及 SHA-256，写不可变审计后才释放额度。
- 无证据的“失败”不得释放；不得自动重试（DR-REF-006 fail-closed 精神）。

## 4. 重复退款不重复 Journal、不重复撤销
- 申请幂等 `UNIQUE(tenant_id, order_item_id, idempotency_key)`；确认幂等复用 `refund-succeeded` scope，键与退款单同源。
- 重复确认 → `DUPLICATE_NOOP` + 首次 journalId，不写第二个 journal。
- revoke 幂等 `UPDATE ... WHERE status='active'`，0 行视为已撤销，不产生第二条撤销/审计。

## 5. 同键不同 evidence digest 必须隔离
- 幂等键纳入 `evidence_sha256`（DR-REF-013=A）；同键不同 digest → `EVENT_ID_CONFLICT` / `needs_review`，保留首次摘要，告警，不返回 DUPLICATE_NOOP（对齐 PAY-EI DEC-003-1）。
- 证据冲突不产生账务、不产生履约信号、不撤销权限。

## 6. 部分退款不撤销全部 entitlement
- 部分退款成功：`is_full_refund=false` → 不创建 revoke task，`delivery_entitlement.status` 保持 active。
- 禁止“按比例降级”或“部分即全撤”（DR-REF-002=C）。

## 7. 全额退款成功才触发全部 entitlement revoke
- 全额退款（金额=商品金额且累计达 P0）`SUCCEEDED` → 创建 revoke task → `status='revoked'`。
- 触发点在 SUCCEEDED 之后，不在 APPROVED/PROCESSING（钱未退先断权禁止）。

## 8. 退款资金状态、业务状态、账务状态分别表达
- 资金状态（Mock 执行结果 / Provider 权威事实）、业务状态（9 状态状态机）、账务状态（PostingResult kind: POSTED/OBSERVED_ONLY/DUPLICATE_NOOP/REVERSAL_LIMIT_EXCEEDED/NEEDS_REVIEW 等）三套独立字段，禁止互相替代或合并。
- 独立通道（DR-REF-003=A），PAY-SM 不参与退款；PAY-008 仅受理进入 REQUESTED。

## 9. v1 policy 必须阻止未获批准的费用冲回
- 退款路径强制调用 `resolveV1PostingPolicy`（DR-REF-012=A）；DR-M1A2-002 保持 OPEN（DR-REF-005），v1 零费用 observation-only。
- 带费用 quote + confirmed 的退款不得绕过 policy 直接 post REAL journal。

## 10. observation 记增量、累计独立审计
- 退款 observation 的 `amountMinor` 记**本次退款增量**（DR-REF-013=A，修正原 posting.service.ts:213 记累计值的实现）。
- 累计金额作为独立审计数据（`cumulative_audit_minor`）单独记录，供对账，不混入 observation。

## 11. UNKNOWN 不自动重试、不自动冲回、不自动撤销
- UNKNOWN fail-closed：无自动重试 Provider、无自动 post、无自动 revoke、无自动状态变化。
- 仅平台专属人员持权威证据 + SHA-256 人工恢复；24h 为处理目标，超时不自动改变状态（DR-REF-006）。

## 12. reversal evidence 不得空实现
- `withReversalEvidence()`（posting.service.ts:292 当前 `_source` 未用空实现）必须补齐：Provider 资金源/证据进入 journal draft payload 与审计。
- 与幂等键含 digest、同键不同证据隔离配套（DR-REF-013=A）。

## 13. 仅平台审批（DR-REF-001=A）
- 商户无审批端点（`/refunds/:id/decision` 不实施）；仅 `GET /refunds` 只读。
- 批准/拒绝/提交/UNKNOWN 恢复全部平台端点 + RequirePlatform 权限位 + 平台审计。

## 14. PAY-008 入口与冻结边界（DR-REF-010=A + ADR-REF-010 SIGNED）
- 申请入口 `POST /orders/{orderId}/refund-requests`（PAY-008），仅受理进入 REQUESTED。
- M1-A.2 独立子集契约不变、payment.ts/payment-state-machine.ts 不改、PAY-SM 冻结无退款转换、DR-M1A2-002 OPEN。
- ADR-REF-010 当前状态为 **`SIGNED`**；`BLOCKER-ADR-REF-010-SIGNOFF` 已解除。
- 签署不等于解冻 M1-A.2，不等于修改 PAY-SM，不等于 R1/R2 实施授权。

## 15. 授权边界（本基线不授权）
- 不执行 SQL/Migration；不创建/执行 0025；不改 0001–0024、权威 V2 控制 SQL。
- 不改数据库角色/权限/RLS；不接真实 Provider；不碰真实资金/结算/Payout；不改生产。
- 不实施退款 API/表/entitlement revoke 源码。
- G0 仅完成 ADR 签署归档，不启动 R1 源码实施，不启动 R2 Migration/PG16。

## 16. 结论

```text
REFUND DECISION IMPLEMENTATION BASELINE: SPEC COMPLETE / ADR SIGNED / R1-R2 IMPLEMENTATION PENDING
```

全部 14 项技术约束 + 授权边界已落实为可实施规格。ADR-REF-010 签署阻断项已解除；R1/R2 仍需各自单独书面授权。
