# 15 · 指定 Release 正向回滚测试（FR-003A）

生成：2026-12-12T02:20+08:00 · 日志：`evidence/FR_DB_FULL_SUITE_FINAL.log`

## 测试构造与结果（真实 PG16）
- 创建 3 个不同内容 Release（v1/v2/v3-content），当前版本 = v3。
- 指定最旧 releaseId 回滚：`rollback(userId, tenantId, siteId, releases[0])`。
- DB 级验证（admin 直查，非 service 返回值）：
  - `website_publish.current_release_id` = 指定目标 ✅
  - `status='published'` ✅
  - `public_website_index.current_release_id` = 同一目标，`is_public=true` ✅
- 历史预览仍返回原始 `v1-content`，不含 `v3-content`，immutable=true ✅（历史未被回滚篡改）
- 连续回滚到 releases[1]：`current=releases[1]`、`previous=releases[0]`、公开索引同步 ✅
- RLS：跨租户/跨网站 release id 被拒（另见 05 报告）✅

结论：指定 release_id 回滚正向路径在真实 DB 验证通过。
