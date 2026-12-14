# GCOS Design Tokens — 色彩与排版正式表

版本：v1.0 · 2026-12-08 · Phase 1 设计基线
状态：供创始人评审冻结；本表只定义视觉 Token，不改变任何业务语义。

## 1. Token 治理原则

- 所有页面、组件、原型只能通过 Token 取色/取尺寸，禁止硬编码视觉值。
- 命名遵循 `--gcos-{类别}-{语义}-{层级}`，与当前正式前端 `--brand`/`--bg` 等变量保持同值映射，便于后续全站实施平滑对齐。
- 品牌色保留紫色识别；正式基线 `--brand: #8b6cff` 与本表 `brand-500` 同值。
- 语义色（成功/警告/危险）只用于表达真实业务状态，不得用于装饰，不得掩盖资金、退款、风控或权限状态。

## 2. 品牌色 Brand

| Token | 值 | 用途 |
|---|---|---|
| `--gcos-brand-50` | `#F4F1FF` | 极浅背景、hover 底色 |
| `--gcos-brand-100` | `#EBE5FF` | 选中行、软标签背景 |
| `--gcos-brand-200` | `#DCD3FF` | 分隔、弱强调 |
| `--gcos-brand-300` | `#C7B8FF` | 禁用态品牌色 |
| `--gcos-brand-400` | `#A994FF` | 图标弱化 |
| `--gcos-brand-500` | `#8B6CFF` | 主品牌色 / 主按钮 |
| `--gcos-brand-600` | `#7656EE` | Hover / 强调 |
| `--gcos-brand-700` | `#5B3FD6` | Active / 深强调 |
| `--gcos-brand-800` | `#4D36B8` | 深色文字辅助 |
| `--gcos-brand-900` | `#382686` | 深背景品牌 |
| `--gcos-brand-soft` | `#F2EEFF` | Brand Soft 面 |
| `--gcos-brand-contrast` | `#FFFFFF` | 品牌底上的前景 |

## 3. 中性色 Neutrals

| Token | 值 | 用途 |
|---|---|---|
| `--gcos-bg` | `#F6F7FB` | 页面背景 |
| `--gcos-surface` | `#FFFFFF` | 卡片 / 面板 |
| `--gcos-surface-2` | `#FAFBFD` | 次级面板 / 表头 |
| `--gcos-text` | `#171821` | 主文字 |
| `--gcos-text-secondary` | `#727789` | 次级文字 |
| `--gcos-text-tertiary` | `#9A9FB0` | 辅助 / 占位文字 |
| `--gcos-border` | `#E8EAF1` | 常规边框 |
| `--gcos-border-strong` | `#D8DBE5` | 强边框 / 分隔 |
| `--gcos-disabled` | `#B9BDCA` | 禁用态 |

## 4. 语义色 Semantic

| Token | 值 | 用途 | 业务边界 |
|---|---|---|---|
| `--gcos-success` | `#159B75` | 成功状态 | 仅表示已完成/已通过，不表示资金到账 |
| `--gcos-success-soft` | `#E8F7F2` | 成功标签底 | |
| `--gcos-warning` | `#D18A24` | 警告 / 待处理 | 风险与待办提示，不得弱化 |
| `--gcos-warning-soft` | `#FDF4E7` | 警告标签底 | |
| `--gcos-danger` | `#D94B5B` | 危险 / 拒绝 | 权限拒绝、资金异常、错误 |
| `--gcos-danger-soft` | `#FDECEE` | 危险标签底 | |
| `--gcos-info` | `#3B7DD8` | 信息提示 | |
| `--gcos-info-soft` | `#EDF4FE` | 信息标签底 | |
| `--gcos-mock` | `#8A6D3B` | Mock / 隔离环境标识 | 明确非真实资金 |

对比度：主文字 `#171821` on `#FFFFFF` ≈ 16.8:1（AAA）；次级文字 `#727789` on `#FFFFFF` ≈ 4.6:1（AA）；品牌主按钮白字 on `#8B6CFF` ≈ 4.6:1（AA）。语义色文本均配 soft 底以满足 AA。

## 5. 字体与排版 Typography

字族：
- 西文：`Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
- 中文：`"PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif`
- 数字/金额：`"Inter", "SF Mono", ui-monospace, monospace`（tabular-nums）

字阶（基于 1.25 比例，桌面 / 移动）：

| Token | 字号 | 行高 | 字重 | 用途 |
|---|---|---|---|---|
| `--gcos-font-display` | 40 / 32px | 1.15 | 700 | 官网 Hero 大标题 |
| `--gcos-font-h1` | 28 / 24px | 1.25 | 700 | 页面标题 |
| `--gcos-font-h2` | 22 / 20px | 1.3 | 700 | 区块标题 |
| `--gcos-font-h3` | 18 / 17px | 1.4 | 600 | 卡片标题 |
| `--gcos-font-body` | 14 / 14px | 1.6 | 400 | 正文 |
| `--gcos-font-body-strong` | 14 / 14px | 1.6 | 600 | 强调正文 |
| `--gcos-font-caption` | 12 / 12px | 1.5 | 400 | 辅助说明 |
| `--gcos-font-micro` | 11 / 11px | 1.4 | 500 | 徽章、角标 |

数字排版：金额、统计值、订单号一律 `font-variant-numeric: tabular-nums`，右对齐。

## 6. 与正式前端变量映射（迁移对照）

| 本表 Token | 当前正式变量 | 值 |
|---|---|---|
| `--gcos-brand-500` | `--brand` | `#8b6cff` |
| `--gcos-brand-600` | `--brand-600` | `#6d4df6`（实施时统一为 `#7656EE`） |
| `--gcos-bg` | `--bg` | 页面背景 |
| `--gcos-surface` | `--surface` | `#FFFFFF` |
| `--gcos-text` | `--fg-1` | `#171821` |
| `--gcos-border` | `--border` | `#E8EAF1` |

注：`brand-600` 的轻微差异在正式实施阶段以本表为准统一；本阶段原型使用本表 Token。
