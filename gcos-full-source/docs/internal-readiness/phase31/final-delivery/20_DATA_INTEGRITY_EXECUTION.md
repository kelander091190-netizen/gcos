# Phase31 工作流 D：数据完整性执行报告

- 角色：`data-integrity-impl`（团队 `gcos-phase31-impl`）
- 时间：2026-12-13T08:35:57Z
- 唯一权威工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
- 授权范围：用户显式授权“账本验证器修复”与“0043/0044 隔离执行”两项
- 未执行：git commit/push、更新 `I:/GCOS/CURRENT`、生产库连接、模式切换（memory→postgres）

---

## 1. 结论摘要

| 交付项 | 结论 |
|---|---|
| 账本验证器硬编码修复 | **完成**。逐文件实算 SHA-256 并与账本期望值比对，输出真实 PASS/FAIL 与完整差异明细；两处硬编码 `True` 全部移除。 |
| 篡改证明 | **完成**。篡改一个 `expected_sha256` 后验证器输出 `FAIL FILE_SHA`（含 expected/actual）与 `VERIFY V2 FAIL`，退出码 1；28 项单测全通过。 |
| 0043/0044 隔离执行 | **完成**。`gcos_full_mig_verify_008`（容器 `gcos-migverify-pg16`，端口 55433）执行 Up → 核验 → Down → 核验 → 重新 Up，全程有日志与结构证据。 |
| Up/Down 回滚验证 | **完成**。Down 后表清单与执行前逐行一致（`TABLE_LIST_IDENTICAL_TO_BEFORE`）。 |
| 账本登记 | **部分完成，按仓库规则处理**。已建立 Phase31 隔离执行证据账本并登记 0043/0044 真实哈希与执行事件；**权威 V2 control SQL 未改动**，因为该动作需新增控制文件版本 + 独立书面授权，超出本次显式授权。详见第 5 节。 |
| 三哈希不变 | **是**。三项哈希前后逐字节一致。 |

---

## 2. 任务 1：账本验证器硬编码修复

### 2.1 修复前（缺陷事实）

| 位置 | 缺陷 |
|---|---|
| `scripts/verify-migration-ledger-v2.py:51` | `record("FILE_SHA_48", True, "48/48 registry file SHA-256 values match disk")` —— 无条件 PASS，从不读取磁盘文件。 |
| `scripts/migration_ledger_executor_v2.py:105` | `"file_sha_all_match": True` —— 执行器 `--verify-registry` 同样伪造通过。 |
| `scripts/migration_ledger_successor.py:109,114,118` | 行数硬编码 48/24、`range(1,25)`；SHA 校验在构造时抛异常，验证器无法给出逐文件 FAIL 明细。 |

旧证据只能证明冻结前缀子集被真实重算（`verify-migration-ledger-v2.py:90-103`），
不能证明 0023+ 文件哈希被校验过。

### 2.2 修改文件（绝对路径）

1. `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/scripts/migration_ledger_successor.py`
   - `Registry.__init__/from_successor_sql` 新增 `validate_sha: bool = True`（向后兼容）；验证器/执行器以 `validate_sha=False` 构造，避免首个不匹配即抛异常。
   - 行数约束由字面量 `48/24` 改为结构不变量：`UP 行数 == DOWN 行数`，两方向 `step_order` 必须恰为 `1..N`；不再拒绝账本扩容，同时不放松任何 SHA 校验。
   - 新增 `audit_registry_file_sha(registry, root)`：对每一行重新计算 SHA-256 并与 `expected_sha256` 比对，返回 `(all_match, mismatch_details, checked_count)`；不短路、不可读文件按失败处理。

2. `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/scripts/verify-migration-ledger-v2.py`
   - 删除 `FILE_SHA_48` 硬编码，改为 `PASS/FAIL FILE_SHA: checked=N/N mismatches=[...]`，差异含 `migration_key / file / expected / actual`。
   - 顶层语句重构为 `run_verification()` + `main()`，使篡改测试可在进程内替换路径后复跑；证据日志写入失败不再吞掉校验结果。
   - 新增 `EXECUTOR_NO_FAKE_SHA` 检查，防止执行器把结果改回硬编码 `True`。

3. `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/scripts/migration_ledger_executor_v2.py`
   - `verify_registry()` 调用 `audit_registry_file_sha`，返回 `file_sha_checked / file_sha_total / file_sha_all_match / file_sha_mismatches / result`，删除硬编码 `True`。

