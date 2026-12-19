# 08 — RLS 与租户隔离

## 1. 0073 前的风险

0072 在 `quota_reservation`、`usage_event`、`media_distribution` 的 RLS policy 中包含基于 `app.platform_ops_scope` / `app.platform_actor_id` 的平台分支。GUC 由连接调用者设置，因此普通应用角色可能伪造平台上下文。

## 2. 0073 的 policy 改造

平台分支改为数据库角色判定：

```sql
current_user = 'gcos_platform_app'::name
OR current_user = 'gcos_quota_definer_owner'::name
```

`gcos_quota_definer_owner` 分支只让 `SECURITY DEFINER` 函数在 FORCE RLS 下完成自身受控读写；该角色 `NOLOGIN`，不能被外部连接直接使用。

迁移断言确认三张表上不再存在包含 `platform_ops_scope` 或 `platform_actor_id` 的 policy 分支。

## 3. 验证路径

| 层级 | 验证 |
|---|---|
| 函数层 | `gcos_app` 跨租户 meter / release 抛出 `42501` |
| RLS 层 | tenant A 在 `gcos_app` 连接中读 tenant B reservation 返回 0 行 |
| 权限层 | `gcos_app` 无直接 UPDATE 权限，无全局过期 EXECUTE |
| 角色提升 | `gcos_app` 不能 `SET ROLE` 到高权限角色 |
| 平台角色 | `gcos_platform_app` 可执行全局过期和跨租户平台 meter |
| Worker 层 | 媒体 Worker 租户 A 不能 claim 租户 B 行 |

证据：`evidence/db_permission_attack.log`（13/13）、`evidence/media_worker_e2e.log`（16/16）、`evidence/r1_1_r1_2_protection_regression.log`（50/50）。

## 4. 结论

平台身份不再由调用者可写的 GUC 自证；租户隔离由数据库角色、FORCE RLS、函数内 tenant context 校验三层共同保证。未给普通应用角色增加 BYPASSRLS。
