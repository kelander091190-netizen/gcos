# PHASE33 对账规范报告

TASK_ID: `GCOS-PHASE33-PAYMENTS-FUNDS-SUBSCRIPTIONS-001`
实读源码: `apps/api/src/unified/reconciliation.ts`（95 行三方纯函数）、`financial-ledger/observation/postgres-reconciliation-{read,write}.adapter.ts`、`services/reconciliation.service.ts`、0024 financial_ledger migration

## 1. 现状（复用 + 缺口）
- 已有：`reconcileThreeWay(order, payments, ledger)` 纯函数，输出 code（CONSISTENT / ORDER_NOT_FOUND / PAYMENT_MISSING / LEDGER_MISSING / AMOUNT_MISMATCH / CURRENCY_MISMATCH / STATE_MISMATCH / DUPLICATE_PAYMENT）、differences 数组、correctionApplied=false。
- 已有：0024 reconciliation_case 表 + Postgres read/write adapter + SECURITY DEFINER open-case function；`GET /platform/reconciliation` 已接真实 adapter（Phase32 修复）。
- 缺口（Phase32 记为 NOT_FOUND）：三方差异列表/详情端点 → C 组补 `【P33新增】/platform/reconciliation/differences`。

## 2. 对账目标
确认 GCOS 记录与 Provider 报告是否一致，保留来源、原始数据、处理历史。对账不是简单比对两张表。

## 3. 匹配规则（按可靠性递减）
1. Provider 交易唯一标识 → 2. GCOS 支付关联标识 → 3. 订单/账单关联 → 4. 金额与币种 → 5. 时间范围辅助。
禁止只依赖金额 + 时间匹配。

## 4. 差异分类
内部有/Provider 无、Provider 有/内部无、金额不一致、币种不一致、重复交易、退款不一致、费用不一致、结算状态不一致、状态长期未知。

## 5. 差异处理安全
- 差异不能通过简单改 DB 状态消除；禁止删除差异记录。
- 人工调整必须有：权限检查、操作原因、原始值、调整值、操作者、时间、审计事件；高风险走 Step-up / Maker-checker。
- 处理状态：新发现 / 待复核 / 处理中 / 已解决 / 无法解决 / 需 Provider 支持。

## 6. 对账结构
ReconciliationJob → Provider 来源数据 + 内部支付数据 + 退款数据 + 费用数据 + 结算数据 → Matching Engine → 差异案件 → 复核/结论/审计。

## 7. 安全与标注
- 所有观察带事实标签：OBSERVATION_ONLY / SIMULATED_MOCK_ONLY / UNVERIFIED。
- 本阶段无真实 Provider 对账文件接入；Provider 数据来源标注 NOT_LIVE / 未接入；真实对账需 Provider 合同与能力确认。
- 实施与测试见 `C_FINOPS.md`、`PHASE33_TEST_REPORT.md`、`PHASE33_E2E_EVIDENCE.md`。
