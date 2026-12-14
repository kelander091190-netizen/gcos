# GCOS Migration Ledger Roundtrip 独立审计报告

**任务编号：** `GCOS-MIGRATION-LEDGER-ROUNDTRIP-INDEPENDENT-AUDIT-001`  
**审计性质：** 独立、只读、静态调用链 + 既有授权证据复核  
**审计日期：** 2026-12-02  
**本轮是否连接数据库：** 否  
**本轮是否执行 UP/DOWN/DDL/DML：** 否  
**最终结论：** `FAIL`

---

## 0. 审计边界与声明

本次审计只对当前工作区文件、既有隔离环境日志和既有授权验收证据做只读复核。没有连接 PostgreSQL、Redis、生产库、支付 Provider 或邮件服务；没有执行新的 Migration；没有修改冻结 Migration、账本控制文件、执行器或生产代码。

本轮新建的只有本审计目录下的独立审计报告、状态图、核对表、证据脚本和 SHA 清单。所有运行态结论均明确标注为“既有证据”，不得解释为本次审计完成了真实数据库验收。

---

## 1. 最终结论

```text
FINAL VERDICT: FAIL

当前 Migration Ledger 不能安全支持完整 UP → DOWN → UP 生命周期。
DOWN 不受 step_order 保证，现有 DOWN 成功证据来自绕过账本的直接 SQL 结构验证。
0001–0022 的注册证据分为“冻结控制文件 seed（0001–0015）”和“运行时 harness 注册（0016–0022）”两个来源，不是单一完整注册表。
UNKNOWN 对同一 migration_id/direction 有阻断，但可被 attempt_finish 二次调用改写，且全局停止只是流程规则而非结构约束。
存在会导致未来 Migration 无法正常回滚的结构性问题。
不具备进入下一阶段交易功能开发的条件。
```

独立只读脚本结果：

```text
REGISTRY_ROWS=48
MIGRATION_IDS=24
CONTROL_SEED_ROWS=34
RUNTIME_HARNESS_ROWS=14
SUMMARY pass=5 fail=13
```

可复现证据：

- `AUDIT_VERIFY.py`
- `AUDIT_VERIFY_FINAL.log`
- `AUDIT_VERIFY_FINAL.json`
- `REGISTRATION_COMPLETENESS_0001_0022_FINAL.csv`

---

## 2. 核心发现摘要

| 编号 | 分级 | 问题 | 关键证据 |
|---|---|---|---|
| MLR-P0-01 | P0 | `gcos_migration_applied` 主键只有 `migration_id`，没有方向维度；同一 Migration 的 UP 与 DOWN 不能并存，DOWN 无法被合法登记 | `postgres_migration_ledger_control.sql:62` |
| MLR-P0-02 | P0 | `gcos_migration_assert_allowed()` 按 `migration_id` 查 APPLIED 且不看 direction，把已 UP 的 Migration 永久判为 `MIGRATION_ALREADY_APPLIED` / `MIGRATION_SHA_MISMATCH` | `postgres_migration_ledger_control.sql:189-203` |
| MLR-P0-03 | P0 | `gcos_migration_attempt_begin()` 同样按 `migration_id` 方向盲查，导致 DOWN attempt 无法开启 | `postgres_migration_ledger_control.sql:267-281` |
| MLR-P0-04 | P0 | `step_order` 的 DOWN 数值不是 UP 的逆序；按声明的 DOWN 降序执行会得到 0001 先 Down、0015 后 Down | `postgres_migration_ledger_control.sql:24-27,524-557`；`AUDIT_VERIFY_FINAL.log` |
| MLR-P0-05 | P0 | 既有 ledger 驱动 DOWN 真实失败；后来的 Down PASS 来自 `RT_DOWN_STRUCTURAL.py` 直接执行 SQL，明确绕过账本 | `MIGRATION_DOWN.log:13`；`RT_DOWN_STRUCTURAL.py:5-8` |
| MLR-P1-01 | P1 | 0016–0022 不在冻结控制文件 seed 中，由运行时 harness 直接 INSERT；seed 文件范围不能代表完整运行注册表 | `postgres_migration_ledger_control.sql:514-581`；`RT_MIGRATION_HARNESS.py:160-193` |
| MLR-P1-02 | P1 | harness 的 DOWN 实际按硬编码 `NEW_DOWN` 列表顺序执行，忽略第三个 `step_order` 值；执行器没有按 `step_order` 排序 | `RT_MIGRATION_HARNESS.py:299-300` |
| MLR-P1-03 | P1 | `attempt_finish()` 允许对已处于 UNKNOWN 的 attempt 再次调用并改成 SUCCEEDED/FAILED，绕过 `attempt_resolve()` 的授权证据要求 | `postgres_migration_ledger_control.sql:382-386,407-424` |
| MLR-P1-04 | P1 | 最终报告写 `DOWN STRUCTURAL VERIFICATION: PASS`，但真实含义仅是 SQL 结构 Down，不是账本生命周期 Down | `RUNTIME_INTEGRATION_FINAL_REPORT.md:20`；`RT_DOWN_STRUCTURAL.py:5` |
| MLR-P2-01 | P2 | `attempt_resolve()` 只要求非空字符串作为证据，不验证证据存在性或创始人授权事实 | `postgres_migration_ledger_control.sql:456-459` |
| MLR-P2-02 | P2 | `docs/MIGRATION_EXECUTION_LEDGER.md` 只派生 0001–0015，不能作为 0001–0022 完整注册清单 | `docs/MIGRATION_EXECUTION_LEDGER.md:1-8` |
| MLR-P2-03 | P2 | 历史 harness 曾用 DOWN `step_order=983` 与冻结 0015 DOWN 冲突；当前静态值已改为 982，但控制文件未纳入 0021/0022 | `MIGRATION_0021_UP.log:12-13` |

