# Decision Requests — GCOS-MVP05-REFUND-LIFECYCLE-DESIGN-AND-CHANGE-PROPOSAL-001

生成时间：2026-12-03
状态：全部 **OPEN / 待创始人裁定**。本设计不自行决定以下事项；任一 DR 未决前，相关能力不得实施。
说明：DR-M1A2-002（服务费/佣金/收入确认/结算政策）为既有冻结契约，本任务**不重开、不关闭**，仅在 DR-REF-005 引用其影响。

## DR-REF-001 — 退款审批权限主体
- 问题：商户可否自助批准并执行退款？还是仅平台可处理？
- 选项：A 仅平台（最保守，v1 推荐）；B 商户可批准但平台执行；C 商户全权（含执行）。
- 影响：决定 §4 商户端点是否开放、权限位 `refund:decide` 是否启用、金额阈值。
- 本设计默认：A（仅平台），商户退款决策端点在裁定前返回 403。

## DR-REF-002 — 部分退款后的权限语义
- 问题：部分退款后 entitlement 是全额撤销、按金额比例降级，还是保留访问？
- 选项：A 全额撤销（v1 推荐，风险最低）；B 按比例保留；C 仅全额退款才撤销。
- 影响：R-REF-26/27、Migration 0025 revoke task 范围。
- 本设计默认：A（任何成功退款均撤销全部 entitlement）。

## DR-REF-003 — PAY-SM 冻结退款事件是否解禁
- 问题：退款走独立业务通道（不改 PAY-SM），还是解禁冻结的退款事件？
- 选项：A 独立通道（v1 推荐，冻结不动）；B 解禁 PAY-SM 退款事件。
- 影响：`packages/contracts/src/payment.ts` / `payment-state-machine.ts` 冻结语义；B 会触碰冻结文件，需单独授权。
- 本设计默认：A。

## DR-REF-004 — 真实 Provider 退款通道与资金源政策
- 问题：v1 是否仅 Mock 退款？真实通道的 `providerFundSource` 取值与账务方向如何确定？
- 选项：A v1 仅 Mock（推荐）；B 接入真实 Provider（需合同/API/KYB/验签/回调全链授权）。
- 影响：`is_mock_refund` 标识、账务 reversal 方向（`decideReversalAccount`）、真实资金。
- 本设计默认：A；真实 Provider 完全不在本任务授权范围。

## DR-REF-005 — DR-M1A2-002 服务费/佣金/收入确认/结算政策
- 问题：退款冲回是否触发费用/佣金/收入确认调整？结算政策如何？
- 状态：**既有冻结契约 OPEN，本任务不关闭**。本设计沿用 v1 零费用 observation-only（`B0=M0=0` 时只 observation），不引入新费用语义。
- 影响：`refund-policy.ts` 分摊规则、账务方向、财务对账。
- 行动：需创始人就 DR-M1A2-002 单独裁定后，才能决定是否在退款中启用费用冲回。

## DR-REF-006 — UNKNOWN 恢复 SLA 与证据标准
- 问题：UNKNOWN 状态人工恢复的时限、谁可恢复、何种 evidence 算权威？
- 选项：需定义 SLA（如 24h）、证据类型（Provider 查询截图/API 回执/签名凭据）、二次审批。
- 影响：R-REF-23/24/25、平台 resolve-unknown 端点参数与审计。
- 本设计默认：仅平台、需 evidence SHA-256，无 SLA 数值（待裁定）。

## DR-REF-007 — 已下载文件的商业/法律处理政策
- 问题：数据库 revoke 无法收回本地文件，也无法立即使已签发 presigned URL 失效（仅 900s TTL）。是否需客服/法律流程、key 轮换策略？
- 影响：`REFUND_ENTITLEMENT_REVOCATION_DESIGN.md` §0 边界；产品文案；可能需法律条款。
- 本设计默认：明示限制，不改代码试图"收回"本地文件；key 轮换不在本阶段。

## DR-REF-008 — 权威 V2 台账是否升版纳入 0023/0024/0025
- 问题：0023/0024 已在隔离库经非权威 extension 注册，但冻结权威控制 SQL 仍只含 0001–0022。是否授权升版权威控制源以正式纳入 0023/0024/0025？
- 选项：A 维持现状（各 extension 非权威，v1）；B 创始人授权升版权威控制 SQL（改冻结源，需新决策）。
- 影响：`MIGRATION_0023_0024_REGISTRATION_STATUS.md` 结论；Migration 0025 注册路径。
- 本设计默认：A（不改冻结控制 SQL）。

