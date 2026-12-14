# GCOS Design System v1.0

版本：v1.0 · 2026-12-08 · Phase 1 设计基线
定位：Global Commerce Console 全球商业基础设施平台
原则：统一、现代、国际化、高级 SaaS 质感；专业金融与风险管理界面。

> 本文件是设计规范的唯一索引。Token 数值以 `GCOS_COLOR_TYPOGRAPHY_TOKENS.md` 为准；页面/组件/交互/响应式细则见同目录其他文档。所有规范使用虚构演示数据，不表达真实资金或运营事实。

## 1. 设计支柱

1. **统一**：一套 Token 贯穿官网、商户后台、平台后台、买家店铺、W3 编辑器，禁止页面各自为政。
2. **清晰层级**：页面标题 → 区块标题 → 卡片 → 正文 → 辅助，五级信息层级，只读一眼即知重点。
3. **专业可信**：金融/风控信息用精确数字、状态徽章、来源标注；Mock/隔离状态必须显式暴露。
4. **克制反馈**：所有可交互元素有 hover/focus/active/pressed 反馈；禁止装饰性无行为按钮。
5. **全端一致**：桌面/平板/移动共享语义与组件，布局响应式重排而非功能删减。

## 2. 十八项设计体系清单

| # | 体系 | 规范摘要 | 详见 |
|---|---|---|---|
| 1 | 色彩系统 | 品牌 10 阶 + 中性 9 阶 + 语义 8 色，Token 化 | Tokens §2-4 |
| 2 | 字体和排版 | Inter/苹方，8 级字阶，数字 tabular-nums | Tokens §5 |
| 3 | 间距系统 | 4px 基准，space-1..12 = 4/8/12/16/20/24/32/40/48/64/80/96 | 本文 §3 |
| 4 | 圆角和阴影 | radius 8/12/16/24；shadow-sm/md/lg/focus | 本文 §4 |
| 5 | 图标规范 | 线性 1.6px、20px 网格、语义色不单独表意 | 本文 §5 |
| 6 | 按钮体系 | primary/secondary/ghost/danger/text 五类 × 三尺寸 | Catalog §6 |
| 7 | 输入框和表单 | label/help/error 三段式，focus ring，必填标识 | Catalog §7 |
| 8 | 卡片 | 标题/内容/操作三段，hover 抬升，可点击态明确 | Catalog §8 |
| 9 | 表格 | 表头/行/单元格/操作列，排序选中批量，粘滞表头 | Catalog §9 |
| 10 | 状态徽章 | neutral/success/warning/danger/info/brand 六色，带点/不带点 | Catalog §10 |
| 11 | 弹窗和抽屉 | Modal 居中 560px、Drawer 右侧 420px，焦点陷阱+Escape | Interaction §5 |
| 12 | Toast 和通知 | 四语义 Toast 顶部居中 4s，通知中心分 scope | Catalog §12 |
| 13 | Skeleton Loading | 形状骨架+微光，布局不跳动，最少 300ms | Interaction §6 |
| 14 | Empty State | 图标+说明+主操作，禁止纯空白 | Catalog §14 |
| 15 | Error State | 错误码+可读说明+重试，不隐藏异常 | Catalog §15 |
| 16 | Permission Denied State | 明确缺失权限标识+返回入口，不得视觉隐藏 | Catalog §16 |
| 17 | 响应式断点 | ≥1200 / 768-1199 / <768，容器与导航重排 | Responsive |
| 18 | 键盘焦点与无障碍 | :focus-visible 2px 品牌环、Tab 顺序、aria、prefers-reduced-motion | 本文 §6 |

## 3. 间距系统 Spacing

基准 4px。`--gcos-space-1=4px`、`2=8`、`3=12`、`4=16`、`5=20`、`6=24`、`8=32`、`10=40`、`12=48`、`16=64`、`20=80`、`24=96`。
- 卡片内边距：桌面 `space-6`(24)，移动 `space-4`(16)。
- 区块间距：`space-8`(32)；页面上下留白 `space-10`(40)。
- 表格单元格：`px-4 py-3`（16/12）。
- 表单项间距：`space-5`(20)。

## 4. 圆角与阴影

| Token | 值 | 用途 |
|---|---|---|
| `--gcos-radius-sm` | 8px | 徽章 / 小标签 |
| `--gcos-radius-md` | 12px | 按钮 / 输入框 |
| `--gcos-radius-lg` | 16px | 卡片 / 面板 |
| `--gcos-radius-xl` | 24px | Modal / 大容器 |
| `--gcos-shadow-sm` | `0 1px 2px rgba(23,24,33,.04)` | 静态卡片 |
| `--gcos-shadow-md` | `0 4px 16px rgba(23,24,33,.06)` | hover 卡片 / 下拉 |
| `--gcos-shadow-lg` | `0 12px 40px rgba(23,24,33,.12)` | Modal / Drawer |
| `--gcos-shadow-focus` | `0 0 0 3px rgba(139,108,255,.18)` | 键盘焦点 |

## 5. 图标规范

- 线性图标，描边 1.6px，视图盒 24px，实际 20px（导航 18px，徽章内 14px）。
- 颜色继承前景；语义只能由文字/徽章承担，不得仅靠图标颜色表意。
- 按钮内图标与文字间距 `space-2`(8px)。
- 参考包 lucide 图标集可作为视觉形态参考，但原型使用内联 SVG，不引入业务代码。

## 6. 键盘焦点与无障碍

- 所有可交互元素必须有 `:focus-visible` 2px 品牌色 outline + 2px offset。
- Tab 顺序遵循 DOM 视觉顺序；Modal/Drawer 打开时焦点进入并在内部循环，Escape 关闭后焦点归还触发元素。
- 表格操作、筛选、Tabs、树节点提供键盘等价操作。
- 图标按钮必须有 `aria-label`；状态徽章有可读文本；图片有 alt。
- 尊重 `prefers-reduced-motion: reduce`，关闭动画。
- 对比度达到 WCAG AA（正文 ≥4.5:1，大字 ≥3:1）。

## 7. 禁止事项（设计阶段红线）

- 不得把 Mock/演示数据标记为真实运营或真实资金。
- 不得为视觉整齐隐藏权限错误、风控告警、资金状态、系统异常。
- 不得设计只有外观、无定义行为的按钮/菜单/交互。
- 不得引入参考包 `store.ts`/`seed.ts` 的 localStorage 业务数据层。
- 不得改变 PRD 冻结的资金、退款、Ledger、Checkout、FeeLine 语义。
