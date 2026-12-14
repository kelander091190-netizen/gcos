# GCOS-MIGRATION-LEDGER-ROUNDTRIP-REPAIR-001 — 阶段 A 独立只读复审报告

**复审角色：** `mlr-v2-reviewer`（独立只读复审者）  
**复审对象：** `GCOS-MIGRATION-LEDGER-ROUNDTRIP-REPAIR-001` 阶段 A  
**授权依据：** `DR-MLR-ROUNDTRIP-001` Option B — SUCCESSOR CONTROL FILE（创始人用户回复“批准”，记录时间 2026-12-02 02:52:14 GMT+8）  
**复审日期：** 2026-12-02  
**本报告性质：** 独立复审证据记录；不是签署、不是阶段 B 授权、不是真实数据库执行报告

---

## 1. 复审范围

### 1.1 授权与边界

| 项目 | 复审时确认值 | 证据 |
|---|---|---|
| 正式授权 | IN EFFECT | `FOUNDER_APPROVAL_DR_MLR_ROUNDTRIP_001.md:17-25` |
| 批准选项 | B — SUCCESSOR CONTROL FILE | 同上 `:5,:19` |
| 阶段 A | AUTHORIZED | 同上 `:20` |
| 阶段 B | NOT AUTHORIZED | 同上 `:21,:56-65` |
| 签署元数据 | NOT SUPPLIED; NOT FABRICATED | 同上 `:22,:25` |
| 权威状态 | `SUCCESSOR_V2_AUTHORITATIVE` | `docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md:5` |

本复审**未**执行：数据库连接、Redis 连接、生产环境访问、SQL/DDL/DML/Migration 执行、阶段 B apply。  
本复审**未**修改：任何源码、控制文件、迁移文件、冻结文件、既有报告或 SHA 清单。唯一写入文件为本报告 `INDEPENDENT_REVIEW_PHASE_A.md`。

### 1.2 审查对象

- 治理与证据文档：founder approval、authority status、source repair list、state model、lifecycle diagram、registration table、down order report、unknown report、historical compatibility report、`PHASE_A_STATUS.md`、`EVIDENCE_INDEX.md`、`SIMULATED_ROUNDTRIP.json`、`OFFLINE_TESTS.log`。
- 控制 SQL：`infrastructure/db/postgres_migration_ledger_control_v2.sql`。
- 脚本：`scripts/migration_ledger_successor.py`、`scripts/migration_ledger_executor_v2.py`、`scripts/verify-migration-ledger-v2.py`、`scripts/test_migration_ledger_successor.py`。
- 冻结工件：旧控制 SQL、旧 harness `RT_MIGRATION_HARNESS.py`、`RT_DOWN_STRUCTURAL.py`、旧派生 ledger、旧 verifier、冻结 Migration `0006/0013/0014/0014a/0015`。

---

## 2. 复审方法

1. **静态语义审查**：逐行阅读 V2 控制 SQL 的 11 个函数与 4 张表，核对方向化身份、代次、转移门禁、全局 UNKNOWN 阻断、UNKNOWN 终态化、证据与 SHA 校验、权限边界、命名版本化；用正则独立扫描 `SECURITY DEFINER` 与未版本化函数名。
2. **脚本审查**：确认执行器只读 successor registry、无旧控制文件路径、Phase B apply 被双门禁禁用；确认测试为真实可执行的 `unittest`，覆盖正向与负向路径。
3. **独立离线运行**：在**工作区外**创建隔离沙箱 `e:/AI智能/2026-11-27-22-41-29/_MLR_REVIEW_SANDBOX_PHASE_A`，复制 4 个脚本、全部 `infrastructure/db/*.sql`、两份权威文档；先用 `sha256sum` 确认副本与工作区原文件逐字节一致，再在沙箱运行四条指定命令。  
   **隔离原因：** `scripts/verify-migration-ledger-v2.py:113-117` 会写入 `PHASE_A_VERIFY.log`。为满足“仅允许写入本报告”的约束，将该写入重定向到沙箱副本，避免触碰工作区任何既有文件。副本与原件 SHA 全部 MATCH，因此运行结果与在工作区直接运行等价。
