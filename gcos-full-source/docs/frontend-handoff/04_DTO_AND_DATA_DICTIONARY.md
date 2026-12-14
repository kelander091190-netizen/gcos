# 04 DTO 与数据字典

权威来源：当前源码中的 `apps/api/src/**/*.dto.ts`、Controller 内联 DTO 类、`infrastructure/db/*.sql` 的 `CREATE TABLE`。所有字段级记录已机器提取到：

- `evidence/DTO_FIELD_DICTIONARY.csv`：**1,911 行**，包含实体/类、字段、类型、必填、可空、含义、示例、敏感、只读、DB 字段、API 字段、权威来源、证据等级。
- `generated-types/dto-types.ts`：**85 个 TypeScript 接口**，由当前 DTO 类生成。
- `evidence/dto_classes_raw.json`、`evidence/sql_tables_raw.json`：原始提取证据。

字段含义凡源码未提供注释的，表中标记为「由 class-validator 装饰器与 TS 类型提取」或「SQL NOT NULL / DEFAULT 提取」，未凭空补写业务语义。

## 1. 版本

```text
API_CONTRACT_VERSION: GCOS-FRONTEND-HANDOFF-20261209-001
DTO_SCHEMA_VERSION: 20261209-r1
LAST_VERIFIED_AT: 2026-12-09T21:00:00+08:00
```

## 2. 实体总览（27 项）

| 实体 | 权威来源 | 关键字段 | 完整字段位置 | 敏感/只读提示 |
| --- | --- | --- | --- | --- |
| User | `auth.dto.ts` / `app_user` 表 | id, email, role, display_name, permissions | DTO_FIELD_DICTIONARY.csv | email 敏感；permissions 服务端只读 |
| Merchant | `merchant.dto.ts` / `merchant_profile` | id, tenant_id, name, status, profile | 同上 | 状态由平台侧变更 |
| MerchantEntity | `identity.dto.ts` / 0028（未执行） | id, tenant_id, entity_type, status | 同上 | 0028 未执行，列定义仅 FILE_ONLY |
| NaturalPerson | `identity.dto.ts` / 0028（未执行） | id, tenant_id, person_name, relationship | 同上 | 身份资料敏感；不得前端明文缓存 |
| Store | `store.dto.ts` / `store` 表 | id, tenant_id, slug, name, is_public | 同上 | slug 对外；tenant_id 不对外 |
| Website | `website.dto.ts` / `website` 表 | id, tenant_id, store_id, slug, status | 同上 | status: draft/published/unpublished |
| Page | `website.dto.ts` / `website_page` | id, website_id, slug, is_home, draft_blocks | 同上 | draft_blocks 不暴露给公开读者 |
| Block | `website.dto.ts` / block registry | type, v, props | 同上 | schema 由 block-registry 校验 |
| WebsiteVersion | `website_release` 表 | id, website_id, release_no, pages, immutable | 同上 | immutable=true，前端不可改 |
| Release | `website_release` / publish service | release_no, pages, theme_snapshot | 同上 | 发布发布版本不可变 |
| Product | `product.dto.ts` / `product` 表 | id, store_id, name, amount_minor, currency, status | 同上 | status: draft/active/archived |
| ProductFile | `file.dto.ts` / `product.digital_file_id` | file_id, status, scan_status, sha256 | 同上 | 文件 ID 可展示；内部 object key 不可 |
| Order | `order.dto.ts` / `customer_order` | id, order_no, status, amount_minor, currency | 同上 | order_no 对外；内部 id 不对外 |
| OrderItem | `order_item` 表 | id, order_id, product_id, quantity, snapshot | 同上 | 快照字段只读 |
| Payment | `contracts/payment.ts` / `payment_intent` | id, state, amount_minor, currency, evidence | 同上 | 冻结契约；前端不得改状态 |
| Refund | `refund.dto.ts` / `refund_request` | refund_id, order_id, status, reason, amount | 同上 | 冻结语义；金额/权益不由前端计算 |
| Fulfillment | `fulfillment.dto.ts` / `delivery_entitlement` | entitlement id, file_id, status, bridge status | 同上 | 服务履约仍 BLOCKED_MIGRATION_0043 |
| Customer | `merchant-customers` service view | buyer_email, order_count, total_amount_minor | 同上 | 租户隔离；不得跨商户读取 |
| TeamMember | `merchant-team.dto.ts` | user_id, email, role, permissions | 同上 | OWNER 受保护 |
| TeamInvitation | `merchant-team.dto.ts` | invitation_id, email, role, status, expires_at | 同上 | token 仅隔离模拟；真实邮件未发送 |
| OpsTicket | `ops.dto.ts` / `ops_ticket` | id, subject, status, assignee_id | 同上 | 权限位复用 0026 |
| Dispute | `ops.dto.ts` / `ops_dispute` | id, order_no, status, evidence | 同上 | 状态机在 `ops.constants.ts` |
| RiskEvent | `platform-risk-policy.ts` | kind, score, sla_state | 同上 | 未持久化接线 |
| FinanceApproval | `finance-governance.dto.ts` / ops_idempotency_request | application_id, period, action, status | 同上 | 无专用表；不移动资金 |
| PeriodLock | `finance-governance.dto.ts` / ops_idempotency_request | period, state, locked_at, locked_by | 同上 | 单调状态；解锁 E2E 未闭合 |
| Notification | `ops_notification` / notification-api | id, status, subject, created_at | 同上 | Outbox 投递多为 NOOP/隔离 |
| ProviderTransaction | `provider_transaction_binding` / provider.dto.ts | id, provider_ref, status, amount | 同上 | 真实 Provider 未接入 |

## 3. 字段标注约定

- **是否必填**：DTO 中无 `@IsOptional()` 且 TS 字段非 `?` 视为必填；数据库列无 `NULL` 视为 NOT NULL。
- **是否可为空**：`@IsOptional()` / `?` / SQL 可空。
- **是否敏感**：字段名含 `email / password / token / secret / credential / digest / phone / address` 的自动标记。敏感字段不得写入 localStorage，不应出现在日志或 URL。
- **是否只读**：后端生成 ID、时间戳、权限集合、不可变发布版本等标记只读；前端不得作为提交事实来源。
- **对应 API 字段**：采用同源字段名；若响应使用 snake_case（如 `order_no`）而 DTO 使用 camelCase，以实际接口响应为准，不要自行转换业务含义。

## 4. 示例值

字段字典中的“示例值”列在源码未提供示例时使用字段名占位，并在证据等级列说明来源。**不得把这些占位值当作真实业务样例**；真实请求/响应样例见 `examples/key-request-response.json`。

## 5. 未完成结构

- `public.identity_entity`、`gcos_buyer_order_resolve_internal`、`gcos_buyer_fulfillment_view` 在隔离库不存在。
- 团队邀请、财务审批、Period Lock 当前复用 `ops_idempotency_request` append-only 事件存储，没有专用业务表。
- RiskEvent 没有持久化 Repository/API 完整路径。
- ClamAV 扫描结果表结构存在，但真实扫描运行态 BLOCKED。
