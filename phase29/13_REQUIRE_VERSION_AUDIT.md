# 13 · requireVersion 正式写入路径审计（FR-001）

生成：2026-12-12T02:20+08:00

## 检索结果（只读 grep，证据存于 PRE_FIX_AUDIT_NOTES.md）
| 路径 | 类型 | 版本保护 | 结论 |
|---|---|---|---|
| `website.controller.ts:125` → `WebsiteService.saveDraft` | 唯一生产 HTTP 草稿写入 | **无条件强制 baseUpdatedAt**（修复后） | 正式 W3 路径已关闭绕过 |
| `merchant/onboarding.controller.ts:62` → `OnboardingService.saveDraft` | 写 onboarding 表（version 字段） | 不适用 | 非 website_page.draft_blocks，不属本问题 |
| `website.service.ts` importTemplate 3 处写 draft_blocks | 显式"导入模板覆盖"操作（不同 API） | 按用户显式覆盖语义，隔离于 W3 自动保存 | 已在审计中明确隔离；非 saveDraft 绕过 |
| 前端 `session.ts:1034` | 编辑器保存 | 传 baseUpdatedAt + true | 已受保护 |
| 前端 `session.ts:1235` duplicatePage | 副本写入 | **修复前无基线** | 已修：先 getPage 取基线再带版本保存 |

## 核心修复
- service：`if (!dto.baseUpdatedAt || dto.baseUpdatedAt.trim().length===0)` → 400 DRAFT_VERSION_REQUIRED；
  不依赖 requireVersion；CAS `AND updated_at=$4::timestamptz` 移除无条件 NULL 分支。
- DTO：requireVersion 保留为兼容字段（服务端不再依赖它做保护判断）。
- 前端：duplicatePage 补基线；无基线时 fail-closed 阻止写入并提示。

## 真实 DB 测试（`evidence/FR_DB_FULL_SUITE_FINAL.log`）
- 省略 requireVersion 且无基线 → 400 ✅
- 正常基线保存成功 ✅ · stale → 409 ✅ · 并发先提交者赢且 DB 一致 ✅
- 搜索结果证明无未受保护的正式 W3 写入调用路径 ✅

结论：FR-001 CLOSED。
