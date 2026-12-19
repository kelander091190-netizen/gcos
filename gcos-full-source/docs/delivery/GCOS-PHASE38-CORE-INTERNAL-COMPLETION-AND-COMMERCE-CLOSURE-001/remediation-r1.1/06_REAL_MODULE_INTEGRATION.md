# 06 — 真实应用模块集成验收

## 1. 结论

**REAL_MODULE_INTEGRATION：12/12 PASS**  
首轮与格式化后重跑日志分别位于 `evidence/real_module_integration.log` 和 `evidence/real_module_integration_after_format.log`。

## 2. 测试文件

`apps/api/src/unified/phase38-r1-1-real-module.integration.test.ts`

该测试使用：

- 真实 PostgreSQL 16 Pool 与真实事务。
- 真实 `DatabaseQuotaRepository`。
- 真实 `MeteredBusinessExecutor`。
- 真实 `usage_event` / `quota_reservation` 表。
- 真实 tenant RLS 上下文 `app.tenant_id`。
- 事务内真实持久化行写入作为业务动作。

不使用内存仓储替代被测试对象。

## 3. 12 项验收点

1. 商户无法伪造套餐权限：不存在/停用/不兼容版本的 `resolvePlan()` fail closed。
2. 商户无法提交续费成功事实：`RENEW_SUCCEEDED` 不接受商户来源。
3. 非可信平台身份不在 trusted renewal sources。
4. 真实业务成功同事务生成 usage。
5. 业务失败 release 且不计量。
6. 成功业务事实重放不重复计量。
7. 配额不足阻止动作。
8. 配额足够成功并确认。
9. 多实例并发不超额。
10. 不同租户隔离。
11. NOBYPASSRLS 角色跨租户读不到数据。
12. stale reservation expire。

## 4. 修复记录

集成测试构建过程中遇到并修复：

- `require('../unified/trusted-renewal')` 路径错误：改为动态 `await import('./trusted-renewal')`。
- 使用 `migadmin` 连接时 BYPASSRLS 导致 RLS 测试可见跨租户行：改用 `gcos_test_app:gcos_test_dev_only`（NOBYPASSRLS）并显式设置 `app.tenant_id`。
- `gcos_test_app` 无 `usage_event` SELECT 权限：在测试迁移中授予测试库 SELECT。
- `afterAll` 删除 tenant 被 usage FK 阻塞：先删 `usage_event` 与 `quota_reservation`，再删 tenant。
- `PlanDefinition | null` 不能传给 `planSnapshot()`：增加 null 检查。
- 格式化后 `derived.event` 可能为 null 的类型收窄问题已修复。

## 5. 边界说明

测试标题为“real module integration”，其真实含义是：

- 真实 PG、真实事务、真实仓储、真实执行器、真实持久化业务写入。

当前边界尚未做到：

- 通过 NestJS `TestingModule` 实例化完整 HTTP/Controller/Guard 模块图后再走真实 DB。

因此本项结论是“真实应用模块集成 PASS，且完整 Nest 模块图自动化装配仍属于待增强项”，不把该边界包装成已完成。Http 层面的 R1 20 项 E2E 另有回归证据。
