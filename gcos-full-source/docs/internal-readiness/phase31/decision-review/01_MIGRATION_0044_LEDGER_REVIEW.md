# Migration 0044 账本登记审查（只读）

任务：`GCOS-PHASE31-PRESTART-FIVE-DECISIONS-READONLY-001`
审查角色：`db-auditor`
日期：2026-12-13
工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`

## 0. 边界与基线声明

- 本次为**只读审查**：未修改业务源码、Migration、配置、账本或数据库；未执行任何 UP/DOWN；未切换运行模式；未更新 `I:/GCOS/CURRENT`；未 commit/push。
- 数据库核查只使用 `SELECT` / `to_regclass` / 系统目录查询；未运行任何脚本中的 `--apply`、`--restore`、`verify` 入口（`scripts/verify-migration-ledger-v2.py:113-117` 会写日志，故未执行）。
- Git 基线：仓库位于 `GCOS_PHASE30_REMEDIATION_GIT/.git`，`HEAD=2c65f7bc41d21551c1d9fe04b79ce10f044dd532`，`git status --short` 为空（干净），`origin=https://github.com/kelander091190-netizen/gcos.git`。
- **本地独有证据**：`docs/internal-readiness/phase31/00_PHASE31_AUDIT_SYNTHESIS.md`、`01_PHASE31_STATUS.md` 与本报告均只存在于本地；`git ls-tree -r --name-only HEAD | grep -i phase31` 返回空，GitHub main 中没有这些文件。不得把它们当作已交付的远端证据。

## 1. 六项状态逐项结论（不得合并为 PASS）

| 编号 | 状态项 | 结论 | 证据与限定 |
|---|---|---|---|
| 1 | `FILE_EXISTS` | **YES** | `infrastructure/db/0044_subscription_usage_and_incident.sql`（7728 bytes）、`infrastructure/db/0044_subscription_usage_and_incident.down.sql`（541 bytes），二者均存在。 |
| 2 | `FILE_HASH_VERIFIED` | **YES（仅限于与独立覆盖率证据一致）** | 本次实测 Up `a4424bc005335b14f471cdf8d8d03b359311ce320d016d7841f06188e8b97a24`、Down `cf4d70c76ec854dea9a83db00afc891e2eb78994d97faf7be6bd8f04cf46e3eb`，与 `docs/second-unified-implementation/GCOS_LEDGER_COVERAGE_0027_0044.csv:47` 完全一致。**但账本中没有 0044 的 `expected_sha256`，因此不能声称“与登记哈希一致”。** |
| 3 | `LEDGER_REGISTERED` | **NO** | 权威控制 `infrastructure/db/postgres_migration_ledger_control_v2.sql:655-738` 的种子只有 0001–0022（24 个 ID / 48 行），不含 0043–0046；`verify-migration-ledger-v2.py:39-44,51` 硬编码 48 行/24 ID；`migration_ledger_executor_v2.py:92-105` 的 `file_sha_all_match` 为硬编码 `True`；baseline 扩展硬编码 24 状态/48 行（`postgres_migration_ledger_control_v2_baseline_extension.sql:229,242`）。覆盖率 CSV 第 47 行明确为 `PRESENT_UNREGISTERED`。实测 `gcos_phase8_e2e_pg16_rt_001` 的 registry 为 56 行 / 28 ID（最大 0026），0044 在 registry/current/applied/attempt/baseline 均为 0 行；`gcos_full_mig_verify_008` 连账本表都不存在。 |
| 4 | `DATABASE_EXECUTED` | **PARTIAL（按库区分）** | **YES**：隔离库 `gcos_phase8_e2e_pg16_rt_001`（容器 `gcos-mvp05-s2-pg16-test`）中 `merchant_subscription`、`merchant_subscription_event`、`usage_event`、`ops_incident`、`ops_incident_event` 五表全部存在；前三表 `relrowsecurity=t, relforcerowsecurity=t`，三个隔离 policy 存在。`ops_incident*` 无 RLS（与 0044 文件一致）。**NO**：隔离库 `gcos_full_mig_verify_008`（容器 `gcos-migverify-pg16`，端口 55433）五表均不存在；跨 31 个隔离库扫描，只有该库出现 0044 对象。**生产环境：无证据，不得写 PASS。** |
| 5 | `UP_DOWN_REVIEWED` | **YES（源码静态审查）** | Up 145 行 / Down 17 行已逐段审查（见第 3 节）；Down 严格逆序 DROP 本次五表，不含对冻结对象或其他迁移的 DROP。静态测试 `apps/api/src/unified/unified-persistence.test.ts:336-362` 断言 5 表名、3 处 `FORCE ROW LEVEL SECURITY`、`REVOKE`、`DROP TABLE` 顺序。**本审查未执行 Up/Down。** |
| 6 | `DEPENDENCY_VERIFIED` | **PARTIAL（静态 YES / 运行时 NO）** | 静态：Up 只 `REFERENCES public.tenant(id)`（`:25,45,65`），无 0028/0043 依赖；测试 `:353-354` 显式断言 Up 不含 `0043_phase20`、`0028_`。运行时：在 `gcos_full_mig_verify_008` 中 `tenant` 与 `gcos_app` 存在且 `gcos_app` 为 `NOSUPERUSER/NOBYPASSRLS`，但 0044 从未在该库执行，故“执行期依赖链”未被证明。 |

