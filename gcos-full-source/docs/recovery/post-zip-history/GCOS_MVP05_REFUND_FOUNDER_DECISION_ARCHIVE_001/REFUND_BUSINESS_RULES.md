> **UPDATED VERSION — 2026-12-03 — GCOS-MVP05-REFUND-FOUNDER-DECISION-ARCHIVE-001**
> Supersedes: `GCOS_MVP05_REFUND_LIFECYCLE_DESIGN_AND_CHANGE_PROPOSAL_001/REFUND_BUSINESS_RULES.md` (SHA-256 `1e5b1b2fc309c0f0be7ff7c16e5bb97c260db161621124c2fc513c118fe60e90`).
> 原始版本保留于原目录，未覆盖、未删除。本版依据创始人已批准 DR-REF-001…013 更新；批准 ≠ 实施授权。
> 实施授权 PENDING；不授权 SQL/Migration/数据库/Provider/真实资金/生产变更。

# Refund Business Rules — GCOS-MVP05-REFUND-LIFECYCLE-DESIGN-AND-CHANGE-PROPOSAL-001

生成时间：2026-12-03
性质：**设计完成（DESIGN COMPLETE），未实现**。规则以现有 Financial Ledger / Order / PAY-EI 能力为基础，不重设账务语义。

## 1. 关联与可退范围

R-REF-01 每笔退款必须关联**原始订单**（`order_id`, `tenant_id`）与**订单商品**（`order_item_id`, `product_id`）。单商品订单（`order_item UNIQUE(order_id)`）下 refund 与 order_item 一对一；多商品订单需逐 item 退款（Migration 0025 外键设计据此）。
R-REF-02 仅 `status='paid'` 的订单可申请退款；`pending_payment/payment_failed/cancelled` 拒绝（`ORDER_NOT_REFUNDABLE`）。
R-REF-03 退款币种必须等于订单 `pricing_currency`/账务 journal 币种；禁止跨币种净额。
R-REF-04 退款申请人范围：买家凭 `order_access` token（本人订单），或商户/平台经授权代发起（需 DR 裁定，见 Decision Requests）。
R-REF-05 数字服务订单**不在本阶段扩展**：`fulfillment_signal=CANDIDATE` 类订单不得进入退款流程（沿用 PAY-SM 冻结信号，不解禁）。

## 2. 金额规则