4. **独立数字复核**：不复用被测脚本逻辑，自行用 Python 正则解析 V2 SQL 的 `VALUES` seed，重新统计行数、唯一 id、UP/DOWN 顺序和逐文件 SHA。
5. **冻结完整性复核**：用 `sha256sum` 实测冻结工件与冻结 Migration，与 `FROZEN_ARTIFACT_SHA256.txt`、authority status、V2 registry seed 中记录值逐一比对。

---

## 3. 检查结果表

| # | 检查项 | 结果 | 证据 |
|---|---|---|---|
| C01 | Founder approval 与 Option B 授权、阶段 B 未授权 | PASS | `FOUNDER_APPROVAL_DR_MLR_ROUNDTRIP_001.md:17-25,56-65` |
| C02 | 权威状态：V2 唯一权威，旧文件 HISTORICAL — NOT AUTHORITATIVE，不并存 | PASS | `MIGRATION_LEDGER_AUTHORITY_STATUS.md:5,11-36,56-64` |
| C03 | Source repair list、state model、lifecycle diagram 齐备且语义一致 | PASS | `SOURCE_REPAIR_LIST.md:8-59`；`MIGRATION_LEDGER_V2_STATE_MODEL.md:8-84`；`UP_DOWN_LIFECYCLE_STATE_DIAGRAM.md:3-63` |
| C04 | Registration table 与 down/unknown/compatibility 报告齐备 | PASS | `AUTHORITATIVE_REGISTRATION_0001_0022.md:7-58`；`DOWN_ORDER_VERIFICATION_REPAIR.md:11-15,25-48`；`UNKNOWN_BLOCKING_AND_RECOVERY_REPAIR.md:9-38`；`HISTORICAL_STATE_COMPATIBILITY.md:8-70` |
| C05 | APPLIED/current/history 方向化，支持 UP→DOWN→UP | PASS | V2 SQL `:45-72`（current 以 migration_id 为键；history 以 `(migration_id,direction,generation)` 为键，`UNIQUE(migration_id,generation)`）；`:186-230`（同方向重放/无 UP 不得 DOWN/陈旧代次均拒绝）；`:363-416`（mark_applied 写 history 并 UPSERT current） |
| C06 | DOWN `step_order` 为 UP 完全逆序 | PASS | V2 SQL seed `:665-712`；独立复核 `DOWN_EXACT_REVERSE=True`；UP/DOWN step 各 `1..24` |
| C07 | 全局 UNKNOWN 结构阻断 | PASS | V2 SQL `:109-125`（`gcos_migration_assert_no_unknown_attempt_v2()` 无参数，扫描全部 attempt）；被 `:200`、`:284` 调用；离线测试 `test_global_unknown_blocks_new_attempt` PASS |
| C08 | `attempt_finish` 不能改写 UNKNOWN | PASS | V2 SQL `:441-450`（只选 `attempt_status='ATTEMPTING'` `FOR UPDATE`，UNKNOWN 行 NOT FOUND → 抛错）；离线测试 `test_unknown_cannot_be_rewritten_by_finish` PASS |
| C09 | `attempt_resolve` 要求证据引用与证据 SHA | PASS | V2 SQL `:514-522`（证据长度 ≥8、SHA 小写 hex(64)）；`:524-559`（仅接受 UNKNOWN 行，并校验 APPLIED 一致性）；离线测试 `test_resolve_requires_verifiable_evidence`、`test_resolve_unknown_with_evidence` PASS |
| C10 | 无 `SECURITY DEFINER`，所有函数 INVOKER 且 PUBLIC EXECUTE 被撤销 | PASS | 全文正则 `SECURITY DEFINER` 命中 0；11 个 `CREATE OR REPLACE FUNCTION` 均在 `:109-736` 有对应 `REVOKE ALL ... FROM PUBLIC` |
| C11 | 所有 `gcos_migration_*` 函数带 `_v2` | PASS | V2 SQL 11 个函数定义全部 `_v2` 结尾；独立 verifier `SQL_FUNCTIONS_VERSIONED: unversioned=[]` |
| C12 | 旧控制文件未被修改，SHA 仍为 `f2bab...621` | PASS | 实测 `f2bab4253e85d3d018147bfa5ba44b0bbdc1525bd0a75d938747e64ba3d28621`，与 `FROZEN_ARTIFACT_SHA256.txt:6`、authority status `:33` 一致 |
| C13 | 执行器只使用 successor registry、不含旧控制文件路径 | PASS | `migration_ledger_executor_v2.py:19-24` 只导入 `SUCCESSOR_SQL`；全文无 `postgres_migration_ledger_control.sql`；计划来源 `registry:step_order`（`:58-65`）。详见非阻断发现 F04 |
| C14 | Phase B apply 被禁用 | PASS | `migration_ledger_executor_v2.py:32` `PHASE_B_AUTHORIZED=False`；`:115-117` 双门禁 `GCOS_PHASE_B_AUTHORIZED`；测试 `test_phase_b_apply_is_disabled` 实测非零退出并含 `PHASE_B_NOT_AUTHORIZED` |
| C15 | 测试为真实可执行、覆盖正负路径 | PASS | `test_migration_ledger_successor.py` 16 个 `unittest` 方法，独立运行 `Ran 16 tests ... OK` |
| C16 | 0001–0022：48 行 / 24 id / 磁盘 SHA 48/48 | PASS | 独立解析：ROW_COUNT=48、UNIQUE_IDS=24、SHA_MATCH=48/48、MISMATCH=[] |
| C17 | UP/DOWN/UP 离线模拟 24/24/24，history=72，attempts=72 | PASS | 独立运行 `--simulate-roundtrip`：`first_up_count=24, down_count=24, second_up_count=24, history_count=72, attempt_count=72, result=PASS` |
| C18 | 冻结 harness / RT_DOWN_STRUCTURAL / 旧派生 ledger / 旧 verifier 未改 | PASS | 实测 SHA 分别为 `90a5edb6...`、`73631390...`、`43468543...`、`474bd0e1...`，与 `FROZEN_ARTIFACT_SHA256.txt:7-10` 全部一致 |
| C19 | 冻结 0006/0013/0014/0014a/0015 Migration 未改 | PASS | 实测 SHA 与 V2 seed `:670,:677-681` 期望值逐项一致；verifier `FROZEN_MIGRATIONS_UNCHANGED: mismatch=[]` |
| C20 | 治理文档声明与独立运行结果一致，无夸大 | PASS | `SIMULATED_ROUNDTRIP.json` 与独立运行输出逐字段一致；`OFFLINE_TESTS.log` 与独立测试输出一致；lifecycle diagram `:63` 明确“仅为离线状态机证明，不代表阶段 B 真实数据库 roundtrip” |