**任何单项都不得被概括为“0044 已登记/已验证/已执行”。**

## 2. 四选一结论

### `REGISTER_REQUIRED_AFTER_EXECUTION_VERIFICATION`

依据：

1. 0044 文件存在且哈希稳定，但不在任何权威账本中；账本只覆盖到 0001–0026（`postgres_migration_ledger_control_v2.sql:655-738`）。
2. 至少有一个隔离库（`gcos_phase8_e2e_pg16_rt_001`）**已经发生 0044 的结构性变更，却没有任何账本行**——这是真实的“DB 已执行但 Ledger 缺失”场景，不能通过简单补登一笔 UP 来抹平。
3. 另一个隔离库（`gcos_full_mig_verify_008`）**没有 0044 对象**，也没有任何账本表——同一 migration 在不同库的状态分叉。
4. 因此必须先做执行状态核验与目标库裁决，再决定登记范围与方式；但文件本身没有阻止登记的硬缺陷，故不是 `REGISTER_BLOCKED`。

排除项：
- `REGISTER_NOT_REQUIRED`：不成立，文件存在且长期游离于账本之外，覆盖率工具已把它标为治理缺口。
- `REGISTER_REQUIRED`（无条件）：不成立，会忽略 DB 状态分叉并可能写入虚假 APPLIED 历史。
- `REGISTER_BLOCKED`：不成立，文件哈希、Up/Down、依赖静态检查均无阻断性错误；阻断来自治理授权与执行核验，而非对象本身。

## 3. 命名与版本规则（账本实际格式）

- Migration ID 规则：`<4 位序号>_<slug>`，文件名 `infrastructure/db/<id>.sql` / `<id>.down.sql`；0044 的 ID 为 `0044_subscription_usage_and_incident`，符合规则（`audit_migration_ledger_coverage_v1.py:80-96` 按此推导 Up/Down 路径与哈希）。
- 账本键：`migration_key = migration_id || ':' || direction`，主键；`expected_sha256 CHAR(64) CHECK (~'^[0-9a-f]{64}$')`；`step_order` 按方向局部排序，UP 1..24、DOWN 1..24 且为 UP 的精确逆序（`postgres_migration_ledger_control_v2.sql:30-40,655-738`；`migration_ledger_successor.py:94-135`）。
- 解析器硬约束：registry 必须恰好 48 行、24 个 ID、UP/DOWN 各 1..24、逐文件重算 SHA 并比对（`migration_ledger_successor.py:94-135`）。因此**直接向现有 V2 控制文件追加 0027+ 行会被解析器拒绝**，必须先新增控制文件版本/扩展，且同步更新 `verify-migration-ledger-v2.py:39-44,51` 与 baseline 扩展的 24/48 断言。
- 生成器：`scripts/generate_migration_ledger_successor.py:26-57,114-122` 计算哈希、重算 DOWN 逆序、输出同样的表结构与键约束。
- **验证器缺陷（重要）**：`verify-migration-ledger-v2.py:51` 的 `FILE_SHA_48` 直接写 `True`；`migration_ledger_executor_v2.py:103` 的 `file_sha_all_match` 也直接写 `True`。只有冻结前缀子集被真实重算（`verify-migration-ledger-v2.py:90-103`）。故“VERIFY V2 PASS”不能作为 0023+ 文件哈希被校验过的证据。

## 4. 0023–0045 登记状态与哈希一致性

- 权威 registry：仅 0001–0022，共 48 行；`postgres_migration_ledger_control_v2.sql` 与 `docs/MIGRATION_EXECUTION_LEDGER_V2.md` 中均无 0023–0045 字样（仅 `scripts/audit_migration_ledger_coverage_v1.py:7` 的文字描述提到 0027–0044）。
- 独立覆盖率报告 `docs/second-unified-implementation/GCOS_LEDGER_COVERAGE_0027_0044.csv` 覆盖至 0044，逐行标注 `registered_v2=NO`、`audit_state=PRESENT_UNREGISTERED`、`note=no registry row; applied evidence not assertable`。其中：
  - 0043 Up `fec919d2f43b8d409dcdd304412e72b2fa79d71cceb7f3ea8b6e024699f61fac`、Down `65df65ef76e4b7871b5887f484d58158679efb39a5ba1ea8e7b4b603d8c8c53d`。
  - 0044 Up `a4424bc005335b14f471cdf8d8d03b359311ce320d016d7841f06188e8b97a24`、Down `cf4d70c76ec854dea9a83db00afc891e2eb78994d97faf7be6bd8f04cf46e3eb`（本次重算一致）。
  - **0045 不在该 CSV 中**（报告生成早于 0045），但隔离库 `gcos_full_mig_verify_008` 中 `gcos_ops_definer` 对 `platform_session(user_id, revoked_at)` 的列级 SELECT 已存在，说明 0045 也属“DB 已执行但无账本”。
