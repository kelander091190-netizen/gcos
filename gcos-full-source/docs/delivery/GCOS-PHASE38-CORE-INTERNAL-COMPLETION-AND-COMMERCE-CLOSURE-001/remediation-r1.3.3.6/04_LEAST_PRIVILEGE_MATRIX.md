# 04 最小权限矩阵

| 对象/动作 | `gcos_app` | `gcos_platform_app` | 备注 |
|---|---|---|---|
| `gcos_file_scan_claim(text,int)` | 无 EXECUTE | EXECUTE | 修复后 FileScan 只在平台池调用 |
| `file_object` SELECT/UPDATE/INSERT/DELETE | 有（RLS 内） | 无 | 修复后 verdict 写入只走 app pool |
| `gcos_quota_expire_stale` | 无 EXECUTE | EXECUTE | QuotaExpiry 走平台 definer |
| `gcos_ops_outbox_claim_v3` 等 | 无 EXECUTE | EXECUTE | Outbox 走平台 definer |
| pay-ei definer 函数 | EXECUTE | 无 EXECUTE | Payment 保持 app 作用域 |
| `quota_reservation` SELECT | RLS 内可见 | 无表级 SELECT | CT-06 实证 |
| `ops_audit_entry` / `ops_sla_*` | 无业务写入 | 平台事务写入 | SLA 修复后真实执行通过 |
| superuser / BYPASSRLS | 否 | 否 | WP-01 回归 PASS |

## 验证方式

- R1.3.3.5 WP-01–WP-11 回归：11/11 PASS。
- RE-01/02/03/04/05/07/08 执行期身份捕获：全部为上述两个应用角色。
- CT-06：`has_table_privilege('gcos_platform_app','public.quota_reservation','SELECT') = false`。

没有通过 GRANT 扩大权限、借用超级用户或关闭 RLS/护栏取得 PASS。

证据：`evidence/07_r135_regression.log`、`evidence/04_worker_runtime_execution.log`、`evidence/05_cross_tenant_precondition.log`。
