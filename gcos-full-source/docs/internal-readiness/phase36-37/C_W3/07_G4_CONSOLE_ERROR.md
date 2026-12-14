# C_W3 07 · G4 演示站 console 404 定位与结论

> 缺陷 G4：01 调查报告记录演示站 `/w/studio-koto` 有 1 条 404 console error。

## 定位（真实浏览器请求级证据）
- 用 Edge headless 监听 `page.on('response')` + `request` + `console`，加载 `/w/studio-koto`：
  - 所有页面请求（含 5 个 `/w3-demo/*.svg`）均 **HTTP 200**；
  - 唯一 console error：`Failed to load resource: ... 404`；
  - `curl http://127.0.0.1:3056/favicon.ico` → **HTTP 404**；`apps/web/public/` 与 `src/app/` 均无 favicon/icon 文件。

## 结论
404 来自浏览器自动请求 `/favicon.ico`（全局 Web 资源），**不是 W3 前端资源缺陷**，也不是渲染器错误。所有 W3 demo SVG 资源均 200。

## 处置
- 未在 C 组所有权内修复（favicon 属全局 Web 资源，D 组/前端归属）。
- 已带证据报 team-lead：建议全局补 `apps/web/public/favicon.ico` 或 `src/app/icon.svg` 以消除该 console 噪音；不影响 W3 功能。
