# Final Roundtrip Execution Plan — Gate Closure

**任务：** `GCOS-MIGRATION-LEDGER-ROUNDTRIP-PRE-EXECUTION-GATE-CLOSURE-001`  
**计划对象：** 创始人授权后，在唯一指定隔离库执行一次 Ledger-driven `UP → DOWN → UP`  
**当前状态：** `READY WITH CONDITIONS`  
**执行授权：** `PHASE B REAL DATABASE ROUNDTRIP: NOT AUTHORIZED`

---

## 1. 固定边界

```text
AUTHORIZED ACTION (if founder signs): exactly one UP → DOWN → UP roundtrip
TARGET INSTANCE: gcos-mvp05-s2-pg16-test
TARGET HOST: 127.0.0.1:55432
TARGET VOLUME: gcos-mvp05-s2-pg16-test-data
TARGET DATABASE: PENDING FOUNDER SELECTION — one of:
  gcos_mvp05_s2_test
  gcos_mvp05_rt_test
  gcos_mvp05_rt_down_test
EXECUTION ENTRY: scripts/migration_ledger_executor_v2.py only
REGISTRY: gcos_migration_registry_v2 / successor V2 only
PHASE B GATE: GCOS_PHASE_B_AUTHORIZED=1 only after founder authorization
```

执行方不得推定默认库、不得切换库、不得使用生产凭证、不得把其他候选库作为 fallback。

---

## 2. 执行前强制门禁（任一失败即 STOP）

| 门禁 | 关闭标准 | 失败动作 |
|---|---|---|
| 创始人授权 | 最终授权文件已签署并写明唯一目标库 | STOP；不设 `GCOS_PHASE_B_AUTHORIZED` |
| C1 实时身份 | 容器/host/卷/库名/非生产绑定/隔离凭证全部一致 | `STOP — BLOCKED` |
| C3 逻辑备份 | 指定目标库备份完成、可读取、恢复抽样 PASS、旧备份未删 | STOP |
| C4 V2 状态 | 无旧 APPLIED/V2 冲突；attempt 中 UNKNOWN/ATTEMPTING/FAILED=0 | STOP 并走显式冲突处置 |
| C5 唯一入口 | executor v2 + successor registry + `_v2` 函数 | STOP |
| C6 DOWN 确认 | 高风险 DOWN 逐项确认；0015 不自动 Down | STOP |
| C7 边界 | 无生产 DB/Redis、支付、邮件、云部署、S6–S8 | STOP |
| 48/48 SHA | 所有 UP/DOWN 文件与 V2 registry 一致 | STOP |
| 静态验证 | `verify-migration-ledger-v2.py` 11/11 PASS | STOP |

`MIGRATION_REPLAY_FORBIDDEN_AFTER_0010` 仅由 V2 SQL 强制；离线 16/16 PASS 不覆盖该规则，不得以离线 PASS 替代运行态 SQL 门禁。

---

## 3. 执行顺序

### 3.1 T0 — 初始只读快照

保存：

- 身份预检输出。
- 逻辑备份路径、SHA、可读取性与恢复抽样。
- `gcos_migration_current_v2`、`applied_v2`、`attempt_v2`、`registry_v2` 只读导出。
- 结构快照：表、视图、索引、约束、函数、触发器、RLS、Policy、owner、ACL。
- 48 个 Migration 文件 SHA 与 successor/legacy 控制文件 SHA。

T0 期望：无未解决 UNKNOWN；无旧 APPLIED/V2 冲突；目标库已由创始人指定。

### 3.2 T1 — 首次 UP

UP 顺序固定为 registry `step_order 1..24`：

```text
0001_auth_tenant
0002_store
0003_file_object
0004_product
0005_file_scan_security
0006_orders_delivery
0007_platform_admin
0008_platform_owner_uniqueness
0009_platform_owner_lifecycle
0010_platform_owner_audit_identity
0011_website_builder
0012_website_public_index_acl
0013_quote_fee
0013_quote_access_write.patch
0014a_cart_guard_fix
0014_cart
0015_security_definer_owner_hardening
0016_buyer_session
0017_buyer_identity
0018_quote_line
0019_checkout_attempt
0020_guest_order_trust_anchor
0021_order_fulfillment_bridge
0022_bridge_quote_optional
```

