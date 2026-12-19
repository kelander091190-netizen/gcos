# Phase 12 Recommended Task Book

任务编号（建议）：`GCOS-PHASE12-AIRWALLEX-SANDBOX-AND-CONTRACT-CLOSURE-001`  
前置：Phase 11 `PASS_WITH_GAPS`  
性质：仅在获得新的明确授权后启动；本文件是推荐任务书，不是已批准执行令。

## 1. Phase 12 目标

在 Airwallex 官方合同/沙箱条件明确后，把 Phase 11 的 fail-closed 集成基础推进到**可验证的 Sandbox 契约闭环**，但仍不连接生产资金。

建议最终判定项：

```text
AIRWALLEX_SANDBOX_CONTRACT: PASS_WITH_GAPS / PASS
PROVIDER_WEBHOOK_AUTHORITY: PASS_WITH_GAPS
FUNDS_AND_PAYOUT_MODEL: PASS_WITH_GAPS
UI_UX_IMPLEMENTATION_READINESS: PASS_WITH_GAPS
COMMERCIAL_RELEASE: NOT_READY
```

## 2. 启动前置

必须同时满足：

1. 创始人明确授权 Phase 12 范围与预算。
2. Airwallex 客户经理提供 Sandbox Client ID / API key / webhook secret（仅 Sandbox）。
3. 书面确认至少一条可测试 corridor、主体类型、币种与支付方式。
4. Webhook 精确签名串规则已由官方文档或官方支持确认。
5. 不混用生产凭证；生产凭证一律不接受。

若任一前置未满足，只执行只读资料与代码准备，不宣称 Sandbox PASS。

## 3. 工作流 A：Airwallex Sandbox 契约

- 执行 Provider 身份认证（Sandbox only）。
- 验证 Client ID / API key / scopes / token 生命周期。
- 测试 Connected Account 创建或官方仿真 API。
- 测试 Hosted / Embedded Onboarding（若主体与地区获准）。
- 用真实 Sandbox 事件验证 `x-timestamp` / `x-signature` 验签、重放保护、乱序事件。
- 实现 retrieve 补偿：Webhook 事件触发后必须以 Provider retrieve 取权威状态。
- 保留所有失败路径证据，不得删除失败记录。

## 4. 工作流 B：资金与 Payout 能力确认

- 关闭 EXT-A-07 / EXT-A-08 / EXT-A-09：分账比例、延迟结算、大陆个人卡 Payout。
- 若 Airwallex 不支持合法暂缓/延迟结算，不得由 GCOS 自托管本金替代；输出合规替代路径给创始人。
- 把 Provider 权威状态、GCOS 业务结算资格、展示信息三层模型落到结算中心 API 契约。
- 不改 PAY-SM、Checkout、Refund、FeeLine、Financial Ledger。

## 5. 工作流 C：Provider 绑定与交易快照

- 在真实交易创建路径接入 `resolveForNewTransaction`，强制快照 `provider_transaction_binding`。
- 退款 / 拒付 / Payout / 对账只回查原交易绑定。
- 增加自动路由的明确禁止测试：支付失败、超时、restricted 均不得切换 Provider。
- 完成 Postgres 模式在线 cutover 的风险评估与授权；未授权前保持 memory 默认。

## 6. 工作流 D：UI/UX 实施准备

按 `GCOS_UI_UX_REDESIGN_BLUEPRINT.md` 先做设计系统 token 与结算中心原型，不做全站一次性改版：

1. 统一 Design Tokens 与基础组件库。
2. 商户后台结算中心七状态视图。
3. 平台后台 Provider 绑定与风险操作可视化。
4. 买家端 Checkout 费用分栏与品牌层次。
5. 每步做可访问性与响应式验收。

## 7. 工作流 E：可靠性与治理

- 完成平台账号自助恢复边界的产品裁决（PRD-01）。
- 将 `.env.example` 补齐关键运行开关与默认模式说明。
- 建立无 RLS 表替代隔离矩阵，覆盖 0031/0035/0036。
- 制定 Migration apply-order 与多版本治理规范。
- 不删除生成产物重复副本；仅在单独授权后处理。

## 8. 备份与验收

任何代码修改前：

- `<BACKUP_ROOT>` 正式备份
- `--code-change --no-prune`
- CRC PASS + 恢复样本 12/12

集中验收：

- typecheck / lint / test / build
- `verify:baseline`
- `verify:migration-ledger`
- 安全回归
- 冻结守卫哈希
- 敏感信息扫描
- Sandbox 运行态证据索引（若 Sandbox 已授权）

## 9. 不在 Phase 12 授权范围

- 生产 Airwallex API
- 真实商户账户 / KYB 提交
- 真实资金、退款、结算、Payout
- 生产数据库迁移
- 生产部署
- 商业 MFA enforce
- 第二 Provider 完整集成
- 删除历史备份或冻结文件