R-REF-06 单笔退款金额 `amount_minor > 0` 且 ≤ 该 order_item 可退余额 `refundable = paid_amount_minor - Σ(refund.amount_minor WHERE status IN ('PROCESSING','SUCCEEDED')) - 预留额度`（预留含 APPROVED 未执行）。
R-REF-07 多次退款累计 `Rcum ≤ P0`（P0 = 原始 journal 的 productAmountMinor，来自 Quote 快照）；Feeline 部分 `rBPrev ≤ B0`、`rMPrev ≤ M0`。超限返回 `REVERSAL_LIMIT_EXCEEDED`（与 `refund-policy.ts:24,51` 一致），**仅拒绝申请/确认，不写账务**。
R-REF-08 **【已批准 DR-REF-011=A：服务端计算累计额】** 背景缺口：当前源码 `PostRefundSucceededInput.cumulativeRefundMinor`（`ledger-posting.port.ts:51`）完全由调用方传入，`postRefundSucceeded()` 不查明细表、无 SUM 查询。**批准约束**：退款累计金额必须由**服务端基于持久化退款记录计算**（对同一 order_item 的 SUCCEEDED/PROCESSING 金额求和）；**调用方只传 `refundId`，不接受 caller 提供的累计金额**。实施规格：账务输入 `cumulativeRefundMinor` 由服务端在可信事务边界内派生并锁定，禁止 caller 传入覆盖；该服务端累计额同时作为业务可退余额（R-REF-06）与账务 `Rcum` 的唯一可信输入。
R-REF-08a 账务层已有 `financial_reversal_state.Rcum` 是**已冲回累计**（fee_type 粒度，generation fencing），可作为对账校验基准，但**不能替代"本次申请累计额"来源**——它存的是历史冲回结果，不是申请时的可退余额依据。业务展示与之一致性校验失败时 fail-closed（`REFUND_LEDGER_STATE_MISMATCH`）。注意 posting.service.ts:141-149 的"不信任 caller 的 rBPrev/rMPrev"针对的是**费用累计 fencing**（优先用 lock 到的 authoritative state），不代表 caller 传入的 Rcum 已被校验。
R-REF-09 全额退款：`amount_minor = order_item.amount_minor` 且 `Rcum = P0`；部分退款：`amount_minor < order_item.amount_minor` 且 `Rcum < P0`。两者允许混用（先部分后退全款），但受 R-REF-07 约束。
R-REF-10 费用分摊按 `computeRefundTargets` 的比例 `roundHalfUp(B0*Rcum/P0)` / `roundHalfUp(M0*Rcum/P0)`，差额记 `roundingDeltaScaledB/M`；本阶段不改费用政策（DR-M1A2-002 OPEN 不擅关）。
R-REF-11 v1 零费用场景下 `B0=M0=0`，退款只产生 observation，不产生 reversal journal（与 E18 一致）；不得因为本提案引入服务费/佣金/收入确认变更。
R-REF-11a **【已批准 DR-REF-012=A：强制 v1 policy】** 背景缺口：v1 posting policy 闸门 `resolveV1PostingPolicy()` 仅覆盖支付路径，**退款 `postRefundSucceeded` 不调用它**，带费用 quote + confirmed 可直接 post REAL journal 绕过 observation-only。**批准约束**：退款路径**强制经过 v1 posting policy**，禁止绕过 observation-only 规则；v1 policy 必须阻止未获批准的费用冲回。DR-M1A2-002 保持 OPEN（DR-REF-005），本阶段不启用费用/佣金/收入确认/结算政策。
R-REF-11b **【已批准 DR-REF-013=A】** 三项批准约束：
  1. **幂等纳入 evidence digest**：`refundEventIdempotencyKey` 扩展为含 digest；同键不同证据→`EVENT_ID_CONFLICT`/`needs_review`（对齐 PAY-EI DEC-003-1），隔离而非 DUPLICATE_NOOP。
  2. **observation 金额记录本次退款增量**，累计金额作为**独立审计数据**单独记录（原实现 posting.service.ts:213 记累计值，必须修正为增量 + 独立累计字段）。
  3. **补齐 reversal evidence**：`withReversalEvidence()`（posting.service.ts:292 空实现，`_source` 未用）不得继续为空，Provider 资金源/证据必须进入 journal payload/审计。

## 3. 并发与超额防护

R-REF-12 同一 order_item 的退款申请串行化：以 `(tenant_id, order_item_id)` 为 advisory lock 键（或 DB 行锁），申请与额度预留在同一事务完成；禁止并发两个 APPROVED 各自预留全额。
R-REF-13 额度预留：APPROVED 时锁定 `reserved_minor`；`APPROVED→REJECTED/CANCELLED` 释放；`→PROCESSING→SUCCEEDED` 转为实际累计；`→UNKNOWN` 保持预留。可退余额计算（R-REF-06）必须扣减预留。
R-REF-14 账务侧 `lockReversalState` + generation fencing（0024）为最后一道防线；即使业务层并发失控，Financial Ledger 也会拒绝超额 posting（REVERSAL_LIMIT_EXCEEDED / generation 旧值被拒）。
R-REF-15 禁止对同一 `refundId` 并发写状态；CAS + generation 冲突返回 `REFUND_STATE_CONFLICT`。

## 4. 重复与幂等

R-REF-16 重复申请（同 idempotency key）返回首次 refundId，不新建退款单、不重复预留额度。
R-REF-17 重复确认（同 refundId + providerRefundReference）返回 `DUPLICATE_NOOP`，不重复写 financial_event / journal / observation；Financial Ledger 幂等键 `refund-succeeded` 与业务幂等键同源（均含 refundId）。
R-REF-18 事件摘要首次不可变（沿用 PAY-EI `EVENT_ID_CONFLICT` 语义）：同 external_event_id 不同内容 → 隔离 `needs_review`，保留首次摘要，告警，`fulfillment_signal=NONE`。
R-REF-19 重复 revoke：entitlement 已是 `revoked` 时视为成功，不产生第二条审计（见 `REFUND_ENTITLEMENT_REVOCATION_DESIGN.md`）。

