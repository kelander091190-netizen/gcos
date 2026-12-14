# 视觉与响应式浏览器验收

条件：Edge headless，桌面 1440×900 + 移动 390×844；Web `.next_newui2` + `NEXT_PUBLIC_DEMO_MODE=false` + API 3102。
结果：浏览器脚本 `ok=true`；最终运行 1,029 条 `/api/v1` 请求全部 2xx（0 个 4xx/5xx）。

## 原版 → 整合版对照

| 原版（ZIP） | 整合版（正式工作区） |
| --- | --- |
| `screenshots/00_original_zip_merchant_dashboard.png` | `screenshots/03_new_merchant_dashboard.png` |

深色侧栏、GCOS 品牌、ConsoleShell 工作区切换、卡片/表格/状态徽章、顶部搜索/通知/新建按钮均保留；整合版 KPI 已改为服务端数据（有效订单 2、草稿商品 1），未复制原版 `$128,430` 示例值。

## 截图索引（`screenshots/`）

- `01_new_login_desktop.png`：新版登录页
- `02_new_merchant_after_login.png`：商户登录后进入工作台
- `03_new_merchant_{dashboard,products,orders,customers,store,website}.png`
- `04_new_platform_login.png`、`05_new_platform_{overview,merchants,orders}.png`
- `06_new_public_{store,w3}.png`
- `07_new_mobile_{login,store,w3}.png`

## 响应式

桌面与移动端均实际截图；移动端保留顶部导航与卡片重排，未隐藏功能。平台后台移动端未单独截图，判 PARTIAL。

`RESPONSIVE_ACCEPTANCE: PARTIAL`（桌面完整、移动核心页面已验，平台移动端与全部按钮矩阵未验）。
