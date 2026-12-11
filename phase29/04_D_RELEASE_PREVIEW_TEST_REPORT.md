# 04 · D 历史版本预览（真实 PG16）

生成：2026-12-12T00:50+08:00 · 原始日志：`evidence/P29_DB_FULL_SUITE_FINAL.log`

## 执行的测试（PASS）
- **D2**：发布后修改当前 draft，`getReleasePreview` 仍返回发布时的 `PUBLISHED_CONTENT`，
  不含 `DRAFT_ONLY_CONTENT`；`immutable=true`。证明只读 website_version 快照、非当前 draft。
- **未知 release_id**：`getReleasePreview(newUlid())` 安全失败（reject）。
- **非 immutable**：DB CHECK `website_release_immutable_chk` 拒绝插入 immutable=false 行（存储级保证），
  预览路径的 `immutable=TRUE` 过滤不可被绕过。

## API 实现
`GET /website/releases/:releaseId/preview` → `getReleasePreview()`：RLS + immutable=TRUE +
逐 version 校验（缺失 version fail-closed，不返回不完整预览）。

结论：D1/D2/D7/D8/D9 在 DB 层验证通过。UI 预览接线 NOT_IMPLEMENTED（见 11）。
