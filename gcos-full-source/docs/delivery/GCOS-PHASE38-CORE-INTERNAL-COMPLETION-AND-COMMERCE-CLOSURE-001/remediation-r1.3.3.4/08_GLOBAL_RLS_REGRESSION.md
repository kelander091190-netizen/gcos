# 08 全局 RLS 回归

## 执行命令

```bash
R1_3_3_PG16_BASE_URL=postgresql://migadmin@127.0.0.1:55436/gcos_r1_3_4_pg16_test \
pnpm vitest run src/unified/phase38-r1-3-3-global-rls-attack.integration.test.ts --reporter=verbose
```

原始日志：`evidence/06_global_rls_attack_pg16.log`

## 结果

```text
Test Files  1 passed (1)
Tests       25 passed (25)
```

## 覆盖点

- Tenant Assertion HMAC、TTL、tenant/user 绑定。
- Buyer Assertion 身份绑定。
- Membership 验证（SEC-014）。
- 旧 setter 对普通应用角色拒绝。
- 伪造 `app.user_id`、平台 GUC 无效。
- 直接跨租户 SELECT/UPDATE/INSERT/DELETE 被拒绝或 0 行。
- 连接池复用、SAVEPOINT、rollback 后无残留上下文。
- Worker 风格顺序任务无跨租户串扰。
- 普通 `gcos_app` 不能调用全局过期函数、不能读取 trusted identity secret 表。
- 合法租户使用自身 assertion 可读自身数据（正向对照）。

## 全量策略检查

`evidence/11_rls_policy_full_check.log` 包含系统目录导出的 RLS 表状态与全部 public policy 清单。0078 对应的三张表均为 `relrowsecurity=t`、`relforcerowsecurity=t`，各 1 条 trusted policy。
