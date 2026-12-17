# MIGRATION_LEDGER_READONLY_CHECK（Successor V2 只读核验 · 0066/0067 差异）

- 任务：`GCOS-NEXT-PLATFORM-COMPLETION-AND-COMMERCIAL-CLOSURE-001`（db-lead）
- 性质：**只读**。未执行 Phase B（`--apply` / `--restore-baseline` 均未运行），未修改权威控制源、派生视图、执行器或任何 Migration 文件。
- 基线 HEAD `cc74e17b`；工作区 E 盘唯一权威源，不做 Git/不写 I 盘。

---

## 1. 权威对象与实测哈希

| 对象 | 角色（据 `docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md`） | 实测 SHA-256 | 结论 |
|---|---|---|---|
| `infrastructure/db/postgres_migration_ledger_control_v2.sql` | **AUTHORITATIVE CONTROL**（`SUCCESSOR_V2_AUTHORITATIVE`，`DR-MLR-ROUNDTRIP-001` Option B） | `a1ee16cadfd03d1cfd5099338fe74d3d961128f5582d92a72a4e0a5df09c62c2` | 与权威状态文件声明一致（MATCH） |
| `docs/MIGRATION_EXECUTION_LEDGER_V2.md` | AUTHORITATIVE DERIVED VIEW（只读派生视图，非数据库状态） | `d2f17b9ded93d0af3378fbc8c4e8ba04d39b6a2df3d2d588dc67d2ae66c759e5` | 未改 |
| `scripts/migration_ledger_executor_v2.py` | 权威注册校验 / 执行器 | `6a7644a494a13e78a7a792cf16715d57c2b56484fc23c2ee4e810e76dc779090` | 未改 |
| `scripts/migration_ledger_successor.py` | 权威离线状态模型 / registry reader | `c9efd23a1253b31a1a2846fb4781863382cb3381cc1c24b6b650268d5fc4936b` | 未改 |
| `infrastructure/db/postgres_migration_ledger_control_v2_baseline_extension.sql` | EXTENSION ONLY（`--restore-baseline` 使用；"NOT EXECUTED BY THIS FILE"） | `caf9dd9e708a1ebe8cd323d04552f2ad9378e51ee8b01b5d54734097628784b5` | 未改 |
| `docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md` | 权威状态声明（`:81 PHASE B: NOT AUTHORIZED`） | `f25ae1edcf5150a136babcbff79c2c3a8e15d3c61d56abc73ac691951cb07de6` | 未改 |
| `infrastructure/db/postgres_migration_ledger_control.sql` | HISTORICAL — NOT AUTHORITATIVE | `f2bab4253e85d3d018147bfa5ba44b0bbdc1525bd0a75d938747e64ba3d28621`（权威状态文件登记值） | 未作为依据 |

### 1.1 只读取证
```
python scripts/migration_ledger_executor_v2.py --verify-registry
EXIT=0
{
  "authority": "SUCCESSOR_V2",
  "control_sql": "infrastructure/db/postgres_migration_ledger_control_v2.sql",
  "rows": 48,
  "migration_ids": 24,
  ...
  "file_sha_total": 48,
  "file_sha_all_match": true,
  "file_sha_mismatches": [],
  "result": "PASS"
}
```
原始输出：`evidence/ledger_verify_registry_readonly.json`。**未**运行 `--apply` / `--plan UP/DOWN`（--plan 虽只读也未执行，避免与 Phase B 混淆）/ `--restore-baseline`。

---

## 2. 注册面 vs 磁盘面（实测差异）

