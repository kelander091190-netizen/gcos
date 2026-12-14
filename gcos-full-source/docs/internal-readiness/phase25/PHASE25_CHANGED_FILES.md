# Phase 25 实际修改文件清单

## 产品源码（工作区内）

| 文件 | 变更 | 校验 |
| --- | --- | --- |
| `apps/api/src/product/product.service.ts` | 新增统一 `assertPublishable()`；create-as-active 与 changeStatus 共用门禁；保留金额/文件/分类校验 | typecheck/lint/format PASS；定向 10/10 PASS |
| `apps/api/src/product/product.service.test.ts` | 新增 P25-FIX-01 真实 PG 用例；金额用例改为草稿创建 | 5/5 PASS |
| `apps/api/src/product/category-gate-wiring.test.ts` | 静态断言改为验证共享门禁的两个调用点 | 5/5 PASS |
| `apps/api/src/platform/owner-revoke-grant.static.test.ts` | 仅 Prettier 格式化，无语义变化 | format:check PASS |
| `apps/web/tsconfig.json` | 仅 Prettier 格式化，无语义变化 | format:check PASS |

## 新增交付物（工作区内）

`docs/internal-readiness/phase25/*.md`（7 份报告）
`docs/internal-readiness/phase25/runtime/`：
- `P25_E2E.py`、`P25_BROWSER.mjs`（可复现脚本）
- `P25_E2E_RESULTS.json`、`P25_E2E_SUMMARY.json`、`P25_E2E_CONSOLE.log`、`P25_BROWSER_ENV.txt`
- `PHASE25_API_BUILD.log`、`PHASE25_WEB_BUILD.log`、`PHASE25_API_3102.log`、`PHASE25_WEB_3000.log`
- `PHASE25_API_BASELINE_TESTS.log`、`PHASE25_API_FINAL_TESTS.log`、`PHASE25_WEB_BASELINE_TESTS.log`
- `PHASE25_GATES.log`、`PHASE25_SENSITIVE_SCAN.log`、`PHASE25_DB_PERSISTENCE_PROOF.txt`
- `browser/P25_BROWSER_RESULTS.json`、`browser/P25_BROWSER_REQUESTS.json`、15 张 PNG

## 工作区外

- `.workbuddy/memory/2026-12-10.md` 追加本轮备份重建记录；`.workbuddy/memory/MEMORY.md` 更新备份制度（这些不是产品源码）。
- 未修改任何 infrastructure/db migration、冻结安全文件、支付/退款语义文件。
