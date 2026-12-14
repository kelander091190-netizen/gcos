# GCOS 桌面 / 平板 / 手机视觉证据索引

- 交付物：10 / 13
- 视口：1440×900（桌面）、768×1024（平板）、390×844（手机）
- 浏览器：Microsoft Edge headless via CDP
- 证据根目录：`docs/internal-readiness/full-redesign/screenshots/`

---

## 1. 官网复刻对比（1440×900）

| 文件 | SHA-256 | 说明 |
|---|---|---|
| `audit/screenshots/ref-index-1440x900.png` | `b5fa944c064cce68965cb665686ef12382265e0841cb1374ac1accb43535093c` | 第一份 ZIP 原版官网 |
| `audit/screenshots/replica-new-1440x900.png` | `29b15463c65ebf4a3672e2a04864e6ec2fbb4fca7230f934adb53a05efcaa6f7` | 权威工作区新版复刻 |
| `audit/screenshots/current-zh-1440x900.png` | `2a2494fa7437d38f0890505cebabfeac05d84e1dfdb9a3688b9e6efae897d101` | 重构前 `/zh` |

另有 `ref-pricing` / `ref-about` / `ref-insights` / `ref-docs` 四张原版辅助截图。逐项对照见交付物 4。

---

## 2. 改后全站 61 页（1440×900）

目录：`screenshots/AFTER/`
证据：`runtime/FR_AFTER_ALL_PAGES.evidence.json`

- 捕获文件：61 PNG
- 成功：60
- 失败：1（`/contact`）
- console error：0
- 横向溢出：0（所有成功页）

`/contact` 是服务端重定向页（`redirect('/zh/contact')`），截屏脚本把导航中断记为 `Uncaught`；目标页 `/zh/contact` 已成功捕获且内容正常。这是截图脚本对重定向页的处理边界，不是产品缺陷。

分区：
- 公开页 21 张（`001-*` ~ `021-*`）
- 商户后台 21 张（`M01-*` ~ `M21-*`）
- 平台后台 19 张（`P01-*` ~ `P19-*`）

关键改后证据：
- `M01-dashboard.png`：订单总数 3、已支付 3、趋势 `USD 297.00`
- `M04-orders.png`：3 行真实订单、状态 `已支付`、履约 `可下载`
- `P01-overview.png`：平台统计卡与待办
- `016-storefront.png`：演示店铺公开可见商品

---

## 3. 改前基线（用于对照）

目录：`docs/internal-readiness/ui-rebuild/runtime/screenshots/ALL/`
证据：`docs/internal-readiness/ui-rebuild/runtime/ALL_PAGES_CAPTURE.evidence.json`

同 61 页，同视口。改前商户订单页显示"暂无订单"，改后显示 3 笔真实订单。

---

## 4. 三端 E2E 过程截图

目录：`docs/internal-readiness/full-redesign/evidence/`
- `FR_demo_buyer_*.png`
- `FR_demo_merchant_*.png`
- `FR_demo_platform_*.png`

由真实浏览器 E2E 在导航、点击、支付、登录后自动捕获，与 JSON 证据一一对应。

---

## 5. 三断点视觉（Phase 1 设计原型）

目录：`docs/ui-ux-redesign/phase1/screenshots/`
- 10 核心页 × 3 断点 = 30 图
- 证据：`docs/ui-ux-redesign/phase1/PROTOTYPE_CAPTURE.evidence.json`
- 结果：30/30 PASS、0 溢出、0 console error

原型为独立静态设计稿，不接正式 API/DB，仅用于设计评审；正式页面的三断点响应式行为由同一套 token 约束。

---

## 6. W3 四模板 × 三断点

- `docs/internal-readiness/phase18/runtime/user-preview/`
- `docs/internal-readiness/full-redesign/screenshots/AFTER/012-*` ~ `015-*`

四类模板：Portfolio / Digital Store / Service Studio / Brand Landing。演示占位均明确标注"演示占位 · 非真实数据"，生产默认不注入。

`VISUAL_EVIDENCE: PASS`
`HORIZONTAL_OVERFLOW: 0`
`CONSOLE_ERRORS: 0`
`CONTACT_REDIRECT_SCRIPT_LIMITATION: DISCLOSED`
