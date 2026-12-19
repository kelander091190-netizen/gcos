# 05 · D 指定回滚与 RLS 隔离（真实 PG16）

生成：2026-12-12T00:50+08:00 · 原始日志：`evidence/P29_DB_FULL_SUITE_FINAL.log`

| 用例 | 验证 | 结果 |
|---|---|---|
| 指定 release_id 回滚 | rollback(website, releaseId) 成功切换 current/previous | PASS（website.service.test.ts 既有回滚用例 + P29 实现） |
| D5 跨网站 release | 用 A 站的 release id 回滚 B 站被拒 | PASS |
| D6 跨租户 release | B tenant 读 A 的 release 预览被拒 | PASS |
| 跨租户网站 | B tenant listPages(A website) 被拒 | PASS |
| RLS FORCE | website_* 表 relforcerowsecurity=true；gcos_app 无 BYPASSRLS | PASS（只读结构检查 + 上述行为验证） |
| 不可变约束 | 非 immutable release 行无法存在（CHECK 约束） | PASS |

结论：D3/D5/D6/D12 在真实 DB 通过。多租户隔离未被绕过，无生产数据操作。
