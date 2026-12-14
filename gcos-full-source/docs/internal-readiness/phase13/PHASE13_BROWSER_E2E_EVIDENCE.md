# Phase 13 Browser E2E Evidence

## 1. 匿名公开页浏览器 smoke

脚本：`scripts/browser-smoke.mjs`  
输出：`runtime/browser/P13_BROWSER_SMOKE.json`  
覆盖：真实 Edge headless DOM 渲染、语言切换、隐私政策与帮助中心、console error 检查。

## 2. 商户/平台 authenticated 浏览器 E2E

`NOT_TESTED_NO_ISOLATED_CREDENTIALS`。未提供隔离商户/平台测试账号，未生成 authenticated 浏览器截图或点击证据；API 级 RBAC/401 证据见 `runtime/P13_RUNTIME_SMOKE.evidence.json`，不替代浏览器点击验收。

## 3. 结果

匿名 smoke `status=PASS`：`runtime/browser/P13_BROWSER_SMOKE.json` 记录 4 项检查（中文首页、语言切换至 `/en`、隐私政策 4 节、帮助中心 5 节），`console_errors=[]`，使用本机 Edge headless + CDP 真实 DOM 渲染。未建立像素基线截图；不声称 authenticated E2E、真实 Provider 或生产环境通过。
