# 08 — RLS 与租户隔离证据

## 1. 结论

**RLS_SECURITY：PASS**

R1.1 未放宽任何租户隔离策略。`quota_reservation` 与既有 `usage_event` 一样启用并强制 RLS，policy 使用 `app.tenant_id`。

## 2. 测试身份

- 管理迁移角色：`migadmin`（BYPASSRLS），仅用于迁移和 fixture。
- 应用测试角色：`gcos_app`、`gcos_test_app`，NOBYPASSRLS。
- `gcos_test_app` 只在测试库获得必要 SELECT 权限，用于证明“无 GUC 不得跨租户读”。

## 3. 验证内容

R1 已验证并本轮保持：

1. 租户 A 写入 `merchant_subscription`、`merchant_subscription_event`、`usage_event`。
2. 租户 A 上下文读取自身数据行数正确。
3. 租户 A 上下文读取租户 B：订阅、用量均为 0 行。
4. 租户 A 上下文 UPDATE 租户 B 订阅：影响 0 行。
5. 租户 B 上下文读取租户 A：订阅、用量、事件均为 0 行。
6. 租户 B 上下文 INSERT 租户 A 的用量事件：被 PostgreSQL RLS 拒绝。

R1.1 新增验证：

- `quota_reservation` RLS 强制启用。
- NOBYPASSRLS 角色跨租户读不到 `usage_event` 与 `quota_reservation`。
- platform worker 通过 SECURITY DEFINER 函数计量时，metric/quantity 来自 reservation，而非 worker 输入。

## 4. 命令与输出

脚本：`/tmp/gcos_r1_rls_test.sh`

关键输出：

```text
RLS_ALL_CHECKS_PASS cross_insert_rejected_exit=3
```

`cross_insert_rejected_exit=3` 是预期结果，表示跨租户 INSERT 被拒绝；脚本整体退出码为 0。

日志：

- `evidence/rls_pg16.log`
- `evidence/rls_pg16_after_format.log`

## 5. 权限边界

- 未绕过 RLS、RBAC、MFA、CSRF 或 Capability Gate。
- 未修改冻结的 `0001` / `0044` / `0053` / `0056` 等迁移。
- 未修改生产权限。
- `gcos_meter_and_confirm()` 为最小必要 SECURITY DEFINER 桥，函数内部绑定 tenant 并校验 reservation。
- `gcos_app` 可执行 reserve/confirm/release/expire；`gcos_platform_app` 与 `gcos_app` 可执行 meter-and-confirm。

## 6. 安全边界结论

数据库级原子性和 cross-tenant worker 计量没有以“关闭 RLS”为代价实现；跨租户写入仍被数据库拒绝。
