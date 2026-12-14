# Phase 19A — Win11 参考项目设计映射

来源：`C:/Users/Administrator/Desktop/GCOS-Win11一键启动包/gcos/`（已解压，逐文件读取）。
原则：只迁移视觉 / 信息架构 / 交互模式；**不迁移**旧项目 React 18/Vite 技术栈、演示数据、钱包、分账、资金语义或旧业务规则。
正式栈保持 Next.js 15 / React 19 / NestJS / PostgreSQL。

## 1. 逐项映射

| # | 参考文件 / 页面 | 参考设计特点 | 正式项目对应页面 | 迁移实现位置 | 未采用 / 限制说明 |
|---|---|---|---|---|---|
| R1 | `site/assets/v2.css` `.v2-site` / `.gradient-text` | 紫蓝单主色（#4B32C3→#6D4DF6→#8B6CFF 渐变）、白底大留白、渐变标题 | 官网 `/`、`/zh`、`/help`、`/contact` | 既有 `app/globals.css` `--brand:#8b6cff` 与官网 Hero；Phase19A 复用同一 `--brand` token 于 `--brand-50` 强调 | 官网已成熟，无需重写；仅统一到既有 token |
| R2 | `site/assets/v2.css` `.v2-nav` | 粘性顶部导航（sticky + backdrop blur + 68px 高度）、主导航/登录/CTA 分区 | 官网全站、`/dashboard`、`/platform` 顶栏 | 既有 `.topbar{position:sticky;top:0}`、三套 Shell；Phase19A `p19a-intro` 保持同节奏 | 后台顶栏高度按既有 64px，不改布局 |
| R3 | `site/assets/v2.css` `.v2-sec-h` / `.v2-section` | 章节标题 760px 内容宽、92px 垂直节奏、`clamp(28px,3.4vw,42px)` 标题 | 官网营销页 | 既有 `OfficialSiteReplica` / `marketing-site` 已实现 | Phase19A 不动官网，避免回归 |
| R4 | `site/assets/cms.css` `.cb-*` 组件族 | 卡片、网格、图库、FAQ、CTA 的一致组件语言 | 官网、帮助中心 | 既有 `.ui-card` / `.card` / `.ui-badge` / `.ui-empty` 组件族（109 个 `ui-*` 类） | Phase19A **复用**既有组件族，新增 `p19a-*` 只补首屏密度，不另起第二套 |
| R5 | `site/index.html` 导航「产品·方案与定价·最新动态·关于我们·开发者文件」 | 官网信息架构与多语言（中/英/日/繁/韩） | `/`、`/[locale]`、`/help`、`/contact`、`/legal` | 既有 `OfficialSiteReplica` + `locale-switcher` | 多语言营销页沿用，非本阶段范围 |
| R6 | `dist/assets/index-*.css` + `src/styles.css` 仪表板 | Creator OS 仪表板：侧栏工作域分组、统计卡、列表-详情模式、统一卡片表面 | 商户 `/dashboard/*`、平台 `/platform/*` | 既有 `merchant-shell.tsx`（八工作域）/ `platform-shell.tsx`（十工作域）；Phase19A 将治理页统一为 `WorkspaceIntro` + `WorkspaceOverview` + 卡片表格 | 平台与商户保持**不同**工作域组织，不互相复制 |
| R7 | 参考项目仪表板统计卡（`.metric-card` 风格） | 顶部 KPI 卡 + 详情列表的两层信息结构 | 平台治理页（商品/店铺/商户/订单/风险/审计） | Phase19A 新增 `WorkspaceOverview`（`p19a-overview` / `p19a-kpi`），数据全部来自真实接口现有字段 | 不虚构指标；无真实数据源的页（如 Observation）不新增 KPI |
| R8 | 参考项目空态 / 引导样式 | 空列表需说明原因与下一步，而非裸「暂无」 | 平台治理页专业空态 | Phase19A 新增 `WorkspaceEmpty` + `WorkspaceGuide`（`p19a-empty` / `p19a-guide`） | 未开放能力明确标注，不伪装可用 |
| R9 | `site/assets/v2.css` `.v2-link:hover{gap}` 等微交互 |  hover 位移、按压动效、焦点环 | 全站按钮/链接 | 既有 `--ease` / `--duration-*` / `--focus-ring` token；Phase19A 新类复用既有 token | 不引入新动画库 |
| R10 | `site/en|ja|zh-TW|ko/*` 多语言页面 | 语言切换与内容降级（中文为权威文本） | `/[locale]/*` | 既有 `locale-switcher.tsx` | Phase19A 不改 i18n 逻辑 |

## 2. 未迁移项（明确边界）

- 旧项目 `server/lib/airwallex.mjs`、`routes/airwallex.mjs`、`server/data/gcos.db`：涉及钱包 / 收单 / 资金语义，**不迁移**。GCOS 硬边界：不做 MoR、不托管本金、不建钱包、不自行二次清算。
- 旧项目 `seed-data.mjs` 演示金额与订单：不迁移、不作为正式数据。
- 旧项目 React 18 + Vite 构建：不迁移；正式栈 Next.js 15 / React 19 保持不变。
- `GCOS网站全页面截图_20261208.zip`：仍不存在（Downloads / Desktop / 工作区均无同名文件）。不假称完成逐页目标设计对照；Phase 19A 使用**真实浏览器新截图**（`screenshots/BASELINE` 与 `screenshots/FINAL`）作为验收证据。

## 3. 迁移结论

本阶段成功迁移 R6/R7/R8 三项「运营后台信息组织」设计原则到正式项目：以真实数据驱动的首屏 KPI + 卡片化列表 + 专业空态 + 任务引导，统一商户与平台后台的视觉语言但保留各自工作域结构。R1–R5/R9/R10 由 Phase 19 及更早阶段已实现，本阶段核对一致、未重复改造。
