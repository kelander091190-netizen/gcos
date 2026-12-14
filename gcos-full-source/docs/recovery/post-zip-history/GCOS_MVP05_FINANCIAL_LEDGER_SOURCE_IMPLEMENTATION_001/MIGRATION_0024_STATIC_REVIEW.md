# Migration 0024 静态结构复核

文件：

- `infrastructure/db/0024_financial_ledger.sql`
- `infrastructure/db/0024_financial_ledger.down.sql`

状态：SOURCE COMPLETE / STATIC TEST PASS / NOT EXECUTED

---

## 1. 结构对象

Up 文件创建 14 张新表：

1. `public.financial_account`
2. `public.account_mapping_policy`
3. `public.financial_idempotency`
4. `public.financial_event`
5. `public.financial_event_state_transition`
6. `public.journal`
7. `public.journal_line`
8. `public.financial_observation`
9. `public.financial_operation`
10. `public.financial_reversal_state`
11. `public.ledger_recovery_task`
12. `public.settlement_report_batch`
13. `public.reconciliation_case`
14. `public.financial_audit_log`

`financial_reversal_state` 是相对 BASE-001 草案的必要补齐，用于累计退款行锁与 generation fencing。

## 2. 幂等与不可变

- `financial_idempotency`：唯一索引 `(scope, COALESCE(tenant_id,''), idempotency_key)`。
- `financial_event`：唯一索引 `(idempotency_scope, COALESCE(tenant_id,''), idempotency_key)`。
- `journal`：唯一索引 `(idempotency_scope, COALESCE(tenant_id,''), idempotency_key)`。
- append-only 触发器覆盖 financial_event、state_transition、journal、journal_line、observation、audit_log、account_mapping_policy。
- 当前状态由 append-only transition 推导，不直接更新 immutable event。

## 3. RLS 与权限

- 11 张 tenant/platform scope 表 `ENABLE + FORCE ROW LEVEL SECURITY`。
- 租户策略：`owner_scope='TENANT' AND tenant_id = public.gcos_tenant_id()`。
- 平台策略：额外要求 `public.gcos_financial_platform_visible()`。
- `gcos_financial_owner`：`NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT`。
- `gcos_financial_platform_reader`：`NOLOGIN ... NOBYPASSRLS NOINHERIT`，仅作为 session_user 成员门禁；本轮未授予 `gcos_app`。
- `gcos_app` 对财务表无直接 DML；仅获得受控函数 EXECUTE。
- 全部 DEFINER 固定 `search_path = pg_catalog, public, pg_temp`。

## 4. DEFINER 函数

已实现 16 个函数：平台/租户上下文辅助、事件记录/读取/状态转换、幂等 get/insert/finalize、journal post/get、observation、reversal state get/upsert/account resolver、audit、reconciliation open。

数据库侧强制：

- 事件 digest / payload SHA 格式。
- 金额安全上限与非负。
- journal 借贷平衡、币种一致、行号唯一、账户可入账。
- MEMO/OBSERVATION 账户不能进入 `journal_line`。
- 退款账户方向不得无条件贷记已清偿 AR。
- reversal state 仅当新 generation 更大时更新。

## 5. Down

Down 首先统计所有财务事实、分录、观察、幂等、冲回、恢复任务、对账与审计行；任意非零即抛出 `FINANCIAL_LEDGER_DOWN_REFUSED_NONEMPTY`，不删除财务证据。角色被有意保留，避免共享基础设施误删。

## 6. 静态验收

`migration-0024.static.test.ts`：7/7 PASS。  
该测试只读取文件内容，不连接数据库、不执行 SQL、不创建角色。

## 7. 未执行事项

- 未注册到 V2 Migration Ledger。
- 未创建 PG16 专用 E2E 库。
- 未执行 Up/Down。
- 未做运行态 RLS/DEFINER/并发/恢复验收。
