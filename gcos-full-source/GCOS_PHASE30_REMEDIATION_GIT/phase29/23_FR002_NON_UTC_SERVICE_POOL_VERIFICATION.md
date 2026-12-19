# 23 · FR-002 真实非 UTC 服务 Pool 验证

生成：2026-12-12T02:38+08:00 · 日志：`evidence/CORR_DB_FULL_SUITE.log`

## 旧测试的缺陷（审查指出，属实）
旧 `FR-002` 测试在 `const client = await app.connect()` 上执行 `SET TIME ZONE 'Asia/Shanghai'`，
但随后 `new WebsiteService(app)` 使用的是**整个 app Pool**——Pool 会从池中另取连接，
大概率不是被 SET 的那一条。因此旧测试即使服务端时区修复缺失也可能通过，验证无效。

## 修正方案（本轮实施）
1. 从 `loadTestDbConfig().appConnectionString` 派生专用连接串：
   `new URL(...).searchParams.set('options', '-c timezone=Asia/Shanghai')`。
   该 `options` 作为 PostgreSQL 启动参数作用于 Pool 创建的**每一条连接**。
2. 用该连接串新建 `appShanghai = new Pool(...)` 并 `new WebsiteService(appShanghai)`（不再用独立 client）。
3. 直接 SQL 时区对比改用**单个固定 checkout 的 client**：在同一 client 上 SET TZ → 查询 → 断言 → 恢复，最后 release；不再依赖 Pool.query() 恰好复用同一连接。

## 专项测试 FR-002-POOL 验证点（全部真实 PG16 PASS）
| 验证点 | 方法 | 结果 |
|---|---|---|
| 服务实际连接时区 | `appShanghai.connect()` → `SHOW TIME ZONE` | `Asia/Shanghai` PASS |
| getPage 六位微秒 UTC token | 非 UTC 服务 `getPage().updated_at` 匹配 `\.\d{6}Z$` | PASS |
| 用该 token 保存 | `saveDraft(baseUpdatedAt=token)` | PASS |
| 第二次用返回 token 保存 | `saveDraft(baseUpdatedAt=first.updated_at)` | PASS |
| 旧 token 仍 409 | 用最初 token 再保存 → 409 | PASS |
| 两时区 Pool token 一致 | UTC Pool 与上海 Pool 读同一行 `updated_at` 相等 | PASS |

原始 FR-002 测试（UTC token 跨时区一致 + 6 位微秒）保留并通过；直接 SQL 部分已改为固定 client。

结论：FR-002 **真正通过非 UTC 服务 Pool 验证**，CLOSED。
