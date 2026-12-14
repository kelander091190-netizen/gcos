# GCOS MVP-05 财务 Ledger 最终 PostgreSQL 16 测试矩阵

任务编号：`GCOS-MVP05-FINANCIAL-LEDGER-DESIGN-FINALIZATION-002`  
文档状态：PG16 TEST MATRIX FINAL / NOT EXECUTED  
边界：本矩阵定义后续授权后的运行态验收；本任务未连接数据库、未执行 SQL、未启动 Docker。

---

## 1. 数据库隔离边界

### 1.1 专用 E2E 数据库

后续运行态测试必须使用专用隔离 PG16 E2E 数据库：

```text
建议名称：gcos_mvp05_financial_ledger_e2e
最终名称：待创始人确认
用途：0001–0024 生命周期 + Ledger + Payment/Order E2E
数据：仅合成测试数据
```

必须证明：

- 数据库名、用户名、PostgreSQL 版本、容器/实例身份。
- 与生产库、旧测试库、历史 DOWN 测试库完全隔离。
- 测试前后账本与 schema 快照可复核。

### 1.2 历史 DOWN 测试库

```text
gcos_mvp05_rt_down_test
```

必须保持原状：

- 不执行 0016–0022。
- 不执行 0024。
- 不重跑 DOWN/UP。
- 不改 V2 Ledger 状态。
- 不改 schema、角色、权限、RLS。
- 即便只读连接，也不得作为本轮 Ledger E2E 目标。

### 1.3 执行前置

- 0023 UP CURRENT。
- 无 UNKNOWN / ATTEMPTING 阻断。
- V2 Ledger 可证明 0001–0023 基线。
- 0024 通过正式状态函数追加注册。
- 冻结文件 SHA 59/59 静态一致。
- 创始人明确授权目标库和执行窗口。

---

## 2. 测试分级

| 级别 | 含义 |
|---|---|
| P0 | 未通过则不得进入下一阶段。 |
| P1 | 影响准确性或可审计性，发布前必须关闭。 |
| P2 | 运行观察项。 |

本矩阵当前全部为 **NOT EXECUTED**，不得表述为 PASS。

---

## 3. 身份、账本与 Migration

| ID | 级别 | 场景 | 预期 |
|---|---|---|---|
| FL2-PG-001 | P0 | 专用 E2E 库身份 | db/user/version/container 四项可证明；非历史 DOWN 库、非生产库。 |
| FL2-PG-002 | P0 | 历史 DOWN 库未变更 | 账本、schema、角色与测试前只读快照一致。 |
| FL2-PG-003 | P0 | 冻结 SHA | 9 个冻结源码/控制文件 + 50 个迁移注册文件 SHA 一致。 |
| FL2-PG-004 | P0 | 0024 注册 | 通过 V2 正式函数追加；0001–0023 和 V2 控制文件未改。 |
| FL2-PG-005 | P0 | 0024 Up | 表、索引、CHECK、唯一约束、RLS、trigger、DEFINER 签名与最终规格一致。 |
| FL2-PG-006 | P0 | 0024 Down fail-closed | 有财务事实时拒绝 Down；空库才可逆序 Drop。 |
| FL2-PG-007 | P1 | 账本状态 | current/applied/attempt 状态一致；无 UNKNOWN/ATTEMPTING 阻断。 |

---

## 4. 权限、Owner 与 RLS

