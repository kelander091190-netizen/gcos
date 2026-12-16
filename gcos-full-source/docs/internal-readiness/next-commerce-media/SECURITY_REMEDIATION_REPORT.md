# SECURITY_REMEDIATION_REPORT — P0 安全整改（任务书第三章）

## 3.1 平台双 GUC 信任边界

- 结论：双 GUC 不能抵御 `gcos_app` 凭据泄露，不得宣称不可伪造；应用层依赖 `PlatformGuard` + 定义者会话解析 + 事务本地 GUC。详见 `PLATFORM_CONTEXT_TRUST_BOUNDARY_REPORT.md`，决策请求 D-001（`CHATGPT_DECISION_REQUESTS.md`）。
- 本阶段新增代码全部事务本地 GUC（Outbox Worker 用定义者函数；SLA Service/Worker 用 `BEGIN + set_config(..., true)`；Media Worker 用事务 + 平台上下文，由 Media 后端实现并记录于其报告）。
- 状态：**PASS_WITH_GAPS**（未实施 D-001 加固前不宣称不可伪造）。

## 3.2 0056 Down 权限基线审计

- 脚本 `scripts/acl_0056_rollback_audit.sh`，隔离 PG16 scratch 库，`aclexplode` 全量快照（关系/函数/schema/列/角色属性）。
- 结果：**30 PASS / 0 FAIL**；S0（0055 后）== S2（0056 Down 后）diff=0；S1（Up）== S3（ReUp）diff=0；RLS/策略/函数/授权还原；业务路径（租户隔离、无 GUC fail-closed、resolver、直接 DML 拒绝）复验通过。详见 `MIGRATION_0056_ACL_ROLLBACK_REPORT.md`。
- 结论：无需修复 Migration，历史 Migration 未改动。

## 3.3 0057 权限矩阵逐项核验

- 隔离 PG16 直接调用 `gcos_platform_role_permissions`：OWNER 16 / ADMIN 15 / SUPPORT 10 / VIEWER 7 / SRE 2；9 个关键权限位逐项断言全部 PASS；API Guard（冻结，动态读取 `gcos_platform_resolve_session` 返回 permissions）、路由装饰器（`@RequirePlatform`）、DB 矩阵一致；`ops-task.permissions.test.ts` 6 tests 通过。详见 `RBAC_PERMISSION_MATRIX_REPORT.md`。

## 3.4 任务中心事务与审计一致性（9 条验收）

既有实现（上一包提交 `5070641f`，本轮回归验证）：
1. 非数字/越界 limit/offset → 400：`dto/ops-task.dto.ts` `parseStrictQueryInt`（只接受 `^(0|[1-9][0-9]{0,8})$`）+ `@IsInt/@Min/@Max`；`ops-task.dto.test.ts`（39 tests）覆盖 `abc`、`1.5`、`-1`、`201`、`100001` 等。
2. 越界拒绝：limit>200 → 400；offset>100000 → 400。
3. 并发不重复成功：`UPDATE ops_task ... WHERE id=$1 AND scope='PLATFORM' AND state=$2` 条件更新 + `rowCount===1` 校验，否则 `opsStateConflict`；`ops-task.service.test.ts`（20 tests）覆盖二次 transition 冲突。
4. UPDATE/EVENT/AUDIT 同事务：`transition()` 在 `withTenant` 单事务内以同一 client 更新 `ops_task` 并 `INSERT INTO ops_audit_entry`。
5. 失败无成功审计：事务内任一语句抛错 → 整体 ROLLBACK；审计 result 仅成功路径写入。
6. COMMIT 失败处理：`withTenant` 的 COMMIT 抛错时连接释放且不返回成功结果（既有 phase9 static test 断言 COMMIT 计数与路径）。
7. 并发冲突明确错误：`opsStateConflict(from,to)` → 409 明确错误码。
8. 平台真实角色权限：`@RequirePlatform(OPS_PERMISSIONS.DISPUTE_READ/PLATFORM_DECIDE)` + 0057 矩阵 + `ops-task.permissions.test.ts` 反射元数据断言。
9. 商户/买家不能调平台接口：`PlatformGuard` 仅接受平台会话 cookie `gcos_platform_session`；商户/买家会话无平台权限；`@UseGuards(PlatformGuard)` 覆盖 `platform/ops` 下所有路由（含本阶段新增的 `PlatformAutomationController`）。

验证：本轮 `src/ops` 套件重跑（含 `ops-task.service.test.ts`、`dto/ops-task.dto.test.ts`、`ops-task.permissions.test.ts`、`platform-ops` 相关测试）全部通过；`src/ops` + `src/files` 共 33 files passed / 2 skipped，251 tests passed / 17 skipped。隔离 PG16 中 `ops_task` RLS/双 GUC 见 0048（未改动）与 `next_0058_0059_verify.log` 中平台/租户上下文测试。

残差：真实 PG 级并发压测（两连接同时 transition 同一 task）未在隔离库单独编写专用脚本；由条件 UPDATE 语义 + 单元测试覆盖，列入 `OPEN_ISSUES_AND_EXTERNAL_BLOCKERS.md`（P2）。
