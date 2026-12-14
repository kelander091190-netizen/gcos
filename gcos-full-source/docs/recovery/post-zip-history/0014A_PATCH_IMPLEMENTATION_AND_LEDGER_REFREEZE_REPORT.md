# 0014A 正式补丁实施与冻结账本重新冻结报告

- 文件：`0014A_PATCH_IMPLEMENTATION_AND_LEDGER_REFREEZE_REPORT.md`
- 任务：`GCOS-MVP05-S2-0014A-PATCH-IMPLEMENTATION-AND-LEDGER-REFREEZE-001`
- 日期：2026-11-28
- 授权人：GCOS 创始人
- 授权状态：APPROVED
- 授权类型：AUTHORIZED FILE-LEVEL PATCH IMPLEMENTATION + LEDGER SHA UPDATE + STATIC REFREEZE
- 授权依据：创始人批准“0014a 正式补丁实施及冻结账本 SHA 更新，仅允许文件修改、静态验证和重新冻结，不允许连接数据库或执行任何 SQL/Migration。”
- 最终冻结基线标识：`GCOS-MVP05-S2-0014A-REFREEZE-20261128-ADF51A93-C336F18A`
- 最终状态：**PASS — PATCH IMPLEMENTED AND LEDGER RE-FROZEN**

> 本 PASS 仅表示正式 SQL 文件补丁、冻结账本目标 SHA 更新与静态重冻结完成。它不表示补丁已在 PostgreSQL 中执行，不表示 step 15/16/17 已通过，不表示 G12、T1–T12、Cart/Quote 集成或 CartModule 切换完成。

---

## 一、授权边界遵守

| 授权/禁止项 | 本任务状态 |
|---|---|
| 修改正式 `0014a_cart_guard_fix.sql` | 已执行，仅 1 行替换 |
| 修改冻结账本目标记录 SHA | 已执行，仅 1 个字段 |
| 静态验证与重新计算 SHA | 已执行 |
| 连接 PostgreSQL | 未执行 |
| 执行任何 SQL | 未执行 |
| 执行任何 UP / Down Migration | 未执行 |
| 执行 step 15、16、17 | 未执行 |
| 执行 G12 / T1–T12 | 未执行 |
| 修改应用源码 / 切换 CartModule | 未执行 |
| 修改数据库密码或环境变量 | 未执行 |
| 清理、重建或恢复数据库 | 未执行 |
| 删除备份 / 修改备份滚动策略 | 未执行 |

当前数据库仍按 B 阶段最终核验保持 step 14 状态。本任务按禁令未重新连接验证。

---

## 二、执行前基线与核验

修改前基线已逐字保存：

| 文件 | 修改前 SHA-256 | 大小(bytes) |
|---|---|---:|
| `infrastructure/db/0014a_cart_guard_fix.sql` | `d53008555c4407aace9dc221ed6486bee95be19ee32877aad3d4004b75d8d4a9` | 7,457 |
| `infrastructure/db/postgres_migration_ledger_control.sql` | `1e9f4409a743c5f77eb888338056f6e39c69d96c086cb8904d66bc32958aff2d` | 26,706 |

执行前核验结果（`GCOS_BACKUP_SYSTEM/0014A_PATCH_PRECHECK.log`）：

- 正式文件 SHA 与基线完全一致；
- 旧谓词 `     AND p.proargtypes = '{}'::oid[];` 出现次数恰好为 1；
- 新谓词 `     AND p.pronargs = 0;` 修改前出现次数为 0；
- 补丁草案 `0014A_MINIMAL_PATCH_DRAFT.diff` 同时包含旧行、新行及设计报告记录的预期 SHA；
- 设计报告同时记录原 SHA 与预期新 SHA；
- 账本 SHA 与基线一致；目标注册行唯一；原 SHA 在账本中出现次数恰好为 1；
- 0014a Down、0014 Cart、0015 Owner Hardening SHA 均未变化；
- 正式文件为 UTF-8、无 BOM、无 CRLF，213 个 LF；
- 所有执行前检查 OK，错误数 0。