---

## 3. A. DOWN 执行顺序核查

### 3.1 `step_order` 的真实含义

控制文件第 24–27 行明确声明：

```text
Execution order is defined solely by step_order: UP ascending, DOWN
descending. step_order is unique per direction. UP order is
0001..0012, 0013_quote_fee(13), 0013_patch(14), 0014a(15),
0014(16), 0015(17); DOWN is the exact reverse.
```

因此正确语义是：

- UP：按 `step_order` 升序。
- DOWN：按 `step_order` 降序，且必须是 UP 序列的完全逆序。
- 同一 direction 内 `step_order` 唯一。

### 3.2 实际数值

冻结 seed 中：

```text
0001_auth_tenant:UP      step_order = 1
0001_auth_tenant:DOWN    step_order = 999

0015_security_definer_owner_hardening:UP   step_order = 17
0015_security_definer_owner_hardening:DOWN step_order = 983
```

运行 harness 中：

```text
0016_buyer_session:DOWN              step_order = 978
0017_buyer_identity:DOWN             step_order = 979
0018_quote_line:DOWN                 step_order = 980
0019_checkout_attempt:DOWN           step_order = 981
0020_guest_order_trust_anchor:DOWN   step_order = 982
0021_order_fulfillment_bridge:DOWN   step_order = 977
0022_bridge_quote_optional:DOWN      step_order = 976
```

按声明的 DOWN 降序，实际得到：

```text
0001, 0002, ..., 0015, 0020, 0019, 0018, 0017, 0016, 0021, 0022
```

正确的完全逆序应为：

```text
0022, 0021, 0020, 0019, 0018, 0017, 0016, 0015, 0014,
0014a, 0013_patch, 0013_fee, 0012, ..., 0001
```

结论：`step_order` 本身不能保证 DOWN 严格逆序。特别是任务点名的 `0001` 与 `0015`：`0001:DOWN=999` 会在降序中排第一，`0015:DOWN=983` 会排在其所属冻结段的最后，正好与要求相反。

### 3.3 执行器是否真的按预期排序

没有。当前真实 harness 的相关代码为：

```python
for mid, rel, _order in NEW_DOWN:
    apply_one(args.db, mid, rel, "DOWN", log_path)
```

证据：`RT_MIGRATION_HARNESS.py:299-300`。

`_order` 被显式忽略，循环按 `NEW_DOWN` 列表字面顺序执行。该字面顺序对 0016–0022 是正确的：

```text
0022, 0021, 0020, 0019, 0018, 0017, 0016
```

但这是硬编码顺序，不是 `step_order` 排序。代码库中没有发现按 `gcos_migration_sha_registry.step_order ORDER BY ... DESC` 执行 DOWN 的通用执行器。`scripts/verify-migration-ledger.mjs` 只做文件 SHA 校验，不做顺序执行。

因此：

```text
DOWN 字面列表顺序：PASS（仅 0016–0022）
step_order 语义顺序：FAIL
执行器按 step_order 排序：FAIL（未实现）
```

