# Migration Ledger 对齐报告（D-002 决策材料）

- 任务：`GCOS-NEXT-PLATFORM-SECURITY-COMMERCE-AND-MEDIA-CLOSURE-001`（A 组）
- 性质：**只读**读取权威账本控制源、派生视图与磁盘 Migration 实际内容后报告差异。**本报告不修改任何 Ledger 文件、不注册任何 Migration、不改变任何状态**（`docs/MIGRATION_LEDGER_*` 为冻结文件）。
- 证据等级：L1（SHA-256 实测、逐文件比对）+ L2（文件行号）

---

## 1. 权威来源与实测哈希

| 对象 | 角色 | 实测 SHA-256 | 结论 |
|---|---|---|---|
| `infrastructure/db/postgres_migration_ledger_control_v2.sql` | **AUTHORITATIVE CONTROL**（`SUCCESSOR_V2_AUTHORITATIVE`，`DR-MLR-ROUNDTRIP-001` Option B） | `a1ee16cadfd03d1cfd5099338fe74d3d961128f5582d92a72a4e0a5df09c62c2` | 与 `docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md:13` 声明一致（MATCH） |
| `docs/MIGRATION_EXECUTION_LEDGER_V2.md` | AUTHORITATIVE DERIVED VIEW（只读派生视图，非数据库状态） | `d2f17b9ded93d0af3378fbc8c4e8ba04d39b6a2df3d2d588dc67d2ae66c759e5` | 未被本次任务修改 |
| `docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md` | 权威状态声明 | `f25ae1edcf5150a136babcbff79c2c3a8e15d3c61d56abc73ac691951cb07de6` | `:81` `PHASE B: NOT AUTHORIZED` |
| `infrastructure/db/postgres_migration_ledger_control_v2_baseline_extension.sql` | EXTENSION ONLY（`--restore-baseline` 模式才安装；"NOT EXECUTED BY THIS FILE"） | `caf9dd9e708a1ebe8cd323d04552f2ad9378e51ee8b01b5d54734097628784b5` | 与既有登记一致 |
| `infrastructure/db/postgres_migration_ledger_control.sql` | HISTORICAL — NOT AUTHORITATIVE | `f2bab4253e85d3d018147bfa5ba44b0bbdc1525bd0a75d938747e64ba3d28621`（由 `docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md:31` 登记） | 本次未作为依据 |

---

## 2. 账本已注册内容（实测）

- 派生视图 `docs/MIGRATION_EXECUTION_LEDGER_V2.md` 表格行数：**48 行 = 24 UP + 24 DOWN**。
- 覆盖编号：**`0001`–`0022`**（含 `0013_quote_access_write.patch`、`0014a_cart_guard_fix`；DOWN 顺序为 UP 的精确逆序）。
- 与磁盘一致性（逐文件 SHA-256 实测）：**48 / 48 匹配，0 缺失，0 不匹配**。
- 控制源 `postgres_migration_ledger_control_v2.sql` 的注册表种子（`VALUES` 列表，约 `:664-740`）与派生视图一致（24 个迁移 ID，`:27` 注释：`all 24 registered migration IDs`）。
- 状态含义：seed 只声明「注册清单 + 期望哈希」，**不是执行记录**；`docs/MIGRATION_EXECUTION_LEDGER_V2.md:58` 明确 "This view is not a database query and does not prove Phase B runtime state"。

---

## 3. 磁盘 Migration 实际基数（实测，`infrastructure/db/`）

| 项 | 数值 |
|---|---|
| `*.sql` 总数 | **139**（134 个数字编号迁移文件 + 5 个非编号控制/验收 SQL） |
| 数字编号 UP 文件 | **67** |
| 数字编号 DOWN 文件 | **67** |
| 已注册（在 V2 账本中） | **48 个文件**（24 UP + 24 DOWN，编号 0001–0022） |
| **未注册** | **86 个文件**（43 UP + 43 DOWN，编号 **0023–0065**） |
| 未注册 UP 首/尾 | `0023_payment_event_intake.sql` … `0065_phase_platform_media_read_permission.sql` |
| 非编号 SQL（从未需要注册） | `postgres_migration_ledger_control.sql`、`postgres_migration_ledger_control_v2.sql`、`postgres_migration_ledger_control_v2_baseline_extension.sql`、`postgres_security_acceptance.sql`、`postgres_security_acceptance_def30.sql` |

---

## 4. 差异清单（D-002 需要决策的事实）

| ID | 差异 | 数量 | 说明 |
|---|---|---|---|
| **D-002-A** | 账本注册覆盖率：已注册 22 个编号 / 磁盘 65 个编号（0001–0065） | 24 UP 文件已注册、**43 UP 文件未注册** | 未注册区间 0023–0065 全部为「FILE_CREATION_ONLY + 隔离库验证」（部分）状态，不得按文件名推定已在任何权威账本登记或已执行 |
| **D-002-B** | 0056–0060（上一工作包交付，本任务未修改）仍未注册 | 5 个 UP + 5 个 DOWN | 0056/0057 已有 `DECISION_REQUEST_MIG_LEDGER_0056_0057.md`；0058/0059/0060 同样只有文件与隔离验证 |
| **D-002-C** | 本任务新增 **0061–0065** 未注册 | 5 个 UP + 5 个 DOWN | 仅 `FILE_CREATION_ONLY` + 隔离 PG16 scratch 验证（脚本与日志见 §5）；**未注册、未在生产执行** |
| **D-002-D** | 早期遗留：0052–0055 未注册 | 4 个 UP + DOWN | 历次报告已登记（`docs/internal-readiness/…`），本次复核仍为未注册 |
| **D-002-E** | 0063 Down 保真与「可回滚到可用状态」冲突 | 1 处 | 0063 Down 按规则恢复 0060 原 `destination_path` CHECK（该定义本身因 `{0,298}` 超 ARE 上限而不可用，故以 `NOT VALID` 安装）。详见 `MIGRATION_0061_0065_DESIGN_NOTES.md` §3 |