---

## 4. 离线命令结果（独立运行，沙箱内，Python 3.13.14）

### 4.1 `python scripts/test_migration_ledger_successor.py -v`

- Exit Code：`0`
- 结果：`Ran 16 tests ... OK`
- 16 项全部通过，含：`test_full_roundtrip_up_down_up`、`test_same_direction_replay_blocked`、`test_down_without_up_blocked`、`test_unknown_cannot_be_rewritten_by_finish`、`test_global_unknown_blocks_new_attempt`、`test_resolve_unknown_with_evidence`、`test_resolve_requires_verifiable_evidence`、`test_legacy_import_is_explicit_and_fail_closed`、`test_successor_sql_has_no_security_definer_or_unversioned_functions`、`test_executor_does_not_reference_legacy_control`、`test_phase_b_apply_is_disabled`、`test_legacy_control_file_sha_unchanged` 等。

### 4.2 `python scripts/verify-migration-ledger-v2.py`

- Exit Code：`0`
- 结果：`SUMMARY pass=11 fail=0`，`VERIFY V2 PASS — PHASE A STATIC EVIDENCE COMPLETE; PHASE B STILL NOT AUTHORIZED`
- 关键行：`REGISTRY_ROWS rows=48`、`REGISTRY_IDS ids=24`、`DOWN_EXACT_REVERSE PASS`、`FILE_SHA_48 PASS`、`AUTHORITY_SUCCESSOR_SHA sha=a1ee16...c62c2`、`AUTHORITY_LEGACY_HISTORICAL legacy_sha=f2bab4...8621`、`EXECUTOR_USES_SUCCESSOR_ONLY PASS`、`SQL_NO_SECURITY_DEFINER PASS`、`SQL_FUNCTIONS_VERSIONED unversioned=[]`、`FROZEN_MIGRATIONS_UNCHANGED mismatch=[]`

