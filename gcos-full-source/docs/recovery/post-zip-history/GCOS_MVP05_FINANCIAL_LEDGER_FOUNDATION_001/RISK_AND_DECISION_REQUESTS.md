# GCOS MVP-05 财务 Ledger 风险与最小决策请求

任务编号：`GCOS-MVP05-FINANCIAL-LEDGER-FOUNDATION-001`  
文档状态：DESIGN COMPLETE / DECISIONS PENDING / NO DATABASE OPERATION  
适用边界：本文件只提出最小决策请求，不修改冻结架构、冻结决策、0001–0023 Migration、V2 Ledger 控制文件或历史基线。

---

## 0. 判定原则

财务 Ledger 是审计性子账，不是钱包、托管账户、银行账户、电子货币账户或商户可提现余额账。任何未获批准的政策默认值、账户映射、真实 Provider 事实或资金动作都必须 fail closed。

本文件把事项分为两类：

1. **工程已在草案内闭合**：属于设计一致性或实现细节，已在本任务设计文档中修正，不需要创始人裁决。
2. **必须外部裁决**：涉及财务政策、资金语义、冻结架构变更、运行态权限或真实 Provider，必须由创始人或 Finance 明确批准后，才能进入源码实现或 Migration 执行。

---

## 1. 风险登记册

| ID | 风险 | 等级 | 当前证据 | 影响 | 当前处置 | 是否阻断实施 |
|---|---|---|---|---|---|---|
| R-FL-001 | 把订单状态等同财务入账状态 | P0 | `order.service.ts` 当前只有单一 `status`；`derivePaymentStatus` 是展示别名；PAY-EI 明确 `CANDIDATE` 非履约授权。 | 可能出现订单 `paid` 但收入未入账，或事件成功但资金事实未确认。 | Ledger 独立消费可信财务事件；支付成功分录建议与 Order CAS 同事务；订单状态不得作为入账触发。 | 需 DR-FL-010 裁决事务边界。 |
| R-FL-002 | 内部 Ledger 被误解为平台钱包 | P0 | PRD F.11/FIN-001~003 及 `PRD_TABLE_F11_LEDGER.json`、`PRD_TABLE_FIN_LEDGER_NOTE.json`。 | 可能形成商户可提现余额、托管或电子货币风险。 | 商户本金只写 `financial_observation` / memo；`MEMO_OBSERVATION` 账户禁止进入 `journal_line`；无提现表、字段或 API。 | 已在设计内闭合；源码实现阶段需静态测试守住。 |
| R-FL-003 | 账户映射策略未经财务批准 | P0 | Chart of Accounts 与映射矩阵为工程草案；PRD 要求合同、税务、Provider 条款优先。 | 错误科目、错误收入确认时点、错误费用承担方。 | 未命中唯一策略时 fail closed，进入 `NEEDS_REVIEW`；不得猜测科目。 | 需 DR-FL-008。 |
| R-FL-004 | `customer_order.amount_minor` 与 Quote 金额映射未闭合（OPEN-2） | P0 | 既有源码与 PRD 冻结决策尚未确认 Ledger 可信基数。 | 入账基数与买家应付、商品本金或商户净额混淆。 | Ledger 草案读取 Quote 快照；实施前必须确认具体字段。 | 需 DR-FL-003。 |
| R-FL-005 | 幂等键在平台级事件中因 NULL 不去重 | P0 | PostgreSQL 唯一约束对多个 NULL 不去重；PostgreSQL 16 运行态尚未验证。 | 平台级 report / reconciliation 事件可能重复入账。 | 草案统一使用 `COALESCE(tenant_id, '')` 表达式唯一索引，并增加 FL-S-021 / FL-PG-023 测试。 | 已在草案内闭合；运行态待验证。 |
| R-FL-006 | 不可变事件表与状态更新冲突 | P0 | 原草案同时要求 `financial_event` 禁止 UPDATE 和 `state` 就地更新。 | 要么破坏不可变性，要么无法表达 POSTED/REVERSED。 | 改为 `recorded_state` 不可变 + `financial_event_state_transition` append-only；Up/Down 与测试矩阵同步。 | 已在草案内闭合。 |
| R-FL-007 | 重复退款或部分退款超过可退上限 | P0 | 业务矩阵定义 `rB/rM` 分摊与累计上限，但具体舍入模式和 DB 强制时机未批准。 | 多退、重复冲回、收入冲减错误。 | DEFINER 必须在同事务行锁下校验累计冲回；未命中 policy 时 fail closed。 | 需 DR-FL-009。 |
| R-FL-008 | Provider 费用、退款手续费、reserve、负余额会计归属未确认 | P1 | PRD E2/F.5/F.6/F.7；当前 fee 为 0 skeleton。 | 费用承担方错误或把商户本金记入 GCOS 损益。 | 未有可信合同/Provider 事实时只写 observation。 | 需 DR-FL-008 扩展确认；生产启用前必须关闭。 |
| R-FL-009 | 对账差异被人工删除或自动忽略 | P1 | PRD F.12 / FIN-003 三方对账要求。 | 审计链断裂，差异无法追溯。 | `reconciliation_case` 状态推进但关闭证据不删除；差异审批后才产生 adjustment journal。 | 已在设计内闭合；PG 测试待验证。 |
| R-FL-010 | UNKNOWN 被误判成功或失败 | P0 | PAY-EI FIX-012：UNKNOWN 必须新连接/新事务权威核验。 | 盲目冲正、重复履约或错误入账。 | 沿用 PAY-EI 结果语义；UNKNOWN 写 operation + recovery task；不得直接冲正。 | 已在设计内闭合；实现阶段需复测。 |
| R-FL-011 | DEFINER 权限过宽或 search_path 不安全 | P0 | 0001–0023 既有安全模式要求固定 search_path、public 限定、PUBLIC REVOKE。 | 越权写账、跨租户读取、搜索路径劫持。 | 草案只给签名与边界；角色/GRANT 必须待授权；禁止 `BYPASSRLS` 依赖。 | 需 DR-FL-005。 |
| R-FL-012 | 运行态 schema 基线不足 | P0 | 当前隔离库缺 `checkout_attempt`、`guest_order_trust_anchor`、`order_fulfillment_bridge`；0016–0022 NOT CURRENT。 | Ledger 运行态与 E2E 无法验证。 | 不执行任何 Migration；等待 `DECISION_REQUEST_RUNTIME_SCHEMA_BASELINE_001.md` 的 A/B/C 裁决。 | 需 DR-FL-007。 |
| R-FL-013 | Down 删除财务审计历史 | P0 | 财务账本 append-only；Down 草案已有非空拒绝 guard。 | 不可逆审计数据丢失。 | Down fail-closed：任一财务事实/状态转换/审计/reconciliation 表非空即拒绝；空库才可 DROP。 | 已在草案内闭合；运行态待验证。 |
| R-FL-014 | 测试子账污染生产财务报表 | P1 | 现有 Mock payment 路径与生产环境分类要求隔离。 | 生产报表出现测试收入/退款。 | Mock 环境只允许 `is_test=true` 隔离子账；生产环境禁止模拟支付订单；源码测试矩阵 FL-S-018。 | 已在设计内闭合；实现和 PG 测试待验证。 |

