# C_W3 08 · 真实浏览器 E2E 证据清单

## 运行
- 脚本：`evidence/w3-phase36-e2e.mjs`（playwright-core + Edge headless；web:3057 / api rewrite→3122）
- 结论报告：`evidence/e2e-run/report.json`
- 最终结果：**13/13 PASS，failed=0，pageErrors=0**（consoleErrors=3：favicon 404 ×1 + dashboard `merchant/reports/overview` 400 ×2，均非 W3）
- 单测：`evidence/unit-tests-final.log` → 8 文件 82/82 通过。

## 13 步与关键断言值
1. 真实登录：`/auth/me` 200，email=w3-p36-isolated@example.test，role=MERCHANT_OWNER。
2. 编辑器 live 会话：6 真实 block，无「本地演示会话」横幅。
3. 单选/Ctrl 多选/Shift 连续：选中 1 / 2 / 6。
4. 撤销重做：6→5→6→5→6。
5. 拖放目标/插入提示：dropLines=1，activeHint=1。
6. 编组：block 6→7，container 数增加。
7. 响应式三档：画布宽 [1238, 832, 388]。
8. 自由定位/对齐线：position 属性 14 处，两种 guide-state=active。
9. Tab 顺序审计：scanned=3, stops=3, renderedStops=3。
10. 自动保存：marker `AUTOSAVE_<ts>` 约 1.8s 后出现在真实后端草稿。
11. 公开站=发布快照：mode=public，7 类 block，h1=真实后端渲染验收，无草稿 marker。
12. 版本回滚：release2 生成后回滚，current_release_id 精确等于回滚目标。
13. 模板导出：GET export → 200，version=1/pages=1。

## 截图（11 张，report.json 内含 SHA256）
`evidence/e2e-run/`：01-login-ok、02-editor-live、03-multi-range-select、04（删除/撤销步骤截图）、05-drop-hint、06-grouping、07-responsive、08-positioning、09-tab-order、10-autosave、public-site-published、rollback-state 等。

## 关键文件 SHA256
- `evidence/e2e-run/report.json` = `7cc6be09cc8b42d622f7ecaf141d22d950d4b822e9d70cc7838be663fac3c0f7`
- `evidence/w3-phase36-e2e.mjs` = `ca18e5368dfd7ce96122627468ec3683da8b5173cf4e4824c8b154c43c5506a2`
- 01 调查浏览器证据：`evidence/report.json`，3 张 studio-koto 视口截图 SHA256 见 01 报告第 9 节。
