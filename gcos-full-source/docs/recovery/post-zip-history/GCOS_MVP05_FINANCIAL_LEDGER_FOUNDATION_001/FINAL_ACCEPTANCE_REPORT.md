# GCOS MVP-05 财务 Ledger 架构设计最终报告

任务编号：`GCOS-MVP05-FINANCIAL-LEDGER-FOUNDATION-001`  
任务类型：财务 Ledger 架构设计与实施准备  
设计负责人：ChatGPT  
实施负责人：WorkBuddy  
报告状态：DESIGN COMPLETE / SOURCE NOT IMPLEMENTED / DATABASE NOT VERIFIED  
唯一基线：PRD v2.2、MVP-05 冻结决策、既有 Order / Quote / FeeCalculator / PAY-SM / PAY-EI 源码。

---

## 1. 最终结论

本任务已完成财务 Ledger 架构设计、业务记账矩阵、源码实施准备、Migration Up/Down 草案、风险登记与最小决策请求。

交付结果达到：

- **设计完成**：可以进入后续授权源码实施的设计深度，不是概念性说明。
- **源码未完成**：本任务明确不授权创建或修改 Ledger 源码文件。
- **数据库运行态未验证**：本任务未连接数据库、未执行 SQL、未执行 Migration。
- **Migration 0024 未执行**：Up/Down 文件均为设计草案，标注 `DO NOT EXECUTE`。
- **商业发布未就绪**：真实 Provider、真实资金、退款、结算、生产部署和 S6–S8 仍未授权。

```text
FINANCIAL LEDGER DESIGN: COMPLETE
FINANCIAL LEDGER SOURCE IMPLEMENTATION: NOT IMPLEMENTED
MIGRATION 0024: DRAFT ONLY / NOT EXECUTED
POSTGRES 16 RUNTIME VALIDATION: NOT VERIFIED
REAL PROVIDER / REAL FUNDS: NOT CONNECTED
COMMERCIAL RELEASE STATUS: NOT READY
```

---

## 2. 授权边界执行情况

本任务严格限定在设计与实施准备范围。执行过程中：

- 未执行 SQL 或 Migration。
- 未连接生产数据库或隔离数据库。
- 未启动 Docker。
- 未创建、修改或删除 PostgreSQL 角色、权限、RLS、函数 ACL。
- 未接入真实 Provider。
- 未使用真实支付密钥、真实资金、真实退款或真实结算。
- 未修改 0001–0023 Migration。
- 未修改 V2 Ledger 控制文件或历史基线。
- 未修改 PAY-SM 冻结 reducer、payment.ts、webhook.ts、amount.ts 或 order.service.ts 的冻结语义。
- 未创建钱包、充值、提现、内部转账或商户可提现余额能力。
- 未宣称商业发布就绪。

本轮只新增和修订本任务目录下的设计、矩阵、计划、Migration 草案及收尾证据文件。

---

## 3. 交付物清单

| 文件 | 性质 | 结论 |
|---|---|---|
| `FINANCIAL_LEDGER_DESIGN.md` | 总体架构设计 | 完成：账户模型、事件/凭证/分录、幂等、冲正、币种、租户隔离、审计、恢复、对账、集成与状态分层。 |
| `BUSINESS_POSTING_MATRIX.md` | 11 类业务记账矩阵 | 完成：逐场景给出触发条件、分录、借贷方向、币种、幂等键、状态变化与失败恢复。 |
| `SOURCE_IMPLEMENTATION_PLAN.md` | 源码实施准备 | 完成：模块结构、TypeScript 契约、表设计、约束、RLS、DEFINER 边界、测试矩阵与集成方式。 |
| `MIGRATION_DRAFT_0024_FINANCIAL_LEDGER.sql` | Up Migration 草案 | 完成但未执行：含账户、策略、事件、状态转换、凭证、分录、观察、操作、恢复、对账、审计、RLS、不可变 guard 与函数边界。 |
| `MIGRATION_DRAFT_0024_FINANCIAL_LEDGER.down.sql` | Down Migration 草案 | 完成但未执行：非空财务数据 fail-closed，禁止删除审计历史。 |
| `RISK_AND_DECISION_REQUESTS.md` | 风险与最小决策请求 | 完成：14 项风险和 7 项待裁决决策。 |
| `FINAL_ACCEPTANCE_REPORT.md` | 最终验收报告 | 完成：区分设计、源码、数据库运行态和商业发布状态。 |
| `EVIDENCE_INDEX.md` | 证据索引 | 完成：列出 PRD 提取证据、源码勘察、设计交付和未验证项。 |
| `SHA256_MANIFEST.txt` | 文件哈希清单 | 完成：覆盖本任务目录下所有非清单文件。 |
| `PRD_STRUCTURE_COMPACT.json` / `PRD_STRUCTURE_FULL.json` | PRD 只读结构提取 | 保留只读证据，未修改 PRD 原件。 |
| `PRD_LEDGER_RELEVANT_EXTRACT.txt` / `PRD_TABLES_FULL_TEXT.txt` | PRD 财务相关章节和表格全文 | 保留 F.11、FIN-001~003、E2、E3、FEE、退款与结算表格证据。 |
| `PRD_TABLE_*.json` | 六张关键表格证据 | 保留逐表全文。 |