4. `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/scripts/test_migration_ledger_successor.py`
   - 新增 `FileShaAuditTests` 4 项测试：干净 registry 全通过、篡改 expected SHA 返回 FAIL + 完整 diff、验证器整轮运行对篡改返回 FAIL、执行器 `verify_registry()` 对篡改返回 FAIL。

### 2.3 验证结果（真实运行）

- `python -m unittest scripts.test_migration_ledger_successor -v`：**Ran 28 tests … OK**（含新增 4 项）。
- `python scripts/verify-migration-ledger-v2.py`：**`SUMMARY pass=12 fail=0`**；
  `PASS FILE_SHA: checked=48/48 mismatches=none`。
- `python scripts/migration_ledger_executor_v2.py --verify-registry`：
  `file_sha_all_match=true, file_sha_checked=48, result=PASS`。
- 篡改演示（将 0001 的 `expected_sha256` 改为 64 个 0）：
  `FAIL FILE_SHA: … expected=000000… actual=fd4dbfb2…`、
  `SUMMARY pass=10 fail=2`、`VERIFY V2 FAIL`、`failures=2 exit_would_be=1`。
- 证据：`evidence/P31_D_VERIFY_LEDGER_AFTER_FIX.log`、`P31_D_EXECUTOR_VERIFY_REGISTRY.json`、
  `P31_D_VERIFIER_TAMPER_FAIL_DEMO.log`。

---

## 3. 任务 2：0043/0044 隔离执行全过程

### 3.1 环境与前置

- 容器：`gcos-migverify-pg16`（Up 40 hours）；容器内置 `psql (PostgreSQL) 16.6`。
- 库：`gcos_full_mig_verify_008`；管理员 `migadmin`（容器 `POSTGRES_USER`，
  `rolsuper=t, rolbypassrls=t`），口令取自容器内 `POSTGRES_PASSWORD`，未落盘到报告。
- 执行前 `to_regclass` 确认 9 张目标表全部不存在；依赖表 `tenant / identity_entity /
  customer_order / delivery_entitlement / guest_order_trust_anchor / refund_request` 与角色
  `gcos_s1_owner / gcos_app / gcos_test_app` 均存在。
- 前置备份：`pg_dump --no-owner --no-privileges` → `evidence/P31_D_PRE_0043_0044_PGDUMP.sql`
  （569641 bytes，SHA-256 `fa49e63006d4072f3ad749dae6402a024f4778ce5eb238325343a42e02142a7f`）。

### 3.2 执行序列与结果

| 步骤 | 命令/动作 | 退出码 | 关键结果 |
|---:|---|---:|---|
| 1 | `0043 Up`（`psql -v ON_ERROR_STOP=1 -f - -e`） | 0 | 4 表 + 3 索引组 + 2 DEFINER 函数建成 |
| 2 | 0043 结构核验 | — | `service_profile/service_order/service_order_event/merchant_entity_binding` 四表 `rls=t, force_rls=t`；4 条 `*_isolation` policy；2 函数 owner=`gcos_s1_owner`, `prosecdef=t` |
| 3 | `0044 Up` | 0 | 5 表建成 |
| 4 | 0044 结构核验 | — | 前三表 `rls=t, force_rls=t` + 3 policy；`ops_incident/ops_incident_event` 为 `rls=f, force_rls=f`（与文件声明一致）；`gcos_app` 权限：事件/计量表仅 `INSERT,SELECT`，主表 `INSERT,SELECT,UPDATE` |
| 5 | `0044 Down` | 0 | 0044 五表剩余 0；0043 四表保留 4 |
| 6 | `0043 Down` | 0 | 0043 表 0、函数 0、policy 0 |
| 7 | 表清单 diff（执行前 vs Down 后） | 0 | `TABLE_LIST_IDENTICAL_TO_BEFORE` |
| 8 | `0043 Up` → `0044 Up` 重新恢复 | 0/0 | 0043 表 4、0044 表 5、0043 FORCE RLS 4、0044 FORCE RLS 3、0044 policy 3 |

Down 前另做一次备份：`evidence/P31_D_POST_UP_PRE_DOWN_PGDUMP.sql`
（596562 bytes，SHA-256 `532193f1fc421bd80f75a1fbdcc08f431f837e1b291d8b8b260b3b5c16abb79a`）。
执行结束时隔离库处于 0043+0044 均已 Up 的最终状态。

---

## 4. 三哈希前后对比

