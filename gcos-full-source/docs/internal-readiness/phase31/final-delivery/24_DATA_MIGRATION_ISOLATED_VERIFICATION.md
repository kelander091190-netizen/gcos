# Phase31 工作流 D2：0046–0049 隔离库 Up/Down/RLS 实测报告

- 角色：`data-integrity-impl`（团队 `gcos-phase31-impl`）
- 授权：team-lead 明确授权（依据“Phase31 两本任务书全部授权批准”；边界与 0043/0044 完全一致）
- 目标：容器 `gcos-migverify-pg16` / 库 `gcos_full_mig_verify_008`（host 55433），管理员 `migadmin`
- 执行方式：容器内置 `psql -v ON_ERROR_STOP=1`；全程仅隔离库，未连生产
- 禁止项复核：未 commit/push、未更新 `<BACKUP_ROOT>/CURRENT`、未改冻结文件、未自建 identity 表、未登记权威账本

## 1. 结论摘要

| 检查项 | 结论 |
|---|---|
| 0046→0047→0048→0049 Up | **PASS**（4 个脚本 exit 0；新增 8 表，122→130） |
| 结构/RLS/授权静态核验 | **PASS**（8 表全部 ENABLE+FORCE RLS；8 policy；2 append-only 触发器；gcos_app 最小授权；gcos_test_app 零授权；0049 version+FK 正确） |
| 行为测试 T0–T16（17 断言） | **PASS**（tenant 隔离、fail-closed、append-only 拒绝 UPDATE/DELETE、PLATFORM scope GUC 可见性、乐观锁） |
| Down 逆序回滚 0049→0048→0047→0046 | **PASS**（表/policy/触发器/grant 残留均为 0；表清单与执行前逐行一致） |
| 再 Up 恢复 | **PASS**（8 表 / 8 FORCE RLS / 8 policy / 2 触发器，0 测试数据残留） |
| 三哈希 | **未变化**（session.guard / platform.guard / payment-state-machine 前后逐字节一致） |
| 仍 BLOCKED | 权威 V2账本补登（含 0043/0044/0046–0049）仍待单独授权；生产库状态未核查 |

## 2. 文件与哈希

| Migration | Up SHA-256 | Down SHA-256 |
|---|---|---|
| 0046 merchant_invitation | `a8f2c682…df9271` | `3d03eb41…ecb8` |
| 0047 merchant_rbac | `27f291d1…940739` | `a362cab5…856b5c` |
| 0048 ops_task | `da9b0dae…36fe8` | `631f1f10…7880ec5` |
| 0049 merchant_operating_config | `d804abff…ef9409f` | `b541e780…19797b` |

完整值见 `evidence/P31_D2_MIGRATION_SHA256.txt`。执行前依赖只读核查：`tenant` / `app_user` /
`membership`、`gcos_tenant_id()` / `gcos_phase1_append_only_guard()`（SQL 函数）、
`gcos_app` / `gcos_test_app`（角色）全部存在；8 张目标表执行前均不存在（无冲突）。

## 3. 执行全过程

| 序 | 动作 | 结果 | 证据 |
|---:|---|---|---|
| 1 | 执行前 `pg_dump` 备份 | 596562 bytes，SHA `532193f1…b79a` | `P31_D2_PRE_PGDUMP.sql/.sha256` |
| 2 | 执行前表清单（122 表） | 已留证 | `P31_D2_TABLES_BEFORE.txt` |
| 3 | 0046 Up → 0047 Up → 0048 Up → 0049 Up | 全部 exit 0 | `P31_D2_0046…0049_*.sql_UP.log` |
| 4 | 结构/RLS/policy/触发器/授权核验 | 全部符合预期 | `P31_D2_STRUCTURE_VERIFY.log` |
| 5 | 行为测试 T0–T16 | 17/17 PASS | `P31_D2_BEHAVIOR_TEST.sql/.log` |
| 6 | Down 前 `pg_dump` | 627704 bytes，SHA `f3a8112f…28d5` | `P31_D2_POST_UP_PGDUMP.sql/.sha256` |
| 7 | Down 逆序 0049→0048→0047→0046 | 全部 exit 0 | `P31_D2_0049…0046_*.sql_DOWN.log` |
| 8 | Down 残留核验 + 表清单 diff | 残留全 0；与执行前一致 | `P31_D2_AFTER_DOWN_RESIDUE.log`、`P31_D2_TABLE_LIST_DOWN_DIFF.txt` |
| 9 | 再 Up 恢复 | 全部 exit 0；8 表/8 RLS/8 policy/2 触发器 | `P31_D2_0046…0049_*.sql_REUP.log`、`P31_D2_FINAL_STATE_VERIFY.log` |

