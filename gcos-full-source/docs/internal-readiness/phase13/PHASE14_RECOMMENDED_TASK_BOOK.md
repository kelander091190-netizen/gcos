# Phase 14 Recommended Task Book

任务编号（建议）：`GCOS-PHASE14-COMMERCIAL-READINESS-AND-GOVERNANCE-001`  
前置：Phase 13 `PASS_WITH_GAPS`  
性质：推荐任务书，不是已批准执行令。

## 1. 建议目标

在 Phase 13 核心商业运营能力基础上，优先关闭“外部事实、资金治理、持久化切换、W3 深度设计决策”四类阻塞。仍不把内部验收通过等同于商业发布就绪。

```text
PROVIDER_FACT_CLOSURE:       NOT_READY
FUNDS_GOVERNANCE:            NOT_READY
PERSISTENCE_CUTOVER:         NOT_READY
W3_ADVANCED_DESIGN:          PASS_WITH_GAPS
COMMERCIAL_RELEASE:          NOT_READY
```

## 2. 工作流 A · Provider 事实与资金治理

- 仅在创始人单独批准且取得 Sandbox 凭证后，验证 Provider capability matrix 十项能力，逐项把 `PENDING_PROVIDER_CONFIRMATION` 改为有证据的状态。
- 建立 Provider retrieve/webhook/reconciliation 三方事实校验，签名、金额、币种、账户一致性失败时 fail-closed。
- 结算中心七状态中的 Provider Funds 与 Payout 只能由已验证 Provider 事实写入；GCOS 内部 ledger 仅作观察。
- 不建 GCOS 钱包、不托管本金、不自行二次清算；Payout 执行能力单独授权。

## 3. 工作流 B · KYB/KYC、法律与税务

- 真实身份资料、KYB/KYC、税务服务、退款/争议法律口径均需独立授权与法律审查。
- 现有内部模拟审核不得升级为真实审核结论。
- 生产邮件、短信、工单与外部通知渠道需授权后才可启用。

## 4. 工作流 C · 持久化与任务治理

- 在隔离 PG16 中补齐 Ops 列表/详情/状态流转的 PG 读路径，消除 postgres 模式下新建行不可见问题。
- 通知 enqueue 常规路径切至 PG outbox，并验证业务写入与 outbox 同事务、失败回滚、Worker fencing 与死信重试。
- 在线模式切换前验证调用路径、事务、故障恢复和兼容性；禁止非原子双写冒充原子性。
- 建立“默认单测 vs 真实集成 gate”双报告，skipped 测试必须说明依赖与影响。

## 5. 工作流 D · W3 高级设计决策

- 在共享 PageDoc/schemaVersion 内设计 Layout 独立 schema 与版本化，禁止新建 W3-only Layout 引擎。
- Data Binding 表达式需白名单、capability 声明、权限校验与 Schema 校验；禁止任意 SQL、服务端函数或脚本。
- 模板市场、自定义域名、DNS/SSL、多语言、CDN 策略分别单列授权。
- 自由画布/绝对定位必须先完成响应式兼容与可访问性决策，不得牺牲公开页面质量。

## 6. 工作流 E · 验收与客户就绪

- 补齐 authenticated merchant/platform 浏览器 E2E 测试账号与脚本，覆盖真实用户操作路径。
- 建立视觉回归基线：创作者作品集、数字商品商店、数字服务工作室、品牌落地页的桌面/平板/手机截图。
- 商业 MFA enforce 切换需单独授权，不得在内部平台默认开启。
- 真实资金、真实 Provider、生产数据库与云部署仍需独立授权。

## 7. 不在 Phase 14 默认范围

- 任何生产环境变更。
- 未授权第三方 Provider、KYC/KYB、税务、邮件/短信/支付服务。
- 修改 PAY-SM、Checkout、Refund、FeeLine、Financial Ledger 冻结语义。
- 删除历史备份、冻结文件或生成产物副本。

## 8. 验收与备份

继续遵循 `GCOS-INFRA-DUAL-AREA-BACKUP-POLICY-004`：普通文档只增量同步 CURRENT；实际代码变更才创建新的 `--code-change --no-prune` 完整备份，并验证 CRC 与恢复样本。
