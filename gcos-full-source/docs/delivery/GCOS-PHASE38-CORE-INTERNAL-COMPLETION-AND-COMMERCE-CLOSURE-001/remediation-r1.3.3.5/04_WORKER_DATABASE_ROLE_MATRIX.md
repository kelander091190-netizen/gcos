# 04 Worker 数据库角色矩阵

基于 `evidence/03`（11/11 PASS）与隔离 PG16 `pg_roles`/`has_function_privilege`/`has_table_privilege` 实证。

## 角色属性（WP-01/WP-02）

| 角色 | superuser | BYPASSRLS | canlogin | 连接身份 |
|---|---|---|---|---|
| `gcos_app` | false | false | true | `DATABASE_POOL` |
| `gcos_platform_app` | false | false | true | `PLATFORM_DATABASE_POOL` |

## Worker → 角色 → definer 函数

| Worker | DB 角色 | 关键 definer 函数 | gcos_app EXECUTE | gcos_platform_app EXECUTE | 用例 |
|---|---|---|---|---|---|
| QuotaExpiryWorkerService | gcos_app（经平台 pool 调函数） | `gcos_quota_expire_stale(timestamptz)` | false | true | WP-03 |
| FileScanWorkerService | gcos_platform_app | `gcos_file_scan_claim(text,integer)` | false | true | WP-04 |
| OutboxWorkerService | gcos_platform_app | `gcos_ops_outbox_claim_v3/complete_v3/fail_v3/renew_v3` | false | true | WP-05 |
| PaymentRecoveryWorker | gcos_app | `gcos_pay_ei_list_due_tasks(bigint,integer)` / `claim_task` / `complete_task` / `reap_expired_tasks` | true | — | WP-06 |
| SlaWorkerService | gcos_platform_app | 平台事务内 SQL（`FOR UPDATE SKIP LOCKED`） | — | — | WP-01/02 |
| LedgerRecoveryWorker | 无 DB | 不适用 | — | — | WA-07 |
| GcosWorker（独立） | gcos_app | 0031 fenced claim/mark（relay postgres 模式） | true | — | BW-03/04 |

## 最小权限要点

- 普通 `gcos_app` 对平台专用 definer 函数（quota_expire/file_scan_claim/outbox v3）均无 EXECUTE，直接调用被拒（WP-03/WP-08）。
- 平台角色 `gcos_platform_app` 对租户业务表 `quota_reservation` 无 SELECT 权限（WP-10），伪造 tenant GUC 直接 `permission denied`。
- 两类角色均非 superuser、无 BYPASSRLS，全部受 RLS 约束（WP-01/WP-11）。
- Worker RLS 表 `quota_reservation`/`ops_ticket`/`ops_ticket_reply`/`ops_notification`/`file_object` 全部 `relrowsecurity=true` 且 `relforcerowsecurity=true`（WP-11）。
