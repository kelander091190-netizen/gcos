# 0013 DOWN MANUAL PATH CONFIRMATION

**任务：** `GCOS-MIGRATION-LEDGER-HISTORICAL-BASELINE-RECONCILIATION-001`  
**登记时间：** 2026-12-02 GMT+8  
**来源：** 创始人聊天选择「授权人工路径（推荐）」

## 裁决原文要点

```text
比照 0015，为 0013 的 cluster-wide DROP ROLE 建立正式人工 no-op 确认与证据门禁；
不改冻结 SQL，继续 17 项基线 DOWN→UP。
```

## 登记结论

```text
0013 DOWN MANUAL PATH: AUTHORIZED
CLUSTER-WIDE DROP ROLE: MANUAL NO-OP CONFIRMED
FROZEN SQL FILE: NOT MODIFIED
FOUNDER CHAT APPROVAL: PRESENT
FORMAL SIGNATURE: NOT CLAIMED
DIRECT LEDGER SQL: PROHIBITED
```

## 执行边界

1. 仅对 `infrastructure/db/0013_quote_fee.down.sql` 中单独一行：

   ```sql
   DROP ROLE IF EXISTS gcos_s1_owner;
   ```

   做运行时人工 no-op，不落盘修改冻结文件。

2. 其他 DOWN 语句仍由唯一 successor 执行器真实执行。
3. `0013_quote_fee:DOWN` 当前 ATTEMPTING 必须通过 `gcos_migration_attempt_abort_v2` 正式解析为 FAILED/ROLLED_BACK，不做直接 SQL 改写。
4. 重试必须记录证据后缀 `MANUAL-DROP-ROLE-NOOP-CONFIRMED` 与日志 `MANUAL_0013_DROP_ROLE_NOOP_CONFIRMED`。
5. 不得删除或改写 `gcos_s1_owner` 在其他数据库的对象/权限。
