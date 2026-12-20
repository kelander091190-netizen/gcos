# 05 Worker 数据库权限审计

## 查询范围

隔离 PG16 数据库：`gcos_r1_3_4_pg16_test`

原始日志：

- `evidence/03_worker_db_privileges.log`
- `evidence/11_rls_policy_full_check.log`
- `evidence/08_worker_least_privilege_pg16.log`

## 角色级结论

```text
gcos_app           rolsuper=f  rolbypassrls=f
gcos_platform_app  rolsuper=f  rolbypassrls=f
migadmin           rolsuper=t  rolbypassrls=t
```

`migadmin` 仅用于 seed、DDL 和最终状态断言，不作为任何 Worker 业务身份。

## 关键表权限

| 表 | `gcos_app` | `gcos_platform_app` |
|---|---|---|
| `ops_ticket` / `ops_ticket_reply` / `ops_notification` | INSERT, SELECT, UPDATE | INSERT, SELECT, UPDATE |
| `ops_dispute` | INSERT, SELECT, UPDATE | INSERT, SELECT, UPDATE |
| `quota_reservation` | INSERT, SELECT | 无直接权限 |
| `usage_event` | INSERT, SELECT | 无直接权限 |
| `file_object` | INSERT, SELECT, UPDATE, DELETE | 无直接权限 |
| `file_security_event` | INSERT, SELECT | INSERT, SELECT |

`gcos_platform_app` 对 `quota_reservation`、`usage_event`、`file_object` 没有直接表权限，跨租户能力来自显式授权的 SECURITY DEFINER 函数，而不是超用户或 BYPASSRLS。

## 关键函数权限

| 函数 | `gcos_app` | `gcos_platform_app` | 用途 |
|---|---|---|---|
| `gcos_quota_expire_stale(timestamptz)` | 无 | EXECUTE | 全局过期 reservation 清理 |
| `gcos_file_scan_claim(text,integer)` | 无 | EXECUTE | 跨租户领取待扫描文件 |

`gcos_app` 直接调用 `gcos_quota_expire_stale()` 被拒绝，见 WP-04。

## RLS

`ops_ticket`、`ops_ticket_reply`、`ops_notification` 在 0078 后均为 `relrowsecurity=t`、`relforcerowsecurity=t`，且各有 1 条 trusted policy。全量策略清单见 `evidence/11_rls_policy_full_check.log`。

## 结论

Worker 使用的应用角色均非 superuser、无 BYPASSRLS。平台 Worker 的最小额外能力通过专用 definer 函数授权实现；普通应用角色不能调用这些平台函数。
