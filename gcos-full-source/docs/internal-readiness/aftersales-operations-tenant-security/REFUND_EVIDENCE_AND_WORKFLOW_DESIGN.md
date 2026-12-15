# 退款证据模型与售后业务闭环设计（REFUND_EVIDENCE_AND_WORKFLOW_DESIGN）

- 任务：`GCOS-AFTERSALES-OPERATIONS-AND-TENANT-SECURITY-CLOSURE-001` / Task #76
- 作者：backend-lead；日期：2026-12-16
- 范围：内部 MOCK_ONLY 工程证据；**COMMERCIAL_RELEASE: NOT_READY**。无真实 Provider、真实资金、真实清算退款或真实账本冲销。
- 方法：只读复用现有 `apps/api/src/refund/` 领域代码；本轮未重写 Refund Service / 状态机 / 仓储 / 额度控制 / 锁 / Audit / Ledger 接口。

## 1. 四级证据模型（本设计的核心边界）

| 级别 | 名称 | 当前代码对应 | 可否触发真实退款/冲销 |
|---|---|---|---|
| L1 | MOCK_ONLY 观察证据 | `financial_event.recorded_state='OBSERVED'`（`apps/api/src/financial-ledger/domain/financial-event.ts:7,28,87`）；`ZERO_FEE_OBSERVATION_ONLY` settlement（`apps/api/src/financial-ledger/adapters/order-settlement-ledger.adapter.ts:66`） | **否**。不含 journal，不含资金效果。 |
| L2 | 已验证但无真实资金效果的内部证据 | `MOCK_ONLY_ORDER_BINDING` + ULID binding + SHA-256 digest（`apps/api/src/refund/refund.service.ts:115-120`；`refund/services/refund-ledger-integration.service.ts:100-129`） | 否；`postRefundSucceeded` 返回 `OBSERVED_ONLY, journalId:null`（`:129`）。 |
| L3 | 未来真实 Provider 事件 | 当前未接入；真 Webhook 明确在授权范围外（`apps/api/src/payment-intake/payment-internal.controller.ts:11-14`） | BLOCKED_AUTH / EXTERNAL_BLOCKED。 |
| L4 | 未来真实清算退款凭证 | 当前无实现；`REFUND_EVIDENCE_INVALID` / `FINANCIAL_REVERSAL_JOURNAL_MISSING` 的真实冲销链未授权（`refund/services/refund-ledger-integration.service.ts:132-140`） | NOT_IMPLEMENTED。 |

