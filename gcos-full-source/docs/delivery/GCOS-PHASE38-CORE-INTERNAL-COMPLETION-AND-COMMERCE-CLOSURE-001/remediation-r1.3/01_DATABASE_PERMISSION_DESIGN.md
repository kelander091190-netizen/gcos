# 01 — 数据库权限边界设计

## 1. 问题

0072 中三个 `SECURITY DEFINER` 函数 owner 为超级用户 `migadmin`：

- `gcos_quota_release_by_key(CHAR(26), TEXT)`
- `gcos_quota_expire_stale(TIMESTAMPTZ)`
- `gcos_meter_and_confirm(CHAR(26), TEXT, TEXT, TIMESTAMPTZ)`

其逻辑信任 `app.platform_ops_scope` / `app.platform_actor_id` GUC。普通应用角色只要能设置 GUC，就可能借 definer 权限绕过租户或平台边界。同时 `gcos_app` 持有全局过期函数 EXECUTE，可清理所有租户的陈旧预留。

## 2. 设计原则

1. 不改冻结的 0072；新增 0073 覆盖权限边界。
2. 平台身份由数据库登录角色 `session_user` 判定，GUC 只作审计上下文，不作为授权依据。
3. `SECURITY DEFINER` owner 使用最小权限专用角色 `gcos_quota_definer_owner`：`NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION`。
4. 租户业务身份必须满足 `NULLIF(current_setting('app.tenant_id', true), '') = p_tenant_id::text`。
5. 平台级全局过期只允许 `gcos_platform_app`；`migadmin` 仅作为隔离测试/引导身份有限允许。
6. RLS 平台分支以 `current_user` 判定，移除 GUC 自证分支。

## 3. 关键授权矩阵

| 函数 | gcos_app | gcos_platform_app | owner |
|---|---|---|---|
| `gcos_quota_release_by_key` | 允许，但 tenant context 必须匹配 | 允许 | `gcos_quota_definer_owner` |
| `gcos_quota_expire_stale` | 拒绝（无 EXECUTE） | 允许 | `gcos_quota_definer_owner` |
| `gcos_meter_and_confirm` | 允许，但 tenant context 必须匹配 | 允许跨租户平台操作 | `gcos_quota_definer_owner` |

## 4. 租户校验

`gcos_app` 调用租户函数时：

```sql
IF NULLIF(current_setting('app.tenant_id', true), '') IS DISTINCT FROM p_tenant_id::text THEN
  RAISE EXCEPTION 'QUOTA_TENANT_CONTEXT_MISMATCH' USING ERRCODE = '42501';
END IF;
```

## 5. 全局过期校验

```sql
IF session_user NOT IN ('gcos_platform_app'::name, 'migadmin'::name) THEN
  RAISE EXCEPTION 'QUOTA_EXPIRE_FORBIDDEN' USING ERRCODE = '42501';
END IF;
```

函数不再自行设置平台 GUC。

## 6. RLS

`quota_reservation`、`usage_event`、`media_distribution` 的 GUC 平台分支替换为：

```sql
current_user = 'gcos_platform_app'::name
OR current_user = 'gcos_quota_definer_owner'::name
```

`gcos_quota_definer_owner` 分支只服务于 definer 函数在 FORCE RLS 下的内部读写，不赋予任何登录能力。

## 7. 验证

- 迁移实际应用到隔离 PG16：`evidence/pg16_migration_0073.log`。
- 迁移断言检查 GUC policy 残留、函数 owner、owner 属性、`gcos_app` 过期权限、直接 UPDATE 权限。
- 权限行为验证：`evidence/db_permission_attack.log`（13/13 PASS）。
