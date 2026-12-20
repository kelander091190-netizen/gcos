# 05 — NestJS 上下文隔离与模块验证

## 1. 真实 NestJS 媒体模块（12/12 PASS）

- 文件：`src/media/phase38-r1-3-1-media-nestjs-module.integration.test.ts`
- 日志：`evidence/nestjs_media_module_r1_3_2.log`
- 覆盖：真实 MediaModule/UnifiedModule provider 解析、发布成功确认一次 VIDEO_PUBLISH、重复 finalize 不重复计量、RETRY_WAIT 保留预留、DEAD_LETTER 释放、UNKNOWN_RESULT 保留、重复 reconcile 一次、手动 FAILED 释放、两并发 worker 同键只计量一次、租户作用域派发不跨租户、缺失预留 fail closed 后恢复、新模块恢复过期的 in-flight distribution。

验证在 0075 环境下模块启动/关闭、正式 DI token、Worker 装配、事务边界均正常。

## 2. 租户上下文隔离专项测试（6/6 PASS）

- 文件：`src/unified/phase38-r1-3-2-tenant-context-isolation.integration.test.ts`（本轮新增）
- 日志：`evidence/tenant_context_isolation_r1_3_2.log`
- 使用 `max=1` 的连接池强制复用同一物理连接，验证事务级 GUC 语义。

| # | 场景 | 结果 |
|---|---|---|
| 01 | withTenant 签发有效 assertion，只确认匹配租户的预留 | PASS |
| 02 | 连接池跨租户复用不携带 stale assertion | PASS |
| 03 | 复用连接无 assertion 时 fail closed | PASS |
| 04 | withTenant 内异常回滚，连接归还后无可用 context | PASS |
| 05 | 单池并发 A/B 确认不串用 | PASS |
| 06 | 复用连接无法用 A 的 assertion 确认 B 的数据 | PASS |

关键机制：`withTenant()` 用 `set_config(..., true)`（事务级），COMMIT/ROLLBACK 后 GUC 自动 revert，`finally` 中 `client.release()` 归还连接。因此连接池复用不会泄漏租户上下文。测试 #04 直接断言下一个借用连接读到的 `app.tenant_id` 与 `app.tenant_assertion` 均为空字符串。

## 3. 安全模型说明

- **`session_user`**：仅证明数据库登录角色（gcos_app / gcos_platform_app），不证明具体商户。多商户共享 gcos_app，无法用 session_user 建立 per-tenant DB identity。
- **不可信载体**：`app.tenant_id`、`app.user_id`、`app.tenant_assertion` 都是 USERSET GUC，普通角色可 SET。它们只是传输载体，真实验证由 0075 的 HMAC verifier 完成。
- **最小可行调整**：在共享登录架构下，采用 server-signed assertion 作为租户授权边界；纯 DB 身份映射（per-tenant login / SET ROLE）超出本轮范围，已在 01 文档明确标记为架构限制。

## 4. 结论

真实 NestJS 模块 12/12 + 上下文隔离专项 6/6 全部通过。连接池复用、异常后清理、事务边界、并发 A/B 隔离均得到真实验证。
