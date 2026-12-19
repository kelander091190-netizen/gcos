# 18 浏览器截图与网络证据报告

TASK_ID：`GCOS-PHASE30-FINAL-INTERACTION-CLOSURE-004`

证据目录：`../evidence/e2e-run-final-interaction-r2/`

## 1. 截图

- `screenshots/` 共 38 张 PNG。
- 覆盖 32 个 E2E 步骤、三断点公开站、最终交互步骤 27 及失败修复后的关键页面。
- 截图命名与步骤 ID 对应，例如 `27-block-interaction-final.png`。
- 截图 Manifest 校验：45/45 行本地字节数与 SHA-256 匹配，38 张截图内容哈希互不重复，0 重复路径。

## 2. 网络证据

- `E2E_NETWORK.json` 记录 2081 条响应摘要，包含 method、path、status、mime、bytes、step、时间。
- 请求体与凭据不写入证据。
- 最终运行无未处理 console error/exception。
- 外链验证使用 `https://example.invalid/final-link` 并断言 `net::ERR_NAME_NOT_RESOLVED`，不访问真实资金站点或不可信外部目标。
- 按钮/Mock 请求只使用隔离环境下的受控 Mock/Sandbox 行为，不触发真实支付、退款、结算或资金动作。

## 3. 验证命令

```bash
node scripts/verify-phase30-screenshot-manifest.mjs \
  --manifest docs/internal-readiness/phase30-final-closure/evidence/e2e-run-final-interaction-r2/MANIFEST.sha256 \
  --dir docs/internal-readiness/phase30-final-closure/evidence/e2e-run-final-interaction-r2
```

结果写入 `MANIFEST_VERIFICATION.json`，`status: PASS`。

## 4. 判定

`BROWSER_EVIDENCE_GATE: PASS`。截图、网络与控制台证据均来自真实 Edge headless + CDP 运行。
