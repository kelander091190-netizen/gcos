# 16 23 个交互型 Block 最终交互矩阵报告

TASK_ID：`GCOS-PHASE30-FINAL-INTERACTION-CLOSURE-004`

正式矩阵：`../evidence/e2e-run-final-interaction-r2/PHASE30_BLOCK_INTERACTION_MATRIX_FINAL.csv`

## 1. 分类与结果

| 真实交互分类 | 数量 | 结果 | 说明 |
|---|---:|---|---|
| 链接/导航（真实点击） | 12 | PASS | CDP 真实鼠标点击内部路由、外链与锚点；非法 URL 由真实 PATCH 请求 fail-closed |
| 商品展示（公开渲染无链接意图） | 8 | PASS | 绑定真实 `productId` / `productIds` 并渲染；公开站与 Preview 未注入 `productHref`，`href` 不构成真实导航意图，链接类操作记 N/A 并说明原因 |
| 按钮/结算入口（真实 Mock 请求） | 3 | PASS | 200/500/403 Mock 响应、重复点击、非法 href 降级、缺失商品降级 |
| 折叠切换 | 2 | PASS | `<summary>` Space 键盘展开/收起，刷新后按预期重新打开 |
| 合计 | 25 | 25 PASS / 0 FAIL / 0 BLOCKED | 23 个交互型 + 2 个折叠补充类 |

前一轮宽松点已关闭：步骤 20 的只读 DOM 观察性状态仅记为 `DOM_PASS`，真实交互 PASS 只来自步骤 27 与本最终矩阵。

## 2. 真实交互语义

- `LinkOrText()` 只接受 `mailto:`、以 `https://` 开头的外链和以 `/` 开头且非 `//` 的站内路径；`javascript:` 等由 API `assertSafeUrl()` 拒绝。
- 非法链接验证通过浏览器真实发起 `PATCH /website/pages/:id/draft`，断言 `400 / WEBSITE_BLOCK_INVALID` 且版本未变化；不是伪造的 DOM 结果。
- `button`、`purchase_button`、`checkout_entry` 在没有真实购物车/Checkout 契约时表现为链接式入口；本测试用受控 Mock 请求验证请求参数、响应状态、重复点击和异常分支，不触发真实支付、退款或结算。
- 商品类 Block 的 `href` / `links` 不会生成公开站导航链接；虚构 `productId` 被 API 拒绝。
- `accordion` / `faq` 使用原生 `<details>/<summary>`，键盘操作包含 `Input.dispatchKeyEvent` 的 `keyDown`、`char`、`keyUp`。

## 3. 证据

- `E2E_RESULTS.json#27`：89 条断言，结果 PASS。
- `E2E_TRACE.json#27`：每类 Block 的点击、请求、响应与状态迁移事件。
- `E2E_NETWORK.json#27`：真实请求摘要；不记录请求体或凭据。
- `screenshots/27-block-interaction-final.png`：浏览器证据。
- `MANIFEST.sha256`：45 行，38 张截图，45/45 本地匹配，0 重复路径，0 重复内容哈希。

## 4. 判定

`BLOCK_INTERACTION_GATE: PASS`。25 行均为真实隔离环境交互或经说明的 N/A 语义，不以只读 DOM 检查冒充交互 PASS。
