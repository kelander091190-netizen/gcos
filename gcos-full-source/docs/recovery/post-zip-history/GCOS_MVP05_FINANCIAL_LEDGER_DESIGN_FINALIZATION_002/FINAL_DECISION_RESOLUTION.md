# GCOS MVP-05 财务 Ledger 最终决策收敛

任务编号：`GCOS-MVP05-FINANCIAL-LEDGER-DESIGN-FINALIZATION-002`  
唯一基础：`GCOS-MVP05-FINANCIAL-LEDGER-FOUNDATION-001`  
文档状态：DESIGN FINALIZATION COMPLETE / SOURCE NOT IMPLEMENTED / DATABASE NOT VERIFIED  
边界：本文件只收敛设计决策，不修改冻结支付/订单设计，不执行 SQL/Migration，不连接数据库或 Provider。

---

## 0. 收敛原则

1. 不重新创建独立 Ledger 架构；所有结论只细化 BASE-001 已确定的审计性子账模型。
2. Ledger 不是钱包、托管账户、银行账户、电子货币账户或商户可提现余额账。
3. 订单状态不是财务入账状态，订单 `paid` 不是收入确认的充分条件。
4. 任何未命中唯一财务政策、金额/币种不一致、Provider 事实不可信的情况必须 fail closed，进入 `NEEDS_REVIEW`，不记账、不履约。
5. 七项决策均已在本文件给出可实施结论；其中需要创始人/Finance 外部批准的事项按“前置条件”保留，不伪造批准。

---

## DR-FL-003 — Quote 冻结金额快照为唯一财务金额基数

### 最终决策

`QuoteFinancialSnapshot` 是 Ledger 唯一权威财务金额基数。任何客户端金额、订单展示金额、Provider 事件摘要、结算报表金额都不得单独作为入账基数。

### 权威字段

```text
quote_id
quote_hash
product_amount_minor          = P0
buyer_platform_fee_minor      = B0
merchant_commission_minor     = M0
buyer_payable_total_minor     = T0
merchant_net_amount_minor     = N0
pricing_currency
transaction_currency
fee_policy_version
```

冻结快照必须满足：

```text
P0 + B0 = T0
P0 - M0 = N0
pricing_currency = transaction_currency
```

### Provider / Order / Quote 一致性校验

payment captured 入账前必须全部通过：

| 校验 | 规则 | 失败结果 |
|---|---|---|
| 绑定关系 | `checkout_attempt.quote_id → quote.id`，`checkout_attempt.order_id → customer_order.id`，三者 tenant 相同，attempt 状态为 succeeded。 | `EVIDENCE_MISMATCH` / `NEEDS_REVIEW` |
| 金额基数 | trusted expected evidence.amount = `T0`。 | `EVIDENCE_MISMATCH` |
| 币种基数 | expected evidence.currency = `transaction_currency`。 | `EVIDENCE_MISMATCH` |
| Provider 金额 | Provider captured amount 与 expected evidence 完全一致；若 Provider 报告 gross/fee/net 分解，必须有 Finance 批准的费用映射，不允许自行用差额推算收入。 | `NEEDS_REVIEW` |
| 结算币种 | `settlement_currency` 可与交易币种不同，但只能写 observation + FX evidence；不得跨币种净额入账。 | `NEEDS_REVIEW` |
| 摘要不变 | 首次 `request_hash/first_digest` 不可覆盖；同键不同摘要进入 `FINANCIAL_IDEMPOTENCY_CONFLICT`。 | 冲突隔离，不记账 |
| 订单状态 | 订单只能由 trusted settlement adapter 在成功事实后 CAS 到 paid；订单状态不得反向推导财务事实。 | fail closed |

### 前置条件

- 源码实施时 `QuoteFinancialSnapshot` 必须从数据库可信读取。
- OPEN-2 以本决策关闭：不需要再寻找第二个金额基数。
- 若未来 Quote 快照字段变化，必须新增 policy version，不覆盖历史快照。

