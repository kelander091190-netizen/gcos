# Phase 11 Open Items and External Confirmations

任务编号：`GCOS-PHASE11-AIRWALLEX-FIRST-COMMERCIAL-READINESS-001`

本清单只登记阻塞生产/商业发布或需要外部权威确认的事项。Airwallex 官方商务/合规、支付律师与税务顾问未确认前，不得将任何 `PENDING_PROVIDER_CONFIRMATION` 或 `UNVERIFIED_FROM_OFFICIAL_DOCS` 升级为已支持能力。

## A. Airwallex 官方商务/合规确认

| 编号 | 事项 | 当前状态 | 影响 |
| --- | --- | --- | --- |
| EXT-A-01 | 平台 / Connected Account 合作与商户入驻合同 | NOT_CONFIGURED | 不能创建真实商户账户 |
| EXT-A-02 | 中国大陆自然人是否可作为 Connected Account / 平台商户 | PENDING_PROVIDER_CONFIRMATION | 个人创作者准入不可承诺 |
| EXT-A-03 | 中国大陆个体工商户是否可开户、收款、Payout | PENDING_PROVIDER_CONFIRMATION | 个体商户准入不可承诺 |
| EXT-A-04 | 中国大陆有限公司可开通的主体、币种、MCC、支付方式 | PENDING_PROVIDER_CONFIRMATION | 公司主体能力不可承诺 |
| EXT-A-05 | Hosted / Embedded Onboarding 对中国大陆主体的适用性 | PENDING_PROVIDER_CONFIRMATION | 开户流程不可承诺 |
| EXT-A-06 | 数字商品 / 数字服务的批准政策 | PENDING_PROVIDER_CONFIRMATION | 商品类别与 Checkout 不可承诺 |
| EXT-A-07 | 平台佣金、商户分账、资金分配的合法获准比例 | PENDING_PROVIDER_CONFIRMATION | 不得实现或宣称分账能力 |
| EXT-A-08 | 资金暂缓 / 延迟结算 / 观察期 reserve 或类似能力 | UNVERIFIED_FROM_OFFICIAL_DOCS | 不得由 GCOS 自托管本金替代 |
| EXT-A-09 | 大陆银行卡 Payout，尤其个人银行卡 | UNVERIFIED_FROM_OFFICIAL_DOCS | 不得承诺提现 |
| EXT-A-10 | Sandbox Connected Account API 访问与测试凭证 | NOT_AVAILABLE | Sandbox 真路径未执行 |
| EXT-A-11 | Webhook 签名串精确规则与本地契约测试 | PENDING_PROVIDER_CONFIRMATION | 显式本地模式不等同官方生产验证 |
| EXT-A-12 | Reconciliation 报告字段、权威性与对账周期 | PENDING_PROVIDER_CONFIRMATION | 不可作为真实资金证据 |

## B. 法律 / 税务 / 监管

| 编号 | 事项 | 当前状态 |
| --- | --- | --- |
| EXT-L-01 | GCOS 平台商户模式下的 MoR 责任边界 | 需专业法律顾问确认 |
| EXT-L-02 | 跨境资金、分账、Payout 的合规路径 | 需专业法律顾问确认 |
| EXT-L-03 | 中国大陆个人/个体/公司主体的实名与 KYB 要求 | 需 Airwallex + 法律顾问确认 |
| EXT-L-04 | 数字商品/服务在特定地区的税务与发票责任 | 需税务顾问确认 |
| EXT-L-05 | 争议、退款、拒付责任在平台与 CA 模式下的划分 | 需合同与法律顾问确认 |

## C. 生产实施前置

| 编号 | 事项 | 当前状态 |
| --- | --- | --- |
| OPS-01 | Airwallex 生产 API 凭证与 scope | NOT_AUTHORIZED |
| OPS-02 | 生产数据库迁移执行 | NOT_AUTHORIZED |
| OPS-03 | `PROVIDER_ACCOUNT_PERSISTENCE_MODE=postgres` 在线 cutover | NOT_AUTHORIZED |
| OPS-04 | 真实 Webhook 端点 HTTPS / IP whitelist / 密钥轮换 | NOT_CONFIGURED |
| OPS-05 | 生产邮件、实名复核、工单系统 | NOT_AUTHORIZED |
| OPS-06 | 商业 MFA enforce 切换 | NOT_AUTHORIZED |
| OPS-07 | Payout / Reconciliation 真实运行态 | NOT_AUTHORIZED |

## D. 产品边界

| 编号 | 事项 | 当前状态 |
| --- | --- | --- |
| PRD-01 | 平台账号自助恢复完成端点是否纳入 MFA 恢复流程 | PENDING_PRODUCT_DECISION |
| PRD-02 | 商户后台 / 平台后台 UI 是否按 Phase 11 蓝图实施 | NOT_STARTED（Phase 11 仅蓝图） |
| PRD-03 | Ops guest 列表空数组的产品语义 | PENDING_PRODUCT_REVIEW（Phase 8 遗留） |
| PRD-04 | 其他 Provider 是否进入实施路线 | DEFERRED |

## E. 架构审计遗留（不阻塞本阶段）

详见 `SOURCE_SCALE_AND_ARCHITECTURE_AUDIT.md`：

- 默认运行态模式可见性不足（`.env.example` 未列关键开关）
- Worker 类注释滞后
- 无 RLS 表替代隔离矩阵需成文
- Migration apply-order / 多版本治理
- response/money 语义重复
- 生成产物重复副本（不删除，需单独授权）
- 静态 DI 分析边界
- 零入边脚本 / barrel

## F. 明确不做

- 不把 GCOS 内部审核升级为 Provider 授权。
- 不把 Webhook 事件升级为权威资金事实。
- 不把展示金额或业务结算资格显示为可提现余额。
- 不建立 GCOS 钱包或托管本金。
- 不在支付失败后自动切换 Provider / 收款主体。
- 不在未获授权时启用商业 MFA enforce 或连接生产 Provider。
