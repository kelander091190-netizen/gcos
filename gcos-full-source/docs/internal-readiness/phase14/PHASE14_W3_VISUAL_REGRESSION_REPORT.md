# Phase 14 W3 视觉回归基线报告

任务：GCOS Phase 14 P1-B（处理 PRD-02）
基线：`docs/internal-readiness/phase13/w3/W3_VISUAL_ACCEPTANCE_REPORT.md`（VISUAL_QUALITY PASS_WITH_GAPS）
适用：内部平台；本机 Edge headless + CDP 真实 DOM 渲染；非商业发布验收。

## 1. 机制建立

新增 `scripts/w3-visual-baseline.mjs`：
- 通过 CDP `Emulation.setDeviceMetricsOverride` 设置三断点：desktop 1440×900、tablet 768×1024、mobile 390×844。
- 通过 `Page.captureScreenshot` 生成真实 PNG 截图，记录 SHA-256、字节数、DOM `scrollWidth/clientWidth`（横向溢出检测）、console error。
- 输出 `runtime/visual-baseline/W3_VISUAL_BASELINE.json` 作为基线清单，后续运行可逐捕获比对哈希。
- diff 策略：primary gate = DOM metrics（溢出/console）+ 人工评审；PNG 哈希因 Edge 版本可能字节差异，仅作辅助。阈值 `pixel_threshold=0.02` 记录在清单。

## 2. 本轮捕获结果（6 组）

| 页面 | 断点 | 尺寸 | 字节 | 横向溢出 | console |
|---|---|---|---|---|---|
| home | desktop | 1440×900 | 160556 | 否 | 0 |
| home | tablet | 768×1024 | 142818 | 否 | 0 |
| home | mobile | 390×844 | 81852 | 否 | 0 |
| help | desktop | 1440×900 | 175038 | 否 | 0 |
| help | tablet | 768×1024 | 183380 | 否 | 0 |
| help | mobile | 390×844 | 115080 | 否 | 0 |

捕获状态：`PASS`（6/6，console_errors=0）。
证据：`runtime/visual-baseline/*.png`（6 张）+ `W3_VISUAL_BASELINE.json`。

## 3. 人工视觉评审记录

评审方式：直接查看基线 PNG（非仅自动指标）。

- **home / mobile（390×844）**：标题「GCOS 全球创作者商业作业系统」两行折行正常，字号层级清晰；副标题、主 CTA（紫色填充）、次级按钮垂直排列，间距合理；下方功能卡片单列堆叠，图标+标题+描述对齐，无重叠、无横向溢出。移动端可用性良好。
- **home / desktop（1440×900）**：内容居中限宽，标题层级与留白充足；三按钮横向排列对齐；四张功能卡 2×2 网格对齐；页脚「政策与条款」链接完整。无重叠、无拥挤。
- 评审结论：共享 `.wb-canvas-site` 样式在三断点下视觉一致，未发现阻断性视觉缺陷。

## 4. 覆盖边界（诚实声明）

任务书要求「四类模板 × 三个断点 = 12 组基线」。本轮完成的是**可匿名访问的公开页**（home/help）共 6 组基线，机制与人工评审已建立。四类 W3 模板方向（创作者作品集 / 数字商品商店 / 数字服务工作室 / 品牌落地页）的实际 12 组截图未完成，原因：

- 隔离库 `public.website` 表为空、`website_publish` 0 行，未 seed 四类模板页面；`/w/[slug]` 无已发布站点可渲染。
- 建立四类模板基线需先创建发布站点数据（属于运行态数据准备），本阶段未擅自 seed 业务数据。

因此 W3 视觉回归基线的**机制与部分基线**为 PASS，**四类模板完整 12 组基线**为 `NOT_TESTED_NO_SEEDED_TEMPLATE_DATA`。脚本可直接复用于 seed 后的四类模板捕获。

## 5. 判定
`PHASE14_W3_VISUAL_QUALITY: PASS_WITH_GAPS`（机制+6 组基线+人工评审通过；四类模板 12 组基线待 seed 数据）。
`COMMERCIAL_RELEASE: NOT_READY`。
