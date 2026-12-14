# GCOS-MVP05-FINANCIAL-LEDGER-PG16-RUNTIME-VALIDATION-001 — 最终运行态验收报告

任务类型：PostgreSQL 16 真实运行态验证  
授权状态：`FOUNDER APPROVED — ISOLATED LOCAL PG16 RUNTIME VALIDATION`  
优先级：P0  
基线：Financial Ledger FINAL SOURCE GATE PASS  
核心 Migration：`0024_financial_ledger`  
目标库：`gcos_fl_pg16_rt_001`  
执行容器：`gcos-mvp05-s2-pg16-test`（`postgres:16.6`，`127.0.0.1:55432 -> 5432/tcp`）  
最终结论：**FINANCIAL LEDGER PG16 RUNTIME ACCEPTANCE: PASS**

---

## 1. 验收边界与证据分层

本 PASS 仅表示：在创始人授权的本地隔离 PG16 数据库中，Financial Ledger 的 0024 Migration、RLS/DEFINER/租户边界、核心账务实操、支付到财务入账链路、备份恢复均通过真实运行态验证。它**不**表示生产发布就绪、真实资金链路已验证或商业发布已批准。

| 验证层 | 结论 | 证据 |
|---|---|---|
| 源码验证 | PASS（范围限定） | FINAL SOURCE GATE 已 PASS；本轮仅对阶段 D 暴露的两个生产 adapter 缺口做定向修复并重新编译，未重开 PAY-SM/PAY-EI 冻结语义 |
| 静态 Migration 验证 | PASS | `FROZEN_SHA_COMPARE_FINAL.log`：59/59 MATCH；0024 Up/Down SHA 与 registry extension 一致 |
| PostgreSQL 16 真实运行态验证 | PASS | `DATABASE_SETUP.json`、`FINANCIAL_LEDGER_PG16_TEST_RESULTS.json`、`MIGRATION_0024_LIFECYCLE.json`、`FINAL_RUNTIME_STATE.json` |
| E2E 集成验证 | PASS | `PAYMENT_TO_LEDGER_E2E_RESULTS.json`：D01–D12 12/12 PASS |
| 备份与恢复验证 | PASS | `BACKUP_RECOVERY_VERIFY.json` 与 `BACKUP_PRETEST.dump` |

商业状态保持不变：`COMMERCIAL RELEASE STATUS: NOT READY`。

---

## 2. 环境与隔离身份

阶段 A 预检证据：`PHASE_A_PRECHECK.json`、`PHASE_A_PRECHECK.log`。

```text
host=127.0.0.1
port=55432
server_version=16.6 (Debian 16.6-1.pgdg120+1)
server_version_num=160006
instance_identity_db=postgres
admin_user=gcos_test_admin (superuser / BYPASSRLS)
target_database=gcos_fl_pg16_rt_001
template_source=gcos_mvp05_rt_test
```

目标库由 `gcos_mvp05_rt_test` 作为 template 创建，因为该源库具备阶段 D 所需的 `checkout_attempt`、`guest_order_trust_anchor`、`order_fulfillment_bridge` 及 PAY-EI 表。历史库 `gcos_mvp05_rt_down_test` 仅做只读存在性检查，**未修改**。

业务路径使用 `gcos_app`；平台路径通过 `SET SESSION AUTHORIZATION gcos_financial_platform_app` 验证；`gcos_test_admin` 仅用于建库、控制表安装、备份恢复与结构断言。

工作区不是 Git 仓库，`git rev-parse` 返回 `not a git repository`。本轮未伪造 Git HEAD，改以文件 SHA-256、Docker 容器身份、PG 实例身份和 V2 Ledger 记录作为证据。

---

## 3. Migration 0024 生命周期

### 3.1 追加注册与 Up

证据：`DATABASE_SETUP.json`。

目标库通过 V2 successor control 安装控制表，legacy import 24 行，随后以独立 registry extension 追加注册 0023/0024。冻结控制文件与 baseline extension 均未修改。

```json
{
  "registry": 52,
  "current_before_extensions": 24,
  "current_after_0023": 25,
  "current_after_0024": 26,
  "blocking_attempts": 0,
  "up0023": "SUCCEEDED / attempt 1",
  "up0024": "SUCCEEDED / attempt 2"
}
```

最终 0024 文件 SHA：

```text
infrastructure/db/0024_financial_ledger.sql
f7ab0570caf2e3c41ed2d86454ccfe01e9c1c2a1fc103790455ed67135fca80d

infrastructure/db/0024_financial_ledger.down.sql
fe9db5128204e4e94887239e178b23c74a5234a08a8e70bea5886b077c4005d5
```

### 3.2 Down fail-closed 与空库 Down → Up

证据：`MIGRATION_0024_LIFECYCLE.json`。

非空目标库执行 Down 被正式拒绝：

```text
FINANCIAL_LEDGER_DOWN_REFUSED_NONEMPTY
attempt 3 recorded as FAILED
current remains UP / generation 1
blocking attempts 0
```