---

## 2. 最小决策请求

### DR-FL-003 — 确认 Ledger 可信金额基数

**背景**：`OPEN-2` 未确认 `customer_order.amount_minor` 与 Quote 五项金额字段的映射。  
**问题**：支付成功入账应以哪个字段为可信基数？  
**推荐选项**：以 Quote 冻结快照中的 `buyer_payable_total_minor` 作为买家支付事实基数，并以 `product_amount_minor`、`buyer_platform_fee_minor`、`merchant_commission_minor` 分别支撑本金观察、买家费用收入和商户抽成收入；订单金额仅用于一致性校验。  
**未批准前行为**：只允许零费用、纯 observation 的设计验证；不得启用生产入账。  
**决策人**：创始人 + Finance。

### DR-FL-005 — 财务 owner 角色与 DEFINER 授权

**背景**：当前任务禁止修改 PostgreSQL 角色、权限、RLS；草案只定义函数边界。  
**问题**：是否授权在独立 Migration 中创建最小权限财务 owner，并向受控服务角色 GRANT EXECUTE？  
**推荐选项**：创建独立 `gcos_financial_owner` 作为函数 owner；`gcos_app` 无直接 DML/平台配置 SELECT；只授予签名明确的 DEFINER 函数 EXECUTE；保持固定 `search_path = pg_catalog, public, pg_temp` 与 `PUBLIC REVOKE`。  
**未批准前行为**：不创建角色、不改 ACL、不执行 0024。  
**决策人**：创始人。