| 项 | 权威 V2 注册 | 磁盘实际 | 差异 |
|---|---:|---:|---:|
| 行数 | **48**（24 UP + 24 DOWN） | — | — |
| migration id 数 | **23 个编号 = 24 个注册 id**（`0001`–`0022`，含 `0013_quote_access_write.patch` 与 `0014a_cart_guard_fix`） | 编号 `0001`–`0066` = **66 个编号** | 缺 43 个编号 |
| 数字编号 SQL 文件 | 48 | **136**（68 UP + 68 DOWN） | **88 个文件未注册**（44 UP + 44 DOWN） |
| 未注册区间 | — | `0023_payment_event_intake.sql` … `0066_phase_platform_security_boundary.sql` | 44 个 UP + 44 个 DOWN |
| 已注册文件 SHA | 48/48 匹配 | — | 0 不匹配、0 缺失 |
| `0066_phase_platform_security_boundary.sql` | **未注册**（无 registry 行） | 存在，22097B，SHA `6b3360d5…8eaf15b` | 差异 1 |
| `0066_phase_platform_security_boundary.down.sql` | **未注册** | 存在，12861B，SHA `a42aecba…0857f9` | 差异 2 |
| `0067` | **未注册、文件不存在** | 磁盘无 `0067_*.sql` | 差异 3（本任务也未写 0067） |

**差异数汇总**：`0066` 相关 2 项（UP + DOWN 均未注册）；`0067` 1 项（尚未创建，无注册项可谈）；若按文件计，0066 前累计 86 个未注册文件，0066 后 **88 个未注册文件**。

---

## 3. 注册所需证据（来自控制源与 successor 校验规则）

`scripts/migration_ledger_successor.py` 的 `Registry._validate()` 实测规则：
1. 每行键 `<migration_id>:<UP|DOWN>` 唯一；
2. UP 行数 == DOWN 行数（当前 24/24），且各方向 `step_order` 必须是 **1..n 连续**；
3. DOWN 的 migration_id 顺序必须是 UP 的**精确逆序**；
4. 每行 `expected_sha256` 必须匹配 `^[0-9a-f]{64}$`，且对应文件存在、SHA-256 完全一致。

因此若未来授权把 0023–0066 全部纳入权威 V2：
- UP 需追加 44 行，`step_order` = 25..68（其中 0013 patch、0014a 等历史特殊顺序仍按既有 1..24 保留，新增从 25 连续）；
- DOWN 需追加 44 行，`step_order` = 1..44（按 UP 逆序，即 `0066:DOWN` step_order=1、`0023:DOWN` step_order=44）；
- 每行 `expected_sha256` 必须按**最终冻结的文件内容**现算，禁止沿用估算值；0066 的 SHA 见 §2；
- 派生视图 `docs/MIGRATION_EXECUTION_LEDGER_V2.md` 需与控制源同步重新生成（当前仍为 48 行）；
- `postgres_migration_ledger_control_v2.sql` 的 SHA 会随注册改变，权威状态文件 `docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md` 中的声称 SHA 也需同步更新——**这些都属于 Phase B 授权行为，本任务不执行**。

> 控制源还带 `postgres_migration_ledger_control_v2_baseline_extension.sql`（`EXTENSION ONLY … NOT EXECUTED BY THIS FILE`），仅 `--restore-baseline` 模式安装；不能替代正式注册。

---

## 4. 「执行 / 验证 / 注册」三态严格区分

| 状态 | 含义 | 当前事实 |
|---|---|---|
| FILE_CREATION_ONLY | 文件存在但未注册权威 V2 | 0023–0066 全部（含 0066 与早期 0056–0065） |
| 隔离 PG16 验证 | 在 scratch 库应用成功 | 0001–0066 全部在隔离容器应用成功；0066 由 `scripts/next_0066_db_verify.sh` 实测 PASS=108/FAIL=0、ACL diff=0（日志 `docs/internal-readiness/next-security-boundary-commerce-final/evidence/db/next_0066_db_verify.log`）；这不等于注册或生产执行 |
| 权威账本注册 | control v2 seed 有行 | 仅 0001–0022（48 行 SHA 全匹配） |
| 生产执行 | 账本 applied 状态 / 生产证据 | 仓库内无 Phase B 授权、`PHASE B: NOT AUTHORIZED`；**本任务不声称任何生产执行** |

---

## 5. Phase B 执行方案（仅方案，未执行）

前提：`docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md:81` 当前为 `PHASE B: NOT AUTHORIZED`，本任务保持该状态。

