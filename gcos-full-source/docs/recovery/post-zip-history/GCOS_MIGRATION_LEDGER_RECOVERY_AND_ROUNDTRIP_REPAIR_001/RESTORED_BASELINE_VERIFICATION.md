# 恢复后基线验证

**任务：** `GCOS-MIGRATION-LEDGER-RECOVERY-AND-ROUNDTRIP-REPAIR-001`  
**目标库：** `gcos_mvp05_rt_down_test`  
**结论：** `RESTORED BASELINE: VERIFIED`  

---

## 1. 恢复执行

恢复源：`PHASE_B_PRE_ROUNDTRIP_20261202_163257.dump`，SHA/CRC/可恢复性已在 `PRE_RECOVERY_BACKUP_VERIFICATION.md` 中确认。

执行方式：在隔离实例内对目标库 `DROP DATABASE` + `CREATE DATABASE OWNER gcos_test_admin`，随后通过 `pg_restore --single-transaction --exit-on-error` 从执行前 dump 恢复。

前两次 pg_restore 尝试因命令参数问题失败（`-` 被当作文件名、缺少 `docker exec -i`），均由 `--single-transaction` 回滚，未产生部分恢复。第三次修正后 `PG_RESTORE_EXIT=0`，`RESTORE_RESULT=PASS`。完整日志见 `RESTORE_EXECUTION.log`。

## 2. 恢复后结构

```text
V2 表：
  gcos_migration_registry_v2  = absent
  gcos_migration_current_v2   = absent
  gcos_migration_applied_v2   = absent
  gcos_migration_attempt_v2   = absent

legacy 表：
  public.gcos_migration_applied = present
  rows = 24
  all direction=UP = true
  all transaction_result=COMMITTED = true
```

24 条 legacy 行逐条与 successor registry 的 UP SHA 及工作区实际文件 SHA 比对：

```text
mismatches = []
```

即每条 legacy 账本行都有真实 registry/SHA/文件证据支持。

## 3. Schema 比对

```text
备份归档 schema-only 规范化行数 = 2521
恢复库 pg_dump -s 规范化行数   = 2521
```

存在 3 行文本差异，均为 CHECK 约束中冗余括号的 deparse 差异：

- `store_slug_format_chk`
- `website_slug_fmt_chk`
- `website_page_slug_fmt_chk`

查询 `pg_catalog.pg_get_expr(conbin, conrelid, true)` 证实三者表达式树一致：

```text
length(slug) >= 3 AND length(slug) <= 40 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text
length(slug) >= 1 AND length(slug) <= 40 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text
```

结论：`SCHEMA SEMANTICALLY EQUAL — FORMATTING-ONLY DIFFERENCE`，无结构性 schema 差异。证据：`SCHEMA_DIFF_SEMANTIC_CHECK.json`。

## 4. 数据基线

已采集 34 个核心表/视图的恢复后行数，包括用户、租户、店铺、商品、订单、Quote、Cart、Buyer Session、Checkout Attempt、Trust Anchor、履约桥、Website 与费用策略等。机读结果：`RESTORED_BASELINE_VERIFICATION.json`。

该基线来自已验证的执行前逻辑备份，未引入 Phase B 的部分 V2 状态，也未保留 0010 ATTEMPTING；该现场已单独转储至 `PRE_RECOVERY_STOP_STATE_20261202_1653.dump`。

## 5. 判定

```text
RESTORED BASELINE: VERIFIED
LEGACY EVIDENCE: 24/24 MATCHED REGISTRY AND FILE SHA
V2 STATE: CLEAN — NO TABLES, NO ATTEMPTING, NO UNKNOWN
DATA BASELINE: CAPTURED
```