### DR-FL-006 — Migration 0024 编号与 V2 Ledger 注册

**背景**：0023 当前为 UP CURRENT；0024 尚未注册。  
**问题**：是否确认下一版本使用 0024 并通过 V2 Ledger 正式登记？  
**推荐选项**：使用独立 0024 Up/Down，不修改 0001–0023、V2 控制文件或历史基线；执行前确认 0023 UP CURRENT 与目标库身份。  
**未批准前行为**：草案仅作为设计文件存在。  
**决策人**：创始人。

### DR-FL-007 — 运行态 schema 基线

**背景**：当前隔离库缺三张 E2E 关键表，0016–0022 NOT CURRENT。  
**问题**：选择 `DECISION_REQUEST_RUNTIME_SCHEMA_BASELINE_001.md` 的 A/B/C。  
**推荐选项**：A — 在同一隔离库通过 V2 Ledger 正式执行 0016–0022 Up，再重跑 E2E 与 Ledger 运行态测试。  
**未批准前行为**：保持 `RUNTIME E2E BLOCKED`，不得把离线 PASS 写成运行态 PASS。  
**决策人**：创始人。

### DR-FL-008 — 账户映射策略与费用承担方

**背景**：科目、收入确认时点、Provider 费用承担方、税务处理需财务政策依据。  
**问题**：是否批准 `account_mapping_policy` 初版？  
**推荐选项**：先批准零费用与纯 observation 的安全初版；真实费率、SaaS/资源收入、Provider fee expense 按合同与财务政策逐项批准。  
**未批准前行为**：任何未命中策略的入账请求 fail closed 并进入 `NEEDS_REVIEW`。  
**决策人**：Finance + 创始人。

### DR-FL-009 — 部分退款分摊与累计冲回上限

**背景**：PRD E2 给出默认冲回方向，但舍入模式、分摊基数和累计上限需要确定。  
**问题**：部分退款如何计算 `rB/rM`，以及数据库级如何防止超额？  
**推荐选项**：按费用类型和交易币种分别累计；分摊基数取可退款商品金额 / 原商品金额；舍入模式由市场 policy 保存；DEFINER 在行锁下校验 `累计冲回 <= 原金额`，超限返回 `REVERSAL_LIMIT_EXCEEDED`。  
**未批准前行为**：不得启用部分退款生产入账。  
**决策人**：Finance + 创始人。

### DR-FL-010 — Ledger posting 与 Order settlement 的事务边界

**背景**：当前 `OrderSettlementAdapter` 已做 order CAS、entitlement、bridge，但不写 Ledger。  
**问题**：财务分录是否与订单履约同事务？  
**推荐选项**：同事务提交；任一环节失败整体回滚；PAY-EI side effect 记为 REJECTED/DEFERRED，由 recovery worker 以相同幂等键重试。  
**替代方案**：异步补记必须定义补偿流程、恢复 SLA 和用户可见状态，不得长期容忍“paid 未入账”。  
**未批准前行为**：不修改当前 settlement adapter 的冻结/已验收语义。  
**决策人**：创始人。

---

## 3. 明确不在本任务请求的事项

本任务不请求以下授权：

- 连接生产数据库或真实 Provider。
- 使用真实支付密钥、真实资金、真实退款或真实结算。
- 创建任何商户可提现余额、钱包、充值、提现或内部转账能力。
- 修改 PAY-SM 冻结 reducer、payment.ts、webhook.ts、amount.ts、order.service.ts 的冻结语义。
- 修改 0001–0023 Migration、V2 Ledger 控制文件或历史基线。
- 执行任何 SQL、Migration、角色/权限/RLS 变更。
- 宣称商业发布就绪。

---

## 4. 当前结论

```text
DESIGN RISK REVIEW: COMPLETE
ENGINEERING-LEVEL CONTRADICTIONS: RESOLVED IN DESIGN DRAFTS
EXTERNAL DECISIONS REQUIRED: DR-FL-003 / 005 / 006 / 007 / 008 / 009 / 010
SOURCE IMPLEMENTATION: NOT AUTHORIZED IN THIS TASK
MIGRATION 0024: DRAFT ONLY / NOT EXECUTED
DATABASE RUNTIME: NOT VERIFIED
COMMERCIAL RELEASE STATUS: NOT READY
```
