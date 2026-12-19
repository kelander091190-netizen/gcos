# 17 交互测试原始结果报告

TASK_ID：`GCOS-PHASE30-FINAL-INTERACTION-CLOSURE-004`

最终原始结果目录：`../evidence/e2e-run-final-interaction-r2/`
上一轮失败原始结果目录（保留，不覆盖、不删除）：`../evidence/e2e-run-final-interaction/`

## 1. 最终运行摘要

| 项 | 值 |
|---|---|
| runId | `20261212185327427` |
| generatedAt | `2026-12-12T19:06:43.890Z` |
| status | PASS |
| total / PASS / FAIL / BLOCKED | 32 / 32 / 0 / 0 |
| consoleErrorCount | 0 |
| networkResponseCount | 2081 |
| 步骤 27 断言数 | 89 |
| allStepsPassed | true |

## 2. 上一轮失败与上轮原始证据

上一轮 `PASS=27 / FAIL=2 / BLOCKED=3 / consoleErrorCount=1`：

- 步骤 09：`TIMEOUT: versions page loaded; last=null`；对应 `E2E_NETWORK.json` 中一次 `GET /dashboard/website/editor/.../versions` 返回 `500`，属 Next dev 文档编译瞬时失败。没有降低断言或忽略错误；服务重新稳定后重跑通过。
- 步骤 10/11/12：由步骤 09 未取得 Release 列表而产生的真实前置阻断，不是伪装 PASS。
- 步骤 21：`Failed to parse URL from /api/v1/auth/login`；第二浏览器页面停在 `about:blank`。已修复 `openPageAt()` 显式导航与 URL 断言。
- 1 条 console exception 与步骤 09 的 500 页面同期出现。

原始失败日志、截图、矩阵和网络证据全部保留在 `e2e-run-final-interaction/`，用于独立审查失败链条与修复真实性。

## 3. 最终原始文件

- `E2E_RESULTS.json`：每步状态、断言、evidence、配置（不含密码）。
- `E2E_TRACE.json`：simplified-event-log，非 CDP Tracing 域原始 trace。
- `E2E_NETWORK.json`：请求/响应摘要，不记录请求体。
- `E2E_CONSOLE.json`：全部 console 条目；最终 error/exception 0。
- `PHASE30_BLOCK_INTERACTION_MATRIX.csv`：54 Block 交互可观察性矩阵（沿用既有口径）。
- `PHASE30_BLOCK_INTERACTION_MATRIX_FINAL.csv`：25 行真实交互矩阵。
- `PHASE30_BLOCK_THREE_ENVIRONMENT_MATRIX.csv`：54×3=162 行三环境矩阵。
- `MANIFEST.sha256` 与 `MANIFEST_VERIFICATION.json`。

## 4. 判定

`RAW_EVIDENCE_GATE: PASS`。失败原始现场与最终成功现场并存，可逐项复核，未复用旧结果冒充本轮结果。
