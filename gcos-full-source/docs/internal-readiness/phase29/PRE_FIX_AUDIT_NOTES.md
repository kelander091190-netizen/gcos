# P29-FR 代码修改前只读审计笔记

生成：备份进行期间（POLICY-004 完整备份未完成前，仅做只读检查与测试准备，符合任务书 1.7）。

## FR-001: requireVersion 绕过路径审计（只读结论）
`WebsiteService.saveDraft()` 的生产调用方（grep `\.saveDraft(` 排除测试）：
1. `apps/api/src/website/website.controller.ts:125` — 唯一直接调用 WebsiteService.saveDraft 的 HTTP 路径。
2. `apps/api/src/merchant/onboarding.controller.ts:62` — 是 `OnboardingService.saveDraft`，写 onboarding 表（version 字段），**不是** website_page.draft_blocks，不属本问题范围。

所有写 `website_page.draft_blocks` 的非测试 SQL（grep 全 api/src）：
- `website.service.ts:849` — saveDraft（W3 编辑器正式写入路径），当前有 CAS + requireVersion 开关。
- `website.service.ts:761` — importTemplate 覆盖已存在页（按 slug 匹配），无 CAS。
- `website.service.ts:768` — importTemplate 覆盖 home 页，无 CAS。
- `website.service.ts:774` — importTemplate 新建页 INSERT，无旧版本可冲突（新建无需 CAS）。
- `696` / `1008` 为只读 `draft_blocks`（模板导出 / 发布校验），非写入。

前端 saveDraft 调用（grep apps/web/src）：
- `session.ts:1034` — 编辑器保存，传 `baseUpdatedAt` + `true`（已受保护）。
- `session.ts:1235` — duplicatePage 创建副本后写入区块，**未传 baseUpdatedAt / requireVersion** → 绕过路径，必须修复（先 getPage 取基线，再带版本保存）。

## FR-002: 时区缺陷实证（只读 SQL）
隔离 PG16（gcos_full_mig_verify_008）在 `SET timezone='Asia/Shanghai'` 会话下：
- 旧写法 `to_char(updated_at, 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')` → `2026-01-02T11:04:05.123456Z`（错：标 Z 却是 +8 本地时间）
- 新写法 `to_char(updated_at AT TIME ZONE 'UTC', ...)` → `2026-01-02T03:04:05.123456Z`（正确 UTC）
结论：所有版本 token 生成位置必须统一为 `AT TIME ZONE 'UTC'`，否则跨会话时区 CAS 失效。

## FR-003: 指定回滚与 D9 测试准备（只读确认）
- `rollback(userId, tenantId, websiteId, releaseId?)`：`const target = releaseId ?? previous`，校验 target 的 tenant/website/immutable。
- `getReleasePreview`：对每个 release.pages 的 version_id 做 `SELECT ... FROM website_version WHERE id=$1 AND tenant_id=$2 AND page_id=$3 AND website_id=$4`，rowCount=0 时 fail-closed（D9 已有实现，缺真实测试）。
- 需补真实测试：3 个 release 指定回滚、指针一致性、历史不可变、缺失 version fail-closed。

## 修改前源码 SHA256（基线）
- website.service.ts: 9a719cf340bce94949e72e0ea45be45dfc7e2d0efc38291a0ca8e
- website.dto.ts: 0f6adb2ade171e8375339f1d4bb8c86e1e5e883188ee990c415cb
- website.controller.ts: 128efd6355b67466507bc0d8f50e1d917919dd4b97bb057b81d08
- api-error.ts: 16054674fdc4ae1e9eb1bae3f9ace8a5117ac887b0ba718e5e8ba
- phase29-audit-closure.integration.test.ts: 409b528e079a0a8c8e67802fdd3ec43aaf6eef19568988c7ab316
