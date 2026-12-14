# GCOS M0-01 · 04 数据模型与 ERD

> 主键统一 ULID（Crockford Base32, CHAR(26)）；时间 UTC timestamptz；业务实体软删除 `deleted_at/deleted_by`；订单/支付/退款/账本/争议/审计禁止硬删除，禁止 ON DELETE CASCADE 删除历史。多租户实体均带 `tenant_id` 且受 RLS 保护。

## 1. 核心 ERD（域分组）

```
【身份与租户域】
  User ──< Session ──< MFAFactor
  User ──< Membership >── Tenant ──< Invitation
  Tenant ──< OrgStatusEvent      Tenant ──< AuditEvent

【商户与店铺域】
  Tenant ──1─ MerchantProfile ──< OnboardingApplication ──< KYCReference
  MerchantProfile ──< CategoryAccess
  Tenant ──1─ Store (active) ──< StoreDomain ──< StoreTheme ──< StorePage ──< StoreVersion

【商品与目录域】
  Store ──< Product ──< ProductVersion ──< PriceOption
  ProductVersion ──< ProductFile(→ObjectAsset) ──< FormSchema ──< FormField

【结账域】
  Store ──< Cart ──< CartLine(→ProductVersion)
  Cart ──1─ Quote ──< QuoteLine ──1─ FxSnapshot(可选)
  Quote ──1─ CheckoutSession(guest/buyer)

【订单与履约域】
  Quote ──1─ Order ──< OrderItem(→ProductVersion 快照) ──< OrderStateHistory
  Order ──< Fulfillment ──< FulfillmentMilestone   Order ──< OrderMessage
  Order ──< Delivery(→ObjectAsset) ──< DownloadGrant

【费用与支付域】
  Order ──< FeeLine(buyer_fee/merchant_commission/provider_fee/tax)
  FeePolicy(版本) ──< FeeLine  Order ──1─ PaymentIntent ──< ProviderEvent(inbox)
  PaymentIntent ──< RefundRequest ──< RefundAllocation   Order ──< DisputeCase ──< DisputeEvidence

【财务域】
  LedgerEntry(append-only) ──< ReversalEntry
  RevenueRecognition(buyer_fee/commission/saas/resource 分离)
  ReconciliationBatch ──< ReconciliationCase ──< MatchLine

【订阅/计量域】
  Tenant ──< Subscription ──< SubscriptionInvoice ──< Entitlement
  Plan ──< Entitlement  UsageEvent ──< UsageQuota ──< UsageInvoice

【文件域】
  ObjectAsset ──1─ UploadGrant ──1─ ScanResult   ObjectAsset ──< Delivery(→Order)

【平台治理域】
  Country ──< CountryPolicy ──< FeeDisclosurePolicy ──< TaxRule
  Provider ──1─ ProviderCapability(registry) ──< EvidenceRef
  MarketLaunchRecord(→Country/Corridor)
  FeatureFlag  PolicyVersion  AdminRole  SecurityEvent  Incident  BackupRecord  DLQJob

【运营与内容域】
  NotificationTemplate ──< NotificationLog   NotificationPreference
  SupportTicket ──< TicketMessage ──< SupportAccessGrant
  CmsPage ──< CmsBlock ──< LocalizedContent(JSONB)
  AnalyticsEvent  MerchantReport  PlatformReport  TrustCase(→投诉/证据/裁决)
```

## 2. 关键实体字段（节选，完整字段以 migration 为准）

### 2.1 Tenant / Membership / User
| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | CHAR(26) ULID | 主键 |
| owner_user_id | CHAR(26) | Owner（变更走 maker-checker） |
| status | enum | active / suspended / closed |
| deleted_at/deleted_by | timestamptz/ULID | 软删除 |
| Membership.tenant_id/user_id/role | FK/enum | 服务端授权根，唯一约束(tenant_id,user_id) |

### 2.2 Store / ProductVersion（不可变快照）
| 字段 | 说明 |
| --- | --- |
| Store.tenant_id | active store 每 tenant 唯一（partial unique index） |
| Store.slug | 规范化小写 ASCII 3–40；保留词拒绝；软删 90 天冷却 |
| Store.domain_status | active/degraded（DNS/TLS 降级，不降 HTTP） |
| ProductVersion.version | 不可变版本号；订单引用它，不反查当前商品 |
| ProductVersion.form_schema_version | 委托表单快照 |
| ProductVersion.content | JSONB 多语言（en / zh-Hant…） |

