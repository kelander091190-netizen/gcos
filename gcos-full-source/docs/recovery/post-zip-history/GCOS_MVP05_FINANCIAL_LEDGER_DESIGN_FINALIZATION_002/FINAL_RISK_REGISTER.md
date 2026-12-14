# GCOS MVP-05 财务 Ledger 最终风险登记册

任务编号：`GCOS-MVP05-FINANCIAL-LEDGER-DESIGN-FINALIZATION-002`  
唯一基础：`GCOS-MVP05-FINANCIAL-LEDGER-FOUNDATION-001`  
文档状态：FINAL RISK REGISTER / DESIGN MITIGATIONS COMPLETE / RUNTIME RISKS UNVERIFIED  
边界：本登记册反映设计收敛后的风险状态，不代表源码或数据库运行态已验证。

---

## 1. 七项决策关闭状态

| 决策 | 状态 | 最终结论 | 仍需外部授权 |
|---|---|---|---|
| DR-FL-003 | RESOLVED | Quote 冻结快照为唯一财务金额基数；Provider/Order/Quote 一致性校验完整。 | 无；实施时按规格读取可信快照。 |
| DR-FL-005 | RESOLVED | 独立 NOLOGIN 财务 owner、无 BYPASSRLS、最小 DEFINER、RLS FORCE、平台门禁。 | 后续授权创建角色、GRANT EXECUTE、运行态验证。 |
| DR-FL-006 | RESOLVED | 0024 追加式 V2 Ledger 注册，不改历史 Migration 或控制文件。 | 后续授权 0024 正式化、目标库和执行窗口。 |
| DR-FL-007 | RESOLVED | 专用隔离 PG16 E2E 库；历史 DOWN 测试库保持原状。 | 后续确认库名、创建/隔离数据库、执行测试。 |
| DR-FL-008 | RESOLVED | v1 零费用与 observation-only；真实收入/税务/Provider fee 需 Finance 政策。 | 真实政策启用需 Finance 批准。 |
| DR-FL-009 | RESOLVED | 累计退款目标金额、scaled residual、上限、行锁、并发幂等、REVERSAL_LIMIT_EXCEEDED。 | 后续源码与 PG16 并发验证。 |
| DR-FL-010 | RESOLVED | Order CAS / entitlement / bridge / event / journal / lines / audit 同事务；PAY-EI UNKNOWN 恢复边界。 | 后续授权修改 settlement adapter 接线与运行态故障注入。 |

结论：`7/7 DESIGN RESOLVED`。

---

## 2. 风险登记

| ID | 风险 | 等级 | 设计处置 | 剩余状态 |
|---|---|---|---|---|
| R-FL-001 | 订单状态被等同财务入账状态 | P0 | 明确分层；order paid 不触发收入确认；同事务写入但不互相推导。 | 设计已缓解；源码与运行态待验证。 |
| R-FL-002 | 内部 Ledger 被误作钱包 | P0 | 商户本金只 observation；无提现余额；MEMO 禁止入 journal_line。 | 设计已缓解；静态测试待实现。 |
| R-FL-003 | 金额基数不一致 | P0 | Quote 快照唯一基数；P+B=T、P-M=N；Provider/Order/Quote 校验。 | 设计已关闭；运行态待验证。 |
| R-FL-004 | 平台级幂等 NULL 去重失败 | P0 | `COALESCE(tenant_id,'')` 表达式唯一索引；测试覆盖。 | 设计已关闭；PG16 待验证。 |
| R-FL-005 | 不可变事件与状态更新冲突 | P0 | `recorded_state` + append-only state transition。 | 设计已关闭；PG16 待验证。 |
| R-FL-006 | 退款冲回原 AR 造成错误贷方余额 | P0 | 按 AR 清偿状态和 Provider 资金事实选择冲回科目；禁止无条件贷记 AR。 | 设计已关闭；源码/PG16 待验证。 |
| R-FL-007 | 部分退款累计舍入漂移 | P0 | 累计目标算法，sum(delta)=target，scaled residual 审计。 | 设计已关闭；数学测试待实现。 |
| R-FL-008 | 并发退款重复冲回 | P0 | 幂等键 + 行锁 + 统一锁序 + `financial_reversal_state`。 | 设计已关闭；并发测试待实现。 |
| R-FL-009 | UNKNOWN 被误判成功或失败 | P0 | 新连接/新事务权威核验；全部存在/全部不存在/部分存在三分法。 | 设计已关闭；故障注入待实现。 |
| R-FL-010 | DEFINER 权限过宽 | P0 | NOLOGIN owner、无 BYPASSRLS、固定 search_path、PUBLIC REVOKE、最小 EXECUTE。 | 设计已关闭；角色创建与 ACL 待授权/验证。 |
| R-FL-011 | 真实收入政策未经批准 | P0 | v1 零费用 observation-only；非零费用 fail closed。 | 设计已关闭；真实政策启用仍阻断。 |
| R-FL-012 | 收入确认仅凭 order paid | P0 | 合同履约义务 + Finance policy；SaaS/resource 递延。 | 设计已关闭；Finance 政策待批准。 |
| R-FL-013 | 0024 注册污染历史账本 | P0 | 追加式 V2 注册；历史 Migration 和控制文件不改。 | 设计已关闭；执行待授权。 |
| R-FL-014 | 历史 DOWN 测试库被污染 | P0 | 专用 PG16 E2E 库；历史库不写不跑。 | 设计已关闭；库创建待授权。 |
| R-FL-015 | Down 删除财务审计历史 | P0 | 非空 fail-closed，不删除审计数据。 | 设计已关闭；PG16 待验证。 |
| R-FL-016 | Provider fee / tax 误入账 | P1 | v1 observation-only / disabled；真实政策才启用。 | 设计已关闭；真实政策待批准。 |
| R-FL-017 | 对账差异被自动忽略 | P1 | reconciliation case + 审批后 adjustment；历史不可删。 | 设计已关闭；PG16 待验证。 |
| R-FL-018 | 测试子账污染生产 | P1 | Mock 测试子账与生产隔离；生产禁止 mock 支付。 | 依赖环境门禁；运行态待验证。 |

---

## 3. 剩余商业/实施阻断

1. Ledger 源码尚未实现。
2. Migration 0024 尚未正式化或执行。
3. 专用 PG16 E2E 数据库尚未确认、创建或验证。
4. 财务 owner 角色与最小 ACL 尚未授权。
5. 真实收入、税务、Provider fee 的 Finance 政策尚未批准。
6. 真实 Provider、真实资金、真实退款与结算尚未授权。
7. 生产部署、S6–S8 尚未授权。
8. 支付订单 E2E 运行态仍受运行态 schema baseline 决策影响。

---

## 4. 冻结状态

静态复核结果：

```text
FROZEN_STATIC_SHA_CHECK total=59 match=59 mismatch=0
```

范围：

- 9 个冻结源码/控制文件。
- 50 个迁移注册本地文件（0001–0023 Up/Down 与 0023 相关控制项）。

本轮未修改任何冻结文件、业务源码、Migration、V2 Ledger 控制文件、数据库角色或 RLS。

---

## 5. 最终风险结论

```text
DESIGN RISKS: 7/7 DECISIONS RESOLVED, 18 RISKS TRACKED
SOURCE IMPLEMENTATION RISKS: UNVERIFIED
PG16 RUNTIME RISKS: UNVERIFIED
REAL PROVIDER / FUNDS: NOT AUTHORIZED
COMMERCIAL RELEASE: NOT READY
```