| 文件 | 执行前 | 执行后 | 结论 |
|---|---|---|---|
| `apps/api/src/auth/session.guard.ts` | `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de` | 同左 | 未变化 |
| `apps/api/src/platform/platform.guard.ts` | `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81` | 同左 | 未变化 |
| `packages/contracts/src/payment-state-machine.ts` | `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9` | 同左 | 未变化 |

前值取自 `evidence/FREEZE_HASHES_BEFORE_P31.txt`，后值见
`evidence/P31_D_FREEZE_HASHES_AFTER.txt`。冻结文件（0006/0013/0014/finalize、
intent 白名单与退款语义、identity 模块）均未改动；未自建 `identity_account/identity_entity` 表。

---

## 5. 账本登记结果与未决事项

- 修复后验证器已重新核验权威账本：48/48 文件哈希真实重算一致，见第 2.3 节。
- 已在 `docs/internal-readiness/phase31/final-delivery/PHASE31_ISOLATED_EXECUTION_LEDGER.md`
  按仓库既有账本表结构登记 0043/0044 的 UP/DOWN 行（真实 SHA-256，DOWN 为 UP 精确逆序）
  与 8 条执行事件。
- **权威 V2 registry 未补登 0044，状态为 `REGISTRATION_PENDING_AUTHORITY_DECISION`。**
  依据仓库规则（`docs/internal-readiness/phase31/decision-review/01_MIGRATION_0044_LEDGER_REVIEW.md:44-50,62-77`、
  `05_…_EXECUTION_REVIEW.md:87`；`0044_…sql:15-18` 亦声明未登记且不静默伪造）：
  1. 直接向 V2 追加 0027+ 行会破坏 48/24、DOWN 逆序与 baseline 断言；
  2. 正确路径是新增控制文件版本 + 重算哈希 + 同步验证器/baseline 断言 + **独立书面授权**；
  3. 本任务显式授权仅为“账本验证器修复、0043/0044 隔离执行”，故不擅自升级权威控制文件版本。
- 生产库状态：**未核查、无证据**；不得从隔离库推断生产。
- 0023–0045 正式登记裁决仍为证据缺口。

---

## 6. 证据清单（相对 `docs/internal-readiness/phase31/final-delivery/`）

**报告与账本**
- `20_DATA_INTEGRITY_EXECUTION.md`（本文件）
- `PHASE31_ISOLATED_EXECUTION_LEDGER.md`

**evidence/**
- `FREEZE_HASHES_BEFORE_P31.txt`（既有前值基线）
- `P31_D_FREEZE_HASHES_AFTER.txt`（后值 + UNCHANGED 判定）
- `P31_D_0043_0044_SHA256.txt`
- `P31_D_VERIFY_LEDGER_AFTER_FIX.log`
- `P31_D_EXECUTOR_VERIFY_REGISTRY.json`
- `P31_D_VERIFIER_TAMPER_FAIL_DEMO.log`
- `P31_D_PRE_0043_0044_PGDUMP.sql` / `.sha256` / `.err`
- `P31_D_POST_UP_PRE_DOWN_PGDUMP.sql` / `.sha256` / `.err`
- `P31_D_TABLES_BEFORE.txt` / `P31_D_TABLES_AFTER_UP.txt` / `P31_D_TABLES_AFTER_DOWN.txt` / `P31_D_TABLE_LIST_DOWN_DIFF.txt`
- `P31_D_0043_UP.log` / `P31_D_0043_VERIFY.log` / `P31_D_0043_DOWN.log` / `P31_D_0043_REUP.log`
- `P31_D_0044_UP.log` / `P31_D_0044_VERIFY.log` / `P31_D_0044_DOWN.log` / `P31_D_0044_REUP.log`
- `P31_D_AFTER_0044_DOWN.log` / `P31_D_AFTER_0043_DOWN.log` / `P31_D_FINAL_STATE_VERIFY.log`

**修改的源码/测试文件（工作区根相对路径）**
- `scripts/migration_ledger_successor.py`
- `scripts/verify-migration-ledger-v2.py`
- `scripts/migration_ledger_executor_v2.py`
- `scripts/test_migration_ledger_successor.py`

---

## 7. 未运行的测试（如实声明）

- 未运行生产库任何查询或迁移（无授权、无连接）。
- 未运行 `--apply` / `--restore-baseline` / `--verify-baseline` 等 Phase B 入口
  （其门禁目标库为 `gcos_mvp05_rt_down_test`，与本次隔离库不同）。
- 未运行前端/后端 E2E 与 typecheck/lint（不属本工作流职责）。
