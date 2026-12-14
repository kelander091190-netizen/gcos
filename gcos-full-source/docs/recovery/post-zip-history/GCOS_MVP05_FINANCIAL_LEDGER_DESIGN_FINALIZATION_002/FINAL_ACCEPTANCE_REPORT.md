# GCOS MVP-05 财务 Ledger 设计最终收敛验收报告

任务编号：`GCOS-MVP05-FINANCIAL-LEDGER-DESIGN-FINALIZATION-002`  
任务性质：既有 Ledger 设计最终收敛  
设计负责人：ChatGPT  
实施负责人：WorkBuddy  
报告状态：FINALIZATION COMPLETE / SOURCE NOT IMPLEMENTED / DATABASE NOT VERIFIED  

---

## 1. 最终结论

本任务以 `GCOS-MVP05-FINANCIAL-LEDGER-FOUNDATION-001` 为唯一基础，完成七项决策收敛、退款账户方向修正、累计退款数学定义、同事务提交契约、Owner/DEFINER/RLS 安全设计、专用 PG16 E2E 库边界、风险登记与最终验收报告。

未重新创建独立架构，未修改冻结支付/订单设计，未修改业务源码、Migration、数据库角色、权限、RLS 或 V2 Ledger 控制文件。

```text
FINAL DESIGN: COMPLETE
SOURCE IMPLEMENTATION: NOT IMPLEMENTED
MIGRATION 0024: DRAFT ONLY / NOT EXECUTED
POSTGRES 16 RUNTIME: NOT VERIFIED
REAL PROVIDER / REAL FUNDS: NOT CONNECTED
COMMERCIAL RELEASE STATUS: NOT READY
```

---

## 2. 交付文件

| 文件 | 结论 |
|---|---|
| `FINAL_FINANCIAL_LEDGER_DESIGN.md` | 最终架构设计，基于 BASE-001，不新建独立架构。 |
| `FINAL_BUSINESS_POSTING_MATRIX.md` | 最终 11 类业务矩阵，补齐六种退款资金状态与账户方向。 |
| `FINAL_DECISION_RESOLUTION.md` | 七项决策最终方案、前置条件与未授权事项。 |
| `FINAL_SOURCE_IMPLEMENTATION_SPEC.md` | 后续获授权时的源码实施规格、接口、同事务契约与恢复边界。 |
| `FINAL_POSTGRES16_TEST_MATRIX.md` | 67 项 PG16 运行态测试矩阵，专用 E2E 库与历史 DOWN 库严格隔离。 |
| `FINAL_RISK_REGISTER.md` | 18 项风险与 7/7 决策关闭状态。 |
| `SHA256_MANIFEST.txt` | 本目录非清单文件 SHA-256。 |
| `FINAL_ACCEPTANCE_REPORT.md` | 本报告。 |

原始 BASE-001 文件保留，未覆盖、未删除。BASE-001 自身 `SHA256_MANIFEST.txt` 复核结果仍为 18/18 OK。

---

## 3. 七项决策收敛

| 决策 | 结论 |
|---|---|
| DR-FL-003 | Quote 冻结金额快照为唯一财务金额基数；Provider、Order、Quote 一致性校验完整。 |
| DR-FL-005 | 独立 `NOLOGIN` 财务 owner；无 `BYPASSRLS`；最小 DEFINER；固定 `search_path`；RLS ENABLE+FORCE。 |
| DR-FL-006 | 0024 追加式 V2 Ledger 注册；不改 0001–0023、V2 控制文件或历史基线。 |
| DR-FL-007 | 专用隔离 PG16 E2E 数据库；历史 DOWN 测试库 `gcos_mvp05_rt_down_test` 保持原状。 |
| DR-FL-008 | v1 零费用与 observation-only；真实收入、税务、Provider fee 必须有 Finance 政策依据。 |
| DR-FL-009 | 累计退款目标金额、scaled residual、上限、行锁、并发幂等、`REVERSAL_LIMIT_EXCEEDED`。 |
| DR-FL-010 | Order CAS、Entitlement、Bridge、Financial Event、Journal、Journal Lines、Audit 同事务；PAY-EI UNKNOWN 恢复边界完整。 |

状态：`7/7 DESIGN RESOLVED`。

---

## 4. 退款方向修正

最终矩阵明确区分：

1. 原始应收尚未收取。
2. 原始应收已通过 Provider 事实收取。
3. Provider 已经实际退款。
4. Provider 退款尚未确认。
5. Provider 从商户 proceeds 扣回。
6. Provider 从 GCOS 自有资金扣回。

核心修正：

```text
原应收已清偿后，不得无条件贷记原 AR。
冲回科目必须由原始分录 + AR 清偿状态 + Provider 实际资金事实共同决定。
```

