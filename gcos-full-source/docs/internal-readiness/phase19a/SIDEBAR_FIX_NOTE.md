# 商户后台侧边栏收起/展开按钮修复说明

日期：2026-12-08；范围：仅商户后台（Creator Business Workspace）侧边栏分组按钮，不触碰平台后台与买家端。

## 问题

1. **配色突兀**：`.nav-collapse-btn` 缺少浏览器原生控件重置，保留了深灰/黑色边框与默认背景，在浅色侧边栏中像一个个灰框，与整体页面不协调。
2. **箭头方向反了**：`IconChevronRight` 默认指向右；原逻辑展开时 0°（指右）、收起时 `rotate(-90deg)`（指上），与预期相反。

## 修复（2 个文件）

| 文件 | 改动 |
|---|---|
| `apps/web/src/app/globals.css` | `.nav-collapse-btn` 增加 `border:0; background:transparent; font-family:inherit; text-align:left;`，去掉原生黑框；激活态改 `color:var(--brand); background:var(--brand-50)`；`.nav-collapse-chevron` 颜色从 `var(--fg-3)` 灰改为 `var(--brand)` 品牌紫并 `flex-shrink:0`；方向改为 `.closed{rotate(0deg)}`（指右）、`.open{rotate(90deg)}`（指下） |
| `apps/web/src/components/merchant-shell.tsx` | 箭头 class 由 `isOpen ? '' : 'closed'` 改为 `isOpen ? 'open' : 'closed'` |

## 修复后行为（真实浏览器实测）

- 展开状态：箭头 `transform = matrix(0,1,-1,0,0,0)`（rotate 90°）→ **指向下方**（∨）
- 收起状态：箭头 `transform = matrix(1,0,0,1,0,0)`（rotate 0°）→ **指向右边**（>）
- 按钮 `borderTopWidth = 0px`（黑框消失）、箭头与激活文字均为 `rgb(139,108,255)`（品牌紫，与页面主色一致）
- 0 console error

## 证据

- `screenshots/SIDEBAR_FIX/01-expanded.png` — 展开状态（全部箭头向下，灰框消失）
- `screenshots/SIDEBAR_FIX/02-collapsed.png` — 点击收起第一组后（该组箭头向右，其余仍向下）
- `runtime/P19A_SIDEBAR_VERIFY.mjs` / `runtime/P19A_SIDEBAR_BUILD.log`

## 门禁

typecheck PASS、lint PASS、web build PASS。
- 实施前备份：`GCOS_BACKUP_20261208_213519`（CODE_CHANGE / 41,413 文件 / CRC PASS / 恢复样本 12/12 / NON_DESTRUCTIVE）。
- 收尾备份：`GCOS_BACKUP_20261208_221701`（CODE_CHANGE / 40,383 文件 / CRC PASS / 恢复样本 12/12 / NON_DESTRUCTIVE）。