## 5. observation vs 正式冲回

R-REF-20 **未确认退款**（`providerRefundConfirmed=false`，含 Mock 未确认）：只能产生 observation（1 条 `OBSERVATION_MERCHANT`），**禁止**生成 reversal journal（posting.service.ts:208-219）。
R-REF-21 `APPROVED`/`PROCESSING` 状态本身不产生任何账务记录；只有 `PROCESSING→SUCCEEDED` 且 Provider 权威 confirmed 才调用 `postRefundSucceeded`。
R-REF-22 账务方向 unresolved（`providerFundSource=UNKNOWN` / AR 未决 / 商户自付费用）→ `NEEDS_REVIEW`，不自动冲回；本阶段不得为图方便把 UNKNOWN 当 GCOS_CASH_CLEARING 处理。

## 6. UNKNOWN 规则

R-REF-23 UNKNOWN fail-closed：禁止自动重试 Provider、禁止自动转 SUCCEEDED、禁止自动账务冲回、禁止自动 revoke entitlement、**不自动改变状态**（与状态机 §5 一致）。
R-REF-24 **【DR-REF-006】** UNKNOWN 仅**平台专属人员**核验后可恢复；必须持有权威证据及 SHA-256，写不可变审计；**24h 为处理目标，不得因超时自动改变状态**。
R-REF-25 `PROCESSING` 与 `UNKNOWN` 均**占用可退款额度**；`FAILED` **仅在取得可信失败证据后**才释放额度。重复退款不得重复生成 Journal 或重复撤销权限。

## 7. 数字商品权限撤销语义

R-REF-26 **【已批准 DR-REF-002=C】** 触发点：`PROCESSING→SUCCEEDED` 确认后，**仅当全额退款成功**（退款金额 = 订单商品金额且累计达 P0）才触发全部 entitlement revoke；**部分退款成功不撤销 entitlement**。禁止在 APPROVED/PROCESSING 阶段撤销（钱未退先断权）。
R-REF-27 **【已批准 DR-REF-007】** **不得宣称**数据库 `status='revoked'` 能自动收回买家已下载到本地的文件；presigned URL 无服务端撤销，仅靠 900s TTL 收敛（证据见基线 §3）；**不得虚假承诺远程收回**。
R-REF-28 已交付但未下载：revoke 后 `getBuyerDownload` 因 status≠active 拒绝新下载；正在下载的请求按 `REFUND_ENTITLEMENT_REVOCATION_DESIGN.md` 处理。
R-REF-29 数字服务订单不在本阶段扩展（R-REF-05）。

## 8. 审计与保留

R-REF-30 原始交易与退款记录**不得硬删除**（append-only）；退款单、状态转换、账务事件、审计日志各自不可变。
R-REF-31 Down Migration（0025）对非空数据必须 fail-closed，不得删除审计历史（与 0024 Down 策略一致）。
R-REF-32 每笔退款动作（申请/批准/拒绝/提交/确认/失败/UNKNOWN/取消/恢复/revoke）写审计，含 actor、time、reason、evidence。

## 9. 决策状态（已批准，见 FOUNDER_DECISION_ARCHIVE）

DR-REF-001…013 已于 2026-12-03 全部批准。本规则中已落实的关键决策：
- DR-REF-001=A 仅平台审批；DR-REF-002=C 仅全额成功撤销；DR-REF-003=A 独立通道/PAY-SM 冻结。
- DR-REF-004=A v1 仅 Mock；DR-REF-005 DR-M1A2-002 保持 OPEN；DR-REF-006 平台专属+SHA-256+24h 目标。
- DR-REF-007 接受技术限制/禁止虚假承诺；DR-REF-008 维持权威 V2 控制源；DR-REF-009 不支持自动反向冲回、分两路。
- DR-REF-010=A 复用 PAY-008（ADR 分层解决）；DR-REF-011=A 服务端算累计；DR-REF-012=A 强制 v1 policy；DR-REF-013=A 幂等含 digest/observation 增量/reversal evidence。

详见 `FOUNDER_DECISION_ARCHIVE.md`、`DR_REF_DECISION_STATUS.md`。**批准 ≠ 实施授权。**
