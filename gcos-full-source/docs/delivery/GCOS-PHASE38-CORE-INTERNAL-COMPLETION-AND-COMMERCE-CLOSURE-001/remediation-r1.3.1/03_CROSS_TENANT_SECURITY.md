# 03 — 跨租户安全与最小权限

## 1. 权限边界（真实 PG16）

R1.3.1 在隔离 PG16 中对角色权限进行了真实校验，最终状态（0074 Re-Up 后）：

```json
{
  "confirm_owner": "gcos_quota_definer_owner",
  "release_owner": "gcos_quota_definer_owner",
  "confirm_prosecdef": true,
  "release_prosecdef": true,
  "confirm_search_path": ["search_path=pg_catalog, public"],
  "release_search_path": ["search_path=pg_catalog, public"],
  "app_update_quota_reservation": false,
  "app_execute_confirm": true,
  "app_execute_release": true,
  "app_execute_global_expire": false,
  "public_execute_confirm": false,
  "public_execute_release": false
}
```

- `gcos_app`：`NOSUPERUSER NOBYPASSRLS`，无 `quota_reservation` 表级 UPDATE，仅有 confirm/release 两个函数 EXECUTE，无全局过期函数 EXECUTE。
- `gcos_platform_app`：`NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION`，通过 `session_user` 白名单获得受限 confirm/release 与全局过期权限。
- `gcos_quota_definer_owner`：`NOLOGIN NOSUPERUSER NOBYPASSRLS`，专用 definer owner。
- `PUBLIC`：对 confirm/release 无 EXECUTE。

## 2. 租户隔离机制

- 商户路径（`gcos_app`）：函数强制 `app.tenant_id` GUC 与 `p_tenant_id` 一致，缺失或不匹配抛 `QUOTA_TENANT_CONTEXT_MISMATCH`（SQLSTATE 42501）。
- 平台路径：由 `session_user` 角色判断，不接受任何 GUC 自证，杜绝 R1.3 已修复的 GUC forging。
- RLS：`current_user` 分支生效；`gcos_app` 的跨租户查询被 RLS 过滤。

## 3. 攻击测试

- R1.3.1 商户配额测试 10/11/12 项：跨租户确认、跨租户释放、缺失 context 均被拒绝，且 reservation 未被触碰。
- 13 项：直接表 UPDATE 被拒绝，函数 EXECUTE 仍可用。
- 14 项：平台角色通过角色白名单确认（非 GUC 自证）。
- 保护性回归中 `phase38-r1-3-database-permission-attack.integration.test.ts` 13/13 PASS，覆盖跨租户、GUC forging、RLS、SET ROLE、未知角色。

## 4. 证据

- `evidence/merchant_quota_confirm_release.log`
- `evidence/p1_regression_r1_1_r1_2_r1_3.log`（84/84 含 13 项权限攻击）
- `evidence/pg16_r1_3_1_migration_drill.log`（最终权限状态 JSON）
