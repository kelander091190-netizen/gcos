# 08 — 安全与 RLS 跨租户报告

## 结论

**RLS_SECURITY：PASS**

在独立 PostgreSQL 16.6 测试库中，使用应用角色 `gcos_app` 与 `set_config('app.tenant_id', ...)` 验证订阅、订阅事件、用量事件的跨租户读写隔离。未连接生产数据库，未修改冻结迁移，未修改生产权限。

## 环境

- Docker 容器：`gcos-r1-pg16`
- 数据库：`gcos_r1_pg16_test`
- 端口：55434
- 迁移：73 个，初始化退出码 0（`evidence/pg16_setup.log`）
- 应用角色：`gcos_app`，`NOBYPASSRLS`
- 辅助角色：`gcos_test_app`、`gcos_test_admin` 仅用于测试库迁移前置条件

## 验证内容

1. 租户 A 写入：
   - `merchant_subscription`
   - `merchant_subscription_event`
   - `usage_event`
2. 租户 A 上下文读取自身数据：行数正确。
3. 租户 A 上下文读取租户 B：订阅、用量均为 0 行。
4. 租户 A 上下文 UPDATE 租户 B 订阅：影响 0 行。
5. 租户 B 上下文读取租户 A：订阅、用量、事件均为 0 行。
6. 租户 B 上下文 INSERT 租户 A 的用量事件：被 RLS 拒绝，数据库返回错误，脚本以预期失败码确认拦截。

## 命令与结果

```bash
bash gcos_r1_rls_test.sh
```

真实退出码：**0**（`RLS_EXIT=0`）

日志：`evidence/rls_pg16.log`

关键输出：

```text
RLS_ALL_CHECKS_PASS cross_insert_rejected_exit=3
```

`cross_insert_rejected_exit=3` 是预期结果，表示跨租户 INSERT 被 PostgreSQL 拒绝；脚本整体退出码仍为 0。

## 其他安全边界

- 商户订阅接口：SessionGuard + MerchantRoleGuard + MerchantOwnerOnly + CSRF。
- 平台可信事实接口：PlatformGuard + `RequirePlatform('platform:refund:resolve')` + 平台角色白名单。
- ValidationPipe：`whitelist: true`、`transform: true`、`forbidNonWhitelisted: true`。
- 既有 `0001` / `0044` / `0053` / `0056` 等冻结迁移未修改。
- 上一轮平台权限类级 metadata、MFA fail-closed rate limit 等成果未回退。