| ID | 级别 | 场景 | 预期 |
|---|---|---|---|
| FL2-PG-010 | P0 | Owner 角色属性 | `gcos_financial_owner` 为 NOLOGIN / NOSUPERUSER / NOCREATEDB / NOCREATEROLE / NOREPLICATION / NOBYPASSRLS。 |
| FL2-PG-011 | P0 | 表与函数 owner | 新增财务表、序列、函数 owner 正确。 |
| FL2-PG-012 | P0 | DEFINER search_path | 所有函数固定 `pg_catalog, public, pg_temp`。 |
| FL2-PG-013 | P0 | PUBLIC ACL | 所有新函数 `PUBLIC` 无 EXECUTE；仅受控角色有 EXECUTE。 |
| FL2-PG-014 | P0 | gcos_app 直接 DML | 直接 INSERT/UPDATE/DELETE 不可变财务表被拒绝。 |
| FL2-PG-015 | P0 | RLS FORCE | 所有含租户数据表 ENABLE + FORCE。 |
| FL2-PG-016 | P0 | 跨租户 SELECT | 租户 A 无法读取租户 B 的 event/journal/line/audit/operation/task/case。 |
| FL2-PG-017 | P0 | 跨租户 INSERT | 传入其他 tenant_id 被 RLS/DEFINER 拒绝。 |
| FL2-PG-018 | P0 | 平台行隔离 | 租户会话无法读取 `owner_scope=PLATFORM` 行。 |
| FL2-PG-019 | P0 | 平台门禁 | `gcos_financial_platform_visible()` 对租户会话为 false。 |
| FL2-PG-020 | P0 | 无 BYPASSRLS | 任何财务相关角色均不具备 BYPASSRLS。 |

---

## 5. 金额基数与一致性

| ID | 级别 | 场景 | 预期 |
|---|---|---|---|
| FL2-PG-030 | P0 | Quote 快照 | `P0+B0=T0`、`P0-M0=N0`、币种一致；若 `P0=0` 且费用>0 则 NEEDS_REVIEW。 |
| FL2-PG-031 | P0 | 金额不匹配 | Provider amount != T0 → EVIDENCE_MISMATCH，无 journal、无履约。 |
| FL2-PG-032 | P0 | 币种不匹配 | Provider currency != transaction_currency → NEEDS_REVIEW。 |
| FL2-PG-033 | P0 | Settlement currency 差异 | 只写 observation + FX evidence，不跨币种净额。 |
| FL2-PG-034 | P0 | Tenant/order/quote 绑定不一致 | fail closed，无 journal。 |
| FL2-PG-035 | P0 | 客户端金额输入 | 不接受，Ledger 只读 DB 可信快照。 |

---

## 6. 幂等与冲突

| ID | 级别 | 场景 | 预期 |
|---|---|---|---|
| FL2-PG-040 | P0 | 支付同键同摘要 | DUPLICATE_NOOP，无第二 journal。 |
| FL2-PG-041 | P0 | 支付同键不同摘要 | EVENT_ID_CONFLICT / NEEDS_REVIEW，首次摘要不变。 |
| FL2-PG-042 | P0 | 平台级 NULL tenant 幂等 | 两条 tenant=NULL 相同 scope/key 不能同时写入。 |
| FL2-PG-043 | P0 | 冲突无履约 | `fulfillment_signal=NONE`，order 不变，entitlement 不变。 |
| FL2-PG-044 | P1 | 告警 outbox | 冲突与超限写入告警，去重生效。 |

---

## 7. 零费用与 Observation-only 政策

| ID | 级别 | 场景 | 预期 |
|---|---|---|---|
| FL2-PG-050 | P0 | v1 零费用支付 | B0=M0=0，无收入 journal。 |
| FL2-PG-051 | P0 | v1 非零费用 | B0 或 M0 > 0 → policy miss → NEEDS_REVIEW。 |
| FL2-PG-052 | P0 | Provider fee | 只写 observation，不进 expense journal。 |
| FL2-PG-053 | P0 | Merchant proceeds | 只写 `9000` observation，不进 GCOS 资产负债收入。 |
| FL2-PG-054 | P0 | Tax | v1 不启用 tax payable。 |
| FL2-PG-055 | P0 | MEMO account | 任何 MEMO account 出现在 journal_line 均被拒绝。 |

---

## 8. 退款与冲回