### 未授权事项

- 不接受事件自带金额自证。
- 不接受从 `customer_order.amount_minor` 反推 Quote 金额。
- 不接受无 Finance 政策的 Provider 费用差额推算。
- 不接受跨币种相抵。

---

## DR-FL-005 — 独立财务 Owner、NOLOGIN、无 BYPASSRLS、最小 DEFINER 权限

### 最终决策

Migration 0024 正式实施时创建独立 `gcos_financial_owner`：

```text
NOLOGIN
NOSUPERUSER
NOCREATEDB
NOCREATEROLE
NOREPLICATION
NOBYPASSRLS
```

所有新增财务表、序列、函数和必要 trigger 由该 owner 持有；`gcos_app` 保持登录角色，但不取得财务表直接 DML 权限，也不取得平台配置直接读取权限。

### DEFINER 权限边界

- 所有 Ledger 写路径只通过 `SECURITY DEFINER` 函数。
- 每个函数必须：
  - `SET search_path = pg_catalog, public, pg_temp`
  - 所有对象引用使用 `public.` 限定
  - `REVOKE ALL ... FROM PUBLIC`
  - 只向受控服务角色 GRANT EXECUTE
  - tenant 参数必须与 `gcos_tenant_id()` 一致
  - 不做网络调用、不调用 Provider、不调用外部支付 API
  - 不修改 0001–0023 表或冻结语义
- 函数清单沿用 BASE-001，并新增 `gcos_financial_transition_event(...)`。
- 不使用动态 SQL 拼接租户或金额。

### RLS 安全设计

- 所有含租户数据的财务表 `ENABLE + FORCE ROW LEVEL SECURITY`。
- 租户策略统一为：

```sql
owner_scope = 'TENANT' AND tenant_id = gcos_tenant_id()
```

- `journal_line`、`financial_operation`、`ledger_recovery_task`、`reconciliation_case`、`financial_audit_log`、`financial_event_state_transition` 均必须带 `owner_scope`。
- 平台行不得对租户会话可见；平台财务访问必须通过 `gcos_financial_platform_visible()` 门禁与 DEFINER 函数。
- 明确禁止 `BYPASSRLS`；owner 本身也不能绕过 FORCE RLS。
- 平台配置表 `financial_account`、`account_mapping_policy` 不允许 `gcos_app` 直接 SELECT/DML。

### 前置条件

- 后续授权中明确允许创建 `gcos_financial_owner` 并授予最小 EXECUTE。
- 运行态必须验证角色属性、owner、ACL、search_path、RLS FORCE 与跨租户拒绝。

### 未授权事项

- 本任务不创建角色、不 ALTER ROLE、不 GRANT。
- 不扩大 `gcos_app` 权限。
- 不给任何角色 `BYPASSRLS`、`SUPERUSER` 或平台表直接 DML。

---

## DR-FL-006 — 0024 追加式 Migration 注册

### 最终决策

财务 Ledger 使用新的独立 `0024_financial_ledger.sql` / `.down.sql`。注册只能通过 V2 Ledger 的正式状态转换函数追加新记录，不修改 0001–0023 文件，不修改 V2 控制文件或 baseline extension。

### 注册契约

- 执行前断言：
  - 目标库身份与创始人授权一致。
  - 0023 为 `UP CURRENT`。
  - 0024 尚未注册。
  - 无 UNKNOWN / ATTEMPTING 阻断。
- 执行时：
  - 通过 V2 `assert_allowed / attempt_begin / mark_applied / attempt_finish` 记录 0024:UP。
  - Down 非空时 fail-closed，按 V2 记录 FAILED / ROLLED_BACK，不删除财务历史。
- 注册是追加式：新增 registry/current/applied/attempt 记录；历史 generation 和证据不覆盖。
- 0024 文件本身必须保持独立，不内嵌历史控制文件改写。

### 前置条件

