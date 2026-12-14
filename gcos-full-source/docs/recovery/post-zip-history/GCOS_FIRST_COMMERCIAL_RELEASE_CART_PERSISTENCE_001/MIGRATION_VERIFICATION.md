# Migration 验证报告

- 任务：`GCOS-FIRST-COMMERCIAL-RELEASE-CART-PERSISTENCE-001`
- 目标库：`gcos_mvp05_s2_test`
- 目标主机/端口：`127.0.0.1:55432`（B 阶段证据中的隔离测试实例）
- 只读连接角色：`gcos_test_admin`
- 只读事务：`transaction_read_only=true`
- 结论：`STOP — MIGRATION HISTORY UNVERIFIABLE`

## 1. 执行前只读核对

脚本：`DB_READONLY_MIGRATION_CHECK.py`
原始结果：`DB_READONLY_MIGRATION_CHECK.json`

```text
READONLY_ASSERTION=PASS
DATABASE_ASSERTION=PASS
CONNECTION_CLOSED=YES
database_identity_confirmed=true
cart_tables_present=true
migration_ledger_available=false
stop_required=true
```

- `current_database()` = `gcos_mvp05_s2_test`
- `current_user()` = `gcos_test_admin`
- `version()` = PostgreSQL 16.6（Debian 16.6-1.pgdg120+1）
- `pg_is_in_recovery()` = false
- `public.cart` = `cart`
- `public.cart_item` = `cart_item`
- `public.gcos_migration_applied` = null
- `public.gcos_migration_sha_registry` = null
- `public.gcos_migration_attempt` = null

连接使用关键字参数、超时和只读启动参数；口令仅从本地环境文件读取，未输出值、DSN、连接串、verifier 或异常文本。未执行任何写语句、DDL、Down、数据库重置或历史记录修改。

## 2. 文件级账本校验

命令：`pnpm --dir <workspace> run verify:migration-ledger`
输出：`MIGRATION_LEDGER_VERIFY_OUTPUT_FINAL.txt`

```text
[verify-migration-ledger] PASS: 34 migration files verified OK
EXIT=0
```

其中：

| 迁移 | 本地 SHA-256 | 结果 |
|---|---|---|
| `0014_cart:UP` | `5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97` | MATCH |
| `0014_cart:DOWN` | `16265935cceb37adb82d094e03623a95bd8c01ba8a5ba09f5ff39b518871f6e4` | MATCH |
| `0014a_cart_guard_fix:UP` | `adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed` | MATCH |
| `0014a_cart_guard_fix:DOWN` | `101d71f3e476ed7561280288ff877b170ed1057c9a7a823a014b9c45e71b8107` | MATCH |

文件级账本一致不等于实时执行状态一致。

## 3. 停止条件

历史证据显示 0014/0014a 已在既有隔离库中执行并提交：

- `docs/recovery/post-zip-history/24_GCOS_MVP05_S2_CART_POSTGRES_MIGRATION_0014_AND_INTEGRATION_VERIFICATION_REPORT.md`
- `docs/recovery/post-zip-history/GCOS_MVP05_S2_CART_T1_POSTGRES_INTEGRATION_EXECUTION_003_REPORT.md`
- `docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PG_READONLY_VERIFICATION_B/`

当前实时库却缺少全部三个 Migration 控制表，因此无法核对：

- 0014/0014a 是否为 APPLIED；
- 已执行文件 SHA 是否与冻结账本相同；
- 是否存在 UNKNOWN attempt；
- 当前 `cart` / `cart_item` 结构是否由这些版本创建。

这同时满足任务书的“Migration 已执行”历史状态与“校验不一致/数据库状态无法确认”停止条件。

## 4. 未执行

```text
MIGRATION 0014 UP: NOT EXECUTED
MIGRATION 0014a UP: NOT EXECUTED
MIGRATION 0014 DOWN: NOT EXECUTED (FORBIDDEN)
MIGRATION 0014a DOWN: NOT EXECUTED (FORBIDDEN)
DATABASE RESET: NOT EXECUTED
HISTORY REWRITE: NOT EXECUTED
TEST FIXTURE WRITE: NOT EXECUTED
POSTGRES INTEGRATION TEST: NOT RUN
```

## 5. 最终状态

```text
OFFLINE MIGRATION FILE LEDGER: PASS 34/34
LIVE MIGRATION HISTORY: UNKNOWN / CONTROL TABLES ABSENT
MIGRATION GATE RESULT: STOP
```

继续数据库验收前，必须由创始人明确裁决如何处理实时控制表缺失与历史执行证据之间的不一致；本任务不自行修复、重置或补写账本。