### 4.3 `python scripts/migration_ledger_executor_v2.py --verify-registry`

- Exit Code：`0`
- 关键数字：`authority=SUCCESSOR_V2`、`control_sql=infrastructure/db/postgres_migration_ledger_control_v2.sql`、`rows=48`、`migration_ids=24`、`down_is_exact_reverse=true`、`file_sha_all_match=true`
- UP 顺序：`0001_auth_tenant` → … → `0022_bridge_quote_optional`（step 1..24）
- DOWN 顺序：`0022_bridge_quote_optional` → … → `0001_auth_tenant`（step 1..24）

### 4.4 `python scripts/migration_ledger_executor_v2.py --simulate-roundtrip`

- Exit Code：`0`
- 关键数字：`first_up_count=24`、`down_count=24`、`second_up_count=24`、`down_is_exact_reverse=true`、`history_count=72`、`attempt_count=72`、`result=PASS`

**四条命令全部 PASS，无 FAIL。**

---

## 5. 独立数字复核（不复用被测脚本）

自行解析 V2 SQL seed 并对磁盘文件重新计算 SHA-256：

```text
ROW_COUNT=48
UNIQUE_KEYS=48
UNIQUE_IDS=24
UP_COUNT=24 DOWN_COUNT=24
UP_STEPS_1_24=True
DOWN_STEPS_1_24=True
DOWN_EXACT_REVERSE=True
SHA_MATCH=48/48 MISMATCH=[]
KEY_FORMAT_OK=True
```

结论：注册完整性、DOWN 严格逆序、SHA 一致性三项均与交付文档声明一致，且为独立计算所得。

---

## 6. 发现（均为非阻断）

| 编号 | 级别 | 发现 | 证据 | 影响与建议 |
|---|---|---|---|---|
| F-01 | 非阻断 | `PHASE_A_STATUS.md` 存在阶段状态陈旧：`:16` 写 `PHASE A INDEPENDENT REVIEW: PENDING`，但 `:48` 仍列“阶段 A 独立复审 / BLOCKED / 未开始”，`:65` 仍写“唯一允许的下一步是提交 DECISION_REQUEST”。与 `:11-17` 的 `SOURCE REPAIR COMPLETE` 状态不一致。 | `PHASE_A_STATUS.md:11-17,40-49,63-66` | 文档一致性问题，不影响源码与控制语义。建议复审后更新状态索引，但本次复审不修改该文件。 |
| F-02 | 非阻断 | `verify-migration-ledger-v2.py:51` 将 `FILE_SHA_48` 硬编码为 `record(..., True, ...)`；真实的 48/48 SHA 校验发生在 `Registry._validate()`（`:124-131`）构造时，若不匹配会抛异常而非记录结构化 FAIL。属于 fail-closed，但失败表现不够友好。 | `verify-migration-ledger-v2.py:38,51`；`migration_ledger_successor.py:124-131` | 不影响正确性；建议后续版本改为显式计数后判定。独立复核已用自有解析器确认 48/48。 |
| F-03 | 非阻断 | SQL 控制层存在两条领域专属守卫：`0009` 在 `0010` 已 UP 时禁止再次 UP、`0010` UP 要求 `0009` 为 UP；离线 Python 状态机 `migration_ledger_successor.py` 未建模这两条规则。 | V2 SQL `:232-250`；`migration_ledger_successor.py:165-179` | 对本次规范 roundtrip 顺序无影响（DOWN 中 `0010` step 15 先于 `0009` step 16；二次 UP 中 `0009` step 9 先于 `0010` step 10，守卫均不会触发），故非阻断；但离线 PASS 不等于 SQL 层全部规则均被离线覆盖。建议后续补充离线规则镜像测试。 |
| F-04 | 非阻断 | `migration_ledger_successor.py:14` 定义了指向旧控制文件的常量 `LEGACY_SQL`；该常量仅被测试与 verifier 用于核对旧文件 SHA 未变。执行器 `migration_ledger_executor_v2.py` 本身不含旧路径。 | `migration_ledger_successor.py:14`；`test_migration_ledger_successor.py:164-165`；`verify-migration-ledger-v2.py:63,67` | “执行器不含旧控制文件路径”的要求对执行器本身成立；但共享模块中存在该常量，需在表述上精确。未发现任何 registry/apply 路径读取旧文件。 |
| F-05 | 非阻断 | `EVIDENCE_INDEX.md` / `FREEZE_BOUNDARY_DETERMINATION.md` 属于批准前的“STOP / 无源码修改”轮次产物，其 `:63` / `:197-208` 的“未修改任何源码”表述若脱离轮次上下文，可能被误读为否定后续 successor 实施。 | `EVIDENCE_INDEX.md:59-66`；`FREEZE_BOUNDARY_DETERMINATION.md:197-224` | 属历史轮次证据，未被本复审修改；建议在状态索引中标注其生效轮次。 |

