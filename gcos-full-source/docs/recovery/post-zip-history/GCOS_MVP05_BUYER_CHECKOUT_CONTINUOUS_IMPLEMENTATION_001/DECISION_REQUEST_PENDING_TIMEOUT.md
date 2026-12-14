# Decision Request — D-4 Checkout `pending` 超时窗口冻结

**任务编号：** `GCOS-MVP05-BUYER-CHECKOUT-CONTINUOUS-IMPLEMENTATION-001`
**来源决策：** D-4（APPROVED — A，采用列明参数）；`FOUNDER_DECISIONS_FINAL.md` §3.2
**状态：** `PENDING FOUNDER DECISION — 本文件不构成任何数值已获批准的声明`
**生成背景：** S4 源码实现遇到 D-4 中唯一未冻结的业务参数。

---

## 1. 事实陈述

1. 创始人书面批准 D-4 推荐 A 及其列明参数：`checkout_attempt`、fingerprint、同 key 同 fingerprint 返回首结果、同 key 不同 fingerprint 返回 409、重放不返回明文 token、已验证重签。
2. 同一书面回复**没有**给出 `pending` 超时窗口的具体分钟数。
3. `FOUNDER_DECISIONS_FINAL.md` §3.2 明确：该数值未冻结；S4 必须先列候选值与风险，取得单独书面冻结；实现者不得自行选择后声称已获批准。
4. 本任务冻结归档 §4 同样规定：`checkout_attempt` 以 fail-closed 实现，缺少显式超时配置时过期回收拒绝执行。

因此，S4 实现**未**选择任何分钟数；`checkout-attempt.ts` 对缺失/非法 `pendingTimeoutMs` 直接 fail-closed，返回 `CHECKOUT_PENDING_TIMEOUT_UNFROZEN`。

## 2. 需要创始人裁决的唯一问题

> `checkout_attempt` 在 `pending` 状态下，允许同 fingerprint 自动续做的窗口应为多少分钟？

该数值必须书面冻结后才能启用 pending 自动续做；在此之前，pending 请求只能返回 fail-closed 决策错误或进入人工恢复流程。

## 3. 候选值与风险分析（供裁决，非推荐即批准）

| 候选 | 业务含义 | 收益 | 风险 |
|---|---|---|---|
| 5 分钟 | 覆盖典型网络重试与短暂客户端超时 | 尽快自动恢复；资金占用窗口短 | Provider/网络抖动超过 5 分钟即 abandoned，需人工恢复率上升 |
| 15 分钟 | 覆盖中等长度中断 | 恢复率与资金占用平衡 | 崩溃窗口内订单未落地的时间较长 |
| 30 分钟 | 与 Quote TTL（30min，0013:142 冻结）对齐 | 语义一致，运营易理解 | 与 Quote 同时过期，边界复杂；pending 可能跨越 Quote 过期点 |
| 60 分钟 | 覆盖较长维护窗口 | 人工介入最少 | 长时间占用 fingerprint 幂等键；客户等待体验差；争议期长 |
| 不设自动续做（始终人工恢复） | pending 只能显式恢复 | 最保守；无隐式重试 | 所有中断均需运营介入，转化率受损 |

补充事实：
- Quote TTL 冻结为 30 分钟（`0013_quote_fee.sql` `quote_ttl_chk`）；本任务**未**授权重开 0013。
- DR-004 重放语义保持不裁决（D-10）；不同 key 指向已消费 Quote 的行为不因本裁决改变。
- 支付 Provider 接入未授权；W5–W7（支付/entitlement）不在本次窗口裁决范围。

## 4. 实现影响

- 已实现：`checkout-attempt.ts` 纯状态机，`pending` 无显式 `pendingTimeoutMs` 时 fail-closed；`0019_checkout_attempt.sql` 仅存 `expires_at`，无默认值、无定时回收。
- 裁决后只需在 Checkout 服务装配处注入被冻结的分钟数；**无需**改状态机、Migration 或冻结文件。
- 若裁决为“不设自动续做”，保持现状即合规。

## 5. 冻结格式建议

请创始人以如下形式书面冻结（择一）：

```text
D-4 PENDING TIMEOUT FROZEN: <N> 分钟
```
或
```text
D-4 PENDING AUTO-RESUME: DISABLED（始终人工恢复）
```

## 6. 停止声明

```text
STATUS: PENDING FOUNDER DECISION
S4 PENDING AUTO-RESUME: DISABLED UNTIL FROZEN
DEFAULT TIMEOUT VALUE IN SOURCE: NONE
S6–S8: NOT AUTHORIZED
COMMERCIAL RELEASE: NOT READY
```