## 4. 行为测试逐项（证据 `P31_D2_BEHAVIOR_TEST.log`）

- **T0 PASS** 目标库身份断言 `gcos_full_mig_verify_008`。
- **T1 PASS** 正确 `app.tenant_id` 下，gcos_app 可读本租户的 merchant_invitation / merchant_role / merchant_permission / merchant_operating_config 各 1 行（0046/0047/0049 的 ENABLE+FORCE RLS + `gcos_tenant_id()` 谓词实测生效）。
- **T2 PASS** 错误 tenant GUC → 四表均 0 行（fail-closed）。
- **T3 PASS** 无 tenant GUC（空串）→ 四表均 0 行（fail-closed）。
- **T4 PASS** gcos_app 以错误 GUC 跨租户 INSERT 被 RLS WITH CHECK 拒绝（42501）。
- **T5/T6 PASS** 0046 `merchant_invitation_event` 的一条 UPDATE 与一条 DELETE 均被 `gcos_phase1_append_only_guard()` 以 `PHASE1_APPEND_ONLY_VIOLATION`（42501）拒绝。
- **T7 PASS** gcos_app 对 append-only 事件表 SELECT 成功。
- **T8 PASS** gcos_app 对事件表 UPDATE 因无 UPDATE 授权被拒（最小授权）。
- **T9/T10 PASS** 0048 `ops_task`：TENANT 行 tenant GUC 下可见；PLATFORM 行（tenant_id=NULL）在仅设 tenant GUC、无 platform GUC 时不可见（默认 fail-closed）。
- **T11/T12 PASS** 同一事务内设 `app.platform_ops_scope='1'` 且 `app.platform_actor_id` 非空后，PLATFORM 的 `ops_task` 与其 `ops_task_event` 均可见。
- **T13 PASS** `app.platform_ops_scope='1'` 但 `app.platform_actor_id=''` 时 PLATFORM 行仍不可见（actor 非空双条件）。
- **T14/T15 PASS** 0048 `ops_task_event` 的一条 UPDATE 与一条 DELETE 均被 append-only 守卫拒绝（42501）。
- **T16 PASS** 0049 `version` 乐观锁字段存在且 `version=version+1` 条件更新生效；`updated_by` FK→`app_user(id)` 已由结构核验确认（T-结构节）。

说明：`gcos_test_app` 在这四张迁移中被 `REVOKE ALL`，实际授权对象是 `gcos_app`。因此 tenant 可见性/写入测试按仓库既有模式（见 E0027 运行时验收）使用真正持权的 `gcos_app` 角色；同时对 `gcos_test_app` 做了零授权核验（`test_app_grant_rows=0`）。

## 5. 三哈希前后对比

| 文件 | 值（前后一致） |
|---|---|
| `apps/api/src/auth/session.guard.ts` | `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de` |
| `apps/api/src/platform/platform.guard.ts` | `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81` |
| `packages/contracts/src/payment-state-machine.ts` | `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9` |

前值基线 `evidence/FREEZE_HASHES_BEFORE_P31.txt`，后值 `evidence/P31_D2_FREEZE_HASHES_AFTER.txt`。

## 6. 仍 BLOCKED / 未运行

- 权威 V2 账本补登（0043/0044、0046–0049）：未执行，待单独授权（新控制文件版本 + baseline 断言同步 + 独立审批）。本次未写任何账本。
- 生产库：未连接、未核查，无证据。
- typecheck/lint/E2E：非本工作流范围，未运行。

## 7. 证据清单（相对 `docs/internal-readiness/phase31/final-delivery/evidence/`）

`P31_D2_PRE_PGDUMP.sql/.sha256/.err`、`P31_D2_POST_UP_PGDUMP.sql/.sha256/.err`、
`P31_D2_MIGRATION_SHA256.txt`、`P31_D2_TABLES_BEFORE.txt`、`P31_D2_TABLES_AFTER_UP.txt`、
`P31_D2_TABLES_AFTER_DOWN.txt`、`P31_D2_TABLE_LIST_DOWN_DIFF.txt`、
`P31_D2_STRUCTURE_VERIFY.log`、`P31_D2_BEHAVIOR_TEST.sql/.log`、
`P31_D2_0046_phase31_merchant_invitation_UP.log`（及 0047/0048/0049 同名 UP）、
`P31_D2_0046_phase31_merchant_invitation_DOWN.log`（及 0047/0048/0049 同名 DOWN）、
`P31_D2_0046_phase31_merchant_invitation_REUP.log`（及 0047/0048/0049 同名 REUP）、
`P31_D2_AFTER_DOWN_RESIDUE.log`、`P31_D2_FINAL_STATE_VERIFY.log`、
`P31_D2_FREEZE_HASHES_AFTER.txt`。
