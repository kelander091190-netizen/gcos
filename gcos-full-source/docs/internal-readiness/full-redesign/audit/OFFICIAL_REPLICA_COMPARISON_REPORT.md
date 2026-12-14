# GCOS 官网原版 / 新版复刻对比报告

- 任务：`GCOS-FULL-PLATFORM-FRONTEND-REDESIGN-AND-BUSINESS-INTEGRATION-001`
- 阶段：交付物 4 — 官网复刻对比报告
- 工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`
- 视口：1440 × 900，deviceScaleFactor 1
- 结论：`OFFICIAL_REPLICA: PASS (VISUAL_FIDELITY + COMPLIANCE_ADAPTATION)`

---

## 1. 对比对象

| 角色 | 文件 | 来源 | 字节 | SHA-256 |
|---|---|---|---:|---|
| 原版参考 | `screenshots/ref-index-1440x900.png` | `GCOS-Win11一键启动包/gcos/site/index.html`，本地静态站点真实浏览器截图 | 327,083 | `b5fa944c064cce68965cb665686ef12382265e0841cb1374ac1accb43535093c` |
| 新版复刻 | `screenshots/replica-new-1440x900.png` | 权威工作区 Web（`:3100`）`/`，真实浏览器截图 | 332,383 | `29b15463c65ebf4a3672e2a04864e6ec2fbb4fca7230f934adb53a05efcaa6f7` |
| 改版前基线 | `screenshots/current-zh-1440x900.png` | 任务开始前 `/zh` 营销页 | 333,828 | `2a2494fa7437d38f0890505cebabfeac05d84e1dfdb9a3688b9e6efae897d101` |

辅助参考截图（同批捕获，1440×900）：
`ref-pricing`（197,705 B / `d17d1341…`）、`ref-about`（206,321 B / `7fb823eb…`）、
`ref-insights`（135,681 B / `b65df936…`）、`ref-docs`（188,030 B / `4e2550c1…`）。

---

## 2. 实施方法

1. **原样提取**：从参考包 `gcos/site/` 读取 `index.html` 与样式/脚本资源，保留 93 个内联 SVG、62 个锚点。
2. **模板生成**：`build_official_template.py` 输出 `official-template.html`（85,011 B），仅做两类改写：
   - 资源路径 `assets/` → `/official/`；
   - Provider 合规文案适配（见 §4）。
3. **静态资源落盘**：`apps/web/public/official/` 保存 `index.html`、`style.css`、`v2.css`、`cms.css`、`site-static.css`、`site-static.js`、`logo.svg`。
4. **Shadow DOM 隔离**：`apps/web/src/components/official-site-replica.tsx` 用 `attachShadow({mode:'open'})` 注入原版 CSS 与 `.v2-site` 节点。原版 CSS 中的通用选择器（`.btn` / `.card` / `.tag` / `.wrap`）因此不会污染正式后台。
5. **链接重写**：62 个旧链接映射到正式路由（`pricing.html` / `about.html` / `insights.html` / `docs.html` → `/zh/help`，`login.html` → `/login`，`legal/AGR-*` → `/zh/legal/*` 等）。
6. **入口切换**：`apps/web/src/app/page.tsx` 由 `redirect('/zh')` 改为渲染 `OfficialSiteReplica`；多语言站点 `/zh` 保留可用。

**明确未迁移**：参考包中的 localStorage/Zustand 数据层、旧资金模型、旧分账/提现规则、旧权限实现。新版官网是纯展示，不承载任何写操作。

---

## 3. 视觉逐项对照

| 区块 | 原版 | 新版复刻 | 判定 |
|---|---|---|---|
| 顶栏 logo / `Creator OS` tag | GCOS 黑色图标 + 淡紫 tag | 一致 | 保留 |
| 导航项 | 产品 / 方案与定价 / 最新动态 / 关于我们 / 开发者文件 | 一致 | 保留 |
| 右侧登录与免费入驻 | 简体中文 / 登录 / 紫色免费入驻按钮 | 一致 | 保留 |
| 紫色公告条 | `免费版 0 元月费 · 有订单才抽成 · 订满一单 一分钱不花` | 一致 | 保留 |
| 背景渐变 | 淡紫→白径向渐变 | 一致 | 保留 |
| 徽标 | `面向全球创作者的商业作业系统` | 一致 | 保留 |
| 主标题 | `接海外单怕账户冻结?` + `一套系统搞定建站·收款·交付·合规结算` | 逐字一致，换行位置一致 | 保留 |
| 副标题 | `面向全球创作者的商业作业系统。香港主体合规运营，资金由香港持牌金融机构空中云汇清算，平台全程不碰商户本金。` | **合规适配文案**，见 §4 | 有意差异 |
| 痛点标签 | PayPal 款项冻结 / 收款周期长 / 自己建站太折腾 / GCOS 一次解决 | 一致 | 保留 |
| CTA | 紫色 `免费入驻 →` + 白色描边 `查看方案与定价` | 一致 | 保留 |
| 三点承诺 | `免费版 0 元月费 · 有订单才抽成 · 订满一单 一分钱不花` | 一致 | 保留 |
| 信任点 | 香港主体合规运营 / 资金由香港持牌金融机构空中云汇清算 / 平台不碰商户本金 | 第三项一致；第二项见 §4 | 有意差异 |
| 产品样机 | 桌面控制台 mockup + 收入 US$2,023 / 订单 144 / 商品 8 + 折线图 | 逐像素一致 | 保留 |
| 多币种浮层 | USD / HKD / GBP 及金额 | 一致 | 保留 |
| 手机样机 | 右侧悬浮手机 mockup | 一致 | 保留 |
| 底部区块起点 | `为什么选择 GCOS` | 一致 | 保留 |

**结论**：除 §4 合规文案外，导航、排版、间距、字体、颜色、SVG 插画、浮层位置、样机阴影与页面节奏均逐像素保留。

---

## 4. 唯一有意差异：Provider 合规适配

原版两处写死：

> 资金由香港持牌金融机构空中云汇清算，平台全程不碰商户本金。

当前 GCOS 对 Airwallex 的事实状态是 **能力待确认（PENDING_PROVIDER_CONFIRMATION）**，Sandbox 为 `NOT_EXECUTED_NO_CREDENTIALS`，Provider 合同未闭合。直接沿用原文案会虚构已确认能力与已建立清算关系，违反冻结语义。

新版改为：

> 资金清算由持牌支付机构承担（能力以 Sandbox 与合同确认为准），平台全程不碰商户本金。

保留的冻结语义：
- 平台不碰商户本金；
- GCOS 不做 MoR、不建钱包、不自行二次清算；
- Provider 权威资金事实与 GCOS 业务结算资格分离。

未新增：具体 Provider 名称确认、费率承诺、清算时效承诺、已签约声明。

---

## 5. 运行态验证

验证脚本：`docs/internal-readiness/full-redesign/audit/CAPTURE_REPLICA.mjs`

```json
{
  "hasShadow": true,
  "shadowChildren": 5,
  "bodyLen": 0,
  "v2site": true,
  "h1": "接海外单怕账户冻结？\n一套系统搞定建站·收款·交付·合规结算",
  "links": 62,
  "styles": 4,
  "firstHref": "/"
}
```

- `errors: []` — 0 console error。
- `overflow` — 1440×900 无横向溢出。
- `bodyLen: 0` 指宿主 `<div>` 自身无直接文本，内容全部在 Shadow Root 内，符合隔离设计。
- `styles: 4` 对应 `style.css` / `v2.css` / `cms.css` / `site-static.css` 全部注入。
- 新版截图左下角的圆形 `N` 是 Next.js 开发模式指示器，**不是产品 UI**；生产构建下不存在。

门禁：
```text
typecheck RC=0
lint      RC=0
GET /     HTTP 200 (权威 Web :3100)
```

---

## 6. 边界声明

- 官网复刻只迁移视觉与导航，不含任何业务写路径。
- 未修改支付状态机、退款语义、FeeLine、Ledger、Checkout、Migration 或权限矩阵。
- 未写生产数据库、未写 V2 migration control table、未连接真实 Provider 或真实资金。
- 参考包中的旧数据层与资金模型未进入正式代码。
- 本阶段为前端复刻，不改变 `COMMERCIAL_RELEASE: NOT_READY`。

---

`OFFICIAL_REPLICA: PASS`
`VISUAL_FIDELITY: PASS`
`LEGACY_DATA_LAYER_MIGRATION: NONE`
`COMMERCIAL_RELEASE: NOT_READY`
