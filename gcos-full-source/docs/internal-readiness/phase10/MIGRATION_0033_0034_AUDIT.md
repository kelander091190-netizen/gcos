# Phase 10 Migration 0033 / 0034 / 0035 治理复核

## 1. 结论

`MIGRATION_0033_0034_0035_LIFECYCLE: PASS`  
`MIGRATION_LEDGER_REGISTRATION: PASS`  
`MIGRATION_LEAST_PRIVILEGE: PASS`

0033、0034、0035 已在隔离快照库 `gcos_phase10_migration_safety_001` 完成严格逆序 Down（0035 → 0034 → 0033）与正序 Up（0033 → 0034 → 0035）。源运行库 `gcos_phase8_e2e_pg16_rt_001` 未被写入，仅作只读逻辑快照来源。

## 2. 执行证据

脚本：`docs/internal-readiness/phase10/runtime/P10_D_MIGRATION_33_34_35_LIFECYCLE.py`  
证据：`docs/internal-readiness/phase10/runtime/P10_D_MIGRATION_33_34_35_LIFECYCLE.evidence.json`

步骤：

1. `pg_dump -Fc` 快照源运行库，恢复到隔离 scratch 库。
2. 在 scratch 库向 `mfa_recovery_request` 与 `ops_idempotency_request` 各插入一行 sentinel fixture。
3. 基线探针：权限矩阵、表存在性、唯一约束、最小权限、RLS 姿态、`gcos_app` 角色属性、无关联业务表行数。
4. Down 0035 → 0034 → 0033。
5. 正序 Up 0033 → 0034 → 0035。
6. 复验探针与无关数据计数。

共 10 个步骤，全部 PASS。

## 3. 关键断言

### 0033 权限

- Up 后：
  - `PLATFORM_OWNER` 含 `platform:account:legal-hold`
  - `PLATFORM_ADMIN` 含 `platform:account:legal-hold`
  - `PLATFORM_OWNER` 含 `platform:account:recovery-approve`
  - `PLATFORM_SUPPORT` 不含 `platform:account:legal-hold`
- Down 后上述权限位恢复为 0026 矩阵（false）。

### 0034 MFA 恢复请求表

- Up 后 `public.mfa_recovery_request` 存在，sentinel 行可读写。
- Down 后表不存在，恢复请求 sentinel 随表移除；该行为已在隔离环境确认，不影响生产。
- `gcos_app` 无 `DELETE` 权限。

### 0035 Ops 幂等表

- Up 后 `public.ops_idempotency_request` 存在，`ops_idempotency_request_uq` 唯一约束存在。
- `gcos_app` 仅 `SELECT, INSERT`；`DELETE`、`UPDATE` 均为 false。
- 表未启用 RLS / FORCE RLS（false/false）；原因是 buyer 行无 `tenant_id`，且不提供列表/读取 API，隔离由服务端 actor/tenant scope 与复合唯一键保证。
- Down 仅删除该表；业务行、审计行、Outbox 行计数不发生变化。

### 无关数据保护

探针在 Down 前、Down 后、Up 后三次比较以下计数，结果完全一致：

- `ops_ticket`
- `ops_audit_entry`
- `ops_outbox_entry`
- `account_lifecycle`
- `account_lifecycle_audit`
- `financial_account`

`gcos_app` 保持 `rolsuper=false`、`rolbypassrls=false`。

## 4. Ledger 登记

`docs/MIGRATION_EXECUTION_LEDGER.md` 已追加登记 0033、0034、0035 的 Up/Down 文件。  
`pnpm verify:migration-ledger` 实测 PASS，覆盖 40 个 migration files（原 34 个历史文件 + 0033/0034/0035 及对应 Down）。

旧脚本 `verify-migration-ledger` 的原始历史口径仍为 34 个文件；Phase 10 的扩展登记已消除 0033/0034/0035 的账本空白，但未改写历史 34 项判定。

## 5. 边界

- 未执行生产数据库 Migration。
- 未在真实 Provider、真实资金或真实身份资料上验证。
- 0034/0035 的 Down 是隔离环境回滚语义；Down 会丢弃本 Migration 自己的表数据，不宣称可逆数据保留。
- `COMMERCIAL_RELEASE: NOT_READY` 不变。