---

## 4. B. UP/DOWN 生命周期核查

### 4.1 APPLIED 表结构

```sql
CREATE TABLE IF NOT EXISTS public.gcos_migration_applied (
  migration_id       TEXT        PRIMARY KEY,
  direction          TEXT        NOT NULL CHECK (direction IN ('UP','DOWN')),
  ...
);
```

证据：`postgres_migration_ledger_control.sql:61-71`。

问题：`direction` 只是普通 CHECK 列，不参与主键。一个 `migration_id` 只能有一行 APPLIED 状态。UP 后想写 DOWN，会与已存在的 UP 行发生主键冲突，或者先被门禁直接拒绝。

### 4.2 `gcos_migration_assert_allowed()`

第 189–203 行：

```sql
SELECT a.file_sha256
  INTO v_applied_sha
  FROM public.gcos_migration_applied a
 WHERE a.migration_id = p_migration_id;

IF FOUND THEN
  IF v_applied_sha <> p_file_sha256 THEN
    RAISE EXCEPTION 'MIGRATION_SHA_MISMATCH ...';
  END IF;
  RAISE EXCEPTION 'MIGRATION_ALREADY_APPLIED ...';
END IF;
```

这里没有 `a.direction = p_direction`。即使补上复合主键，这段逻辑仍会把“已 UP 后申请 DOWN”当成重复执行阻断。

### 4.3 `gcos_migration_attempt_begin()`

第 267–281 行重复了同样的方向盲检查。因此 DOWN 的 attempt 还没有进入 Migration 事务，就已经被拒绝。

既有真实日志：

```text
MIGRATION_DOWN.log:13
MIGRATION_SHA_MISMATCH: 0020_guest_order_trust_anchor already applied with SHA
a04815627c9ecfd775b0d7ee816fe97c29beffa6efeb24e06db6d2e6223434d0,
cannot treat bd520bb6f8e5d150a60f65108e30d8c131892e395f9f1ca89ccd110a69dc813d
as executed
```

这个错误不是文件内容损坏，而是 UP APPLIED 行与 DOWN 文件 SHA 被错误地放在同一个 `migration_id` 命名空间中比较。这是方向盲状态的直接运行态表现。

### 4.4 `mark_applied()`

第 351–356 行 INSERT 到 `gcos_migration_applied`，仍以 `migration_id` 为唯一键。即使绕过前两道门禁，DOWN 完成后也无法保留独立的 DOWN APPLIED 行；只能覆盖或冲突，二者都不是合法生命周期。

### 4.5 DOWN 完成后如何记录

当前设计没有合法记录路径：

- 账本内 DOWN attempt 会在 `attempt_begin` 被阻断。
- 既有 `RT_DOWN_STRUCTURAL.py` 明确绕过账本，直接执行 `.down.sql`。
- 绕过后，数据库中的 UP APPLIED 行仍然存在，账本状态与数据库真实结构不一致。

结论：

```text
UP 后合法 DOWN：不支持
DOWN 后合法 UP：不支持
完整 UP → DOWN → UP：不支持
不存在重复登记问题，因为 DOWN 根本无法合法进入登记流程；这是更严重的生命周期缺口。
```

---

## 5. C. Migration 注册完整性

### 5.1 注册来源的实际结构

独立脚本解析结果：

```text
REGISTRY_ROWS=48
MIGRATION_IDS=24
CONTROL_SEED_ROWS=34
RUNTIME_HARNESS_ROWS=14
```

- `postgres_migration_ledger_control.sql` 的 `gcos_migration_registry_seed()` 注册 0001–0015，共 34 行。
- `RT_MIGRATION_HARNESS.py` 的 `register_new()` 在运行时注册 0016–0022，共 14 行。
- 完整核对见 `REGISTRATION_COMPLETENESS_0001_0022_FINAL.csv`。

### 5.2 “seed 仅展示 0001–0015”与“0016–0022 登记成功”的关系

二者不矛盾，但必须区分：

- 冻结控制文件 seed 的权威范围只有 0001–0015。
- 0016–0022 是后来在授权隔离运行态中由 harness 直接 INSERT 到 `public.gcos_migration_sha_registry`。
- 既有只读证据 `STRUCTURE_AND_SECURITY_RERUN.log:3-6` 显示 0016–0022 的 UP/DOWN registry SHA 和 APPLIED SHA 与本地文件一致。
- 本审计没有新增数据库连接，因此不能把该既有证据升级为本次审计的新运行态验收。