## DR-REF-009 — 退款撤销后的人工恢复/反向冲回
- 问题：若退款被判定无效需恢复 entitlement，账务反向冲回（重新入账）如何设计？
- 影响：entitlement `revoked→active` 恢复 + 账务反向流程；本阶段**未设计反向冲回**。
- 本设计默认：仅支持 entitlement 恢复路径的审计记录，账务反向冲回另案。

## DR-REF-010 — 冻结 P0 契约 PAY-008 是否启用/解禁
- 问题：`docs/07_OPENAPI_P0.yaml:326-341` 已冻结 `POST /orders/{orderId}/refund-requests`（`processPayment_008` / PAY-008，`RefundRequest={reason, amount}`，202/422，`REFUND_NOT_ALLOWED` 已在冻结错误码词表）。退款申请 API 是复用该冻结契约路径，还是另建独立通道（如 `/buyer/refunds`）？
- 选项：A 复用 PAY-008 冻结路径（保持契约一致，需裁定其 security/Guards）；B 独立通道（不动 P0 契约，DR-REF-003 选项 A 的配套）；C 两者并存（不推荐，语义分叉）。
- 影响：`REFUND_API_CONTRACT.md` §1 方案 A/B 互斥选择；是否与冻结 M1-A.2 "不实现退款"声明冲突。
- 本设计默认：倾向 A（复用冻结契约，避免契约漂移），但**裁定前不实施**。
- 关联：与 DR-REF-003（PAY-SM 是否解禁）不同——DR-010 是 API 契约层，DR-003 是状态机冻结语义层。

## DR-REF-011 — 累计退款金额（cumulativeRefundMinor）的可信来源
- 问题：源码中 `postRefundSucceeded` 的 `cumulativeRefundMinor` 完全由调用方传入，无 SUM、无退款明细表核验。谁来计算并防篡改地提供本次退款的累计额？
- 选项：A 由新增退款单表（0025）按 SUCCEEDED/PROCESSING 金额 SUM 计算，服务端派生、禁止 caller 传入；B 由 Provider 权威回执携带累计额（需 Provider 支持）；C 平台服务统一计算并签名。
- 影响：R-REF-06/R-REF-08、`PostRefundSucceededInput` 契约、防超额退款的可信基础。**这是退款闭环的信任根问题，未决不得实施。**
- 本设计默认：A（服务端从退款单表 SUM，caller 只传 refundId）。

## DR-REF-012 — v1 posting policy 是否覆盖退款路径
- 问题：`resolveV1PostingPolicy()` 仅覆盖支付路径；退款路径带非零费用 quote + confirmed 时可直接 post REAL reversal journal，绕开 v1 observation-only 政策。
- 选项：A 退款强制走 v1 policy（推荐，保持 v1 零费用 observation-only 一致）；B 允许退款按 quote 费用冲回（需先裁定 DR-M1A2-002）。
- 影响：`postRefundSucceeded` 是否加 policy 闸门；DR-M1A2-002 关联。
- 本设计默认：A。

## DR-REF-013 — 退款幂等键是否扩展 evidence digest + observation 金额语义
- 问题：① 幂等键 `refundEventIdempotencyKey` 不含 digest，同键不同 evidence 返回 DUPLICATE_NOOP（证据漂移风险）；② 退款 observation 金额记的是累计值而非本次增量；③ `withReversalEvidence()` 为空实现，Provider 资金源未进 journal payload。
- 选项：A 幂等键扩展 digest（同键不同证据→`EVENT_ID_CONFLICT`/needs_review，对齐 PAY-EI DEC-003-1）；B 保持现状；observation 金额是否改为增量 / 是否补 evidence 一并裁定。
- 影响：账务幂等与证据一致性、对账展示。
- 本设计默认：A（扩展 digest，fail-closed）。

## 裁定优先级建议
1. DR-REF-001 / 003 / 004 / 010（决定 v1 能否以"仅平台 + 独立通道或 PAY-008 + Mock"最小落地）。
2. DR-REF-011 / 012 / 013（账务信任根：累计额来源、v1 闸门、幂等证据一致性）——**技术前置裁定，未决不得实施**。
3. DR-REF-002 / 005（决定权限与费用语义）。
4. DR-REF-006 / 007 / 008 / 009（运营、法律、台账与恢复）。

## 声明
以上 DR 全部 OPEN。本任务交付的是设计与变更提案，**不代表任何 DR 已裁定，不代表退款业务已实现，不代表商业发布就绪**。
