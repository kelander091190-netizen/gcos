# GCOS MVP-05 财务 Ledger 证据索引

任务编号：`GCOS-MVP05-FINANCIAL-LEDGER-FOUNDATION-001`  
索引状态：DESIGN EVIDENCE COMPLETE / RUNTIME EVIDENCE NOT GENERATED  
说明：本索引只说明证据来源和证据等级。运行态、源码测试和真实 Provider 证据未在本任务产生，不得推断为 PASS。

---

## 1. 证据等级定义

| 等级 | 含义 |
|---|---|
| E-PRD | 从 PRD v2.2 原件只读提取的章节或表格。 |
| E-SRC | 从当前源码只读勘察得到的事实；本任务未修改这些源码。 |
| E-DESIGN | 本任务生成的设计、矩阵、计划或草案。 |
| E-STATIC | 本任务执行的静态一致性检查结论。 |
| E-RUNTIME | 数据库或 Provider 运行态证据；本任务未生成。 |

---

## 2. PRD v2.2 只读证据

PRD 原件未被修改。本轮通过只读结构解析提取了完整结构树、财务相关节点和六张关键表格。

| 文件 | 等级 | 用途 |
|---|---|---|
| `PRD_STRUCTURE_COMPACT.json` | E-PRD | 保留 PRD 结构骨架，用于定位 F.11、FIN、E2、E3、FEE、退款与结算相关章节。 |
| `PRD_STRUCTURE_FULL.json` | E-PRD | 完整结构树；表格单元格文本用于全文核对。 |
| `PRD_LEDGER_RELEVANT_EXTRACT.txt` | E-PRD | 财务相关节点筛选结果。 |
| `PRD_TABLES_FULL_TEXT.txt` | E-PRD | 六张关键表格全文汇总。 |
| `PRD_TABLE_F5_FEES.json` | E-PRD | F.5 费用分类表。 |
| `PRD_TABLE_SETTLEMENT_STATUS.json` | E-PRD | 商户结算状态表。 |
| `PRD_TABLE_REFUND_DISPUTE.json` | E-PRD | 退款与争议事实表。 |
| `PRD_TABLE_F11_LEDGER.json` | E-PRD | F.11 财务子账事实表。 |
| `PRD_TABLE_FIN_LEDGER_NOTE.json` | E-PRD | `FIN-001~003` 备注与不可变账本边界。 |
| `PRD_TABLE_REFUND_MATRIX.json` | E-PRD | E2 退款与费用冲回矩阵。 |

关键 PRD 边界：

```text
GCOS 的内部 ledger 是用于记录平台合同费用、Provider 交易事件及核对差异的审计性子账，不构成商户可支配资金余额、托管账户、银行账户或电子货币账户。
```

---

## 3. 源码勘察证据

以下源码仅被只读勘察，用于保证设计贴合冻结实现；本任务未修改它们。

| 源码路径 | 等级 | 勘察结论 |
|---|---|---|
| `packages/shared/src/fee-calculator.ts` | E-SRC | BigInt + bps + floor、金额上限、币种白名单与 REGION→GLOBAL 回退；Ledger 不得自行重算费率。 |
| `apps/api/src/quote/quote.service.ts` | E-SRC | Quote 保存费用与净额快照；当前费用为 0 skeleton；Quote TTL 30 分钟。 |
| `apps/api/src/order/order.service.ts` | E-SRC | 订单单一 `status`；展示别名不能作为财务事实。 |
| `packages/contracts/src/payment-state-machine.ts` | E-SRC | PAY-SM 冻结 reducer；`fact.to` 唯一权威出口；`CANDIDATE` 非履约授权。 |
| `apps/api/src/payment-intake/payment-intake.service.ts` | E-SRC | expected evidence 必须来自可信源；UNKNOWN 不作成功/失败。 |
| `apps/api/src/payment-intake/integration/order-settlement.adapter.ts` | E-SRC | guarded order CAS、entitlement、bridge；当前明确不写 Ledger。 |
| `infrastructure/db/0013_quote_fee.sql` | E-SRC | Quote/fee policy 与 approved currency 安全模式；Ledger 沿用但不修改。 |

---

## 4. 设计交付证据