---

## 4. 任务阶段覆盖

### 4.1 第一阶段：完整设计

| 要求 | 覆盖位置 | 结论 |
|---|---|---|
| Chart of Accounts | `FINANCIAL_LEDGER_DESIGN.md` §2 | 完成。定义账户类型、正常余额、版本有效期、Memo 边界与初始科目集。 |
| Journal | §3.3 | 完成。不可变凭证、币种、业务日期、来源事件、冲回引用与摘要。 |
| Journal Lines | §3.4、§4 | 完成。借贷方向、正金额、单币种平衡、冲正与累计上限。 |
| Currency | §5 | 完成。整数 minor units、上限、bps、零/两/三位小数、跨币种禁止净额。 |
| Idempotency | §3.5 | 完成。scope + tenant + key + digest；同键同摘要 DUPLICATE_NOOP，同键不同摘要 CONFLICT。 |
| Reversal | §4 | 完成。只新增反向凭证；不 UPDATE/DELETE 历史。 |
| Tenant Isolation | §6 | 完成。owner_scope、TENANT/PLATFORM 分隔、RLS ENABLE+FORCE、DEFINER 边界。 |
| Reconciliation | §9 | 完成。内部账、Provider API/Webhook、settlement report 三方模型；case 与审批关闭。 |
| Audit | §7 | 完成。append-only audit log、证据摘要、失败历史保留。 |
| Failure Recovery | §8 | 完成。沿用 PAY-EI 五态结果，UNKNOWN 新连接权威核验，Worker lease/generation fencing。 |

### 4.2 第二阶段：11 类业务记账矩阵

`BUSINESS_POSTING_MATRIX.md` 已覆盖：

1. 订单创建但尚未付款。
2. 支付成功。
3. 支付重复事件。
4. 支付冲突及待人工审核。
5. 全额退款。
6. 部分退款。
7. 退款失败 / pending / 超时。
8. 平台费用与商户佣金。
9. Provider 手续费。
10. Provider 对账差异。
11. 商户结算资格变化。

每个场景均包含业务触发条件、会计分录、借贷方向、币种、幂等键、状态变化与失败恢复方式。矩阵明确：订单状态不等于财务入账状态；退款入账必须以 Provider 权威成功事实为前提；商户本金只做 memo observation。

### 4.3 第三阶段：源码实施准备

`SOURCE_IMPLEMENTATION_PLAN.md` 已给出：

- `apps/api/src/financial-ledger/` 模块目录和职责。
- `FinancialEvent`、`FinancialEventStateTransition`、`JournalDraft`、`JournalLineDraft`、`PostingResult`、`LedgerPostingPort`、`LedgerStorePort`、`QuoteFinancialSnapshot` 等 TypeScript 契约。
- 11 张核心表的表设计与约束。
- 租户表 RLS `ENABLE + FORCE`，平台配置表通过 DEFINER 与平台权限门禁访问。
- 8 个 DEFINER 函数边界，全部固定 `search_path` 并受控授权。
- 0024 Up/Down 执行顺序与 fail-closed 策略。
- 21 项源码测试矩阵与 25 项 PostgreSQL 16 运行态测试矩阵。
- 与 PAY-EI、PAY-SM、Order、SettlementAdapter、FeeCalculator / Quote 的集成方式。

### 4.4 第四阶段：安全边界

安全边界已在设计、矩阵、计划、风险文件中逐项落实。尤其：

- Ledger 是审计性子账，不是钱包。
- 无商户可提现余额、充值、提现或内部转账。
- `MEMO_OBSERVATION` 禁止进入 `journal_line`。
- 平台账户、账户映射策略与 settlement batch 不允许租户会话直接读取。
- 所有更正通过 reversal / adjustment，不删除历史。
- 未授权事项均标记 PENDING 或 NOT AUTHORIZED。

### 4.5 第五阶段：交付要求

已交付完整设计、业务矩阵、模块接口、数据库设计、Migration 草案、测试矩阵和风险分析。所有未决外部事项集中在 `RISK_AND_DECISION_REQUESTS.md`，未自行修改冻结决策。

