# 16 · D9 缺失 version 快照 fail-closed（FR-003B）

生成：2026-12-12T02:20+08:00 · 日志：`evidence/FR_DB_FULL_SUITE_FINAL.log`

## 测试构造（隔离 PG16，admin 权限）
1. 发布一个正常 Release（含真实 version_id）。
2. 用 admin 在隔离库中把该 immutable release 的 `pages` 改为引用**不存在的 version_id**（临时 DISABLE TRIGGER，完成后恢复）。
3. 调用 `getReleasePreview()`。

## 验证结果（全部 PASS）
- 安全失败（reject），未返回不完整或伪造的历史页面 ✅
- 未回退读取当前 draft 冒充历史快照 ✅
- 调用前后 `website_page.draft_blocks` 字节一致（DB 未被意外修改）✅
- 另一租户读取同一 release 同样被拒（不泄漏其它租户数据）✅
- 测试结束恢复 release 原始 pages，测试库保持干净 ✅

代码依据：`getReleasePreview` 对每个 version_id 做 tenant/website 绑定的 SQL 查询，
rowCount=0 时抛 notFound（fail-closed），不产生部分结果。

结论：D9 在真实 DB 验证通过。
