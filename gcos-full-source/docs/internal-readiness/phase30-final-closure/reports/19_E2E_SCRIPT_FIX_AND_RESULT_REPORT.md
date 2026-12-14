# 19 修正后的 E2E 脚本与结果报告

TASK_ID：`GCOS-PHASE30-FINAL-INTERACTION-CLOSURE-004`

脚本：`scripts/phase30-final-evidence-closure-e2e.mjs`
最终 SHA-256：`bfd5d350386173ca2952d16849457c1b967af7aef3401672f2e8268f7ef375c5`

## 1. 过时 19 步说明检查

- `scripts/phase30-browser-e2e.mjs` 的旧 runbook 仍含历史 19 步说明，属旧脚本的历史文档，不作为本任务 32 步交付口径。
- 本任务使用的 `phase30-final-evidence-closure-e2e.mjs` 头部已统一为“31 core steps + 1 final interaction step”。
- `E2E_RESULTS.json`、`E2E_TRACE.json`、截图 Manifest 和本轮报告统一为 32 步。
- 如果第三方仍引用旧的 19 步文档，必须明确其为历史 runbook，不得覆盖本轮 32 步结果。

## 2. 宽松断言与失败写入检查

逐项检查结论：

| 检查项 | 结论 |
|---|---|
| 跳过失败 | 未发现；无 SKIP 状态，前置缺失写 BLOCKED |
| 宽松断言 | 未发现为通过而降低阈值；步骤 27 有 89 条断言 |
| 只检查元素存在却宣称交互成功 | 已修正：步骤 20 记 DOM_PASS，真实交互由步骤 27 承担 |
| 失败后仍写 PASS | 未发现；上轮失败写入 FAIL/BLOCKED 且保留原始现场 |
| 复用旧测试结果 | 未发现；最终 runId 为 `20261212185327427` |

## 3. 修复前后差异

- 修复前：第二浏览器 target 可能仍为 `about:blank`，`fetch('/api/v1/auth/login')` 在 `Window` 上无法解析相对 URL。
- 修复后：`openPageAt()` 显式 `Page.navigate`，并等待 `location.href` 命中目标 URL 且 `readyState !== 'loading'`；随后才执行登录与 CAS 请求。
- 完整差异：`../source-diff/FINAL_INTERACTION_CLOSURE_SOURCE_DIFF.patch`（922 行，含进入本任务前的既有脚本增量）。

## 4. 最终执行

```bash
node scripts/phase30-final-evidence-closure-e2e.mjs \
  --web-base http://127.0.0.1:3000 --api-base http://127.0.0.1:3102 \
  --out docs/internal-readiness/phase30-final-closure/evidence/e2e-run-final-interaction-r2 \
  --email demo-merchant@example.test --port 9656 --timeout 60000
```

结果：32/32 PASS，0 FAIL，0 BLOCKED，consoleErrorCount 0。

## 5. 判定

`E2E_SCRIPT_GATE: PASS`。