独立空库 `gcos_fl_pg16_lifecycle_001` 由 `gcos_mvp05_rt_test` 创建，完成受控生命周期：

```text
0023 UP → 0024 UP → 0024 DOWN → 0024 UP
final 0024 direction=UP, generation=3
financial_event=true, journal=true, accounts=15
lifecycle database dropped=true
```

---

## 4. Financial Ledger 核心运行态测试

证据：`FINANCIAL_LEDGER_PG16_TEST_RESULTS.json`。

```text
total=21
passed=21
failed=0
status=PASS
```

覆盖：

- B01–B07：数据库身份、14 张核心表、Chart of Accounts、OBSERVATION_ONLY mapping、RLS `ENABLE + FORCE`、17 个 SECURITY DEFINER 函数 owner/search_path/ACL、7 个 append-only trigger、DEFiner 身份切换。
- C01–C12：事件幂等与首次摘要不可变、租户隔离与上下文清理、平台事件幂等、平台 GUC 伪造拒绝、Journal 平衡/重复/冲突、负向约束、append-only、退款 generation fencing、退款账户方向、退款数学、同事务提交/回滚、UNKNOWN 分类。
- C13–C14（本轮新增）：直接调用 `gcos_financial_write_audit(jsonb)` 与 `gcos_financial_record_observation(jsonb)`，关闭此前仅通过上层服务间接覆盖、未能发现 SQL 运算符优先级缺陷的测试缺口。

---

## 5. 支付到财务入账 E2E

证据：`PAYMENT_TO_LEDGER_E2E_RESULTS.json`。

```text
build=I:/.gcos_api_nest_build_pg16_e2e_fix
total=12
passed=12
failed=0
status=PASS
```

链路使用真实编译后的生产服务：

```text
Buyer Checkout fixture
  → PaymentIntakeService
  → PostgresPaymentIntakeStore
  → OrderExpectedEvidenceProvider
  → OrderSettlementLedgerAdapter
  → gcos_financial_record_event / idempotency / transition / audit
```

12 项结果：

| 场景 | 结果 |
|---|---|
| D01 合法权威支付成功导致履约与财务 Event | PASS |
| D02 重复外部事件 `DUPLICATE_NOOP`，不重复履约/入账 | PASS |
| D03 同 `external_event_id` 不同内容 → `EVENT_ID_CONFLICT` / `needs_review` / 告警 | PASS |
| D04 乱序成功事件不履约 | PASS |
| D05 金额与报价/订单不一致进入隔离，不履约 | PASS |
| D06 UNKNOWN 不履约；权威证据齐备后恢复并恰好结算一次 | PASS |
| D07 已支付且 Order/Entitlement/Bridge 一致 → `ALREADY_FULFILLED` | PASS |
| D08 已支付但 Bridge 不一致 → Fail-Closed 并写审计 | PASS |
| D09 非权威事件不履约 | PASS |
| D10 未确认退款仅 observation，无 Journal | PASS |
| D11 已确认退款且资金源明确 → 平衡 reversal journal | PASS |
| D12 v1 零费用：仅 observation，无收入 Journal | PASS |

PAY-SM/PAY-EI 冻结语义未被修改：只有 `APPLIED + CANDIDATE + fact.to=succeeded` 才进入既定 SettlementPort；`checkout_attempt_id` 仅作本地关联身份，未冒充 Provider payment intent 或 charge。

---

## 6. 本轮发现并关闭的 P0 缺陷

### 6.1 阶段 B 前已关闭的运行态阻断

1. `account_mapping_policy.status` CHECK 不接受 `OBSERVATION_ONLY`，导致 0024 Up 失败。已把该值加入约束并重算 SHA。
2. 0024 Down 提前 drop helper function，触发依赖对象错误。已把 helper drops 移到 table drops 后并重算 SHA。

### 6.2 阶段 D 暴露的三个 P0 缺陷

| ID | 现象 | 根因 | 修复 |
|---|---|---|---|
| P0-D-01 | settlement 返回 `REJECTED`，SQL `FINANCIAL_EVENT_ID_INVALID` / 22023 | `OrderSettlementLedgerAdapter.recordFinancialEvent()` 未传 26 字符 `eventId` | adapter 生成 `newUlid()` 并作为 payload 的权威 eventId；SQL 函数仍是唯一写入权威 |
| P0-D-02 | `FINANCIAL_IDEMPOTENCY_MISSING` / 22023 | 原 adapter 未插入 idempotency reservation，但 finalize 只 UPDATE 已存在行 | 同事务调用 `gcos_financial_idempotency_insert()`，首次摘要不可变、冲突 fail-closed |
| P0-D-03 | `operator does not exist: text ->> unknown` / 42883，位置在 `gcos_financial_write_audit(jsonb)` | 0024 中 `p_payload->>'key'` 与 `||` 未加括号，PostgreSQL 解析为 `(text || jsonb) ->> unknown` | 对 audit 与 observation 函数内相关表达式全部加括号；重算 Up SHA 并重建目标库 |

