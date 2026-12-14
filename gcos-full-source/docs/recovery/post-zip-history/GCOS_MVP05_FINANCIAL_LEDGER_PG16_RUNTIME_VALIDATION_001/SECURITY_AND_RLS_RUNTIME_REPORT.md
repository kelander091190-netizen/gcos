# Financial Ledger 安全、RLS 与权限运行态报告

证据文件：

- `FINANCIAL_LEDGER_PG16_TEST_RESULTS.json`
- `FINAL_RUNTIME_STATE.json`
- `FROZEN_SHA_COMPARE_FINAL.log`

目标库：`gcos_fl_pg16_rt_001`  
PostgreSQL：`16.6 (Debian 16.6-1.pgdg120+1)`

## 1. 角色边界

| 角色 | 用途 | 属性/限制 |
|---|---|---|
| `gcos_test_admin` | 建库、V2 控制表安装、逻辑备份恢复、结构断言 | superuser / BYPASSRLS，仅管理路径 |
| `gcos_app` | 业务与 E2E 应用路径 | `NOSUPERUSER / NOBYPASSRLS` |
| `gcos_financial_owner` | Financial Ledger 表与 DEFINER 函数 owner | `NOLOGIN / NOSUPERUSER / NOCREATEDB / NOCREATEROLE / NOREPLICATION / NOBYPASSRLS / NOINHERIT` |
| `gcos_financial_platform_app` | 平台级读路径 | 通过 `SET SESSION AUTHORIZATION` 验证，不能仅靠 GUC 自证 |

C07 identity probe 证明：从 `gcos_app` 调用 owner 为 `gcos_financial_owner` 的 SECURITY DEFINER 函数时：

```json
{ "session_user": "gcos_app", "current_user": "gcos_financial_owner" }
```

## 2. RLS

B04 验证 11 张表均 `ENABLE + FORCE`：

```text
financial_idempotency
financial_event
financial_event_state_transition
journal
journal_line
financial_observation
financial_operation
financial_reversal_state
ledger_recovery_task
reconciliation_case
financial_audit_log
```

FINAL_RUNTIME_STATE 复核：

```json
{ "financial_event_rls": 1 }
```

未关闭 RLS，未使用 superuser 绕过业务路径断言。

## 3. 租户隔离

C01/C02/C05 覆盖：

- tenant A 写入的事件对 tenant B 不可见。
- `gcos_financial_assert_tenant($1)` 在 context 与参数不匹配时抛 `FINANCIAL_TENANT_MISMATCH`。
- 事务内 `set_config('app.tenant_id', ...)` 生效，COMMIT 后 context 清除；后续读取无 context 时 fail-closed。
- `gcos_app` 设置 `app.financial_platform='1'` 后，`gcos_financial_platform_visible()` 仍返回 false。
- 伪造平台 context 调用 `gcos_financial_idempotency_insert()` 抛 `FINANCIAL_PLATFORM_CONTEXT_REQUIRED`。

结论：平台可见性不是 GUC 自证，必须同时满足 session_user 属于平台 reader 且平台 GUC 为 1。

## 4. SECURITY DEFINER 与 ACL

B05 与 FINAL_RUNTIME_STATE：

```json
{
  "financial_definer_owned": 17,
  "financial_definer_public_execute": 0
}
```

17 个 `gcos_financial_*` SECURITY DEFINER 函数：

- owner 均为 `gcos_financial_owner`。
- `proconfig` 固定为 `search_path=pg_catalog, public, pg_temp`。
- 无 PUBLIC EXECUTE。
- 对象由 `public.` 显式限定。
- tenant 参数必须与 `gcos_tenant_id()` 一致。

B06 精确验证 7 个 append-only trigger，未使用宽泛 `LIKE` 误计数：

```text
trg_financial_event_immutable
trg_financial_event_state_transition_immutable
trg_journal_immutable
trg_journal_line_immutable
trg_financial_observation_immutable
trg_financial_audit_immutable
trg_account_mapping_policy_immutable
```

C07 验证 `journal` UPDATE/DELETE 均被 `FINANCIAL_ROW_IMMUTABLE` 拒绝。

## 5. v1 零费用资金边界

B03：

```text
financial_account count=15
account_mapping_policy count=6
OBSERVATION_ONLY mappings=5
MEMO_OBSERVATION accounts with posting_enabled=true = 0
```

C06：

- MEMO 账户进入 `journal_line` 被 `FINANCIAL_ACCOUNT_NOT_POSTABLE` 拒绝。
- 不平衡与混币种 Journal 均被拒绝。

D12：

- `postPaymentCaptured` 返回 `OBSERVED_ONLY`。
- `journal=0`。
- 商品本金与结算事实仅进入 `financial_observation`。

D11：

- 退款仅冲销真实费用部分 90；商品本金不进入 reversal journal。
- `MERCHANT_PROCEEDS` + GCOS fee portion 被 fail-closed 拒绝；E2E 使用 `GCOS_SETTLEMENT_RECEIVABLE`。

## 6. 冻结边界

`FROZEN_SHA_COMPARE_FINAL.log`：

```text
[FROZEN_SOURCE_SUMMARY_OFFLINE] total=9 match=9 mismatch=0 missing=0
[MIGRATION_REGISTRY_LOCAL_FILES_OFFLINE] total=50 match=50 mismatch=0 missing=0
[COMBINED_SUMMARY_OFFLINE] total=59 match=59 mismatch=0 missing=0
```

PAY-SM reducer、payment.ts、webhook.ts、amount.ts、order.service.ts、0001–0023 migration、V2 ledger control 与 baseline extension 均未修改。

## 7. 结论

```text
FINANCIAL LEDGER SECURITY / RLS RUNTIME: PASS
```

本结论不扩展到生产权限、真实 Provider、真实资金或商业发布授权。
