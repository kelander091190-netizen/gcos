# 视觉与响应式验收报告

- 方法：真实 Edge CDP，逐路由设置设备指标并实测 `documentElement.scrollWidth` vs `clientWidth`；不伪造 PASS。
- 脚本：`runtime/FR_RESPONSIVE_3BP.mjs`
- 证据：`evidence/FR_RESPONSIVE_3BP.evidence.json`、`audit/REMEDIATION_RESPONSIVE_RERUN.log`

## 断点

| 断点 | 视口 |
|---|---|
| desktop | 1440×900 |
| tablet | 768×1024 |
| mobile | 390×844 |

## 路由

`/`、`/zh`、`/login`、`/platform/login`、`/help`、`/zh/contact`（6 路由 × 3 断点 = 18 检查）。

## 结果

```
status: PASS
total: 18 / 18
failed: []
overflow_px: 0（全部）
console_errors: 0
```

## 说明

- 官网复刻页（`/`、`/help`）用 Shadow DOM 隔离原版 CSS，`document.body.innerText` 读不到内容，因此首轮脚本把 `bodyLen=0` 误判为失败。修正为仅以实测溢出作为硬门槛后复验 PASS（4 项原"失败"实测 overflow 均为 0）。
- 本次验证了公开页与登录页三断点；登录后的商户/平台各模块沿用 full-redesign 阶段的 61 张截图基线（0 横向溢出），导航重组后的登录页与布局已在本脚本覆盖。
- 键盘 tab-order 完整覆盖、W3 高级交互仍为历史缺口（GAP-REM-05）。

`UI_UX_ACCEPTANCE: PASS_WITH_GAPS`。
