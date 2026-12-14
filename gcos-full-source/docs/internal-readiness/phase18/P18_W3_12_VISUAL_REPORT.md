# Phase 18 W3 四类模板 × 三种断点视觉报告

工作包：`P18-D`  
结论：`PASS_WITH_GAPS`

## 1. 数据集与捕获方式

沿用 Phase 15 虚构隔离 seed：`runtime/P18_W3_SEED.evidence.json`，四个已发布站点均为虚构品牌，无真实创作者或客户资料。使用 Edge headless + CDP 在真实 Web 服务上逐张截图，记录视口、DOM 指标、块数、交互元素数、console error 与 PNG SHA-256。

| 模板 | 公开路径 | seed 来源 |
| --- | --- | --- |
| portfolio | `/w/p15-portfolio` | P15-FICTIONAL-001 |
| digital_store | `/w/p15-digital-store` | P15-FICTIONAL-001 |
| service_studio | `/w/p15-service-studio` | P15-FICTIONAL-001 |
| brand_landing | `/w/p15-brand-landing` | P15-FICTIONAL-001 |

断点：desktop 1440×900、tablet 768×1024、mobile 390×844。4 × 3 = 12 组截图全部落盘于 `runtime/w3-12-baseline/`。

## 2. 机器检查最终结果

```text
PASS
captures=12
overflow=0
console_errors=0
```

全部 12 组 `scrollWidth <= clientWidth + 2`，每页至少 5 个 `.wb-block`；没有空页或未知区块类型。

## 3. 人工复核

12 张 PNG 均经人工查看，结果见 `runtime/P18_W3_HUMAN_REVIEW.json`。四类模板在三断点下均保持可读单列/居中布局，未见文字重叠、裁切、图片破损、横向溢出或未知区块标记。左下角黑色 `N` 为 Next.js 本地开发指示器，不属于发布站点内容，不作为产品缺陷。

首次捕获发现 22 条 React `key` 警告。原因是 P18-B 向共享渲染器传递 `selectedIds` 后，递归/顶层 `map` 直接调用函数且缺少稳定 key。修复方式为在唯一 `BlockNodeRenderer` 外层使用带 key 的 `Fragment`，不新增第二套渲染引擎；typecheck 通过后重新捕获 12/12 PASS、console error 0。

## 4. 差距

- 完整人工 tab-order 走查尚未覆盖编辑器的全部面板；本阶段已完成五个弹窗的统一焦点陷阱与画布快捷键静态回归。
- 视觉门槛为 DOM 指标 + 人工评审 + PNG SHA-256，不是严格像素级自动 diff。

## 5. 判定

```text
W3_VISUAL_QUALITY: PASS_WITH_GAPS
```

证据：`runtime/P18_W3_SEED.evidence.json`、`runtime/P18_W3_VISUAL_12.mjs`、`runtime/P18_W3_VISUAL_12.evidence.json`、`runtime/P18_W3_HUMAN_REVIEW.json`、`runtime/w3-12-baseline/*.png`。