修改前逐字副本：

- `GCOS_BACKUP_SYSTEM/0014A_PATCH_BEFORE_0014a_cart_guard_fix.sql`
- `GCOS_BACKUP_SYSTEM/0014A_PATCH_BEFORE_postgres_migration_ledger_control.sql`
- `GCOS_BACKUP_SYSTEM/0014A_PATCH_BEFORE_APPROVED_DRAFT.diff`
- `GCOS_BACKUP_SYSTEM/0014A_PATCH_BEFORE_SHA256.csv`

---

## 三、正式 SQL 补丁实施

唯一允许替换已按已审查补丁草案执行：

```diff
-     AND p.proargtypes = '{}'::oid[];
+     AND p.pronargs = 0;
```

实施结果：

| 项目 | 修改前 | 修改后 |
|---|---:|---:|
| SHA-256 | `d53008555c4407aace9dc221ed6486bee95be19ee32877aad3d4004b75d8d4a9` | `adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed` |
| 大小(bytes) | 7,457 | 7,444 |
| 行数 | 213 | 213 |
| 编码 | UTF-8 | UTF-8 |
| BOM | 无 | 无 |
| CRLF | 0 | 0 |
| LF 数 | 213 | 213 |

新 SHA 是修改后重新读取正式文件计算所得，不是直接采用设计报告中的预期值；计算后与设计报告记录值一致。

逐字差异证据：`GCOS_BACKUP_SYSTEM/0014A_PATCH_UNIFIED_DIFF.diff`

---

## 四、冻结账本更新

仅更新 `0014a_cart_guard_fix:UP` 注册项的 `expected_sha256` 字段。

| 项目 | 更新前 | 更新后 |
|---|---|---|
| migration_key | `0014a_cart_guard_fix:UP` | `0014a_cart_guard_fix:UP` |
| migration_id | `0014a_cart_guard_fix` | `0014a_cart_guard_fix` |
| direction | `UP` | `UP` |
| file_rel | `infrastructure/db/0014a_cart_guard_fix.sql` | `infrastructure/db/0014a_cart_guard_fix.sql` |
| expected_sha256 | `d53008555c4407aace9dc221ed6486bee95be19ee32877aad3d4004b75d8d4a9` | `adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed` |
| step_order | `15` | `15` |

账本文件 SHA：

| 阶段 | SHA-256 |
|---|---|
| 更新前 | `1e9f4409a743c5f77eb888338056f6e39c69d96c086cb8904d66bc32958aff2d` |
| 更新后 | `c336f18a275dcdd24eac679100c7b2c4a5881f605f08b43ce3efb9f15d066dfa` |

逐字差异证据：`GCOS_BACKUP_SYSTEM/0014A_LEDGER_UPDATE_UNIFIED_DIFF.diff`

账本差异判定：

- 注册行数仍为 34；
- 逐行比较仅 1 行发生变化；
- 变化行为 `0014a_cart_guard_fix:UP`；
- 变化字段索引仅为 `[4]`，即 `expected_sha256`；
- migration_id、migration_key、direction、file_rel、step_order 均未变；
- 未修改账本执行逻辑；
- 未修改其他 Migration 的 SHA。

---

## 五、静态验证结果

验证日志：`GCOS_BACKUP_SYSTEM/0014A_STATIC_VERIFICATION.log`

总计：**32 项检查，32 OK，0 FAIL**。

关键结果：