- 创始人明确授权 0024 正式化、目标库与执行窗口。
- 冻结 SHA 复核通过。
- Finance 政策版本至少覆盖零费用与 observation-only 初始路径。

### 未授权事项

- 本任务不创建或执行 0024。
- 不写数据库账本。
- 不修改 `postgres_migration_ledger_control_v2.sql` 或 `postgres_migration_ledger_control_v2_baseline_extension.sql`。
- 不修改 0001–0023 Up/Down 与历史基线。

---

## DR-FL-007 — 专用隔离 PG16 E2E 数据库

### 最终决策

Ledger 与支付订单 E2E 验证必须使用专用隔离 PG16 E2E 数据库。历史 DOWN 测试数据库 `gcos_mvp05_rt_down_test` 保持原状，不用于 Ledger E2E，不重跑 DOWN，不改变其账本或 schema。

### 数据库边界

| 项目 | 专用 E2E 库 | 历史 DOWN 测试库 |
|---|---|---|
| 建议名称 | `gcos_mvp05_financial_ledger_e2e`（最终名称待授权确认） | `gcos_mvp05_rt_down_test` |
| 用途 | 0001–0024 生命周期、Ledger E2E、退款与对账场景 | 历史 DOWN/Roundtrip 证据保留 |
| 写入 | 仅在后续明确授权后写入 | 本任务及后续 Ledger E2E 不写入 |
| 账本 | 独立 V2 Ledger 状态 | 保持当前状态 |
| 数据 | 仅合成测试数据，无生产数据 | 不导入、不导出、不修改 |

### 前置条件

- 创始人确认专用库名称和隔离边界。
- 新库必须证明数据库名、用户、版本、容器/实例身份。
- 新库需通过 V2 Ledger 建立可证明的 0001–0023 基线，再注册 0024。
- 每个测试阶段前后保留只读状态快照。

### 未授权事项

- 本任务不连接任何数据库。
- 不启动 Docker。
- 不创建、删除、恢复或修改历史 DOWN 测试库。
- 不在历史 DOWN 测试库执行 0016–0022 或 0024。

---

## DR-FL-008 — 零费用与 Observation-only 初始映射政策

### 最终决策

`account_mapping_policy` 初始版本 `v1` 只允许：

1. 零费用路径：Quote 快照中 `B0 = 0` 且 `M0 = 0`，不生成费用收入 journal。
2. Observation-only 路径：商户本金、Provider settlement、payout、refund、dispute、reserve、negative balance 只写 `financial_observation`。
3. 无税务分录：税务账户保持 DISABLED，除非 Finance 提供政策依据。
4. 无 Provider fee expense：Provider processing/refund/dispute/FX fee 只写 observation，不进入 `5000/5010/5020/5030`。

### 初始政策语义

| 场景 | v1 行为 |
|---|---|
| 订单创建未付款 | observation，无 journal |
| 支付成功且 B0=M0=0 | 不生成费用收入 journal；可生成支付事实 event 与状态转换 |
| 支付成功但 B0 或 M0 > 0 | fail closed，`NEEDS_REVIEW`，因为 v1 未授权真实收入 |
| 退款 | 若不存在 GCOS 费用 journal，则只写退款 observation，不生成冲回 journal |
| Provider fee | observation only |
| Settlement / payout / reserve | observation only |
| 税务 | observation only / disabled |

### 真实政策启用条件

真实收入、税务与 Provider 费用必须提供：

- 合同或商业条款引用。
- Finance 批准的账户映射与收入确认时点。
- 费用承担方与费率版本。
- 税务处理边界。
- Provider 费用事实字段与解析规则。
- maker-checker 审批记录与生效时间。

### 前置条件

- v1 可由工程实现为安全初始版本。
- 真实政策启用必须另行批准，不能从零费用 skeleton 推断商业意图。

### 未授权事项

- 不启用 SaaS / resource revenue。
- 不启用 tax payable。
- 不启用 provider fee expense。
- 不把 observation 转成收入、应收或可提现余额。

