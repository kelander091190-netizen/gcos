# 08 — RLS 与权限边界

## 1. RLS 保持

R1.1 的 `quota_reservation` 仍为 ENABLE + FORCE RLS，policy 使用 `app.tenant_id`。本轮未绕过 RLS，未给 `gcos_app` 增加 BYPASSRLS，未使用生产超级用户绕过测试。

新增/修改的 SECURITY DEFINER 函数均显式 `SET search_path = public`：

- `gcos_meter_and_confirm`
- `gcos_quota_release_by_key`
- `gcos_quota_expire_stale`

这些函数只执行冻结的服务器派生动作，不接受客户端传来的 metric、quantity 或 tenant。

## 2. 权限

- `gcos_app` 保留 reserve/confirm/release/expire 与 tenant 表访问。
- `gcos_platform_app` 获得必要的新函数 EXECUTE，用于跨租户 worker 成功计量与失败释放；不能绕过 RLS 直接读写租户表。
- 测试角色 `gcos_test_app` 保持 NOBYPASSRLS，仅用于证明跨租户读不到数据。

## 3. 验证

- `evidence/rls_pg16.log`：跨租户 INSERT 被拒绝、tenant A 不能读取 tenant B 数据。
- `evidence/media_metering_pg16.log`：tenant 不匹配时真实 Bridge fail closed。
- `evidence/file_metering_nestjs.log`：真实租户上下文下 reservation 与 usage 隔离。
- `evidence/quota_idempotency_pg16.log`：同键不同 tenant 不互相污染。

## 4. 结论

本轮证书化测得 RLS 边界保持有效；SECURITY DEFINER 仅用于受控的 tenant 绑定与全局过期任务，不构成通用 RLS bypass。