| 检查 | 结果 |
|---|---|
| 修改后 SQL 等于修改前字节流的唯一替换结果 | OK |
| SQL 行数 213 → 213 | OK |
| SQL 仅第 62 行不同 | OK |
| 旧行/新行逐字匹配 | OK |
| 新 SHA 重新计算且与设计预期一致 | OK |
| 文件大小 7,444 bytes、行数 213、UTF-8、无 BOM、无 CRLF | OK |
| `BEGIN;` / `COMMIT;` 行数与内容未变 | OK |
| 权限/角色/Owner/ACL/RLS 相关行未变 | OK |
| 约束、存在性检查、Fail-Closed 逻辑相关行未变 | OK |
| 0014a Down 未修改 | OK |
| 0014 Cart Up/Down 未修改 | OK |
| 0015 Owner Hardening Up/Down 未修改 | OK |
| G12 验收 SQL 未修改 | OK |
| 账本 34 行仍为 34 行 | OK |
| 账本仅目标行变化 | OK |
| 账本仅 expected_sha256 字段变化 | OK |
| 账本新 SHA 等于正式 SQL 实际 SHA | OK |
| 账本 34 条注册项的 expected_sha 与真实文件 SHA 全部匹配 | OK |
| M26 冻结基线 30 个 0001–0014 Up/Down 文件 SHA 全部保持 | OK |
| 账本修改前后 SHA 重新计算 | OK |

因此，补丁范围、事务边界、约束逻辑、Fail-Closed 行为、权限边界与冻结账本结构均保持不变；唯一变化是函数存在性谓词类型兼容性及对应的 0014a:UP SHA 注册值。

---

## 六、重新冻结状态

- 正式 0014a Up 文件 SHA-256：`adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed`
- 冻结账本 SHA-256：`c336f18a275dcdd24eac679100c7b2c4a5881f605f08b43ce3efb9f15d066dfa`
- 最终冻结基线标识：`GCOS-MVP05-S2-0014A-REFREEZE-20261128-ADF51A93-C336F18A`
- 证据清单：`GCOS_BACKUP_SYSTEM/0014A_REFREEZE_SHA256.csv`

该冻结基线仅覆盖本任务授权的文件级补丁与账本 SHA 更新。它不构成数据库执行授权。

---

## 七、未执行事项

本任务明确未执行：

- 连接 PostgreSQL；
- 执行任何 SQL；
- 执行任何 UP 或 Down Migration；
- 执行 step 15、16、17；
- 执行 G12；
- 执行 T1–T12；
- 修改应用源码；
- 切换 CartModule；
- 修改数据库密码或环境变量；
- 清理、重建或恢复数据库；
- 删除任何备份；
- 修改备份滚动保留策略。

当前数据库仍为 B 阶段证明的 step 14 状态。任何续跑必须由创始人另行明确授权。

---

## 八、证据文件

主要证据位于 `GCOS_BACKUP_SYSTEM/`：

- `0014A_PATCH_PRECHECK.log`
- `0014A_PATCH_BEFORE_0014a_cart_guard_fix.sql`
- `0014A_PATCH_BEFORE_postgres_migration_ledger_control.sql`
- `0014A_PATCH_BEFORE_APPROVED_DRAFT.diff`
- `0014A_PATCH_BEFORE_SHA256.csv`
- `0014A_PATCH_UNIFIED_DIFF.diff`
- `0014A_LEDGER_UPDATE_UNIFIED_DIFF.diff`
- `0014A_STATIC_VERIFICATION.log`
- `0014A_REFREEZE_SHA256.csv`

历史报告与证据未被覆盖：B 阶段报告、0014A 缺陷分析报告、DR、ADR、设计阶段 SHA 清单、原始执行日志均保持原状。

---

## 九、最终状态

**PASS — PATCH IMPLEMENTED AND LEDGER RE-FROZEN**

含义：

- 正式 0014a SQL 已完成唯一一行补丁；
- 冻结账本已完成目标 SHA 字段更新；
- 32 项静态验证全部通过；
- 相关迁移与账本重新冻结完成；
- 数据库未被连接或改变；
- 未获得任何数据库执行授权；
- 完成后立即停止，等待创始人下一阶段独立授权。