- 文件哈希与登记一致性结论：**无可比对的登记哈希**。没有任何权威 registry 行为 0023–0045 保存 `expected_sha256`，所以不存在“登记哈希与文件不符”的情况，也不存在“登记哈希已验证”的证据。
- 账本有记录但 DB 未执行的情形：在 28 个已登记 ID 中抽检 0023/0024/0025/0026 的结构对象（`provider_event_inbox`、`financial_account`、`refund_request`、`merchant_review`）在 `gcos_phase8_e2e_pg16_rt_001` 均存在，未发现该情形；但 `gcos_migration_baseline_v2` 只有 24 行（0001–0022：23 APPLIED + 1 SUPERSEDED），0023–0026 **registry 有行但 baseline 状态缺失**（`gcos_migration_baseline_state_v2()` 会返回 `NOT_APPLIED`），属账本内部状态不完整，须在登记 0044 前一并裁决。

## 5. 登记前检查清单（必须逐项留证）

1. **确定权威目标库**：列出所有曾执行 0044 的隔离库及证据（目前确认 `gcos_phase8_e2e_pg16_rt_001`）；明确生产库是否曾执行（当前无证据，不得推定）。
2. **结构核验**：逐库 SELECT 五张表、`relrowsecurity/relforcerowsecurity`、三条 policy、约束与索引，与 0044 Up 的声明逐项比对。
3. **哈希重算**：对 Up/Down 重算 SHA-256（本次已做），并以新控制文件版本的 `expected_sha256` 固化；不得复用旧 CSV 作为唯一依据。
4. **账本容量与版本**：新增控制文件版本（V3 或 V2-extension，需权威裁决），同步修改 `migration_ledger_successor.py` 的 48/24 硬约束、两个验证器的硬编码 `True`、baseline 24/48 断言；否则登记会被解析器拒绝。
5. **方向与状态**：UP/DOWN 必须成对登记，DOWN 为 UP 的精确逆序；目标库当前方向为 UP 时禁止再登记一次 UP（同方向 replay 被 `gcos_migration_assert_allowed_v2` 拒绝，`postgres_migration_ledger_control_v2.sql:208-212`）。
6. **UNKNOWN/ATTEMPTING 清零**：任何未决 attempt 会全局阻断（`postgres_migration_ledger_control_v2.sql:115-121`），须先用 `attempt_abort/resolve` 带证据收口。
7. **独立审批**：涉及历史 DB 状态、控制文件版本升级与账本语义变更，需创始人/变更委员会独立书面授权；本审查不构成授权。

## 6. 风险与影响回答

- **是否涉及历史 DB 状态**：是。`gcos_phase8_e2e_pg16_rt_001` 已有 0044 结构变更但无账本行；`gcos_full_mig_verify_008` 两者皆无。登记动作会改变历史叙事，必须按库分别记录，不能一刀切补 APPLIED。
- **是否需重算哈希**：是。现有 `expected_sha256` 不存在，且验证器存在硬编码 `True`，必须重算并写入新控制文件。
- **是否破坏迁移历史**：若直接向 V2 追加行，会破坏 48/24 与 DOWN 逆序约束，导致 `verify-migration-ledger-v2.py` 与执行器失败；若在未执行库补 APPLIED 行，会写入与物理结构不符的虚假历史。采用新控制文件版本 + 分库核验可避免。
- **是否需独立审批**：是（历史状态核对 + 权威控制文件升级 + 0023–0026 baseline 缺口同批裁决）。

## 7. 证据缺口（未闭合）

- 未取得任何生产库的只读目录证据，无法判断生产是否曾执行 0044。
- 未取得 `gcos_phase8_e2e_pg16_rt_001` 中 0044 的执行时间、操作者、是否有 attempt 记录（账本中无行，只能靠结构推断）。
- 未取得 0027–0045 的正式登记决定；覆盖率 CSV 只到 0044，0045/0046 未覆盖。
- 两个验证器对文件哈希的“PASS”是硬编码，历史上所有“48/48 SHA 一致”的结论都缺少可复算证据链。
