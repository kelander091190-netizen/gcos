# Phase30 最终证据索引

## 正式运行（唯一有效）

- runId：`20261212212715162`
- 目录：`docs/internal-readiness/phase30/final-entry-closure/evidence/e2e-run/`
- `MANIFEST.sha256`：`e1863ddd87835f9d40b5141b7f2557bd270a9241bc4ba22b242568203c319bb5`
- Manifest 校验：45/45 localMatch、duplicatePaths 0、duplicateHashes 0、`status=PASS`

| 文件 | 内容 |
|---|---|
| `E2E_RESULTS.json` | 32 步结果；32 PASS / 0 FAIL / 0 BLOCKED；console error 0；网络响应 2023 |
| `E2E_TRACE.json` | 全步骤 API / DOM 事件轨迹 |
| `E2E_NETWORK.json` | 原始网络请求与响应（含真实 403） |
| `E2E_CONSOLE.json` | 浏览器 console 记录，0 error |
| `PHASE30_BLOCK_INTERACTION_MATRIX.csv` | 交互过程原始矩阵 |
| `PHASE30_BLOCK_INTERACTION_MATRIX_FINAL.csv` | 25 行最终矩阵，全部 PASS |
| `PHASE30_BLOCK_THREE_ENVIRONMENT_MATRIX.csv` | Editor / Preview / Published 三环境矩阵 |
| `screenshots/*.png` | 38 张真实浏览器截图，哈希互不重复 |

## 步骤 27 关键原始断言

- `final_interaction_public_store_slug`：`storeSlug=gcos-demo-store`，`expectedProductHref=/checkout/gcos-demo-store/01M9D8RAXA9B1KEBK1RAHC8ZB2`
- `final_interaction_product_card_bound_render`：`anchors=1`、`href=/checkout/gcos-demo-store/01M9D8RAXA9B1KEBK1RAHC8ZB2`
- `real_403_permission_basis`：HTTP 403、`MFA_STEP_UP_REQUIRED`、request_id `583700c3-359c-4052-b927-99cdd2df3b00`
- `final_interaction_button_mock_403_response_handling`：原始 DOM `href=/mock-checkout?scenario=forbidden`、`target=""`、`rel=""`、`domMutationApplied=false`；真实 GET 请求被捕获；`permissionBasis=RESPONSE_INJECTION_ONLY_NOT_A_PERMISSION_ASSERTION`
- 步骤 27 共 91 条断言，91 PASS / 0 FAIL

## 失败现场（保留，不删除不覆盖）

1. `evidence/e2e-run-duplicate-screenshot-failure/`
   - 现象：Manifest 检出 `12-public-snapshot.png` 与 `18E-responsive-full.png` 哈希重复，verifier `status=FAIL`。
   - 定性：证据可区分性缺陷，不是业务断言失败。
   - 修复：步骤 18E 改为保留 1280×800 独立视口，步骤 26 保留 1366×768，并在后续步骤开始处显式复位模拟器。

2. `evidence/e2e-run-screenshot-timeout-failure/`
   - 现象：32 步中 31 PASS / 1 FAIL；步骤 18 因 `SCREENSHOT_FAILED: CDP_TIMEOUT: Page.captureScreenshot` 失败；同时检出两组重复截图。
   - 定性：无头 Edge 截图瞬时故障，未放宽任何断言。
   - 修复：截图重试由 1 次提升至 3 次、超时提高，重试仅重拍同一实时视图。

## 报告与脚本

- `00_PHASE30_FINAL_CLOSURE_REPORT.md`
- `01_SOURCE_CHANGE_MANIFEST.md`
- `02_EVIDENCE_INDEX.md`（本文件）
- `03_INTERACTION_INTEGRITY.md`
- `04_GATES.md`
- 专项单测：`apps/web/src/lib/w3/__tests__/phase30-commerce-integrity.test.ts`（38 passed）