---

## 5. 「已实际执行 / 仅隔离验证 / 仅文件」三态对照

| 类别 | 范围 | 证据 |
|---|---|---|
| **权威账本已注册** | 0001–0022（24 UP + 24 DOWN），48/48 SHA 匹配 | §2，L1 |
| **权威账本已记录「执行」** | **无**（V2 种子不含执行记录；`PHASE B: NOT AUTHORIZED`；本任务未写任何账本） | `docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md:81` |
| **仅隔离 PG16 scratch 验证** | 0001–0065 全部 UP 文件均在隔离容器 `gcos-phaseE-remediation-pg16` 的 scratch 库中按序应用成功（0001–0060 见 `evidence/db/next_0056_0060_audit.log`；0001–0064 + 0061–0064 见 `evidence/db/next_0061_0064_db_verify.log`；0001–0064 + 0065 见 `evidence/db/next_0065_db_verify.log`；0001–0065 见 `evidence/db/PLATFORM_TRUST_BOUNDARY_RAW.log`） | L1，原始日志 |
| **仅文件（FILE_CREATION_ONLY）** | 0023–0065 相对于权威账本而言；其中 0061–0065 额外具备上述隔离验证与 Up/Down/ReUp 证据 | — |
| **生产执行** | **本任务未执行、无法从仓库证明任何生产执行状态**；不声称任何 Migration 已在生产生效 | — |

> 说明：隔离 scratch 验证通过 ≠ 权威账本注册 ≠ 生产已执行。三者严格分离，不得互相代替。

---

## 6. 本任务新增/涉及文件的哈希（供 D-002 注册决策使用）

| 文件 | SHA-256 |
|---|---|
| `infrastructure/db/0061_phase_outbox_fencing_v3.sql` | `2123944176a6379ca9962c89fdff8996323c1b8752fa4fe363d8533f48962fef` |
| `infrastructure/db/0061_phase_outbox_fencing_v3.down.sql` | `908b896bc66641a49d204385bd7e9f2511c0c70a129baa663632e65ca03030d6` |
| `infrastructure/db/0062_phase_platform_ops_permissions.sql` | `8e17ba7ba255009e6c79c3bd85c5dd3b3017b4e4aa1b4d355b058fe11fae8826` |
| `infrastructure/db/0062_phase_platform_ops_permissions.down.sql` | `50e3f2ed908e476c48db4ead7bddd09684f0388e743221f39703261093c743de` |
| `infrastructure/db/0063_phase_media_distribution_reliability.sql` | `934d0fb43cff1b2d0be192cc3e5c1d002bf91d36c57813b6f84d004826035f9e` |
| `infrastructure/db/0063_phase_media_distribution_reliability.down.sql` | `8c5a9e635ab6ac3cadc4c05bdc3ef220398bfb8e00580b973934d98e05d1a7d1` |
| `infrastructure/db/0064_phase_file_download_authorization.sql` | `9f8d3440a98e712ab68979f7be2c12f370af29c0d446cf9d718f17a4b0ccfaa0` |
| `infrastructure/db/0064_phase_file_download_authorization.down.sql` | `dc15cb43fefdd3730d8e47a072b7d798f582b7f7fe873e7b9fe72e622e0f5272` |
| `infrastructure/db/0065_phase_platform_media_read_permission.sql` | `ba676fba3e6792e59f053d9768695baea3982efa6cfb27cf33587df1a11b531f` |
| `infrastructure/db/0065_phase_platform_media_read_permission.down.sql` | `74ca3241091e110bd4e58ce1efbb40666b8ad3db96ebd4c1c191bd1b7e398bd7` |

（最终值以磁盘文件实时 `sha256sum` 为准；本表为 2026-12-16 本次定稿时实测。）

---

## 7. 建议（仅建议，未执行）

1. **D-002 需要一次明确的账本收口决策**：为 0023–0065 的 43 个 UP（及对应 DOWN）建立注册批次（expected_sha256 + step_order），或采用 `baseline_extension` 的受控基线恢复流程。两者都必须在 `PHASE B` 授权之后，由账本执行器写入；本任务不写。
2. 在注册前，0023–0065 的状态文案统一为：`FILE_CREATION_ONLY`（其中 0001–0065 的隔离 scratch 验证结果仅作证据，不等价于注册或生产执行）。
3. 0063 的 Down 保真问题（D-002-E）：注册时应在 Migration 元数据中标注「0063 Down 会恢复一个不可用的 0060 约束」，回滚手册不得把 Down 当作「回滚到可用状态」。
4. 0061 的授权回收（gcos_app 失去 `complete_v2/fail_v2/replay` EXECUTE）改变了 0058 对象的 ACL 状态：若未来单独回滚 0061 而不回滚 0058，Down 会精确恢复授权（已验证 diff=0）。