- AR 未清偿：Dr contra revenue / Cr 原 AR。
- AR 已清偿：Dr contra revenue / Cr `1300-GCOS-CASH-CLEARING` 或对应 Provider settlement receivable。
- Provider 退款未确认：无 journal。
- 商户本金退款：只 observation。
- GCOS 自有资金退款：冲回 GCOS 费用并 Cr `1300`。

---

## 5. 累计退款数学定义

采用累计目标算法，不使用单次退款独立四舍五入后累加：

```text
round_half_up(n, d) = (2*n + d) // (2*d)

if P0 = 0 and (B0 > 0 or M0 > 0): NEEDS_REVIEW

rB_target = min(B0, round_half_up(B0 * Rcum, P0))
rM_target = min(M0, round_half_up(M0 * Rcum, P0))

deltaB = rB_target - rB_prev
deltaM = rM_target - rM_prev
```

- `sum(delta) = target`，无逐次舍入漂移。
- `rounding_delta_scaled_*` 用于审计精确残差。
- `Rcum > P0`、目标超限或 `delta < 0` 均 fail closed。
- 统一锁序和行锁保证并发幂等。

---

## 6. 收入确认边界

- 订单 `paid` 只代表支付业务状态，不推导收入确认。
- v1 零费用与 observation-only 不确认真实收入。
- 真实收入必须同时满足：
  - Provider 权威支付事实。
  - Quote 冻结金额基数。
  - 合同履约义务完成或按政策递延。
  - Finance 批准的账户映射和收入确认时点。
  - 税务边界明确。
- SaaS / 资源服务存在未履行义务时必须递延，不在 payment capture 一次性确认。

---

## 7. 同事务与失败恢复

同事务对象：

```text
financial_event
order CAS
entitlement
order_fulfillment_bridge
journal
journal_line
financial_event_state_transition
financial_idempotency
financial_audit_log
```

- 明确失败：整笔回滚，PAY-EI side effect 为 REJECTED / DEFERRED，同键重试。
- UNKNOWN：新连接/新事务按幂等键核验。
- 全部存在：CONFIRMED_COMMITTED。
- 全部不存在：允许同键重试。
- 部分存在：Fail-Closed 安全事件，不自动补写或冲正。
- PAY-SM reducer 和 `fact.to` 权威出口未改。

---

## 8. 安全与隔离

- 平台级幂等使用 `(scope, COALESCE(tenant_id, ''), idempotency_key)`。
- 所有含租户数据表 RLS `ENABLE + FORCE`。
- 财务 owner 为 `NOLOGIN`，无 `BYPASSRLS`。
- DEFINER 固定 `search_path = pg_catalog, public, pg_temp`。
- `PUBLIC REVOKE`，只向受控服务角色 GRANT EXECUTE。
- 专用 PG16 E2E 库与历史 DOWN 测试库严格分离。

---

## 9. 集中审查与修复

按任务要求只执行一次集中审查，发现并修复以下 4 类问题：

1. PG16 矩阵汇总与实际条目数不一致：修正为 67 项，其中 P0 61、P1 6。
2. `P0 = 0` 且费用大于 0 时退款比例分母未定义：在决策、设计、矩阵、源码规格和 PG16 测试中加入 `NEEDS_REVIEW` 规则。
3. 源码规格的退款算法伪代码使用了未定义的 `min`：改为 `bigintMin`。
4. 文档措辞瑕疵：修正 `tenant` 缩进与 `digestion` 用词。

未进行重复设计循环；原始 BASE-001 文件未修改。

---

## 10. 冻结与授权边界

静态复核：

```text
FROZEN_STATIC_SHA_CHECK total=59 match=59 mismatch=0
BASE-001 SHA256_MANIFEST: 18/18 OK
```

本任务未：

- 修改业务源码。
- 创建或执行 Migration。
- 连接数据库或执行 SQL。
- 修改 PostgreSQL 角色、权限或 RLS。
- 修改 V2 Ledger 控制文件。
- 连接真实 Provider。
- 使用真实资金。
- 执行退款或结算。
- 进行生产部署。

---

## 11. 剩余阻断

1. Ledger 源码尚未实现。
2. 0024 Migration 尚未正式化或执行。
3. 财务 owner 角色与 ACL 尚未授权。
4. 专用 PG16 E2E 数据库尚未确认和创建。
5. 真实收入、税务、Provider fee 的 Finance 政策尚未批准。
6. 真实 Provider、真实资金、退款、结算、生产部署、S6–S8 尚未授权。
7. 支付订单 E2E 运行态仍受运行态 schema baseline 决策影响。

---

## 12. 停止点

```text
TASK STATUS: COMPLETE — DESIGN FINALIZATION ONLY
NEXT ACTION: WAIT FOR SOURCE IMPLEMENTATION AUTHORIZATION
COMMERCIAL RELEASE STATUS: NOT READY
```