### 5.3 SHA 完整性

本轮对 48 个注册行对应的当前磁盘文件重新计算 SHA-256：

```text
FILE_SHA_COMPLETENESS PASS rows=48 missing=[] sha_mismatch=[]
```

`verify-migration-ledger.mjs` 只解析 `docs/MIGRATION_EXECUTION_LEDGER.md`，因此只能覆盖 0001–0015 的派生视图；不能作为 0016–0022 的校验依据。

### 5.4 不能替代真实注册记录的材料

以下材料本轮未被当作真实注册表：

- 测试报告数字；
- `RUNTIME_INTEGRATION_FINAL_REPORT.md` 中的 PASS 汇总；
- `docs/MIGRATION_EXECUTION_LEDGER.md` 的派生表；
- harness 代码中的硬编码列表。

它们只作为交叉证据。真实注册记录仍以数据库表 `gcos_migration_sha_registry` / `gcos_migration_applied` / `gcos_migration_attempt` 为准；本轮未新增数据库查询。

---

## 6. D. UNKNOWN、失败与恢复安全

### 6.1 有效部分

- `gcos_migration_assert_no_unknown_attempt()` 对同一 `migration_id/direction` 的 UNKNOWN 会阻断新 attempt。
- `attempt_finish(...,'UNKNOWN',...)` 不推断 COMMITTED 或 ROLLED_BACK。
- `gcos_migration_attempt_resolve()` 只能解析 UNKNOWN，且解析为 SUCCEEDED 必须有 APPLIED 行，解析为 FAILED 必须无 APPLIED 行。
- 控制文件明确规定 UNKNOWN 不得重试、不得自动 Down、不得跳过。

### 6.2 结构性问题

**UNKNOWN 可被二次 finish 改写。**  
`attempt_finish()` 第 382–386 行允许选择 `attempt_status IN ('ATTEMPTING','UNKNOWN')` 的行。若调用方再次以 `SUCCEEDED` 或 `FAILED` 调用，会把 UNKNOWN 直接改成终态，且不会经过 `attempt_resolve()` 的证据要求。

证据：`postgres_migration_ledger_control.sql:382-386,407-424`。

**全局停止只是流程规则。**  
`assert_no_unknown_attempt()` 只检查同一 migration_id/direction。若某个 Migration 处于 UNKNOWN，调用方继续处理另一个 Migration 时不会被账本自动阻断。控制文件中的“停止全部后续动作”依赖 harness/人工遵守，不是数据库结构保证。

**恢复证据仅做非空字符串检查。**  
第 456–459 行只要求 `p_resolution_evidence` 非空，不验证证据文件存在，也不验证创始人授权事实。授权边界在流程文件中写明，但数据库层没有强制。

结论：

```text
UNKNOWN 对同一 id/direction：能阻断
UNKNOWN 不会被自动转换成成功/失败：流程上要求，但 attempt_finish 可绕过
UNKNOWN 全局阻断：FAIL（非结构强制）
恢复授权可审计：PARTIAL（有字段，无强校验）
```

---

## 7. 五个必答问题的正式回答

### 7.1 当前 Ledger 能否安全支持完整 UP → DOWN → UP 生命周期？

**不能。** APPLIED 主键、assert_allowed、attempt_begin 三处均为方向盲；DOWN 无法合法开始或登记。

### 7.2 DOWN 是否保证严格逆序？

**不保证。** `step_order` 的 DOWN 值不是 UP 逆序；实际执行器按硬编码列表而非 `step_order` 排序。现有 DOWN PASS 是绕过账本的直接 SQL 结构验证。

### 7.3 0001–0022 是否全部有可验证的注册证据？

**部分具备，但不完整。**  
48 个注册行对应文件 SHA 在磁盘上全部一致；0001–0015 有冻结 seed，0016–0022 有 harness 运行时注册和既有只读 DB 校验证据。但控制文件和派生 ledger 都没有覆盖 0016–0022；本轮未新增真实数据库查询，因此不能宣告完整运行注册证据由本审计独立验证。

### 7.4 UNKNOWN 是否能安全阻断？

**不完全。** 同一 id/direction 能阻断；但 `attempt_finish` 可从 UNKNOWN 二次改写为终态，全局停止不是结构约束。

### 7.5 是否存在会导致未来 Migration 无法正常回滚的结构性问题？