T1 账本验收：

```text
gcos_migration_registry_v2: 48 rows / 24 ids
gcos_migration_current_v2: 24 rows, direction=UP, generation=1
gcos_migration_applied_v2: 24 rows (UP/gen1)
gcos_migration_attempt_v2: 24 rows, status=SUCCEEDED
UNKNOWN / FAILED / ATTEMPTING: 0
```

结构验收：对象清单与 T0 对照；冻结文件 SHA 未变；finalize 10 参签名与 CONSUME/HISTORY_READ intent 白名单未变。

### 3.3 T2 — DOWN

DOWN 必须按 registry 完整逆序执行，内容顺序如下：

```text
0022_bridge_quote_optional
0021_order_fulfillment_bridge
0020_guest_order_trust_anchor
0019_checkout_attempt
0018_quote_line
0017_buyer_identity
0016_buyer_session
0015_security_definer_owner_hardening
0014_cart
0014a_cart_guard_fix
0013_quote_access_write.patch
0013_quote_fee
0012_website_public_index_acl
0011_website_builder
0010_platform_owner_audit_identity
0009_platform_owner_lifecycle
0008_platform_owner_uniqueness
0007_platform_admin
0006_orders_delivery
0005_file_scan_security
0004_product
0003_file_object
0002_store
0001_auth_tenant
```

规则：

```text
down_step_order = 25 - up_step_order
EXECUTOR_SOURCE = registry:step_order
HARDCODED_NEW_DOWN_LIST_USED = false
```

T2 账本验收：

```text
gcos_migration_current_v2: 24 rows, direction=DOWN, generation=2
gcos_migration_applied_v2: 48 rows (UP/gen1 + DOWN/gen2)
gcos_migration_attempt_v2: 48 rows, status=SUCCEEDED
UNKNOWN / FAILED / ATTEMPTING: 0
```

T2 强制人工确认点：

| 步骤 | 条件 |
|---|---|
| `0015` | 不得自动 Down；fail-closed no-op 是设计行为；自动执行失败即保持 UP 状态并停止 |
| `0014` | `cart` / `cart_item` 全表数据不可逆丢失；必须有导出或逻辑备份与逐项确认 |
| `0013_quote_fee` | DROP 7 表、9 函数、`gcos_s1_owner`；必须在 0020/0015 后、patch Down 后；需备份与确认 |
| `0006` | DROP 5 张业务表与 backfill；需备份与确认 |
| `0016–0022` | D-13 schema artifact；不得交易硬删审计/anchor/attempt；需证明零 live 行与保留记录 |
| `0022` | 存在 NULL quote_id 行即 `BRIDGE_QUOTE_NULL_ROWS_PRESENT`；不得删行或伪造 binding |

不得使用 `RT_DOWN_STRUCTURAL.py` 的旧结构 PASS 替代本阶段账本验收。

### 3.4 T3 — 再次 UP

按 T1 的 UP 顺序再次执行 1..24。

T3 账本验收：

```text
gcos_migration_current_v2: 24 rows, direction=UP, generation=3
gcos_migration_applied_v2: 72 rows (UP/gen1 + DOWN/gen2 + UP/gen3)
gcos_migration_attempt_v2: 72 rows, status=SUCCEEDED
UNKNOWN / FAILED / ATTEMPTING: 0
```

T3 结构验收：

- 结构与 T1 基线一致，允许 generation 不同。
- DEF-30 / G12 / RLS / ACL 验收通过。
- buyer/trust anchor/finalize 相关对象签名和 intent 白名单未变。
- D-13 保留对象未被交易硬删。

---

## 4. successor 驱动证据

