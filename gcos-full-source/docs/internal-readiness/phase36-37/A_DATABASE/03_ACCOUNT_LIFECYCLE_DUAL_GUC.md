# 03 — AccountLifecycle 双 GUC 收敛（0055 + 源码）

TASK_ID: `GCOS-P36P37-A-DB-03`  |  责任: db-lead  |  日期: 2026-12-13

## 1. 结论
将 AccountLifecycle 的租户事务统一为**tenant+user 双 GUC SET LOCAL**，并把 0032 的两条 RLS 策略收敛为 fail-closed 双 GUC（移除弱的单 `app.platform_context='1'` 后门）。隔离 PG16 全项通过。

## 2. 源码 / Migration 路径
- 源码: `apps/api/src/identity/postgres-account-lifecycle.store.ts` — `tx()` 增加 `userId` 参数，BEGIN 后依次 `set_config('app.tenant_id',...)` 与 `set_config('app.user_id',...)`（均 `true`=事务作用域，COMMIT/ROLLBACK 自动还原）；6 处调用点全部补齐 userId。
- Migration: `infrastructure/db/0055_phase36_account_lifecycle_dual_guc.sql` + `.down.sql`
- 既有表/授权（未改）: 0032 `account_lifecycle` / `account_lifecycle_audit`（FORCE RLS、gcos_app 授权、无 DELETE）。

## 3. 收敛后的策略（USING 与 WITH CHECK 一致）
```
(tenant_id = gcos_tenant_id() AND user_id = gcos_user_id())
OR (app.platform_ops_scope='1' AND NULLIF(app.platform_actor_id,'') IS NOT NULL)
```
- 无 GUC / 仅 tenant / 仅 user → 0 行；tenant+user → 本租户行可见；平台双 GUC → 跨租户可见。
- 旧 `app.platform_context='1'` 单 GUC → 0 行（后门已关闭）。源码中两处 platform_context setter 仅查询 mfa_recovery_request / ops_*，**从不**访问 account_lifecycle，故无运行时回归。

## 4. 兼容性 / 冻结核对
- 共享转换矩阵、角色校验、legal-hold gate、`permanentDeleteAllowed=false`、dryRun 永不 DELETE 全部不变。
- 冻结三文件 SHA256 复测与基线一致（见 `evidence/01_FROZEN_HASHES.txt`）。
- 21 文件 / 110 测试全绿（含 `account-lifecycle.facade.test.ts`、`phase10-legal-hold-target.test.ts`）。

## 5. 验证证据（`evidence/02_PG16_ISOLATED_VERIFY.log` §11）
- noGU/tenant/user → 0；both → 1；legacy_context → 0；platform_dual → 1；跨租户 B 看 A → 0；事务 ROLLBACK 无残留审计行；Down 恢复 0032 策略、ReUp 恢复双 GUC。

## 6. 边界 / BLOCKED
- **BLOCKED_AUTH**：0055 未注册权威账本；生产执行未授权；不改历史 0032 文件本身，仅以新迁移重断言策略。
- **BLOCKED_EXTERNAL**：无真实身份资料；所有种子为 synthetic。
