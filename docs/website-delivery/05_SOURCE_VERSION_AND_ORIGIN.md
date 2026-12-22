# 05 — 官网源码版本与来源判定

- 任务：`GCOS-OFFICIAL-WEBSITE-SOURCE-EXPORT-AND-REVIEW-001`
- 判定人：team-lead（只读源码核验，2026-12-14）
- 结论：**当前正式官网 = `apps/web/src/app/(marketing)` React 路由组；
  `apps/web/public/official/` = 早期视觉复刻实验遗留的静态演示副本，非当前官网，不纳入交付。**

## 1. 候选版本

权威工作区内发现两套"官网形态"的代码，必须判定谁是现行版本：

| 候选 | 位置 | 形态 |
|---|---|---|
| A | `apps/web/src/app/(marketing)/**` | Next.js App Router React 页面 + Tailwind |
| B | `apps/web/public/official/index.html` + 4 CSS + 1 JS + logo | 纯静态 HTML/CSS 副本 |

## 2. 判定证据（均经只读核验）

1. **现行入口在 A**：`apps/web/src/app/(marketing)/page.tsx` 文件头注释明确写"GCOS 官网首页"，
   并声明路由契约仅 `/ /login /register /help /help/faq /contact /legal/{doc}`。这是当前首页实现。
2. **B 的注入机制已不存在**：早期 full-redesign 阶段报告
   （`docs/internal-readiness/full-redesign/deliverables/04_OFFICIAL_REPLICA_COMPARISON_REPORT.md`）
   记载 B 通过 `apps/web/src/components/official-site-replica.tsx` 以 Shadow DOM 注入，根 `app/page.tsx`
   曾渲染该组件。当前源码核验：
   - `OfficialSiteReplica` 组件：全仓 0 命中（不存在）；
   - 根 `app/page.tsx`：不存在；
   - 因此 B 无任何代码引用，是孤立的遗留静态资源。
3. **时间戳**：`(marketing)/page.tsx` 修改于 2026-12-11 02:33，`public/official/index.html` 为 2026-12-08 04:11。
   A 更新，符合"新 UI 合入后以 A 为正式官网"的演进顺序（新版 ConsoleShell/Tailwind 前端已整体替换旧 UI）。
4. **B 带演示/复刻标记**：`index.html` 根节点含 `data-gcos-official-replica="true"` 与 `data-demo="true"`；
   引用 14 个 `.html` 页面（`about.html`/`pricing.html`/`insights.html` 等），但该目录仅 7 个文件，
   这些链接目标均不存在——是复刻快照，不是可运行站点。
5. **B 存在合规风险文案**：早期报告记载其原版含"资金由香港持牌金融机构空中云汇清算"等表述，
   与 GCOS 当前 Provider 事实状态（能力待确认、合同未闭合、`COMMERCIAL_RELEASE: NOT_READY`）冲突，
   新版复刻曾做过合规适配。当前 B 快照仍为演示性质，不宜作为正式官网对外源码交付。

## 3. 其他候选（排除）

- 根目录 `GCOS_Website_Runnable_20261125.zip`（SHA `87a2c15d…`）：2026-11-25 的可运行包，
  属历史分发压缩包，任务书明确禁止作为当前正式源码。
- `docs/internal-readiness/new-ui-backend-integration/retired-old-ui-src/`：已归档的旧 UI 源码，非现行。

## 4. 首页与路由/导航一致性

- `(marketing)/page.tsx` 的首屏 CTA 指向 `/register`、`/#flow`，"了解如何使用"锚点 `#flow` 在本页存在；
  "体验可视化编辑器"指向 `/dashboard/website/editor`（属商户后台路由，非官网范围，
  在独立官网构建中为跨应用链接，审查时按此理解）。
- `SiteHeader` / `SiteFooter` 提供全站导航与页脚链接，路由均在官网契约内或为锚点/外链。
- 未发现未完成页面：7 条路由均有实际实现文件。

## 5. 版本信息

| 项 | 值 |
|---|---|
| 官网框架版本 | Next.js 15.5.29 / React 19.3.1 / Tailwind 3.4.19 |
| 权威工作区版本 | `0.1.0-m1a1`（根 package.json）与官网独立包 `1.0.0` |
| 交付源码快照日期 | 2026-12-14（从 E 源权威工作区现态整理） |
| 商业状态 | `COMMERCIAL_RELEASE: NOT_READY`（官网为演示展示，不影响该结论） |

## 6. 结论

交付对象锁定为候选 A（`(marketing)` React 路由组及其依赖）。候选 B 与历史 zip、归档旧 UI 一律排除，
不作为正式官网源码，不进入本次 GitHub 交付。