执行日志必须同时证明：

| 证据 | 要求 |
|---|---|
| 执行入口 | 仅 `scripts/migration_ledger_executor_v2.py` |
| authority | `SUCCESSOR_V2` |
| registry | 48 行 / 24 id，来自 `gcos_migration_registry_v2` seed |
| 函数版本 | 仅 `_v2` 账本函数 |
| 旧控制文件 | 不作为入口；SHA 仍为 `f2bab425...28621` |
| 顺序 | `EXECUTOR_PLAN_UP.json` / `EXECUTOR_PLAN_DOWN.json` 来自 `registry:step_order` |
| 硬编码 | 旧 `NEW_DOWN` 列表未出现 |
| 门禁 | `GCOS_PHASE_B_AUTHORIZED=1` 仅授权后设置，带时间戳 |
| attempt | 每步有 attempt_id、begin/finish、结果、SHA 校验记录 |

---

## 5. 停止与恢复策略

总原则：

```text
STOP FIRST
NEVER AUTO-DOWN
NEVER SKIP
NEVER FABRICATE
NEVER PRODUCTION FALLBACK
MANUAL RECOVERY ONLY
```

触发任一情况必须生成 `STOP_RECORD`：UP/DOWN 中途失败、连接中断、UNKNOWN、SHA 不匹配、重复执行、结构与账本不一致、T3 结构验收失败、不可逆 Down 无确认、越界连接。

`STOP_RECORD` 至少包含：时间、step、migration_id、direction、attempt_id、停止码、证据路径、人工决策栏。未获新授权不得从 STOP_RECORD 自动恢复。

恢复原则：

- 连接中断：视为潜在 UNKNOWN，不得推断成功或失败。
- UNKNOWN：保持全局阻断，仅用 `attempt_resolve_v2` 受控终态化，证据引用和 SHA 必须齐备。
- SHA 不匹配：不执行该 Migration，提交 Decision Request。
- 结构/账本背离：不补账本、不删结构，优先从 T0 逻辑备份恢复隔离库。
- 0015 失败：保持 UP，不自动 Down；单独授权后 DBA 人工恢复并重跑 G12。
- 0022 NULL 行：停止，不删行、不伪造 binding。

---

## 6. 验收判定

```text
ROUNDTRIP PASS:
  T1/T2/T3 结构验收全部通过
  且账本计数 24/48/72 全部匹配
  且 attempt 全部 SUCCEEDED，UNKNOWN/FAILED/ATTEMPTING=0
  且 DOWN 完全逆序
  且 successor V2 驱动证据完整
  且独立只读复审无阻断发现

ROUNDTRIP FAIL:
  任一阶段结构或账本不一致
  或出现 UNKNOWN/SHA 不匹配/重复执行/结构账本背离
  或无法证明 successor 驱动
  或存在阻断性复审发现
```

即使 `ROUNDTRIP PASS`：

```text
COMMERCIAL RELEASE: NOT READY
生产 DB / Redis / 支付 Provider / 真实资金退款 / 邮件 / 云部署: NOT AUTHORIZED
S6–S8: NOT AUTHORIZED
```

---

## 7. 证据保存

建议执行目录：

```text
docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_ROUNDTRIP_PHASE_B_EXECUTION_001/
```

保存类别：身份预检、目标库逻辑备份、逐 step 执行日志、T0/T1/T2/T3 账本快照、T0/T1/T2/T3 结构快照、48 文件 SHA、successor/legacy SHA、不可逆 Down 人工确认记录、STOP_RECORD、独立只读复审报告。

---

## 8. 最终声明

```text
本计划只固定执行边界、顺序、门禁和验收标准。
本计划未连接 PostgreSQL/Redis，未执行 SQL/DDL/DML/Migration。
本计划未授权 Phase B 执行。
PHASE B REAL DATABASE ROUNDTRIP: NOT AUTHORIZED
FINAL AUTHORIZATION STATE: READY WITH CONDITIONS
```
