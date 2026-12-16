# RBAC_PERMISSION_MATRIX_REPORT — 0057 平台权限矩阵逐项核验（任务书 3.3）

- 执行时间（UTC）：2026-12-16T02:00Z–02:05Z（随 `scripts/next_0058_0059_db_verify.sh` 在隔离 PG16 全量重跑）
- 隔离环境：容器 `gcos-phaseE-remediation-pg16`（PG 16.6），scratch DB `gcos_next_verify_001`（结束已 DROP）
- 日志：`docs/internal-readiness/next-commerce-media/evidence/security/next_0058_0059_verify.log`（[2] 段，PASS=113 FAIL=0）
- 源码：`infrastructure/db/0057_phase_unified_platform_permission_restore.sql`（SHA256 `cbc483eb2e4fc128a10af6c9da8b579e9e9f8b0ac9b0b52d670ac7dc74431dcf`）

## 1. 数据库实际输出（`public.gcos_platform_role_permissions(platform_role_name)`，隔离 PG16 直接调用）

| 角色 | 实测权限数 | 要求 | 结果 |
| --- | --- | --- | --- |
| PLATFORM_OWNER | 16 | 16 | PASS |
| PLATFORM_ADMIN | 15 | 15 | PASS |
| PLATFORM_SUPPORT | 10 | 10 | PASS |
| PLATFORM_VIEWER | 7 | 7 | PASS |
| PLATFORM_SRE | 2 | 2 | PASS |
| NULL / 未知角色 | 0（NULL→空数组） | 空 | PASS |

### 重点权限位逐项

| 权限 | OWNER | ADMIN | SUPPORT | VIEWER | SRE |
| --- | --- | --- | --- | --- | --- |
| platform:refund:read | ✔ | ✔ | ✔ | ✔ | ✘ |
| platform:refund:decide | ✔ | ✔ | ✔ | ✘ | ✘ |
| platform:refund:submit | ✔ | ✔ | ✔ | ✘ | ✘ |
| platform:refund:resolve | ✔ | ✔ | ✘ | ✘ | ✘ |
| platform:ledger:read | ✔ | ✔ | ✘ | ✘ | ✘ |
| platform:risk:read | ✔ | ✔ | ✔ | ✔ | ✘ |
| platform:account:legal-hold | ✔ | ✔ | ✘ | ✘ | ✘ |
| platform:account:recovery-approve | ✔ | ✔ | ✘ | ✘ | ✘ |
| platform:role:manage | ✔ | ✘ | ✘ | ✘ | ✔ |

- 断言全部通过（日志逐项 PASS）：OWNER 9/9 关键位齐备；ADMIN 8 位齐备且**不得**有 `role:manage`；SUPPORT 含 refund:read/decide/submit、risk:read、order:read，且**不得**有 refund:resolve、ledger:read、role:manage；VIEWER 含 refund:read、risk:read、order:read，且**不得**有 refund:decide；SRE 仅 `platform:dashboard:read` + `platform:role:manage`。
- 函数 EXECUTE：`PUBLIC` 无执行权限（隔离 PG16 实测 `has_function_privilege('public','public.gcos_platform_role_permissions(public.platform_role_name)','EXECUTE')` = f）。

## 2. API Guard / Session Resolver / 路由装饰器一致性

- **Session Resolver（DB 单一事实源）**：`infrastructure/db/0007_platform_admin.sql` 中 `gcos_platform_resolve_session(token_hash)` 在解析平台会话时执行 `permissions := gcos_platform_role_permissions(v.role)`（0007 第 136、436 行附近），并把 permissions 数组返回给 API；`gcos_platform_require_permission`（第 158 行）同样以该函数为判定。0057 以 `CREATE OR REPLACE FUNCTION` 替换该函数体后，会话解析、权限校验与 API 返回的 `req.platform.permissions` 三者自动一致，无第二套矩阵。
- **PlatformGuard（冻结，未修改）**：`apps/api/src/platform/platform.guard.ts`（SHA256 `1f2cf6c2…`，冻结）仅读取 `gcos_platform_session` cookie，通过 `SELECT ... FROM gcos_platform_resolve_session($1)` 获取平台身份与 `permissions`，再按 `@RequirePlatform(permission)` 元数据比对 `permissions.includes(perm)`；不存在硬编码角色-权限映射。
- **路由装饰器**：`apps/api/src/ops/platform-ops.controller.ts` 与本阶段新增的 `apps/api/src/ops/platform-automation.controller.ts` 每个路由均标注 `@RequirePlatform(OPS_PERMISSIONS.*)`，所用权限字符串全部取自 0057 实际存在的值（`platform:order:read`、`platform:dashboard:read`、`platform:refund:decide`、`platform:refund:resolve`、`platform:role:manage`、`platform:audit:read` 等）。
- **自动化静态测试**：`apps/api/src/ops/ops-task.permissions.test.ts`（6 tests PASS，随 `src/ops` 套件 251 passed / 17 skipped 本轮重跑通过）：解析 0057 SQL 中每个角色的权限数组，并读取控制器路由的 `@RequirePlatform` 反射元数据，断言任务中心读路由用 `platform:order:read`、写路由用 `platform:refund:resolve`，且这些权限位在所有应具备的角色中存在、在不应具备的角色中不存在。
- **未新增权限位**：本阶段 Outbox Worker / SLA 平台接口复用既有位（读 `platform:dashboard:read`，写 `platform:refund:decide`），未引入 0026 之外的权限字符串，避免与 0057 矩阵漂移。

## 3. 结论

- 0057 权限矩阵 5 角色计数（16/15/10/7/2）与 9 个关键权限位逐项实测 **全部 PASS**。
- API Guard / Session Resolver / 路由装饰器 / DB 矩阵四者一致：DB 函数为唯一事实源，Guard 动态读取，装饰器仅引用已存在位。
- 残余风险：`OPS_PERMISSIONS.OUTBOX_READ` 等沿用 `platform:dashboard:read` 等粗粒度位（平台内读写分离仅靠 `platform:refund:decide` 承担）；是否引入细粒度权限位需产品/安全决策，已记录于 `OPEN_ISSUES_AND_EXTERNAL_BLOCKERS.md`。未修改冻结 Guard/Resolver。
