# 恢复与 Roundtrip 停止记录 — 2026-12-02 16:58 GMT+8

**任务：** `GCOS-MIGRATION-LEDGER-RECOVERY-AND-ROUNDTRIP-REPAIR-001`  
**目标库：** `gcos_mvp05_rt_down_test`  
**结论：**

```text
RECOVERY: PASS
LEGACY_TO_V2_IMPORT: PASS
DOWN → UP LIFECYCLE: BLOCKED — STOPPED AT DOWN STEP 1 / 0022
HARD STOP: LEGACY_LEDGER_SCHEMA_MISMATCH — HISTORY_NOT_RELIABLY_MAPPABLE
UP AFTER DOWN: NOT EXECUTED
RETRY: NOT ATTEMPTED
DIRECT LEDGER SQL: NOT USED
FROZEN MIGRATION FILES: NOT MODIFIED
DATABASE SWITCH: NOT PERFORMED
COMMERCIAL RELEASE: NOT READY
```

---

## 1. 已完成事项

1. 执行前逻辑备份 `PHASE_B_PRE_ROUNDTRIP_20261202_163257.dump` 已验证：SHA、CRC、`pg_restore --list`、`--schema-only` 全部通过。
2. Phase B STOPPED 现场已独立转储为 `PRE_RECOVERY_STOP_STATE_20261202_1653.dump`。
3. 目标库已重建并从执行前备份恢复，`RESTORE_RESULT=PASS`，schema 语义等价，legacy 24 行 SHA/registry/文件全匹配。
4. Legacy → V2 受控导入完成：current/applied 各 24 行，全部 `UP/generation=1`；attempt 0 行；legacy 未改写；registry 48 行未改写。
5. 已通过唯一执行器发起严格逆序 DOWN。

---

## 2. DOWN 失败

执行入口：

```bash
GCOS_PHASE_B_AUTHORIZED=1 \
./.venvs/credgen-pg312/Scripts/python.exe \
scripts/migration_ledger_executor_v2.py --apply DOWN --db gcos_mvp05_rt_down_test
```

第一步 `0022_bridge_quote_optional:DOWN` 失败：

```text
psycopg2.errors.UndefinedTable:
relation "public.order_fulfillment_bridge" does not exist
PHASE_DOWN_EXIT=1
```

冻结的 `0022_bridge_quote_optional.down.sql` 第 10–11 行引用 `public.order_fulfillment_bridge`：

```sql
IF EXISTS (
  SELECT 1 FROM public.order_fulfillment_bridge WHERE quote_id IS NULL
) THEN ...
```

该表在恢复后的目标库中不存在。

---

## 3. 硬性停止原因

只读核验 `DOWN_FAILURE_STATE_20261202_1658.json` 显示，恢复基线中缺少以下 schema 对象：

```text
public.buyer_session                  = absent
public.buyer_identity_link            = absent
public.quote_line                     = absent
public.checkout_attempt               = absent
public.guest_order_trust_anchor       = absent
public.order_fulfillment_bridge       = absent
```

但 legacy `public.gcos_migration_applied` 有 24 行，其中包含：

```text
0016_buyer_session
0017_buyer_identity
0018_quote_line
0019_checkout_attempt
0020_guest_order_trust_anchor
0021_order_fulfillment_bridge
0022_bridge_quote_optional
```

因此 legacy 账本声明这些 migration 已 COMMITTED UP，但恢复基线缺少对应 schema 对象。导入时只能依据 legacy 账本真实行，不能凭空补写 schema；继续 DOWN 会把“账本声称已执行但对象不存在”的状态误判为可生命周期验证。按任务书：

```text
如果历史状态无法可靠映射，立即停止并保留现场。
```

故触发硬性停止。

---

## 4. 停止时账本状态

```text
registry_v2  = 48
current_v2   = 24，全部 UP / generation 1
applied_v2   = 24，全部 UP / generation 1
attempt_v2   = 1
legacy_applied = 24

attempt:
  attempt_status     = ATTEMPTING
  migration_id       = 0022_bridge_quote_optional
  direction          = DOWN
  generation         = 2
  transaction_result = UNKNOWN
  UNKNOWN count      = 0
```

该 ATTEMPTING 记录由真实执行器生成，未直接 SQL 改写。再次执行同一 generation 会被 `MIGRATION_ATTEMPT_ALREADY_OPEN` 阻断。

---

## 5. 保留现场措施

1. 未重试 DOWN；
2. 未执行 DOWN 后的 UP；
3. 未调用任何 legacy 控制函数；
4. 未直接 SQL 改写 V2 attempt、current 或 applied；
5. 未修改冻结 Migration、registry SHA 或 successor 控制文件；
6. 未切换数据库、未连接生产环境或支付 Provider；
7. 运行日志、失败状态 JSON、停止记录和导入证据全部保留在执行目录。

---

## 6. 需要创始人裁决

在进入第二轮集中验收与修复前，需要先裁决 legacy 账本与实际 schema 不一致的合法处理路径。可选方向仅作决策输入，当前均不执行：

1. 确认目标库故意只含 0015 之前的真实 schema，legacy 0016–0022 行是账本登记而非执行证据，并授权重新定义导入范围；
2. 提供/确认一个同一目标库内可验证的、包含 0016–0022 完整 schema 的恢复源；
3. 授权一次受控 schema 补齐流程，使 0016–0022 对象真实存在后再重建 V2 状态；
4. 授权在账本中明确标记 0016–0022 为“未执行/不可验证”，而不是把它们导入为 UP/generation 1。

在本记录完成前，不得继续 DOWN → UP 生命周期验证。