1. **决策/授权**：team-lead/ChatGPT 正式批准注册范围（全量 0023–0066 或仅部分）与执行窗口；明确 0067 若创建是否同批纳入。
2. **文件冻结**：对拟注册的所有 UP/DOWN 文件计算 SHA-256 并冻结；确认 0064/0065/0066 的 Down 语义（0063 Down 有坏 0060 约束保真 caveat；0066 Down 在共享集群无法删 role，见相应报告）。
3. **控制源变更（授权后）**：在 `postgres_migration_ledger_control_v2.sql` 的 `FROM (VALUES …)` 追加行，按 §3 的 step_order/逆序/SHA 规则；同步重生成派生视图与权威状态哈希。
4. **只读验证（授权后）**：`python scripts/migration_ledger_executor_v2.py --verify-registry` → 期望 `rows > 48`、`file_sha_all_match: true`、`result: PASS`；再 `--plan UP` / `--simulate-roundtrip` 审阅执行顺序。
5. **执行（授权后）**：仅在指定的 scratch/受控库中用 `--apply UP|DOWN --db <allowed> --state-file … --attempt-id …`；每次执行留 attempt 证据；**不得在生产库执行未授权步骤**。
6. **事后核验**：`--verify-baseline` 或等价 baseline 证据核对；确认注册行 SHA 与实际文件一致、状态机无悬挂。
7. **本任务执行状态**：上述 1–6 **全部未执行**；只完成 §1 的 `--verify-registry`（只读）。

---

## 6. 0067 相关提示（与函数审计联动）

- 磁盘当前无 `0067_*.sql`，权威账本也无 0067 行；`PLATFORM_FUNCTION_PRIVILEGE_AUDIT.md` §4 给出的 0067 建议**尚未实现**（等授权）。
- 若授权 0067：需为其 Up/Down 计算 SHA、在控制源追加 1 对 UP/DOWN 行（step_order 顺延），再按 §5 流程；在授权前不得预写注册行或声称已注册。
- 0066 与 0067 都不改变 `PHASE B: NOT AUTHORIZED` 的事实；隔离验证结果不能账本化。

---

## 7. 结论
- Successor V2 权威控制与派生视图一致（`--verify-registry`：48 行、24 个 migration id、48/48 SHA 匹配、result=PASS）。
- 磁盘 136 个数字迁移文件中 **88 个未注册**（0023–0066），其中 0066 的 UP/DOWN 各 1 项；0067 尚未创建/注册。
- 未知或未授权事项均以 BLOCKED/待授权标注；本任务**未执行 Phase B、未改权威控制对象**。

---

## 8. 当前状态刷新（后续任务基线 `b162f789`，本轮只读复核）

- **0066 已落盘并在隔离 PG16 验证通过**（`scripts/next_0066_db_verify.sh`：PASS=108 / FAIL=0、ACL 快照 diff=0、Down/ReUp 幂等；`gcos_lead_0066b` 库 0001–0066 全部 UP 成功、GUC 平台策略 0、角色判据策略 39），但**权威 V2 注册状态没有任何变化**：control v2 仍 48 行 / 24 migration id，派生视图仍 0001–0022，`--verify-registry` 仍 result=PASS 且 `file_sha_all_match=true`（本轮未重跑执行器，只复核文件哈希与注册面）。
- **0067 尚不存在**：磁盘无 `0067_*.sql`，权威账本无 0067 行；`AUTH_FUNCTION_REMEDIATION_PACKAGE.md` §5 给出 A/B/C 决策包和"终态推荐 A、实施先 B 后 A"的结论，属于待授权分析，**不是已批准的迁移或注册**。
- 三态仍未改变：0066 = FILE_CREATION_ONLY + 隔离 scratch 验证，非注册、非生产执行；0067 = 未创建；`PHASE B: NOT AUTHORIZED`（权威状态文件 `:81`）保持。
- 本轮未执行任何 `--apply` / `--restore-baseline`，未修改权威控制对象。