定向诊断 `E2E_SETTLEMENT_DIAGNOSTIC.js` 在修复后 PASS；完整 E2E 最终 12/12 PASS。

另有两处测试 harness 自身问题已修正，不属于生产缺陷：

- D11 初始 fixture 使用 `MERCHANT_PROCEEDS` 且引用不存在 Journal；根据已批准退款政策，该资金源在存在 GCOS fee portion 时必须 `NEEDS_REVIEW`。E2E 改为通过部署函数创建真实原始 Journal，并使用已知资金源 `GCOS_SETTLEMENT_RECEIVABLE`；预期 reversal 金额为费用部分合计 90，而不是本金 600。
- D12 初始 `providerFact` 未包含 `amountMinor/currency/eventDigest`，被一致性检查正确拒绝；harness 补齐完整 Provider fact 后 PASS。

迭代过程中两次失败的 D06 fixture 留下一条无证据 UNKNOWN 操作与一条已履约但未关闭的 UNKNOWN 操作。为保证最终 E2E 只统计当前 fixture，后者在隔离测试库中被管理员标记为 `CONFIRMED_COMMITTED / FULFILLED`；前者无 inbox/audit 证据，恢复逻辑按设计跳过。该清理仅限 `gcos_fl_pg16_rt_001`，不涉及生产或历史库。

---

## 7. 安全、RLS 与权限

证据：`FINANCIAL_LEDGER_PG16_TEST_RESULTS.json`、`SECURITY_AND_RLS_RUNTIME_REPORT.md`、`FINAL_RUNTIME_STATE.json`。

```text
financial_event_rls_force=1
financial_definer_owned=17
financial_definer_public_execute=0
```

- 11 张核心表 `ENABLE + FORCE` RLS。
- 17 个 `gcos_financial_*` SECURITY DEFINER 函数 owner 为 `gcos_financial_owner`，固定 `search_path = pg_catalog, public, pg_temp`，无 PUBLIC EXECUTE。
- `gcos_app` 伪造 `app.financial_platform='1'` 被拒绝；平台可见性同时校验 `session_user` 成员身份与 GUC。
- 跨租户读取返回 NULL 或 `FINANCIAL_TENANT_MISMATCH`；事务提交后 tenant GUC 清理。
- 当前状态最终核对：`registry=52, current=26, applied=26, attempts=3, blocking=0`。

---

## 8. 冻结文件与 SHA

证据：`FROZEN_SHA_COMPARE_FINAL.log`、`SHA256_MANIFEST.txt`。

```text
FROZEN_SOURCE_FILES_OFFLINE: 9/9 MATCH
MIGRATION_REGISTRY_LOCAL_FILES_OFFLINE: 50/50 MATCH
COMBINED: 59/59 MATCH, mismatch=0, missing=0
```

PAY-SM reducer、`payment.ts`、`webhook.ts`、`amount.ts`、`order.service.ts`、0001–0023 migration、V2 ledger control 与 baseline extension 均未修改。

0024 Up/Down 与 adapter 因本轮授权范围内的 P0 修复发生预期变化，并已纳入本轮 manifest；它们不属于上述 59 个冻结项。

---

## 9. 备份与恢复

证据：`BACKUP_RECOVERY_VERIFY.json`、`BACKUP_PRETEST.dump`。

```text
dump_created_from_current_db=true
dump_bytes=685537
dump_sha256=2871063f23a8bed50a43330bd77e7e195b958fc97e4ea1fbf5a3254778b8e8a9
pg_restore=PASS
restored_registry=52
restored_current=26
financial_event=true
provider_event_inbox=true
accounts=15
mappings=6
restore_database_dropped=true
```

备份在最终修复、DB reset、E2E 与核心测试之后重新生成；不再引用修复前快照。

---

## 10. 未解决与外部授权边界

本轮 PASS 不关闭以下事项：

- 真实收入确认、税务、Provider fee 会计政策仍待创始人/财务裁决。
- 真实 Provider Sandbox/Live 事件、真实退款、真实对账文件、真实结算与 Payout 尚未闭环。
- 生产数据库、真实密钥、云部署、S6–S8 未授权且未触碰。
- 本轮未使用真实资金，未创建钱包、托管账户或商户可提现余额账。
- `COMMERCIAL RELEASE STATUS: NOT READY` 保持不变。

---

## 11. 最终判定

```text
FINANCIAL LEDGER PG16 RUNTIME ACCEPTANCE: PASS
COMMERCIAL RELEASE STATUS: NOT READY
```

0024 正式注册与 Up、Down fail-closed、空库 Down→Up、核心财务测试、RLS/DEFINER/租户/平台路径、事务与退款、支付到 Ledger 真实数据库链路、冻结 SHA 与备份恢复均已通过，且无未关闭的 P0 资金安全问题。