---

## DR-FL-009 — 累计退款目标金额与冲回上限

### 最终决策

部分退款采用“累计目标金额”算法，禁止对每次退款独立四舍五入后累加。

### 数学定义

设：

```text
P0 = 原 Quote product_amount_minor
B0 = 原 Quote buyer_platform_fee_minor
M0 = 原 Quote merchant_commission_minor
Rcum = 当前 Provider 权威确认的累计退款金额（原交易币种）
rB_prev, rM_prev = 本 journal 已累计冲回的买家费用 / 商户抽成
```

定义整数半向上取整：

```text
round_half_up(n, d) = (2*n + d) // (2*d)      n >= 0, d > 0
```

若 `P0 = 0` 且 `B0 > 0` 或 `M0 > 0`，该 Quote 快照无有效退款分摊基数，直接进入 `NEEDS_REVIEW`，不得执行退款比例计算。

累计目标：

```text
rB_target = min(B0, round_half_up(B0 * Rcum, P0))
rM_target = min(M0, round_half_up(M0 * Rcum, P0))
```

本次增量：

```text
deltaB = rB_target - rB_prev
deltaM = rM_target - rM_prev
```

若 `deltaB < 0` 或 `deltaM < 0`，说明 Provider 累计状态回退或事件乱序，进入 `NEEDS_REVIEW`，不生成冲回。

累计舍入差额以精确整数残差保存：

```text
rounding_delta_scaled_B = rB_target * P0 - B0 * Rcum
rounding_delta_scaled_M = rM_target * P0 - M0 * Rcum
```

其实际金额语义为：

```text
rounding_delta_B = rounding_delta_scaled_B / P0
rounding_delta_M = rounding_delta_scaled_M / P0
```

因为每轮都是“目标 - 已累计”，所以 `sum(deltaB) = rB_target`，不产生逐次舍入漂移；残差只作为审计字段保留。

### 退款上限

- `Rcum <= P0`。
- `rB_target <= B0`。
- `rM_target <= M0`。
- `rB_prev + deltaB <= B0`。
- `rM_prev + deltaM <= M0`。
- 任一超限返回 `REVERSAL_LIMIT_EXCEEDED`，不生成 journal，事件进入 `NEEDS_REVIEW` 并告警。
- Provider 退款超过商品本金的部分只写 observation，不自动产生费用冲回。

### 并发与幂等

- 幂等键：`refund:{tenant_id}:{refund_id}:{provider_refund_reference}:{status}:{digest}`。
- 同键同摘要：`DUPLICATE_NOOP`。
- 同键不同摘要：`FINANCIAL_IDEMPOTENCY_CONFLICT`，保留首次摘要。
- 统一锁序：

```text
financial_idempotency → financial_reversal_state → financial_event → journal
```

- 对 `financial_reversal_state` 使用 `SELECT ... FOR UPDATE` 锁定原 journal + currency + fee_type 行。
- 并发第二个退款事件必须等待锁，读取更新后的 `Rcum` 与 `rB_prev/rM_prev`，不能重复冲回。
- 所有计算与 journal 写入在同一事务内完成。

### 前置条件

- 后续源码实现必须建立 `financial_reversal_state` 或等价受控状态表。
- `financial_reversal_state` 必须记录 `Rcum`、`rB_prev`、`rM_prev`、scaled residual、provider evidence digest 与 generation。
- 运行态必须验证并发退款、乱序退款、累计超限与重复事件。

### 未授权事项

- 不使用 Provider 单次退款金额直接独立四舍五入累加。
- 不在退款未确认时生成冲回。
- 不在 `Rcum` 缺失或不可信时猜测。
- 不修改原始 journal。

---

## DR-FL-010 — 同事务提交契约与 PAY-EI 恢复边界

### 最终决策

支付成功时，以下副作用必须在同一数据库事务中提交：

