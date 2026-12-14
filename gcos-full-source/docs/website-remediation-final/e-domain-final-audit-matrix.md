# E 域终态只读核验矩阵（audit_e）

- 任务关联：GCOS-WEBSITE-COMPLETION-QUALITY-REMEDIATION-001 / #25 E 域终态核验
- 核验性质：仅源码静态证据，未执行测试、未改文件；后续由主代理实测构建/测试补齐运行证据。
- 「修复后状态」列由主代理在集中回归阶段复核（本轮 E 域 4 项 FAIL 已交回 impl_e 修复并实测）。

| 项 | 核验结论（audit_e 原始） | 证据路径 | 修复后状态（主代理复核） |
|---|---|---|---|
| 1. P0 官网五语言/政策帮助 | PASS | layout.tsx:15 lang、page.tsx redirect('/zh')、site-i18n.ts、locale-switcher.tsx、site-info-content.ts（290 行五语言正文）、[locale]/* 传 locale、site-i18n.test.ts:24 | PASS（浏览器 smoke 实测 /zh、/en、政策、帮助） |
| 2. W2 多页面编辑器内管理 | PASS | website-api.ts:194-229、website.controller.ts:179-223、website-w2-dialogs.tsx:39-160 PageManagerDialog、website-editor.tsx:429 | PASS |
| 3. W2 多页面公开路由/导航 | FAIL | 原仅 [slug]/page.tsx，public-render-context.ts:49-59 flatten 单页 | 已修复：新增 app/w/[slug]/[pageSlug]/page.tsx（build 路由表确认）；generateMetadata 已加。⚠️ 逐页独立导航链接未在 smoke 覆盖，按 PARTIAL 记录 |
| 4. W2 模板 | PASS（导入/快速建站）/ FAIL（模板市场） | STARTER_TEMPLATES 2 套、exportTemplate/importTemplate、website.service.ts:616-720 | 模板市场 FAIL 维持（未完成，见报告 §2） |
| 5. W2 主题预设 | PASS | website-w2-dialogs.tsx:268-269、website-api.ts:244、controller:225-229、use-editor.ts:58 | PASS |
| 6. W2 SEO | FAIL（SSR metadata 缺失） | 原 /w/[slug] 'use client'、仅 useEffect 注入 | 已修复：/w/[slug]/page.tsx:18 与 /w/[slug]/[pageSlug]/page.tsx:15 均有 generateMetadata。sitemap/robots 仍缺（报告 §2 未完项） |
| 7. 公开店铺静态假声明 | FAIL | 原 buyer-shell.tsx:36、s/[slug]/products/[id]/page.tsx:141、封面 IconPackage | 已修复：merchant-shell.tsx synced-pill 已移除；s/[slug]/page.tsx 封面改真实 logo + 中性空状态。商品详情页保留准确的 Mock 披露文案（非假经营数据） |
| 8. 跨租户权限 | PASS（静态） | controller 全部 req.auth!.tenantId/userId；service 全部 withTenant + 所有权查询 + 404 fail-closed | PASS（非阻断：reorderPages 原用 created_at 排序） |
| 9. 测试用例落盘 | PARTIAL：静态契约 PASS / 浏览器 E2E BLOCKED | website-api.w2.test.ts、website-w2-bindings.test.ts、site-i18n.test.ts；app 下无页面级 E2E | 静态测试实测 PASS（Web 220 tests）；浏览器 E2E 仍 BLOCKED（环境限制） |
| 10. 冻结边界 | PASS（E 域） | app.module.ts mtime 保持 12-05；无 financial/payment/refund/docs 冻结改动 | PASS（本轮 mtime 核查确认） |

## audit_e 明确维持 BLOCKED
F-25/F-26、真实 Provider、生产资金、生产 DB —— 不写 PASS。

## 修复后仍未闭合的 E 域缺口（如实记录）
- 模板市场浏览/发布 UI：未实现。
- sitemap.ts / robots.ts：未实现。
- 逐页独立导航链接的浏览器交互验证：未覆盖（仅验证路由存在 + SSR metadata）。
- 浏览器完整业务 E2E：BLOCKED。
