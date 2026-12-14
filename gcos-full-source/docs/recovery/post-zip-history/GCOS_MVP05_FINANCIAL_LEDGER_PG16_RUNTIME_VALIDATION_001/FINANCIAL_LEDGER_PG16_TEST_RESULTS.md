# Financial Ledger PostgreSQL 16 核心测试结果

证据文件：`FINANCIAL_LEDGER_PG16_TEST_RESULTS.json`  
执行脚本：`PG16_CORE_TESTS.js`  
构建目录：`I:/.gcos_api_nest_build_pg16_e2e_fix`  
目标库：`gcos_fl_pg16_rt_001`

## 汇总

```text
total=21
passed=21
failed=0
status=PASS
```

本轮在最终 0024 SQL 修复、目标库 reset/重建、adapter 重编译后完整重跑。结果取代修复前的 19/19 旧结果。

## 结构与身份

| 用例 | 结果 | 要点 |
|---|---|---|
| B01_database_identity | PASS | `db=gcos_fl_pg16_rt_001`，`server_version` 16.6 |
| B02_expected_tables_present | PASS | 14 张 Financial Ledger 核心表存在 |
| B03_chart_of_accounts_and_mapping | PASS | 15 accounts、6 mappings、5 `OBSERVATION_ONLY`、MEMO 账户 `posting_enabled=false` |
| B04_rls_enable_force | PASS | 11 张表 `ENABLE + FORCE` |
| B05_definer_functions_acl_and_search_path | PASS | 17 个 SECDEF 函数均 owner=`gcos_financial_owner`、固定 search_path、无 PUBLIC EXECUTE |
| B06_append_only_triggers | PASS | 7 个预期 immutable trigger 精确存在 |
| B07_identity_probe_secdef | PASS | `session_user=gcos_app`，`current_user=gcos_financial_owner` |

## 财务与一致性

| 用例 | 结果 | 要点 |
|---|---|---|
| C01_event_insert_duplicate_conflict | PASS | 重复 event 幂等；不同 digest 抛 `FINANCIAL_EVENT_DIGEST_CONFLICT`；首次摘要保留 |
| C02_tenant_isolation_and_context_cleanup | PASS | 跨租户不可见；tenant mismatch fail-closed；commit 后上下文清除 |
| C03_platform_event_idempotency | PASS | 平台事件重复幂等、冲突拒绝；`ownerScope=PLATFORM` |
| C04_journal_balanced_post_and_duplicate | PASS | 平衡 Journal 入账；重复幂等；digest 冲突拒绝 |
| C05_platform_guc_forgery_denied | PASS | `gcos_app` 伪造平台 GUC 被拒，session_user 参与判定 |
| C06_journal_negative_constraints | PASS | 不平衡、混币种、MEMO 账户、重复 line_no 均被拒 |
| C07_journal_append_only | PASS | Journal UPDATE/DELETE 均被 `FINANCIAL_ROW_IMMUTABLE` 拒绝 |
| C08_reversal_state_generation_fencing | PASS | stale generation 不覆盖；新 generation 生效 |
| C09_refund_account_direction | PASS | 未确认退款 `NO_JOURNAL`；AR 未结/已结方向正确；未知资金源与商户本金支付 GCOS 费用被拒 |
| C10_refund_math_domain_regression | PASS | round-half-up、按比例退款、超限拒绝、非正 delta `NO_JOURNAL` |
| C11_same_transaction_commit_and_rollback | PASS | 提交可见、回滚不可见 |
| C12_unknown_recovery_classification | PASS | 全有=`CONFIRMED_COMMITTED`、全无=`RETRY_ALLOWED`、部分=`FAIL_CLOSED` |

## 本轮新增直接覆盖

此前 19/19 未直接调用 `gcos_financial_write_audit()` 与 `gcos_financial_record_observation()`，因此未覆盖阶段 D 发现的 SQL 运算符优先级缺陷。本轮新增：

| 用例 | 结果 | 要点 |
|---|---|---|
| C13_direct_write_audit_definer | PASS | 在 `gcos_app` tenant context 中直接调用 `gcos_financial_write_audit(jsonb)`；重复调用无第二行；`action` 与 `after_digest` 正确；证明 0024 加括号修复在真实运行态生效 |
| C14_direct_record_observation_definer | PASS | 直接调用 `gcos_financial_record_observation(jsonb)`；重复调用无第二行；金额/账户正确；传入 postable account 时 `FINANCIAL_OBSERVATION_ACCOUNT_INVALID` |

## 结论

```text
FINANCIAL LEDGER PG16 CORE TESTS: PASS (21/21)
```
