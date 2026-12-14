# Phase 15 缺口登记册

状态口径：`CLOSED` 仅表示本阶段验收关闭；不推导商业发布就绪。

| ID | 类别 | 缺口 / 事项 | 状态 | 证据 | 后续动作 / 授权 |
| --- | --- | --- | --- | --- | --- |
| GAP-15-01 | 数据治理 | V2 控制表不完整：4 项 `APPLIED_CURRENT_BASELINE_MISSING`，15 项 `FILE_ONLY_CONTROL_ABSENT` | OPEN | `PHASE15_V2_MIGRATION_CONTROL_RECONCILIATION_REPORT.md` | 需创始人另行授权后按受控流程补齐；本阶段只读 |
| GAP-15-02 | W3 产品 | 多选块、块组合/分组、受控自由定位未形成完整产品级交互验收 | OPEN | `PHASE15_W3_PRODUCT_COMPLETION_REPORT.md` | 下一阶段 W3 专项；不得引入第二套引擎 |
| GAP-15-03 | W3 可访问性 | 完整键盘 tab-order 审计未执行 | OPEN | `runtime/P15_W3_HUMAN_REVIEW.json` | 下一阶段补审；当前只记录交互元素数与真实 DOM 元素 |
| GAP-15-04 | W3 视觉 | 严格像素级自动 diff 未启用，采用 DOM 指标 + PNG SHA-256 + 人工评审 | ACCEPTED_WITH_GAP | `PHASE15_W3_12_BASELINE_VISUAL_REPORT.md` | 如需要可后续加基线 diff；当前不构成失败 |
| GAP-15-05 | 用户验收 | Phase 14 的 authenticated 浏览器验收为 `NOT_TESTED_NO_ISOLATED_CREDENTIALS` | CLOSED | `PHASE15_AUTHENTICATED_BROWSER_ACCEPTANCE_REPORT.md` | 已用隔离虚构账号完成 5/5 PASS |
| GAP-15-06 | 持久化 | postgres 模式创建的行无法通过 Ops 列表/详情读取，重启后不可见 | CLOSED | `PHASE15_PERSISTENCE_MODE_TRANSITION_VALIDATION_REPORT.md` | 已按模式路由到 PG 只读视图并强制 scope 过滤 |
| GAP-15-07 | 持久化 | PRE_COMMIT 故障注入首次未触发（固定 subject 导致 idempotency replay） | CLOSED | 同上 | 已改为唯一 subject；硬杀前后业务行数一致 |
| GAP-15-08 | 运行模式 | 生产 `memory → postgres` cutover 未授权 | OPEN | `PHASE15_PERSISTENCE_MODE_TRANSITION_VALIDATION_REPORT.md` | 需新授权；禁止非原子双写冒充原子性 |
| GAP-15-09 | 安全 | 商业 MFA `enforce` 未授权；生产邮件/实名复核/工单未启用 | OPEN | `PHASE15_SECURITY_REGRESSION_REPORT.md` | 保持 `shadow`，不得自行切换 |
| GAP-15-10 | 商业外部依赖 | Provider 合同/Sandbox、KYC/KYB、法律税务、真实 Webhook/对账未闭合 | OPEN | `PHASE15_FINAL_REPORT.md` | 保持 `COMMERCIAL_RELEASE: NOT_READY` |

## 关闭判定

```text
PHASE15_GAPS: OPEN_EXTERNAL_AND_CONTROL_GAPS_REMAIN
COMMERCIAL_RELEASE: NOT_READY
```

不得将内部测试 PASS、虚构账号 E2E PASS 或隔离 PG16 验证 PASS 解释为商业发布 READY。