**存在，且为 P0。** 方向盲 APPLIED 状态、错误 DOWN step_order、绕过账本的 Down 验证共同构成结构性回滚阻断。

### 7.6 是否具备进入下一阶段交易功能开发的条件？

**不具备。** 建议在 P0 问题关闭并有新的独立 roundtrip 验收前，保持 `BLOCKED FOR NEXT-STAGE DEVELOPMENT`。

---

## 8. 证据文件 SHA-256

| 文件 | SHA-256 |
|---|---|
| `infrastructure/db/postgres_migration_ledger_control.sql` | `f2bab4253e85d3d018147bfa5ba44b0bbdc1525bd0a75d938747e64ba3d28621` |
| `scripts/verify-migration-ledger.mjs` | `474bd0e144b7bb5adab0d37a82f08056f38b76c60d5e675fe23171edf60a1a96` |
| `docs/MIGRATION_EXECUTION_LEDGER.md` | `4346854398ad7f4fb0b1bb446ce7a945a29d82924450286eecc1fcf595e86fc6` |
| `RT_MIGRATION_HARNESS.py` | `90a5edb68cfb8b9b293c2eddd00d4f9804a3dfe3123459e986f557f51f00ebf7` |
| `RT_MIGRATION_STRUCTURE_VERIFY.py` | `bceb0d6d3cda64f2fef4668dc4e1a19549e9d495e4bc9b0c44f1c01259843ce3` |
| `RT_DOWN_STRUCTURAL.py` | `7363139065c50cab8269154292f93d692d607641bacdf83d5f0a4c8a0c9c5bd1` |
| `MIGRATION_DOWN.log` | `9272b0f82611eaee9d9aba659574c16227a22890630970a3d6fc3046a23ac466` |
| `MIGRATION_DOWN_UP.log` | `ad87dd8cfdcfb361e0dc75b80c6652628cafc84cdeba8e87fcb08ea867687066` |
| `MIGRATION_0021_UP.log` | `1a43860743a17afec6de7de1034e5f87f043de0b65e29868c36003ea3c40f9df` |
| `STRUCTURE_AND_SECURITY_RERUN.log` | `c64238505bb38c969262ea47108190adbe92fae75eaf0ff16ba740db980f693a` |
| `RUNTIME_INTEGRATION_FINAL_REPORT.md` | `49bd0cb3e807e01a9db22763edbe028be21c81661786a9b72fa9e938d1f8de59` |

完整文件路径前缀：

```text
E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/
docs/recovery/post-zip-history/GCOS_MVP05_BUYER_CHECKOUT_RUNTIME_INTEGRATION_001/
```

---

## 9. 修复授权边界

本审计没有修改任何冻结文件、账本控制文件、执行器或数据库。发现的问题需要另行取得明确授权后修复。最小修复方向仅作为建议：

1. 将 `gcos_migration_applied` 的唯一键改为 `(migration_id, direction)`，或增加独立 direction 状态表。
2. 让 `assert_allowed()` / `attempt_begin()` / `attempt_finish()` / `attempt_resolve()` 全部按 `(migration_id, direction)` 查询。
3. 明确允许状态转换：`UP → DOWN → UP`，禁止同方向重复执行。
4. 按 UP 序列的逆序重算所有 DOWN `step_order`，并让执行器真正按 `step_order` 排序。
5. 把 0016–0022 纳入单一权威注册来源，消除控制文件 seed 与运行时 harness 的双源分歧。
6. 禁止 `attempt_finish()` 对 UNKNOWN 二次改写；所有 UNKNOWN 终态必须经过 `attempt_resolve()`。
7. 为 `attempt_resolve()` 增加创始人授权/证据文件的可验证要求。
8. 在隔离库上重做一次真实 ledger-driven `UP → DOWN → UP`，并保存完整 attempt/APPLIED 证据后再宣告 roundtrip PASS。

在完成以上修复和独立复审前，任何“Down PASS”只能表述为 SQL 结构 Down PASS，不得表述为账本生命周期 PASS。

---

## 10. 停止条件

```text
AUDIT COMPLETE: YES
MODIFICATIONS TO FROZEN FILES: NONE
NEW DATABASE OPERATIONS: NONE
NEW UP/DOWN EXECUTION: NONE
PRODUCTION CONNECTION: NONE
PAYMENT / EMAIL / CLOUD: NONE
NEXT-STAGE DEVELOPMENT: BLOCKED PENDING FOUNDER-AUTHORIZED REPAIR
```
