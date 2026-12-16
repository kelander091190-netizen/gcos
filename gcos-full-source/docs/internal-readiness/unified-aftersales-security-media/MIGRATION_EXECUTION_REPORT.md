# MIGRATION EXECUTION REPORT

## 1. 新增 Migration（仅新增文件，未改动任何既有 SQL）

| 文件 | 作用 | SHA256 |
| --- | --- | --- |
| `infrastructure/db/0056_phase_unified_tenant_isolation.sql` | 三表 FORCE RLS + definer 解析函数 + REVOKE | `e5c5ff62cda9c7666e9aca89dbd1813329e0209e234dd14896a2ab5c72f15f07` |
| `infrastructure/db/0056_phase_unified_tenant_isolation.down.sql` | 恢复 pre-0056（无 RLS、legacy grants、无函数） | `6077692257cb06695ee8e6f495d16fd85f814ba7d9f664c05ac204166e3081de` |
| `infrastructure/db/0057_phase_unified_platform_permission_restore.sql` | 恢复 0033 权限矩阵 + 0050 `PLATFORM_SRE` 分支 | `cbc483eb2e4fc128a10af6c9da8b579e9e9f8b0ac9b0b52d670ac7dc74431dcf` |
| `infrastructure/db/0057_phase_unified_platform_permission_restore.down.sql` | 恢复 0050 函数体（0007 四角色 + SRE） | `3db712850299ccec027f023d3050db36dbfb8607a619fe84c1bc41df96776786` |
| `scripts/unified_0056_0057_db_verify.sh` | 隔离 PG16 全量验证脚本 | `d297e34904b2de8b76b3881afa4241a97d6ea39a083a42a65e09a2bea2b9b36a` |

### 冻结边界核对

- 原 119 个既有 SQL（`*.sql` 排除 `0056_*`、`0057_*`）聚合哈希：`e288d18af1e249502d86df1dbb426d1ff1d5f0075905e1135fa224e20e754f16` —— 与基线**逐字节一致**。
- 新增后全部 123 个 `*.sql` 聚合哈希：`c24b52fe021718f8277de5fd5b3cdedd0b4dd98d4771e4cb12a3e575126ca47a`。
- 冻结代码边界文件未触碰：`apps/api/src/auth/session.guard.ts`（`ae4ce7cd…`）、`apps/api/src/platform/platform.guard.ts`（`1f2cf6c2…`）、`packages/contracts/src/payment-state-machine.ts`（`b2eb4b06…`）。

## 2. 编号与账本权威性（DR-MIG-04 延续）

- `docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md`：`SUCCESSOR_V2_AUTHORITATIVE`（控制源 `postgres_migration_ledger_control_v2.sql`，SHA `a1ee16ca…09c62c2`），`PHASE A` 完成、`PHASE B: NOT AUTHORIZED`。
- V2 账本 seed 仅 0001–0022；0052–0055 亦为未注册文件。因此本轮编号按现有文件最大序号顺延（0056、0057），并在隔离 scratch 库按 0001..0057 顺序验证；**未写入权威账本状态、未调用 Phase B 执行器、未改控制源文件**。
- 账本注册决策请求：`DECISION_REQUEST_MIG_LEDGER_0056_0057.md`（状态：等待创始人决定；不阻塞已在隔离库完成的执行验证）。

## 3. 执行环境与命令

- 容器：`gcos-phaseE-remediation-pg16`（`postgres:16.6`），超级用户 `migadmin`（仅建 scratch 库/执行迁移），业务角色 `gcos_app`（`NOSUPERUSER NOBYPASSRLS`）。
- scratch 库：`gcos_unified_verify_001`（先 `DROP DATABASE IF EXISTS` + `CREATE DATABASE`，结束时 `DROP DATABASE ... WITH (FORCE)`，校验 `pg_database` 计数为 0）。
- 命令：`bash scripts/unified_0056_0057_db_verify.sh 2>&1 | tee evidence/db/unified_0056_0057_verify.log`
- 原始日志：`evidence/db/unified_0056_0057_verify.log`，`START_UTC=2026-12-16T00:16:04Z`，`END_UTC=2026-12-16T00:17:04Z`，`RESULT PASS=86 FAIL=0`。

## 4. 执行序列结果

| 阶段 | 内容 | 结果 |
| --- | --- | --- |
| [2] 全量顺序 apply | 0001..0057（含 0013 patch / 0014a 排序规则沿用 `phase36-db-verify.sh`） | 全部 UP ok，0 失败 |
| [3] 0056 目录态 | 三表 `relrowsecurity=t` 且 `relforcerowsecurity=t`；resolver owner=`gcos_platform_definer_rls`、`prosecdef=t`、`search_path=pg_catalog, public, pg_temp`；`gcos_app`：order_access SELECT/INSERT=t、UPDATE/DELETE=f、resolver EXECUTE=t、PUBLIC EXECUTE=f | PASS |
| [4]-[13] 行为矩阵 | 见 `TENANT_ISOLATION_REPAIR_REPORT.md` §3（T01–T44） | 全部 PASS |
| [14] 0057 矩阵 | 位序数 `16,15,10,7,2`；逐角色包含/不包含断言 9 项（`true×9`） | PASS |
| [15] 幂等重放 | 0056 Up、0057 Up 再次执行 | PASS（CREATE OR REPLACE / DROP POLICY IF EXISTS 幂等） |
| [16] Down | 0056/0057 `.down.sql`：三表 RLS=f、resolver 不存在、order_access UPDATE/DELETE 授权恢复=t、权限矩阵回到 0050 态 `8,6,2`、legacy 可见性 order_access=2 / ops_dispute=3 | PASS |
| [17] ReUp | 再次 Up：无 GUC order_access=0、resolver 返回 1 行、租户 A 仅见 `disp-A`、0057 OWNER=16 | PASS |
| [18] 清理 | scratch 库已 DROP，`pg_database` 残留 0 | PASS |

> 注：首轮执行发现 resolver 因 definer 角色缺少 `SELECT ON public.order_access` 授权而返回 `permission denied`（7 项失败），已在 0056 Up/Down 中补充 `GRANT/REVOKE SELECT ... TO/FROM gcos_platform_definer_rls` 并全量复跑通过（86/0）。该失败与修复过程保留为真实执行记录（首轮日志已被复跑覆盖，失败原因与修复见 git 提交历史与本报告）。

## 5. 未执行事项（明确声明）

- 未在生产数据库或任何共享/预发数据库执行。
- 未向权威 V2 账本写入 APPLIED/登记记录（Phase B 未授权）。
- 未执行 0001..0055 之外历史库的在线升级演练；仅做全新建库全量 apply + 0056/0057 单独 Down/ReUp。
