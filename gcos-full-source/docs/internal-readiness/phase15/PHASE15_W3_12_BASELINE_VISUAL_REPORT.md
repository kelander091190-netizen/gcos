# Phase 15 W3 四类模板 × 三种断点视觉报告

工作包：`P0-B`  
结论：`PASS_WITH_GAPS`

## 1. 数据集

四个站点均通过真实 API 在隔离环境创建 store、website、draft 与 publish；内容全部为虚构 seed，无真实创作者或客户资料。

| 模板 | slug | 公开路径 | 块数 | 发布 |
| --- | --- | --- | --- | --- |
| portfolio | `p15-portfolio` | `/w/p15-portfolio` | 4 | PASS |
| digital_store | `p15-digital-store` | `/w/p15-digital-store` | 4 | PASS |
| service_studio | `p15-service-studio` | `/w/p15-service-studio` | 4 | PASS |
| brand_landing | `p15-brand-landing` | `/w/p15-brand-landing` | 4 | PASS |

每个 seed 均记录 `seed_sha256`，通过 `runtime/P15_W3_SEED.evidence.json` 锚定。

## 2. 断点与捕获

| 断点 | 视口 | 捕获数 |
| --- | --- | --- |
| desktop | 1440×900 | 4 |
| tablet | 768×1024 | 4 |
| mobile | 390×844 | 4 |

汇总：4 模板 × 3 断点 = 12 组截图。机器检查记录每张 PNG 的 SHA-256、视口、块数、交互元素数、DOM 宽度与 console error。

最终结果：

```text
PASS
captures=12
overflow=0
console_errors=0
```

## 3. 人工复核与缺陷闭合

首次捕获时人工复核发现 W3 注册块类型（section/grid/call_to_action 等）显示为“未知区块类型”。根因是共享渲染器只实现了 legacy 16 类；已在 P0-C 中扩展单一 renderer 并新增覆盖测试，随后重新捕获全部 12 组基线。

人工复核记录：

- 初始抽样 4 张，覆盖 portfolio / digital_store / service_studio / brand_landing。
- 修复后复核结果 PASS。
- 最终 monorepo build 与 Web 服务重启后再次复跑 12/12 PASS，并抽样复核 `portfolio-desktop.png` 与 `digital_store-mobile.png`，均无未知块、重叠、裁切或横向溢出。

## 4. 差距

- 完整键盘 tab-order 审计未执行；已记录为 Gap。
- 视觉策略以 DOM 指标 + 人工评审 + PNG SHA-256 为主，未采用严格像素级自动 diff；动态内容已由虚构静态 seed 排除，但不等同于全像素回归。

## 5. 判定

```text
W3_VISUAL_QUALITY: PASS_WITH_GAPS
```

证据：`runtime/P15_W3_SEED.evidence.json`、`runtime/P15_W3_VISUAL_12.evidence.json`、`runtime/P15_W3_HUMAN_REVIEW.json`、`runtime/w3-12-baseline/*.png`。
