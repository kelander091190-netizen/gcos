# GCOS M1-A2-α · T-A1-01 DTO 欄位與來源文件追溯表

> 狀態：**T-A1-01 交付物**（創始人已批准 T-A1-01，狀態 APPROVED；其餘任務 NOT AUTHORIZED）。本文逐項追溯每個 DTO 欄位至 PRD v2.2 需求 ID 與凍結文件，**不要求新增契約與整份 M0 OpenAPI 骨架 diff 為空**（創始人「開始前必須修正」第 2 點）。
>
> 凍結文件 SHA-256 見 `GCOS_M0_BASELINE_MANIFEST.md`；本輪未修改 `docs/07_OPENAPI_P0.yaml` 或任何凍結檔。
>
> 約束：無 Refund DTO / Refund API；無 Payment API 實作；無 Mock Provider 實作；無 Webhook 處理流程；無真實 Secret；external_event_id 全局唯一口徑不變（Mock 用 `mock_` 前綴）。

---

## 1. 追溯來源代號

| 代號 | 來源 | 類型 |
| --- | --- | --- |
| PRD-PAY-002 | `01_PRD/...v2.2.md` PAY-002 Mock Provider | 需求 |
| PRD-PAY-004 | 同 PAY-004 Payment Intent 生命週期 | 需求 |
| PRD-PAY-005 | 同 PAY-005 支付創建冪等與金額校驗 | 需求 |
| PRD-PAY-006 | 同 PAY-006 Webhook 驗簽與重放保護 | 需求 |
| D04 | `docs/04_DATA_MODEL_ERD.md` | 凍結設計 |
| D06 | `docs/06_STATE_MACHINES.md` | 凍結設計 |
| D07 | `docs/07_OPENAPI_P0.yaml`（M0 骨架） | 凍結契約 |
| D08 | `docs/08_PROVIDER_CAPABILITY_MAPPING.md` | 凍結設計 |
| D14 | `docs/14_DATA_AND_EVENT_FLOW.md` | 凍結設計 |
| PLAN | `docs/M1A2_ENGINEERING_PLAN.md`（v2） | 已批准方案 |

---

## 2. Response / Error 契約（`response.ts`）

| 欄位 / 型別 | 定義 | 來源 | 說明 |
| --- | --- | --- | --- |
| `OkEnvelope.ok` / `.data` / `.request_id` | interface | D07 responses.Ok；shared/response.ts（M1-A.1） | 與 M1-A.1 运行时 envelope 逐字一致，確保 filter 相容 |
| `ERROR_CODES`（15 值） | const tuple | D07 schemas.Error.enum（13 值）+ shared/response.ts 既有 VALIDATION_ERROR/INTERNAL_ERROR | **未新增任何錯誤碼**；`REFUND_NOT_ALLOWED` 為 D07 既有值，僅機械保留，不代表退款 API 獲批 |
| `ErrorCode` | type | 同上 | — |
| `ErrorEnvelope.error.{code,message,request_id,retryable,details?}` | interface | D07 schemas.Error；shared/response.ts | 欄位逐字沿用凍結 envelope |

## 3. PaymentIntent DTO（`payment.ts`）

| 欄位 / 型別 | 來源 | 追溯說明 |
| --- | --- | --- |
| `Ulid` | D04 §3；D07 TenantId pattern | Crockford Base32，26 字元；不作授權憑證 |
| `CurrencyCode` | D07 Money.currency | `^[A-Z]{3}$` ISO 4217 |
| `PAYMENT_STATES`（14 值） | D06 §2；PRD-PAY-004 | created/requires_payment/requires_action/processing/succeeded/failed/cancelled/expired/unknown_review/needs_review/refund_pending/refunded/partially_refunded/disputed 全部來自凍結文件；refund_*/disputed/partially_refunded/requires_action 僅詞彙保留，PLAN §6.3 明確不實作其轉換 |
| `PaymentState` | 同上 | — |
| `MoneyMinorDto.amount_minor` | D07 Money（int64）；D04 §3；PRD FEE-004；D-01 | integer minor units；禁止 IEEE-754。**D-01 邊界**：TS `number` 僅精確至 2^53-1，輸入須經 `validateAmountMinor()`（safe integer / ≥0 / ≤MAX_SAFE_INTEGER），超限用既有 `VALIDATION_ERROR` 拒絕；OpenAPI 標 `minimum:0`/`maximum:9007199254740991`。為 Mock 階段契約限制，非完整 int64 支援；方案 B 待正式上線前重審 |
| `MoneyMinorDto.currency` | D07 Money.currency | — |
| `PaymentContextDto.tenant_id` | D04 §1/§3；D07 TenantId | 服務端解析，RLS 上下文 |
| `PaymentContextDto.payment_context_id` | PLAN §5.2 | 測試 Fixture ID（test_only） |
| `PaymentContextDto.order_id` | PLAN §5.2 | logical reference，無 FK；非正式 Order 模組依賴 |
| `PaymentContextDto.amount_minor` / `currency` / `transaction_currency` | PRD-PAY-004；D07 Money；INV-12（四幣種分離） | 定價/扣款幣種分離 |
| `PaymentContextDto.quote_snapshot_hash` | PLAN §5.2；D04 §2.3 | 不可變報價快照引用 |
| `PaymentContextDto.idempotency_key` | PRD-PAY-004/005；D07 IdempotencyKey；D14 §4.1 E-03 | 冪等 |
| `PaymentContextDto.is_test` / `provider_mode` | PLAN §2.1/§5.1 | mock 標記；A 路徑 |
| `PaymentIntentDto.id` | D04 §2.4；PRD-PAY-004 | ULID |
| `PaymentIntentDto.tenant_id` | D04 §1 | RLS |
| `PaymentIntentDto.order_id` | PLAN §5.2 | logical ref |
| `PaymentIntentDto.state` | D06 §2；PRD-PAY-004 | 支付狀態 |
| `PaymentIntentDto.amount_minor` / `currency` / `transaction_currency` | PRD-PAY-004/005；D07 Money | 金額/幣種 |
| `PaymentIntentDto.idempotency_key` | PRD-PAY-005；D14 §4.1 | 冪等 |
| `PaymentIntentDto.provider_ref` | D04 §2.4；PRD-PAY-004 | A=mock ref（`mock_` 前綴） |
| `PaymentIntentDto.provider_mode` / `is_test` | PLAN §2.1/§5.1 | Mock 隔離標記 |
| `PaymentIntentDto.created_at` / `updated_at` / `expires_at` | D04 §2.4；PRD-PAY-004（支付有效期）；PRD-PAY-005 | 時間；expired 情境 |