**未发现阻断性发现（BLOCKING FINDINGS = 0）。** 未发现伪造签署、未发现声称真实数据库 roundtrip 已通过的表述。

---

## 7. 最终判定

```text
FINAL VERDICT: PASS WITH NON-BLOCKING FINDINGS
BLOCKING FINDINGS: 0
NON-BLOCKING FINDINGS: 5 (F-01 .. F-05)
STATIC VERIFY: 11/11 PASS
OFFLINE TESTS: 16/16 PASS
OFFLINE COMMANDS: 4/4 PASS (exit code 0)
REGISTRY: 48 rows / 24 ids / 48-of-48 SHA match / DOWN exact reverse
SIMULATION: UP 24, DOWN 24, UP 24, history 72, attempts 72
FROZEN ARTIFACTS: UNCHANGED (legacy control SHA f2bab4253e85d3d018147bfa5ba44b0bbdc1525bd0a75d938747e64ba3d28621)
```

判定理由：阶段 A 的授权链、权威源切换、方向化状态模型、DOWN 逆序、UNKNOWN 全局阻断与受控恢复、权限与命名版本化、0001–0022 注册与 SHA 完整性、冻结文件保全均通过独立静态审查与独立离线复算；四条指定命令全部通过。上述 5 项发现均为文档陈旧、校验可读性、测试覆盖或表述精确性问题，不影响阶段 A 核心验收目标，因此不判 FAIL，也不判无条件 PASS。

---

## 8. 阶段 B 状态

```text
PHASE B — ISOLATED DATABASE LEDGER-DRIVEN UP -> DOWN -> UP: NOT AUTHORIZED
PRODUCTION DATABASE / REDIS: NOT AUTHORIZED
REAL ROUNDTRIP EXECUTION: NOT PERFORMED BY THIS REVIEW
GCOS_PHASE_B_AUTHORIZED gate: FALSE
```

本复审的所有 roundtrip 数字均来自**离线状态机模拟**，不构成真实 PostgreSQL 中 DDL/DML 或 Migration 执行成功的证据。阶段 B 必须另行取得创始人明确授权，并在授权后按 `HISTORICAL_STATE_COMPATIBILITY.md:47-58` 的恢复方案要求执行预检；本复审不进入阶段 B。

---

## 9. 复审边界声明

```text
签署：未伪造，未填写任何创始人姓名或签章
数据库/Redis/生产连接：NONE
SQL/DDL/DML/Migration 执行：NONE
工作区文件写入：仅本报告 INDEPENDENT_REVIEW_PHASE_A.md
工作区外临时沙箱：已创建于 _MLR_REVIEW_SANDBOX_PHASE_A（副本 SHA 已核对一致；仅用于避免 verifier 覆盖 PHASE_A_VERIFY.log）
真实数据库 roundtrip：未声称通过
```
