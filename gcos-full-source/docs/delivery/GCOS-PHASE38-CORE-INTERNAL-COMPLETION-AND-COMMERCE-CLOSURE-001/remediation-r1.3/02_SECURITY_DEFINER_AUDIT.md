# 02 — SECURITY DEFINER 审计

## 1. 审计对象

审计范围为 0072 引入且 R1.2 计量依赖的三个数据库函数：

| 函数 | 原 owner | 原风险 |
|---|---|---|
| `gcos_quota_release_by_key` | `migadmin`（superuser） | 借 definer 权限执行高权限写入 |
| `gcos_quota_expire_stale` | `migadmin`（superuser） | `gcos_app` 可执行全局过期 |
| `gcos_meter_and_confirm` | `migadmin`（superuser） | GUC 自证平台身份，计量与确认边界不清 |

## 2. 审计结论

- 原实现把“平台身份”放在可被调用者设置的 GUC 中，构成授权混淆。
- `gcos_app` 拥有全局过期函数 EXECUTE，可影响所有租户的预留状态。
- 函数 owner 为超级用户，违反最小权限原则。
- RLS policy 也包含 `platform_ops_scope` / `platform_actor_id` 分支，普通应用角色可通过设置 GUC 试图借用平台可见性。

## 3. 修复后的实际状态

| 检查项 | 实际值 |
|---|---|
| 三个函数 owner | `gcos_quota_definer_owner` |
| owner 属性 | `rolsuper=false`、`rolbypassrls=false`、`rolcanlogin=false` |
| `gcos_app` 对 `gcos_quota_expire_stale` 的 EXECUTE | `false` |
| `gcos_platform_app` 对 `gcos_quota_expire_stale` 的 EXECUTE | `true` |
| RLS policy 中 GUC 平台分支数量 | `0` |

上述检查由 `phase38-r1-3-database-permission-attack.integration.test.ts` 第 01 项直接查询 `pg_proc` / `pg_roles` / `has_function_privilege` / `pg_policies` 验证。

## 4. 不属于本轮范围

- 未审计或改写所有数据库函数的 owner；本轮聚焦配额与计量路径的三个 definer 函数。
- 未给 `gcos_app` 增加 BYPASSRLS。
- 未修改 0072 文件本身。

## 5. 证据

- `evidence/pg16_migration_0073.log`
- `evidence/db_permission_attack.log`
