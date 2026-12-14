# PHASE33 架构报告 — 支付、资金观察、平台收费与订阅商业运营基础设施

TASK_ID: `GCOS-PHASE33-PAYMENTS-FUNDS-SUBSCRIPTIONS-001`
DESIGN_ID: `GCOS-PHASE33-ARCHITECTURE-DESIGN-001`
状态: 交付文档（与真实源码一致；模拟能力如实标注）

## 1. 架构定位

Phase33 在既有 GCOS NestJS 模块化单体上做**增量实施**，不引入微服务，不推倒重建。目标是把支付、资金观察、费用、退款、争议、订阅、对账组织成清晰边界的商业运营基础设施，同时严格保持：

- GCOS 是 SaaS 基础设施，不是 Marketplace；
- 不默认成为 MoR，不持有商户本金，不建钱包/可提现余额，不二清；
- 资金模块只做交易观察、费用计算、状态记录、对账与审计；
- Mock/Sandbox 与真实能力严格区分，真实 Provider/资金/生产均未授权。

## 2. 逻辑架构（两组中心 + 统一核心）

```text
        TRANSACTION OPS                    SUBSCRIPTION OPS
     (Payment/Refund/Dispute/           (Plan/Subscription/Billing/
      Fee/Observation/Recon)             Entitlement)
              |                                  |
              +------------- PAYMENT CORE -------+
                    (冻结 PAY-SM / fact.to 唯一出口)
                              |
              +---------------+---------------+
              |               |               |
          Payment         Fee Engine      Provider Layer
              |               |               |
              +---------------+---------------+
                              |
                    Event / Webhook / Inbox
                              |
                    Transactional Outbox
                              |
                    BullMQ / Workers
                              |
                    PostgreSQL 16 / RLS
                              |
                    Audit / Observability
```

## 3. 领域边界与单一职责

| 领域 | 主责 | 边界纪律 |
|---|---|---|
| Payment Core | A | 冻结 PAY-SM；`fact.to` 唯一状态出口；唯一履约入口；Controller 不得直接改支付状态 |
| Provider | B | 统一 Adapter 接口；能力声明必须源于配置/资料；LIVE 一律拒绝；错误分类不泄漏敏感响应 |
| Financial Ops | C | 费用规则版本化 + 快照不可变；资金观察 ≠ 钱包；对账差异不通过改 DB 消除 |
| Subscription | D | 复用 Payment Core，不建第二套支付状态机；权益后端最终判定；续费幂等 |
| Frontend | E | 前端不判支付成功、不算最终金额、不绕过权益；状态与事实标注清晰 |
| DB/Security/QA | F | Migration 审查 + RLS/FORCE + 双 GUC；gcos_app 无 BYPASSRLS；独立审计与交付验证 |

## 4. 支付状态与业务状态分离

四套状态独立，通过领域事件协调，不互相覆盖：

- Payment Status（冻结 PAY-SM）
- Order Status（Phase32 订单投影）
- Fulfillment Status（`fact.to` 唯一出口）
- Refund Status（独立退款状态机）

禁止：Webhook Controller / Payment Worker / 前端新增履约启动路径。支付成功不等于商户已到账；退款批准不等于 Provider 已退款。

## 5. Provider 体系

- ProviderRegistry 只注册明确配置的 Adapter；`getAdapter` 对 `environment === 'LIVE'` 直接拒绝（Phase11 既有，保留）。
- CapabilityDescriptor 声明能力状态：ENABLED / DISABLED / NOT_CONFIGURED / PENDING_PROVIDER_CONFIRMATION / RESTRICTED / UNSUPPORTED_BY_PROVIDER / UNKNOWN。
- 真实 Provider（Airwallex 等）保持 PENDING_PROVIDER_CONFIRMATION / LIVE DISABLED；本阶段新增 Mock/Sandbox Adapter 带 `authoritative: false`、`mode: 'MOCK'`。
- Webhook：原始事件接收 → 验签 → 重放/去重 → 业务引用校验 → PAY-SM → Outbox → Worker。Provider Webhook 不得直接改订单/订阅/履约数据。

## 6. 费用引擎

- 规则类型：PERCENT / FIXED / FIXED_PLUS_PERCENT；按 region/currency/businessType/plan 匹配；含生效/失效时间、version、approvalRef。
- 历史交易使用费用快照，规则变更不回溯。
- 2% 仅目标参考，必须配置传入，禁止硬编码默认费率；真实收费未授权。
- 金额整数 minor + 精确计算，禁止浮点；显式币种。

## 7. 资金观察

- 只读投影，追加式观察记录，带事实标签：`OBSERVATION_ONLY` / `SIMULATED_MOCK_ONLY` / `UNVERIFIED`。
- 不展示 GCOS 钱包余额/可提现余额/自营账户/自主划转/未经 Provider 确认的到账或提现。
- 预计结算金额必须标注来源、计算方式与非最终性质；不同币种不直接相加。

## 8. 订阅与权益

- 订阅状态机在 Phase33 扩展：TRIALING/ACTIVE/PAST_DUE/GRACE_PERIOD/PAUSED/RENEWING/EXPIRED/CANCELED 及合法转换。
- 续费基于 billingPeriodKey + 事件幂等键，防止重复续费与重复发权益。
- 权益由后端 Entitlement Service 最终判定，前端只展示；覆盖网站/页面/商品/存储/数字交付/W3/模板/分析/团队等。
- 保持 `INTERNAL_SIMULATION` 标注；订阅账单支付复用 Payment Core。

## 9. 对账

- 三方匹配：Provider 交易标识 > GCOS 支付关联 > 订单/账单关联 > 金额币种 > 时间辅助。
- 差异分类：内部有/Provider 无、Provider 有/内部无、金额/币种不一致、重复交易、退款/费用/结算状态不一致、长期未知。
- 人工调整必须有权限、原因、原值/调整值、操作者、时间、审计事件；高风险走 Step-up/Maker-checker；禁止删差异记录。

## 10. 异步与可靠性

- 复用 Outbox + BullMQ；任务幂等键、重试、退避、死信、状态追踪、失败告警、重复事件防护、重启恢复。
- 关键支付/退款/订阅结果不得仅存 Redis 或进程内存。
- 对 Phase31/32 InMemory 遗留：核对对本阶段影响；在线 cutover 未授权，保留 PASS_WITH_GAPS。

## 11. 安全与租户隔离

- 所有租户数据带 tenant_id，适用表 ENABLE + FORCE RLS，复用 gcos_tenant_id() 与 withTenant()，双 GUC fail-closed。
- gcos_app 无 BYPASSRLS；跨租户查询数据库层阻断。
- Provider Secret / Webhook Secret / 完整凭据不明文存储、不进日志；支付接口幂等；Webhook 防重放防伪造。
- 后台权限服务端校验；高风险复用 Step-up / Maker-checker / 权限矩阵。

## 12. 冻结边界复核

冻结三文件执行前后 sha256sum 未变（见 `investigation/00_BASELINE_VERIFICATION.md`）。未改 payment.ts/webhook.ts/amount.ts、0006/0013/0014/finalize 签名、intent 白名单、退款语义、W3 引擎；未建第二套支付系统/状态机/履约入口/钱包。
