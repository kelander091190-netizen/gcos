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
R-REF-08 **【关键缺口，见 DR-REF-011】** 当前源码中「累计退款金额」的真实来源**无证据**：`PostRefundSucceededInput.cumulativeRefundMinor`（`ledger-posting.port.ts:51`）完全由调用方传入，`postRefundSucceeded()` 不查任何退款明细表、无 SUM 查询；同样 `providerRefundConfirmed`、`providerFundSource`、`arOutstandingMinor`、`rBPrev/rMPrev` 均为调用方输入，ledger 只校验 digest 格式。**因此本设计不得假设"已有可信累计来源"**。实施前必须解决：由谁（退款单表 SUM / Provider 权威回执 / 平台服务）计算并防篡改地提供 `cumulativeRefundMinor`；该来源必须同时作为业务层可退余额（R-REF-06）与账务 `Rcum` 的唯一可信输入。
R-REF-08a 账务层已有 `financial_reversal_state.Rcum` 是**已冲回累计**（fee_type 粒度，generation fencing），可作为对账校验基准，但**不能替代"本次申请累计额"来源**——它存的是历史冲回结果，不是申请时的可退余额依据。业务展示与之一致性校验失败时 fail-closed（`REFUND_LEDGER_STATE_MISMATCH`）。注意 posting.service.ts:141-149 的"不信任 caller 的 rBPrev/rMPrev"针对的是**费用累计 fencing**（优先用 lock 到的 authoritative state），不代表 caller 传入的 Rcum 已被校验。
R-REF-09 全额退款：`amount_minor = order_item.amount_minor` 且 `Rcum = P0`；部分退款：`amount_minor < order_item.amount_minor` 且 `Rcum < P0`。两者允许混用（先部分后退全款），但受 R-REF-07 约束。
R-REF-10 费用分摊按 `computeRefundTargets` 的比例 `roundHalfUp(B0*Rcum/P0)` / `roundHalfUp(M0*Rcum/P0)`，差额记 `roundingDeltaScaledB/M`；本阶段不改费用政策（DR-M1A2-002 OPEN 不擅关）。
R-REF-11 v1 零费用场景下 `B0=M0=0`，退款只产生 observation，不产生 reversal journal（与 E18 一致）；不得因为本提案引入服务费/佣金/收入确认变更。
R-REF-11a **【关键缺口，见 DR-REF-012】** v1 posting policy 闸门 `resolveV1PostingPolicy()` 仅覆盖支付路径（`postPaymentCaptured`），**退款路径 `postRefundSucceeded` 不调用它**。因此只要 caller 传入非零费用 quote 快照且 `providerRefundConfirmed=true`，退款可直接产生 REAL reversal journal，绕开 v1 observation-only 政策。实施前必须裁定：退款是否同样强制 v1 闸门（推荐：所有退款强制 v1 policy，除非 DR-M1A2-002 裁定费用政策）。
R-REF-11b 现有退款 observation 写入的 `amountMinor` 是**累计值** `input.cumulativeRefundMinor`（posting.service.ts:213），非本次增量；多次部分退款的 observation 金额语义需在实施时明确并避免重复累计展示。幂等键 `refundEventIdempotencyKey` 仅含 tenantId/refundId/providerRefundReference/status，**不含 digest**；同键不同 evidence digest 会返回 DUPLICATE_NOOP（潜在证据漂移风险，需 DR-REF-013 裁定是否扩展键）。`withReversalEvidence()`（posting.service.ts:292）当前为空实现（注释 `_source`），Provider 资金源证据未进入 journal payload，实施时需评估是否补充。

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

R-REF-23 UNKNOWN fail-closed：禁止自动重试 Provider、禁止自动转 SUCCEEDED、禁止自动账务冲回、禁止自动 revoke entitlement（与状态机 §5 一致）。
R-REF-24 UNKNOWN 仅平台人工权威核验后可恢复；恢复必须携带 evidence SHA-256 并写不可变审计。
R-REF-25 UNKNOWN 期间额度持续预留，防止同一订单绕过退款。

## 7. 数字商品权限撤销语义

R-REF-26 触发点：`PROCESSING→SUCCEEDED` 确认后（账务 posting 成功或 observation-only 但业务退款成功）触发 entitlement revoke。
R-REF-27 **不得宣称**数据库 `status='revoked'` 能自动收回买家已下载到本地的文件；presigned URL 无服务端撤销，仅靠 900s TTL 收敛（证据见基线 §3）。
R-REF-28 已交付但未下载：revoke 后 `getBuyerDownload` 因 status≠active 拒绝新下载；正在下载的请求按 `REFUND_ENTITLEMENT_REVOCATION_DESIGN.md` 处理。
R-REF-29 数字服务订单不在本阶段扩展（R-REF-05）。

## 8. 审计与保留

R-REF-30 原始交易与退款记录**不得硬删除**（append-only）；退款单、状态转换、账务事件、审计日志各自不可变。
R-REF-31 Down Migration（0025）对非空数据必须 fail-closed，不得删除审计历史（与 0024 Down 策略一致）。
R-REF-32 每笔退款动作（申请/批准/拒绝/提交/确认/失败/UNKNOWN/取消/恢复/revoke）写审计，含 actor、time、reason、evidence。

## 9. 需创始人裁定（本设计不自决）

- DR-REF-001：商户是否有权自助批准并执行退款（还是仅平台）？金额阈值？
- DR-REF-002：部分退款后 entitlement 是「立即撤销全部访问」还是「按退款比例降级」？（本设计默认全额撤销，需确认）
- DR-REF-003：PAY-SM 冻结退款事件是否解禁，或退款走独立业务通道不动 PAY-SM？
- DR-REF-004：真实 Provider 退款通道/资金源政策（决定 `providerFundSource` 取值与账务方向）。
- DR-REF-005：DR-M1A2-002 服务费/佣金/收入确认/结算政策（本阶段不关闭）。
- DR-REF-006：UNKNOWN 人工恢复的 SLA 与证据标准。
- DR-REF-007：已下载文件的商业处理政策（不修改代码无法收回，是否需法律/客服流程）。

详见 `DECISION_REQUESTS.md`。
