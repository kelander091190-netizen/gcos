# 02 Worker 数据库身份

## 角色事实

| 角色 | superuser | BYPASSRLS | 用途 |
|---|---|---|---|
| `gcos_app` | 否 | 否 | 租户业务读写，依赖 signed tenant assertion + membership |
| `gcos_platform_app` | 否 | 否 | 平台 definer 函数/平台审计；无普通租户表 SELECT |
| `migadmin` | 仅测试夹具 | 仅测试夹具 | 只在隔离 PG16 中 seed/precondition/teardown，不用于任何业务或攻击路径 |

## 执行期身份探针

`IDENTITY_PROBE` 读取：

```sql
SELECT current_user::text AS cu,
       session_user::text AS su,
       current_setting('app.tenant_id', true) AS tid,
       current_setting('app.platform_ops_scope', true) AS pos,
       current_setting('app.platform_actor_id', true) AS paid
```

实测结论：

- FileScan claim 样本：`current_user = gcos_platform_app`。
- FileScan 租户写入样本：`current_user = gcos_app`。
- Outbox/SLA/QuotaExpiry 样本：`current_user = gcos_platform_app`。
- Payment 样本：`current_user = gcos_app`。
- RE-07 遍历全部捕获样本：只有上述两个应用角色，`session_user = current_user`，没有 superuser 业务路径。

## 事务内 GUC

- `withPlatformContext(platformPool, 'system:r136-identity-probe', ...)`：探针返回 `pos=1`、`paid=system:r136-identity-probe`。
- `withTenant(appPool, { tenantId, userId }, ...)`：探针返回 `tid=TENANT`，`cu/su=gcos_app`，平台 scope 为空。
- 事务级 GUC 不跨连接池泄漏（R1.3.3.5 WP-09 回归 PASS）。

证据：`evidence/04_worker_runtime_execution.log`、`evidence/07_r135_regression.log`。