### 2.3 Quote / Order（冻结快照）
| 字段 | 说明 |
| --- | --- |
| Quote.id / expires_at / hash | 不可变；一 Quote 只转一张有效订单（唯一约束） |
| Quote.line_items | 版本、名称、选项、单价、数量快照 |
| Quote.fee_snapshot | buyer_fee / commission / provider_fee / tax 分项 |
| Quote.fx_snapshot | rate/rate_source/quoted_at/expires_at/rounding_delta/quote_hash |
| Quote.policy_versions | fee/category/tax/terms 版本 |
| Order.order_status/payment_status/fulfillment_status/refund_status/dispute_status | 五状态分离 |
| Order.transaction_currency / amounts | minor units 或 Decimal；历史不重算 |
| OrderStateHistory | from/to/event/actor/timestamp/reason（审计） |

### 2.4 Payment / Refund / Dispute
| 字段 | 说明 |
| --- | --- |
| PaymentIntent.id / order_id / amount / currency | 创建后金额币种不可变 |
| PaymentIntent.idempotency_key | 唯一；重复请求不重复扣款 |
| PaymentIntent.provider_ref | A=mock ref；B=provider transaction ref（仅官方映射） |
| PaymentIntent.state | 见 06 支付状态机 |
| ProviderEvent.external_event_id | 唯一去重；raw_payload_hash；signature_result |
| RefundRequest / RefundAllocation | 累计退款 ≤ captured；原币种原通道；幂等 |
| DisputeCase.deadline/owner/evidence_checklist | 拒付证据与截止日 |

### 2.5 Ledger / Finance（append-only）
| 字段 | 说明 |
| --- | --- |
| LedgerEntry.id / type / amount_minor / currency | append-only；更正用 ReversalEntry |
| LedgerEntry.source_ref | 关联 order/payment/refund/settlement |
| RevenueLine.category | buyer_fee / merchant_commission / saas / resource（四类独立） |
| ReconciliationCase | 预期 vs 实得差额、source refs、owner、SLA、关闭证据 |

### 2.6 Provider Capability Registry（见 08 详表）
| 字段 | 说明 |
| --- | --- |
| ProviderCapability.approval_status | NOT_REVIEWED…APPROVED_LIVE_LIMITED/SUSPENDED/REVOKED |
| scope.* | 国家/商户类型/币种/支付方式/生效版本 |
| capabilities | payment_create/fee_allocation/connected_account/refund/dispute/payout/reserve/negative_balance/settlement_report |
| evidence_refs | 文档 ID/SHA256/URL/received_at（缺失即 NOT_EXPOSED/NOT_APPROVED） |
| live_enabled | 默认 false；未批准禁止调用 Live endpoint |

## 3. 索引、约束与数据治理

| 规则 | 实现 |
| --- | --- |
| 主键 | ULID CHAR(26)，不暴露自增序号；ULID 不作授权凭证 |
| 唯一约束 | active store per tenant、Membership(tenant,user)、Quote→Order、idempotency_key、external_event_id 用 partial unique index |
| 软删除 | 可恢复业务实体用 deleted_at；slug 释放由策略任务执行 |
| 禁止硬删 | 财务/订单/支付/退款/争议/审计实体；无 ON DELETE CASCADE |
| 金额精度 | integer minor units 或 Decimal；basis points + half-up；币种小数位从 ISO 4217 registry 读 |
| i18n | 固定列 + localized_content JSONB；fallback en；结构化字段不用 JSONB |
| RLS | 所有含 tenant_id 的表启用 RLS，应用与数据库双校验 |
| 保留 | 非财务站内通知 180 天归档；财务/安全/争议按审计保留；证据文件不可变 |

## 4. 迁移与回滚原则

- 每次 migration 可审查、向后兼容、带回滚/补偿；生产迁移需备份检查。
- 新增字段用可空 + 回填；删除走弃用周期；财务字段变更需版本化并保留历史快照。
- 恢复后校验：借贷平衡、订单/支付事件关联、对象 checksum、租户隔离（见 10_TEST_STRATEGY）。