| ID | 级别 | 场景 | 预期 |
|---|---|---|---|
| FL2-PG-060 | P0 | Provider 退款未确认 | 无 journal，只有 refund observation。 |
| FL2-PG-061 | P0 | 全额退款、AR 未清偿 | Dr contra / Cr 原 AR，金额正确。 |
| FL2-PG-062 | P0 | 全额退款、AR 已清偿 | 不贷记原 AR；Cr `1300` 或对应 settlement receivable。 |
| FL2-PG-063 | P0 | Provider 从商户 proceeds 扣回 | 商户本金 observation；GCOS 费用按实际归属拆分。 |
| FL2-PG-064 | P0 | Provider 从 GCOS 自有资金扣回 | Dr contra / Cr `1300`。 |
| FL2-PG-065 | P0 | 部分退款累计算法 | `rB_target/rM_target/delta` 与公式一致。 |
| FL2-PG-066 | P0 | 累计舍入差额 | scaled residual 正确，sum(delta)=target，无漂移。 |
| FL2-PG-067 | P0 | Rcum > P0 | REVERSAL_LIMIT_EXCEEDED，无 journal。 |
| FL2-PG-068 | P0 | 累计状态回退 | delta < 0 → NEEDS_REVIEW，无 journal。 |
| FL2-PG-069 | P0 | 并发退款 | 同 original journal 并发两笔只产生正确一次累计冲回。 |
| FL2-PG-070 | P0 | 重复退款事件 | DUPLICATE_NOOP，不重复冲回。 |
| FL2-PG-071 | P1 | 退款手续费 | 仅 Finance 政策命中才入 5010；否则 observation。 |

---

## 9. 同事务提交与失败恢复

| ID | 级别 | 场景 | 预期 |
|---|---|---|---|
| FL2-PG-080 | P0 | 成功路径 | event/order CAS/entitlement/bridge/journal/lines/state/idempotency/audit 全部提交。 |
| FL2-PG-081 | P0 | journal 失败 | 整笔回滚，order 不变，无 entitlement/bridge。 |
| FL2-PG-082 | P0 | entitlement 失败 | 整笔回滚，无 journal。 |
| FL2-PG-083 | P0 | 明确失败重试 | 相同 idempotency key 重试后只提交一次。 |
| FL2-PG-084 | P0 | UNKNOWN 全部存在 | 新连接核验 → CONFIRMED_COMMITTED。 |
| FL2-PG-085 | P0 | UNKNOWN 全部不存在 | 新连接核验 → 允许同键重试。 |
| FL2-PG-086 | P0 | UNKNOWN 部分存在 | Fail-Closed 安全事件，不自动补写。 |
| FL2-PG-087 | P0 | 迟到成功 | NEEDS_REVIEW，不自动履约、不自动入账。 |
| FL2-PG-088 | P1 | Worker crash | lease/generation 阻止旧 worker 提交，新 worker 同键恢复。 |

---

## 10. 收入确认与对账

| ID | 级别 | 场景 | 预期 |
|---|---|---|---|
| FL2-PG-090 | P0 | 仅 order paid | 不自动生成收入 journal。 |
| FL2-PG-091 | P0 | 政策命中收入 | 仅 Finance policy + 履约义务满足时确认。 |
| FL2-PG-092 | P1 | SaaS/resource 递延 | 未履约时不确认收入。 |
| FL2-PG-093 | P0 | 三方差异 | 打开 reconciliation_case，未审批无 adjustment journal。 |
| FL2-PG-094 | P0 | 差异审批关闭 | 审批后生成 adjustment journal，差异历史保留。 |
| FL2-PG-095 | P0 | 重复 settlement batch | file_sha256 + batch_id 去重。 |

---

## 11. 不可变与审计

| ID | 级别 | 场景 | 预期 |
|---|---|---|---|
| FL2-PG-100 | P0 | UPDATE event/journal/line/audit | 拒绝。 |
| FL2-PG-101 | P0 | DELETE event/journal/line/audit | 拒绝。 |
| FL2-PG-102 | P0 | 状态转换 | 只新增 transition 行，event 不变。 |
| FL2-PG-103 | P1 | 审计完整性 | posting/reversal/resolution 均有 audit log。 |
| FL2-PG-104 | P0 | 失败历史 | 失败尝试不被成功重试覆盖。 |

---

## 12. 最终门槛

```text
TOTAL CASES: 67
P0 CASES: 61
P1 CASES: 6
EXECUTED: 0
PASS: 0
FAIL: 0
STATUS: NOT EXECUTED
```

只有创始人授权专用 PG16 E2E 数据库、0024 Migration 与角色/权限变更后，才能执行本矩阵。历史 DOWN 测试库不得作为替代目标。