| 文件 | 等级 | 覆盖内容 |
|---|---|---|
| `FINANCIAL_LEDGER_DESIGN.md` | E-DESIGN | Chart of Accounts、Journal、Lines、Currency、Idempotency、Reversal、Tenant Isolation、Reconciliation、Audit、Failure Recovery、集成与状态分层。 |
| `BUSINESS_POSTING_MATRIX.md` | E-DESIGN | 11 类业务场景的触发、分录、借贷、币种、幂等键、状态与恢复。 |
| `SOURCE_IMPLEMENTATION_PLAN.md` | E-DESIGN | 模块目录、TypeScript 契约、表设计、约束、RLS、DEFINER、Migration、测试矩阵与集成方式。 |
| `MIGRATION_DRAFT_0024_FINANCIAL_LEDGER.sql` | E-DESIGN | Up 设计草案；未执行。 |
| `MIGRATION_DRAFT_0024_FINANCIAL_LEDGER.down.sql` | E-DESIGN | Down fail-closed 设计草案；未执行。 |
| `RISK_AND_DECISION_REQUESTS.md` | E-DESIGN | 14 项风险、7 项外部最小决策请求。 |
| `FINAL_ACCEPTANCE_REPORT.md` | E-DESIGN | 阶段覆盖、验证状态、商业阻断项与最终状态。 |
| `EVIDENCE_INDEX.md` | E-DESIGN | 本索引。 |
| `SHA256_MANIFEST.txt` | E-DESIGN | 本目录所有非清单文件的 SHA-256。 |

---

## 5. 静态一致性证据

本轮静态复核结论记录于 `FINAL_ACCEPTANCE_REPORT.md` §5，主要包括：

| 检查项 | 等级 | 结论 |
|---|---|---|
| `financial_event` 不可变性与状态更新一致性 | E-STATIC | 已改为 `recorded_state` + append-only 状态转换表。 |
| 平台级幂等键 NULL 去重 | E-STATIC | 已改为 `COALESCE(tenant_id, '')` 表达式唯一索引。 |
| `journal_line` RLS 覆盖 | E-STATIC | 已增加 owner_scope/tenant_id 与策略。 |
| 账户版本化 | E-STATIC | 已增加 `(code, policy_version, effective_from)` 唯一约束。 |
| 账户映射策略表 | E-STATIC | 已新增 `account_mapping_policy` 与不可变 trigger。 |
| Down 草案覆盖新增对象 | E-STATIC | 已覆盖 trigger、policy 与新增表，且保持非空 fail-closed。 |
| 冻结文件修改 | E-STATIC | 本任务未修改 0001–0023、V2 控制文件或 PAY-SM 冻结 reducer。 |

静态一致性复核不是源码测试，也不是 PG16 运行态验证。

---

## 6. 未生成或明确缺失的证据

以下证据本任务未生成，不得在后续报告中写成 PASS：

| 项目 | 状态 | 原因 |
|---|---|---|
| Ledger TypeScript 源码 | NOT IMPLEMENTED | 本任务不授权源码实现。 |
| Ledger 单元测试 / fake pool 测试 | NOT RUN | 无实现源码。 |
| Migration 0024 实际执行日志 | NOT GENERATED | 禁止执行 SQL / Migration。 |
| PostgreSQL 16 表、约束、RLS、DEFINER 验证 | NOT GENERATED | 禁止连接数据库。 |
| 重复、冲突、冲回、对账运行态日志 | NOT GENERATED | 禁止数据库操作。 |
| 真实 Provider payment / refund / settlement 证据 | NOT GENERATED | 禁止真实 Provider 与真实资金。 |
| 商业发布验收 | NOT GENERATED | 多个 P0 阻断项未关闭。 |

---

## 7. 外部状态引用

本任务引用但未重新执行的上游状态：

- `GCOS-MVP05-PAYMENT-ORDER-END-TO-END-INTEGRATION-001`：源码集成完成，运行态 E2E BLOCKED；等待运行态 schema baseline 决策。
- `DECISION_REQUEST_RUNTIME_SCHEMA_BASELINE_001.md`：A/B/C 未裁决。
- V2 Migration Ledger：本设计未读取或写入数据库账本；0024 注册属于未来的 DR-FL-006。

---

## 8. 索引结论

```text
PRD EVIDENCE: PRESERVED / SOURCE UNMODIFIED
SOURCE EVIDENCE: READ-ONLY INSPECTION ONLY
DESIGN EVIDENCE: COMPLETE
STATIC CONSISTENCY REVIEW: COMPLETE
SOURCE TEST EVIDENCE: NOT GENERATED
PG16 RUNTIME EVIDENCE: NOT GENERATED
REAL PROVIDER EVIDENCE: NOT GENERATED
COMMERCIAL RELEASE EVIDENCE: NOT GENERATED
```
