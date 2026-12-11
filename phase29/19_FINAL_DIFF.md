# 19 · 修复前后源码差异索引

生成：2026-12-12T02:20+08:00

## diff 文件（仓库 `evidence/fr_diffs/`，逐字 diff -u，已消除换行噪音）
| 文件 | 修改原因 |
|---|---|
| `apps_api_src_website_website.service.ts.diff` | FR-001 无条件版本强制 + 移除 NULL 分支；FR-002 UTC 微秒 token |
| `apps_api_src_website_website.dto.ts.diff` | requireVersion 改为兼容字段说明 |
| `apps_web_src_lib_w3_session.ts.diff` | FR-001 duplicatePage 补版本基线 |
| `apps_api_src_website_website.service.test.ts.diff` | 测试 helper 补基线 + 负向测试保留 |
| `apps_api_src_website_phase29-audit-closure.integration.test.ts.diff` | 测试 helper 补基线 |
| `apps_api_src_website_public-website.service.test.ts.diff` | 测试 helper 补基线 |
| `apps_api_src_website_website-w2.service.test.ts.diff` | 测试 helper 补基线 |
| `apps_api_src_website_phase29-final-remediation.integration.test.ts.diff` | 新增：FR-001/002/003 真实 DB 测试（整文件） |

## 修改前源码
`evidence/fr_before/` — 从完整备份 `GCOS_BACKUP_20261212_005258/source_code/` 逐文件复制（权威修改前基线）。

## 说明
未删除任何安全检查、未降低断言标准；修复仅为关闭绕过路径与修正时区 token。
