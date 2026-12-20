# 01 — 数据库权限修复（0074）

## 1. 问题根因

R1.3 的 0073 迁移把 `gcos_app` 对 `public.quota_reservation` 的直接 `UPDATE` 权限撤销，收敛到专用 `SECURITY DEFINER` 函数，修复了 R1.2 暴露的提权边界问题。但 0072 定义的 `gcos_quota_confirm` 与 `gcos_quota_release` 仍是 `SECURITY INVOKER`，函数体中的 `UPDATE public.quota_reservation` 使用调用者权限执行。结果：普通商户应用角色 `gcos_app` 调用确认/释放时因缺少表级 UPDATE 权限而失败。

R1.3.1 明确禁止"为了让测试通过而给 `gcos_app` 增加不必要的表级 UPDATE 权限"。因此修复方向不是回退 0073，而是新增 0074，把这两个函数改为租户绑定的 `SECURITY DEFINER`。

## 2. 修复设计

`infrastructure/db/0074_phase38_r1_3_1_merchant_quota_confirm_release.sql`：

- `CREATE OR REPLACE FUNCTION public.gcos_quota_confirm(...)` / `gcos_quota_release(...)` 改为 `SECURITY DEFINER`；
- `SET search_path = pg_catalog, public`，固定函数解析路径；
- owner 改为专用 `gcos_quota_definer_owner`（`NOLOGIN NOSUPERUSER NOBYPASSRLS`）；
- `PUBLIC` 无 EXECUTE；`gcos_app` 仅获得这两个函数的 EXECUTE；
- `gcos_app` 无全局 `gcos_quota_expire_stale` EXECUTE；
- `gcos_app` 无 `quota_reservation` 表级 UPDATE（迁移内 DO 断言）。

## 3. 授权与租户隔离逻辑

```sql
IF session_user = 'gcos_app'::name THEN
  IF NULLIF(current_setting('app.tenant_id', true), '') IS DISTINCT FROM p_tenant_id::text THEN
    RAISE EXCEPTION 'QUOTA_TENANT_CONTEXT_MISMATCH' USING ERRCODE = '42501';
  END IF;
ELSIF session_user NOT IN (
  'gcos_platform_app'::name, 'migadmin'::name, 'gcos_quota_definer_owner'::name
) THEN
  RAISE EXCEPTION 'QUOTA_CONFIRM_FORBIDDEN' USING ERRCODE = '42501';
END IF;
```

- `gcos_app` 必须以可信 GUC `app.tenant_id` 声明租户，且必须与 `p_tenant_id` 一致；缺失或不匹配即拒绝（fail closed）。
- 平台身份由 `session_user` 角色白名单判断，绝不接受 GUC 自证，杜绝 R1.3 已修复的 GUC forging 问题。
- `release` 函数使用相同的授权结构与租户校验。

## 4. 迁移内断言

0074 Up 迁移内置前置条件与后置断言：

- 前置：definer owner 存在（须先应用 0073）；`gcos_app`/`gcos_platform_app` 角色存在且 `NOSUPERUSER NOBYPASSRLS`；0072 confirm/release 函数存在。
- 断言：`gcos_app` 不得持有 `public.quota_reservation` 的 `UPDATE`：

```sql
IF has_table_privilege('gcos_app', 'public.quota_reservation', 'UPDATE') THEN
  RAISE EXCEPTION 'R1_3_1_0074_ASSERT_FAILED: gcos_app must not hold direct UPDATE on quota_reservation'
    USING ERRCODE = '55000';
END IF;
```

## 5. 回滚迁移

`infrastructure/db/0074_phase38_r1_3_1_merchant_quota_confirm_release.down.sql` 恢复 0072 原始的 `SECURITY INVOKER` 函数体、`RESET search_path`、owner 回归 `migadmin`、撤销 platform EXECUTE。

> SECURITY WARNING：down 迁移有意恢复 pre-R1.3.1 的 invoker-rights 权限冲突，仅用于隔离回滚演练，不得描述为安全生产状态。

## 6. 证据

- `evidence/merchant_quota_confirm_release_focused.log`：15/15 PASS。
- `evidence/pg16_r1_3_1_migration_drill.log`：0074 Up/Down/Re-Up 全 PASS，最终 `confirm_prosecdef=true`、`release_prosecdef=true`、`app_update_quota_reservation=false`、`app_execute_confirm=true`、`app_execute_release=true`、`app_execute_global_expire=false`、`public_execute_*=false`。