---

## 5. 本轮静态一致性修正

收尾复核发现并修正了以下设计草案内部矛盾；修正仅发生在本任务设计文件内：

1. **不可变性与状态更新冲突**：`financial_event` 改为不可变 `recorded_state`，运行期状态写入 append-only `financial_event_state_transition`。
2. **平台级幂等 NULL 去重问题**：事件、凭证和操作幂等唯一键统一使用 `COALESCE(tenant_id, '')` 表达式索引。
3. **`journal_line` RLS 不一致**：`journal_line` 增加 `owner_scope` / `tenant_id`，纳入 RLS；DEFINER 必须校验父子 scope/tenant 一致。
4. **账户版本化不足**：`financial_account` 去掉全局唯一 `code`，改用 `(code, policy_version, effective_from)` 唯一约束。
5. **账户映射策略表缺失**：新增 `account_mapping_policy` 平台配置表、版本唯一索引和不可变 trigger。
6. **对账与审计 owner_scope 缺失**：`reconciliation_case`、`financial_audit_log` 增加 scope 约束与 RLS 策略。
7. **Down 草案遗漏新表**：Down 增加状态转换表、账户映射策略表的 trigger / policy / table 清理，仍保持非空 fail-closed。
8. **测试矩阵不足**：补充平台级幂等、状态转换、策略版本三项源码与 PG16 测试。

这些修正不表示源码或数据库已验证，只表示设计草案内部不再自相矛盾。

---

## 6. 验证状态

| 项目 | 状态 | 说明 |
|---|---|---|
| PRD v2.2 只读提取 | DONE | 通过结构树和完整表格文本提取财务相关章节；未修改 PRD。 |
| 源码勘察 | DONE | 只读勘察 FeeCalculator、QuoteService、OrderService、PAY-SM、PAY-EI 与 settlement adapter。 |
| 设计静态一致性复核 | DONE | 已修正本轮发现的草案矛盾。 |
| TypeScript 源码实现 | NOT IMPLEMENTED | 本任务不授权创建源码。 |
| 单元测试 / 集成测试 | NOT RUN | 无实现源码可测；不得写成 PASS。 |
| PostgreSQL 16 运行态测试 | NOT RUN | 本任务禁止连接数据库和执行 SQL。 |
| Migration 0024 Up/Down | NOT EXECUTED | 仅为草案。 |
| 冻结文件变更 | NONE | 未修改 0001–0023、V2 控制文件或 PAY-SM 冻结 reducer。 |
| 商业发布 | NOT READY | 阻断项见下节。 |

---

## 7. 商业阻断项

1. 财务 Ledger 源码尚未实现。
2. Migration 0024 未授权、未执行、未验证。
3. 支付到订单 E2E 运行态仍因 0016–0022 NOT CURRENT 与三张关键表缺失而阻断。
4. DR-FL-003：Ledger 可信金额基数（OPEN-2）未裁决。
5. DR-FL-005：财务 owner 角色与 DEFINER 授权未裁决。
6. DR-FL-006：0024 编号与 V2 Ledger 注册未裁决。
7. DR-FL-008：账户映射策略、费用承担方与收入确认时点未由 Finance 批准。
8. DR-FL-009：部分退款分摊、舍入与累计冲回 enforcement 未裁决。
9. DR-FL-010：Ledger posting 与 Order settlement 事务边界未裁决。
10. 真实 Provider、真实资金、退款、结算、生产数据库、云部署、S6–S8 均未授权。

---

## 8. 下一步

本任务到此停止。后续必须先取得对应决策与授权，才能进入：

1. Ledger 源码实现。
2. 0024 Migration 正式化与 V2 Ledger 注册。
3. 隔离 PostgreSQL 16 运行态验证。
4. PAY-EI / Order / SettlementAdapter 同事务集成改造。
5. 真实 Provider 前的 Mock/Sandbox 全链路财务场景验证。

在未获授权前，不得把本设计完成表述为源码完成、数据库验证通过或商业发布就绪。

---

## 9. 最终状态

```text
END-TO-END LEDGER DESIGN: COMPLETE
BUSINESS POSTING MATRIX: COMPLETE
SOURCE IMPLEMENTATION PLAN: COMPLETE
MIGRATION DRAFT UP/DOWN: COMPLETE / NOT EXECUTED
RISK AND DECISION REQUESTS: COMPLETE
SOURCE IMPLEMENTATION: NOT IMPLEMENTED
POSTGRES 16 RUNTIME VALIDATION: NOT VERIFIED
REAL PROVIDER / REAL FUNDS / REFUND / SETTLEMENT: NOT AUTHORIZED
COMMERCIAL RELEASE STATUS: NOT READY
```