**硬规则：L1 不得自动升级为 L4。** L1 只有 `recorded_state=OBSERVED`、journalId 缺失；任何把 L1 当作 L4 的路径都必须拒绝。当前写入门控正是这条规则的执行点：`apps/api/src/refund/refund.service.ts:111-141` 在写库前以 422 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING` fail-closed；`refund/refund.errors.ts:66-76` 把同一语义映射为稳定公开错误码，不泄漏 SQL。

## 2. 为什么当前退款写链保持冻结

- MOCK_ONLY 支付链只产生 OBSERVED 财务事件，不产生真实 journal（`financial-ledger/services/financial-ledger-posting.service.ts:134,238,295`）。
- `postRefundSucceeded` 在 `MOCK_ONLY_ORDER_BINDING` 分支返回 `{kind:'OBSERVED_ONLY', journalId:null}`（`refund-ledger-integration.service.ts:100-129`），不调用 posting store、不写 reversal。
- 因此买家申请在 `refund.service.ts:127-141` 被 422 拒绝；这不是缺陷，是**有意保护**。禁止删除该校验，禁止伪造 `ledgerStatus` 或 `NOT_APPLICABLE`。
- 结论：在不改变资金事实、不写真实 journal、不显示“真实退款成功”的前提下，当前架构**无法安全地把 MOCK_ONLY 案件自动升级为真实退款**。保留 422 冻结，并提交 Decision Request（见 §6）。

## 3. 可运行入口与真实接线

| 环节 | 入口（文件:行） | 状态 |
|---|---|---|
| 买家申请 | `POST /buyer/orders/:orderId/refund-requests`、`POST /buyer/orders/:orderNo/refund-requests`（`refund/refund-buyer.controller.ts:41-53,84-92`） | REAL_API，但写链受 422 冻结 |
| 商户申请/查看 | `merchant/merchant-operations.controller.ts:28-62`（list/get/create）；商户**无审批权**（文件头 `:19`） | REAL_API（只读/申请） |
| 服务端订单/商品快照归属验证 | `refund.service.ts:91-107`（buyerRef、orderStatus、currency 与 context 校验），`refund/refund.evidence.ts`（idem key） | REAL_API |
| 支付状态与政策/额度校验 | `refund.service.ts:102-108`、`:147-176`（订单项总额 + 报价本金双重上限） | REAL_API |
| 案件生成 | `refund.service.ts:176-230`，状态 `REQUESTED`、generation=1、audit 一条 | REAL_API（在证据门控通过后） |
| 商户审核 | **未实现独立审批端点**；商户仅申请/查看（`merchant-operations.controller.ts:19`） | NOT_IMPLEMENTED / OPEN_DECISION |
| 平台审核/决策 | `refund/platform-refund.controller.ts:90-173`（review/decision/submit） | REAL_API |
| 决策审计 | `refund.service.ts`（audits 数组随 record 持久化）、`refund/adapters/postgres-refund.repository.ts:401,559` | REAL_API |
| 结果查询 | `refund/platform-refund.controller.ts:76-87`；`refund-buyer.controller.ts:137-163` | REAL_API |
| UNKNOWN 人工处置 | `refund/platform-refund.controller.ts:175-181`；`refund.service.ts:422-453`（订单项锁内逐字段校验 binding/quote/ledger） | REAL_API |
| 权益联动（全额/部分/拒绝/UNKNOWN） | 状态机 `refund/refund.state-machine.ts:9-34`；具体权益规则未获业务批准 | OPEN_DECISION，不自创政策 |

## 4. 并发与额度

- 案件创建在 `refund.service.ts:152` 的 `withOrderItemLock` 内执行；PG 实现使用事务级 `pg_advisory_xact_lock(hashtext(orderItemId))`（`refund/adapters/postgres-refund.repository.ts:348-350,379-393`）。
- 锁内重读全部退款，累计额同时受订单项总额与报价本金上限约束（`refund.service.ts:165-174`）。非数字金额、浮点金额不得进入：`amountMinor` 为整数最小单位，`class-validator` 在 `refund/refund.dto.ts:15-25` 校验。
- 证据幂等与 first-evidence 固化在 `refund.service.ts:335-371`，同一 `providerRef` 不重复入账。

## 5. 错误码与前端可见状态

- `REFUND_AUTHORITATIVE_EVIDENCE_MISSING` → HTTP 422（`refund/refund.errors.ts:66-76`）；`REFUND_NOT_ALLOWED`、`REFUND_STATE_CONFLICT`、`REFUND_FORBIDDEN` 见 `refund/refund.errors.ts:1-20`。
- `refund/adapters/postgres-refund.repository.ts:55` 使用 `OBSERVED_ONLY` 标记，不把观察结果伪装为成功。
- 前端退款页面状态只应读取 refund view（本轮未改 `apps/web`，由 frontend-lead 负责）；不得把 422 显示为“退款成功/已提交”。

## 6. Decision Request（需授权，不自行实施）

1. **DR-R1**：是否允许建立独立 MOCK_ONLY 内部售后演练路径（案件状态可走 REQUESTED→…→SUCCEEDED，但 `ledgerStatus=OBSERVED_ONLY`、`journalId=null`、UI 明确 `SIMULATED`）。不授权则保持 422。
2. **DR-R2**：商户审核的角色与权限位（当前平台有 `platform:refund:*`，商户无审批端点）。
3. **DR-R3**：全额/部分/拒绝/UNKNOWN 对应的权益联动规则（恢复 entitlement、撤销 entitlement、是否允许部分退款后继续下载）。
4. **DR-R4**：L3→L4 升级条件（真实 Provider 事件、真实清算凭证、真实 reversal journal 的最低证据组合）。

## 7. 证据状态

- 已验证：`refund/tests/refund-state-machine.test.ts`、`refund/tests/refund-flow.test.ts` 等非 DB 测试在本工作区可运行；本轮未改退款源码。
- 未验证：真实 PG16 退款全链 E2E（需隔离库与授权），不计 PASS。
- BLOCKED_AUTH：真实 Provider 退款、真实资金冲销、L4 升级。