```text
Order CAS
Entitlement
Order Fulfillment Bridge
Financial Event
Financial Event State Transition
Journal
Journal Lines
Financial Idempotency outcome
Financial Audit Log
```

任一环节失败，整笔回滚；不允许“订单 paid 但收入未入账”的异步长期中间态。

### 事务顺序

```text
PAY-EI freeze facts (already persisted)
  → PAY-SM reducePayment (frozen)
  → trusted expected evidence
  → begin DB transaction
      → record financial_event
      → guarded order CAS
      → entitlement
      → bridge
      → post journal + lines
      → transition event to POSTED
      → finalize idempotency + audit
  → COMMIT
```

事务内禁止：

- Provider API / 网络调用。
- 发邮件或外部通知。
- 读取客户端金额。
- 直接修改 PAY-SM 状态机。

### PAY-EI 失败恢复边界

- PAY-EI 只在 `APPLIED + CANDIDATE + fact.to=succeeded` 后允许调用同事务结算入口。
- 事务成功：PAY-EI operation side effect 记为 `FULFILLED` 或 `ALREADY_FULFILLED`。
- 事务明确失败：整体 rollback，side effect 记为 `REJECTED` / `DEFERRED`，由 recovery worker 用相同 idempotency key 重试。
- 提交结果 `UNKNOWN`：
  - 必须用新连接/新事务按幂等键权威核验 order、entitlement、bridge、financial_event、journal。
  - 全部存在 → `CONFIRMED_COMMITTED`。
  - 全部不存在 → 允许同键重试。
  - 部分存在 → Fail-Closed 安全事件，不自动补写、不自动冲正。
- 不得因重试创建第二笔收入、第二份 entitlement 或第二次履约。
- PAY-SM reducer、`fact.to` 权威出口、`CANDIDATE` 语义均不改。

### 收入确认边界

- 订单 `paid` 只证明支付业务状态，不等于收入确认。
- 平台服务费与商户抽成的收入确认时点必须由合同履约义务和 Finance policy 决定。
- v1 零费用下不确认收入。
- 真实费率启用前必须明确：
  - GCOS 服务义务是否在 payment capture 时已完成；
  - 是否存在订阅、资源用量、售后支持等未履约义务；
  - 是否需要递延到 `SAAS_AR` / `RESOURCE_AR`；
  - 税务处理是否允许确认。
- 未命中政策时 fail closed，不凭 order paid 记账。

### 前置条件

- 后续授权允许修改 `OrderSettlementAdapter` 的接线，使其调用 `LedgerPostingPort`。
- 冻结 PAY-SM 与冻结订单语义保持原 SHA。
- 运行态测试覆盖成功、明确失败、UNKNOWN、重复投递、部分存在异常。

### 未授权事项

- 本任务不改源码。
- 不改 PAY-SM reducer。
- 不在 PAY-EI reducer 内写 Ledger。
- 不异步补记收入作为默认方案。

---

## 决策收敛结论

```text
DR-FL-003: RESOLVED — Quote frozen snapshot is the sole financial amount basis
DR-FL-005: RESOLVED — NOLOGIN financial owner, no BYPASSRLS, least-privilege DEFINER, RLS FORCE
DR-FL-006: RESOLVED — 0024 append-only V2 Ledger registration
DR-FL-007: RESOLVED — dedicated isolated PG16 E2E database; historical DOWN DB untouched
DR-FL-008: RESOLVED — zero-fee and observation-only initial policy
DR-FL-009: RESOLVED — cumulative refund target math, cap, locks, idempotency, REVERSAL_LIMIT_EXCEEDED
DR-FL-010: RESOLVED — same-transaction posting contract and PAY-EI UNKNOWN recovery boundary

DESIGN DECISIONS: COMPLETE
SOURCE IMPLEMENTATION: NOT AUTHORIZED
MIGRATION / DATABASE: NOT EXECUTED
COMMERCIAL RELEASE: NOT READY
```
