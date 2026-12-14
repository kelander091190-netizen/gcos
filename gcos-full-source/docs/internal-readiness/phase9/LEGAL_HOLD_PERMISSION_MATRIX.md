# GCOS Phase 9 — Platform Legal Hold 权限矩阵

## 1. 权限定义

权威来源：`infrastructure/db/0033_phase9_legal_hold_permission.sql`（重定义 `gcos_platform_role_permissions(platform_role_name)`）。
Down：`0033_phase9_legal_hold_permission.down.sql` 恢复 0026 D-2 FINAL 矩阵。

| 平台角色 | `platform:account:legal-hold` | `platform:account:recovery-approve` |
| --- | --- | --- |
| PLATFORM_OWNER | 有 | 有 |
| PLATFORM_ADMIN | 有 | 有 |
| PLATFORM_SUPPORT | 无 | 无 |
| PLATFORM_VIEWER | 无 | 无 |

商户角色不变；平台身份与租户 membership 身份保持独立。

## 2. Controller 门禁

`apps/api/src/identity/account-lifecycle.controller.ts`：

- `POST platform/account/:tenantId/:userId/legal-hold`：`@RequirePlatform('platform:account:legal-hold')`
- `POST platform/account/:tenantId/:userId/legal-hold/release`：同权限
- `ClosureRequestDto.mfaCode` / `LegalHoldReleaseDto.mfaCode` 正则调整为 `^[0-9A-Za-z_-]{6,128}$`，允许恢复码 step-up。

`apps/api/src/platform/platform-auth.controller.ts`：

- `POST platform/auth/mfa/recovery/:requestId/review`：`@RequirePlatform('platform:account:recovery-approve')`；审批人只能提交 APPROVE/REJECT、理由与证据编号，不能提供邮箱 token 或恢复码。

## 3. 目标校验（fail-closed）

`PostgresAccountLifecycleStore.assertLegalHoldTarget()` 在 apply/release 前校验：

```sql
SELECT 1
  FROM public.membership m
  JOIN public.tenant t ON t.id = m.tenant_id AND t.deleted_at IS NULL
  JOIN public.app_user u ON u.id = m.user_id AND u.deleted_at IS NULL
 WHERE m.tenant_id = $1 AND m.user_id = $2
```

校验失败抛出 `LIFECYCLE_TARGET_NOT_FOUND`，API 返回 403，不再创建生命周期行。

## 4. 真实 API 验收

证据：`runtime/P9_A_LEGAL_HOLD.evidence.json`，10 步 PASS。

| 场景 | 结果 |
| --- | --- |
| PLATFORM_ADMIN 对合法目标 apply | 201 |
| PLATFORM_SUPPORT apply | 403 |
| PLATFORM_VIEWER apply | 403 |
| 商户身份访问平台 legal-hold 路由 | 401 |
| 非法 tenant/user 目标 | 403 |
| DB：legal_hold=true | PASS |
| DB：审计行 >0 | PASS |
| DB：权限矩阵与迁移一致 | PASS |
| DB：`gcos_app` NOSUPERUSER / NOBYPASSRLS | PASS |

## 5. 隔离快照库生命周期

`runtime/P9_E_MIGRATION33_34_LIFECYCLE.evidence.json`：

- 从业务测试库 `pg_dump` 快照恢复到 `gcos_phase9_migration_safety_001`；
- Down 0034 → Down 0033：恢复请求表消失、OWNER legal-hold 为 false；
- Up 0033 → Up 0034：恢复请求表存在、OWNER legal-hold 为 true、SUPPORT 仍为 false；
- 源业务测试库未被写入。

## 6. 结论

```text
LEGAL_HOLD_PERMISSION: PASS
PLATFORM_TENANT_ISOLATION: PASS
```