## 4. Webhook DTO（`webhook.ts`）

| 欄位 / 型別 | 來源 | 追溯說明 |
| --- | --- | --- |
| `WEBHOOK_EVENT_TYPES`（E-03/E-04/E-05） | D14 §4.1 | 支付子集事件；**E-06/E-07 退款事件未宣告**（DR-M1A2-002 OPEN） |
| `WebhookEventType` | 同上 | — |
| `SIGNATURE_RESULTS`（VALID/INVALID/UNVERIFIED） | D04 §2.4（僅欄位名）；PRD-PAY-006（語意） | **候選值（OPEN-M1A2-02），未凍結**：凍結檔未逐字定義此枚舉；保留為 provisional，不得視為已批准 |
| `WEBHOOK_PROCESS_STATES`（RECEIVED/PROCESSING/PROCESSED/FAILED/DEAD_LETTER） | **原追溯 D14 §3.9 已修正（錯誤）**；OPEN-M1A2-02 | **候選值（OPEN-M1A2-02），未凍結**：D14 §3.9 定義的是 `consumer_receipt` 狀態（4 值），**非 provider_event**；DEAD_LETTER 僅來自 DLQ 機制（D14 §3.7 / PRD-PAY-006），為待決定隔離狀態。不得複製 consumer_receipt 枚舉到 provider_event；枚舉值本輪不變，最終選擇待批准 |
| `WebhookEventDto.external_event_id` | PRD-PAY-006（provider_event_id）；D14 §4.1；PLAN §7.3 | 全局唯一口徑不變；Mock 用 `mock_` 前綴 |
| `WebhookEventDto.event_type` / `schema_version` | D14 §4.1 | 事件型別 / schema 版本相容 |
| `WebhookEventDto.occurred_at` / `received_at` | D04 §2.4；PRD-PAY-006 | 事件時間 / 接收時間（亂序不按接收時間覆蓋） |
| `WebhookEventDto.signature_result` | D04 §2.4；PRD-PAY-006 | 驗簽 |
| `WebhookEventDto.provider_mode` / `is_test` | PLAN §5.1 | Mock 標記 |
| `WebhookEventDto.payload` | PRD-PAY-006（raw payload 脫敏/加密） | 原始 payload |
| `ProviderEventRecordDto.id` / `tenant_id` | D04 §2.4；D04 §1 | 外部 Webhook 持久化紀錄 |
| `ProviderEventRecordDto.external_event_id` | D04 §2.4（唯一）；PRD-PAY-006 | 去重 |
| `ProviderEventRecordDto.event_type` / `signature_result` / `process_state` | D14 §4.1；D04 §2.4；PLAN §7.2 | 事件紀錄狀態 |
| `ProviderEventRecordDto.raw_payload_hash` | D04 §2.4 | payload hash |
| `ProviderEventRecordDto.occurred_at` / `received_at` / `is_test` | D04 §2.4；PLAN §7.2 | — |
| `WebhookAckDto.ok` / `external_event_id` / `request_id` / `accepted_for_async_processing` | PRD-PAY-006（persist then fast ACK）；D14 §3.8 | ACK 僅代表已持久化，不代表業務完成 |

---

## 5. OpenAPI 3.1 契約（`openapi.m1a2.yaml`）

- 獨立檔案，不修改 `docs/07_OPENAPI_P0.yaml`；`paths: {}`（T-A1-01 未授權任何端點）。
- 所有 schema 帶 `x-trace` 欄位指向上表來源。
- 未宣告：Refund schema / API、Payment API 端點、Mock Provider 行為、Webhook handler、Live/B 路徑端點。

---

## 6. 未解決問題

1. **DR-M1A2-002（OPEN）**：退款 DTO/API/表/事件均未建立；`ERROR_CODES` 中 `REFUND_NOT_ALLOWED` 僅為 D07 既有錯誤碼機械保留，非退款獲批。
2. **OPEN-M1A2-01（OPEN）**：external_event_id 唯一範圍（全局 vs `(provider_id, external_event_id)`）待 ADR；本契約維持全局口徑 + `mock_` 前綴。
3. **swagger 3.0/3.1 差異**：M1-A.1 已知執行期 `@nestjs/swagger` 產生 3.0.0，靜態契約以 3.1 為權威，列後續待辦。
