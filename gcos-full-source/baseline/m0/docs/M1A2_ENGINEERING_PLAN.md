# GCOS M1-A.2 — Mock Provider 工程實施方案（Engineering Plan · v2 第二輪差異修訂）

> 狀態：**PROPOSAL — 等待創始人另行批准**。本文件是 M1-A.2 的現況盤點 + 實施方案 + 任務拆分 + 驗收標準，**不是開發授權，也不代表 M1-A.2 已批准或已開始**。本輪（第二輪差異修訂）僅修訂方案文件：未編寫任何業務程式碼、未建立業務 migration、未修改任何既有工程配置或凍結基線、未建立 Mock Provider / 支付 API、未執行 M1-A.2 實際開發。
>
> 基線：GCOS PRD v2.2、`GCOS_M0_BASELINE_MANIFEST.md`、docs/01–19（凍結）、M1-A.1 Progress Report / Closure Record / Project Structure / Testing Guide、Git `main`（最後 commit `ef51782`）。docs/17/18/19 僅為 REVIEW_RECORD，不作工程規格。
>
> Engineer 角色：資深支付系統架構師 / 技術負責人。版本：**M1-A2-PLAN-v2**（v1 → v2 差異見 `M1A2_REVISION_REPORT.md`）。本輪為**有限範圍方案修訂，非架構重寫**：未推翻 M0 凍結架構，未修改 PRD v2.2 / docs/01–19 / M0 Manifest / 已凍結 ADR。

---

## 0. 本輪紀律與檔名映射

### 0.1 本輪允許 / 禁止

| 項 | 狀態 |
| --- | --- |
| 修訂本方案、任務拆分，新增修訂報告 | 允許（本輪已執行） |
| 編寫業務程式碼 / 支付 API / Mock 實作 | 禁止（未執行） |
| 建立業務 migration / 資料表 | 禁止（未執行） |
| 修改 package.json 或任何既有工程配置 | 禁止（未執行，本輪僅讀取） |
| 修改 M0 凍結基線 / PRD v2.2 / Manifest / ADR | 禁止（未執行；本輪已用 sha256sum 複核 9 份凍結檔全部 OK） |
| 覆寫或刪除任何 Git Commit | 禁止（未執行） |
| 連接真實 Provider / 真實 Secret / Production DB / 部署 Production | 禁止（未執行） |
| 開始任何 M1-A.2 任務 | 禁止（未執行） |

### 0.2 指令引用檔名 vs 實際檔名（先列出，不創建替代文件）

| 指令引用 | 實際檔名（Git main） | 處理 |
| --- | --- | --- |
| `docs/13_ADR.md` | `docs/13_ARCHITECTURE_DECISIONS.md` | 按實際讀取 |
| `07_OPENAPI_SPEC.yaml` | `docs/07_OPENAPI_P0.yaml` | 按實際讀取 |
| `docs/14_DATA_EVENT_FLOW.md` | `docs/14_DATA_AND_EVENT_FLOW.md` | 按實際讀取 |
| `docs/05_API_CONTRACTS.md` | `docs/05_RBAC_MATRIX.md`（API 契約在 `07`） | 按實際讀取 |
| `docs/06_SECURITY_MODEL.md` | `docs/06_STATE_MACHINES.md`（安全模型在 03/12/14） | 按實際讀取 |
| `docs/15_DEPLOYMENT.md` | `docs/15_ENVIRONMENT_AND_DEPLOYMENT_PLAN.md` | 按實際讀取 |
| `M1A1_DEVELOPMENT_SETUP.md` | `docs/DEVELOPMENT_SETUP.md` | 按實際讀取 |

> 以上均為引用簡寫差異，非內容衝突；未創建任何替代文件。

---

## 1. 現況盤點（M1-A.1 實際狀態）

### 1.1 已完成工程底座（M1-A.1 COMPLETED，創始人已批准結案）

| 項 | 實際狀態 | 證據 |
| --- | --- | --- |
| Git / Monorepo | pnpm workspace，`main` 分支，6 個 commit | `git log`：`0591a49`/`a1f8e53`/`81e219d`/`09dae96`/`67bcc48`/`ef51782` |
| 前端 | Next.js 15，App Router，`/`、`/health`，API Client 只呼叫 NestJS | apps/web |
| 唯一業務 API | NestJS 10，全域 Validation、Exception Filter、Request ID、health、Swagger，`api/v1` 前綴 | apps/api |
| Worker | BullMQ 5 + ioredis 5，僅 probe job，生命週期 + 優雅關機 | apps/worker |
| 本地基礎設施 | PostgreSQL 16.6-alpine + Redis 7.4-alpine，127.0.0.1、healthcheck、持久化 volume | infrastructure/docker |
| 契約 | `packages/contracts` 現僅 `health.ts`（HealthLiveDto/HealthReadyDto）；`openapi.m1a1.yaml`（3.1.0，health only） | packages/contracts |
| CI | typecheck / lint / format / test / build / baseline / secret-scan | .github/workflows/ci.yml |
| 測試 | 9 tests / 5 suites 全 PASS；verify:baseline 21 檔 PASS | M1A1_PROGRESS_REPORT §3 |

### 1.2 與 M1-A.2 直接相關的現況缺口（如實標註）

- **無任何業務 migration / SQL 檔**：M1-A.1 明確不建業務表；`HealthReadyDto.dependencies` 如實回 `skipped`。M1-A.2 的資料表全部為新增需求（見 §8），本方案只規劃，不建立。
- **無 Provider / Payment / Webhook 模組**：apps/api 僅 health；apps/worker 僅 probe。M1-A.2 需新增的 Adapter、狀態機、Inbox/Outbox 消費端目前均不存在。
- **契約僅 health**：`packages/contracts` 無 PaymentIntent / Webhook DTO（Refund DTO 本階段不新增，見 §3.2）；`07_OPENAPI_P0.yaml` 的 26 個 operationId 屬 M0 設計骨架，M1-A.1 僅啟用 health 子集。
- **Order / Delivery / Finance / Ledger 均未實作**：M1-A.2 涉及 E-04→E-09→E-10 事件鏈，Order 與 Delivery 消費端尚不存在；本階段僅 test-only Harness（見 §7.4）。
- **無 Outbox / Inbox / ConsumerReceipt 表與 Relay / Dedup Worker**：M0 定義了機制，M1-A.1 未落地；M1-A.2 需建立最小可用實作（見 §8、§9）。
- **M1-A.1 無完整 RBAC / 認證系統**：M1-A.1 僅 health API + Validation/Filter/RequestId，沒有完整 RBAC、沒有商戶/平台身份授權。本階段的「測試身份」必須以**明確標記的最小化測試門禁**實作（環境開關 + 服務端 tenant 上下文 + 測試身份標識），**不得假設已有完整 RBAC 可直接複用**（見 §9.3、§11）。

### 1.3 凍結決策約束（直接影響本階段）

| 來源 | 約束 |
| --- | --- |
| PRD F.4 / 06 狀態機 | 支付狀態 `requires_payment/requires_action/processing/succeeded/failed/unknown_review/...`；**返回頁 success URL / query parameter 不得當成功證據**；金額/幣種/帳戶引用不一致進 `unknown_review` |
| PRD F.10 / 08 §4 | Adapter 為**內部接口**，非 Airwallex endpoint；無官方文檔欄位寫 `NOT_EXPOSED`，合同未確認寫 `NOT_APPROVED` |
| 08 §2/§5 | 所有 B 路徑 capability `DISABLED`、`live_enabled=false`；AWX-E-001…010 全 OPEN |
| 14 §4 / ADR-004 | E-04 PaymentSucceeded 消費者為 order + finance(觀察)；**Payment 不放行 Delivery、不直寫 Ledger**；E-09 FulfillmentReleased 由 Order 產生，Delivery 僅消費 E-09 |
| 14 §2/§3 / ADR-003/012/014 | PostgreSQL 為唯一事實源；At-least-once，不宣稱 Exactly-once；Consumer 單事務原子性；重放保留 `original_event_id` |
| 14 §3.6/§3.9 | Consumer 必須在同一 T3 完成 inbox 去重 + 業務狀態更新 + 下一 outbox 寫入 + Consumer Receipt 更新；Receipt 唯一鍵 `(event_id, consumer_name)` |
| 14 §3.8/§3.9 | 發布確認（`published_at`）≠ 消費確認（Consumer Receipt）；業務確認以 PG Receipt 為準 |
| 12 OPEN-M0-07/08/09 | 通道選型 / Relay 阈值 / Consumer 確認缺口未壓測；決策前以 PG outbox 輪詢為權威路徑 |
| 12 DR-M1A-001 | **維持 OPEN**：docs/11 的 8 條未分配主歸屬 + 6 條跨切片重複；不影響 M1-A.2 底座 |
| 12 EXT-002/006/009 | B 路徑產品/資金流/退款責任書面批准缺失 → Mock only、退款 fail-closed、Live disabled |

---

## 2. M1-A.2 目標

建立 GCOS 的 **Mock Provider A 路徑**，使支付流程可在**完全不接觸真實金融機構**的情況下開發、測試與演示，並為未來 B 路徑保留 Provider-ready 契約邊界。**退款模擬不屬本階段範圍（DR-M1A2-002 維持 OPEN）**。

### 2.1 必須遵循的不變式（PRD / ADR / 08）

1. Mock Provider 不連接真實金融機構，不發出真實支付請求。
2. 不產生真實收款、結算或提款承諾；所有 Mock 交易清楚標記為測試資料（如 `provider_mode: mock`、`is_test: true`）。
3. Mock 與 Live Provider 在**程式、配置、資料、操作權限**四維隔離。
4. B 路徑維持 `DISABLED`、`live_enabled=false`。
5. 不得因 Mock 測試通過而宣稱具備真實支付能力。
6. 金額使用 integer minor units 或 Decimal，禁止 IEEE-754 浮點。
7. 四幣種（定價 / 展示 / 扣款 / 結算）分離；FX 用報價快照，不重寫歷史。

---

## 3. 本階段範圍與排除範圍

### 3.1 範圍內（In Scope，待批准後才可實作）

- Provider Adapter 統一介面 + Mock 實作（A 路徑）。
- Payment 狀態機與合法/非法轉換、冪等與一致性檢查（**支付子集的狀態，邊界見 §6.3**）。
- Webhook Inbox / Outbox / Consumer Receipt 最小可用實作（沿用 M0 凍結架構與 M1-A.1 底座）。
- **12 個支付 Mock 情境**產生器（定義見 §7.3；**退款情境不納入**）。
- M1-A.2 所需最小資料模型與 migration：**7 張必要表**（見 §8）。
- 支付 / Webhook 的 API 契約（OpenAPI 3.1 + contracts DTO）；退款 DTO 本階段不新增。
- 測試 Harness（模擬 Order / Delivery 消費端，明確標記 `test_only`，見 §7.4）。
- Mock API 環境與權限隔離門禁（見 §9.3）。

### 3.2 排除範圍（Out of Scope / OPEN，不得視為已批准）

| 項 | 狀態 | 說明 |
| --- | --- | --- |
| 退款 API（createRefund / refund endpoint） | **OPEN — DR-M1A2-002** | 無書面批准。fail-closed：僅留 Adapter 介面擴展點，不註冊端點、不新增退款 DTO |
| `refund_request` 資料表 | **P-OPEN — 未批准不得建立** | 不計入 7 張必要表；migration 中不得建立此表（見 §8.1） |
| 退款成功/失敗實際狀態流程 | **OPEN — DR-M1A2-002** | `refund_pending/refunded/refund_failed` 僅保留枚舉，不建立狀態轉換與事件（見 §6.3） |
| Ledger 寫入 / 假退款成功事件 | 禁止 | 本階段無任何 Ledger 消費流程；E-07 僅保留架構語義，不產生事件、不消費（見 §7.2/§7.5） |
| B 路徑 / 真實 Airwallex / Connected Account | 禁止 | 全部 capability DISABLED、`live_enabled=false` |
| 真實支付、退款、分帳、提款、財務帳本 | 禁止 | Mock 資料不得視為真實資金 |
| 完整 Order / Delivery 業務模組 | 排除 | 本階段僅 test-only Harness，不得冒充完整模組，不產生真實履約/下載權限 |
| 完整 RBAC 系統 | 排除（不假設存在） | M1-A.1 無 RBAC；本階段僅最小化測試身份門禁（見 §9.3/§11） |
| Production DB / 部署 / 真實 Secret | 禁止 | — |

---

## 4. 模組依賴圖

```
[contracts]  PaymentIntent/Webhook DTO (OpenAPI 3.1)   ← 無 Refund DTO（P-OPEN）
     │
     ▼
[Provider Adapter Interface]  (F.10 內部接口，非 Airwallex endpoint)
     │  implements
     ▼
[Mock Provider]  provider_mode=mock；12 個支付情境產生器；本地測試簽名密鑰
     │            createPaymentIntent 輸入 = 測試 Fixture/Payment Context（非正式 Order 模組，見 §5.2）
     ▼
[Payment State Machine]  requires_payment→processing→succeeded/failed/... (06；邊界見 §6.3)
     │  寫 payment 狀態 + outbox（同事务 T1）
     ▼
[Outbox/Inbox/ConsumerReceipt]  PostgreSQL 唯一事實源；At-least-once (14/ADR-003/012/014)
     │
     ├── E-04 PaymentSucceeded ──> [Order Harness · test_only] ──E-09──> [Delivery Harness · test_only]
     │                                   │
     │                                   └── 不得由 Payment 直接放行 Delivery / 直寫 Ledger
     │                                   └── Harness 僅驗證事件方向，不產生真實 DownloadGrant/履約記錄
     │
     └── E-07 RefundCompleted ──X── [Ledger]   ← 僅 M0 架構語義展示；本階段不產生事件、不註冊消費、不寫入
     
[Worker]       outbox-relay + inbox-consumer + retry/DLQ/replay (PG 輪詢為權威)
[RLS]          所有 tenant_id 表 ENABLE+FORCE；app.tenant_id 由服務端解析 SET LOCAL，非不可偽造憑證
[Mock API 門禁] 僅 local/CI 註冊；非測試環境啟動即拒絕（見 §9.3）
```

依賴方向無環；Payment 不依賴 File/Delivery，也不依賴正式 Order 模組（僅邏輯 `order_id` 引用）；Order 為履約編排者（ADR-004）。

---

## 5. Provider Adapter Interface 草案

> 全部為 **GCOS 內部接口**，依 PRD F.10 / 08 §4 定義；**非 Airwallex endpoint**，不虛構欄位，不將 Mock 方法設計成 Airwallex 特有欄位。

| 方法 | 職責（凍結定義） | 冪等／驗證 | M1-A.2 處理 |
| --- | --- | --- | --- |
| `getCapabilities(corridor, merchant)` | 讀取獲批 capability registry 與生效版本 | 無唯一可用 capability 回 `NOT_SUPPORTED`/`DISABLED` | 實作（Mock registry，B 全 DISABLED） |
| `createPaymentIntent(payment_context, capability)` | 按已核准資金流建立交易 | Idempotency-Key；金額幣種與 account ref 校驗 | 實作（Mock ref，標 `provider_mode:mock`）；輸入為測試 Fixture/Payment Context（見 §5.2） |
| `retrievePayment(reference)` | 處理未知狀態／超時／亂序 | 不重複扣款；核對金額幣種 | 實作（返回權威 Mock 狀態） |
| `cancelPaymentIntent(reference)` | 取消 Intent | 冪等；僅允許狀態可取消 | 實作（對應 MOCK-PAY-CANCELLED） |
| `verifyWebhook(raw, headers, secret)` | 驗簽、時間窗、防重放 | 本地測試專用密鑰；不得冒充真實 Provider 簽名 | 實作（HMAC，測試密鑰） |
| `parseWebhookEvent(payload)` | 解析為 canonical event | schema_version 相容；未知型別隔離 | 實作 |
| `createRefund(payment, refund_request)` | 建立退款 | 累計不超可退額；同一請求冪等 | **僅介面擴展點，不註冊、不實作（DR-M1A2-002 未批准）** |

### 5.1 隔離設計（四維）

| 維度 | Mock（A） | Live（B，DISABLED） |
| --- | --- | --- |
| 程式 | `MockProviderAdapter` 獨立類，Mode 由配置注入 | `LiveProviderAdapter` **不實作、不註冊** |
| 配置 | `provider_mode=mock`；本地測試簽名密鑰（測試值） | `live_enabled=false`；無真實 Secret 欄位值；**不得由請求參數切換** |
| 資料 | `provider_ref` / `external_event_id` 前綴 `mock_`；`is_test=true` | 無 Live 記錄；Mock 事件不得進 Live 財務統計 |
| 操作權限 | 僅 local/CI 測試身份；Mock 觸發端點僅測試身份可用（見 §9.3） | 無 Live 觸發路徑 |

> `getCapabilities` 任何 UNKNOWN/DISABLED/RESTRICTED 均 fail closed（PRD F.4）。

### 5.2 createPaymentIntent 輸入：測試 Fixture / Payment Context（額外核對 1）

> **原始問題**：v1 的 `createPaymentIntent(order, quote, capability)` 與 §8.1 `order_id FK(logical, 跨切片)` 的寫法，可能被誤讀為「輸入依賴尚未實作的正式 Order 模組」。**本輪修正**如下。

- M1-A.2 **不呼叫、不導入、不依賴**正式 Order 模組或 Order 表（兩者皆不存在）。
- `createPaymentIntent` 的輸入定義為 **`PaymentContext`（明確標記 `test_only`）**，欄位至少含：`tenant_id`（服務端解析）、`payment_context_id`（測試 Fixture ID）、`amount_minor`、`currency`、`transaction_currency`、`quote_snapshot_hash`（測試 Fixture 提供的不可變快照引用）、`idempotency_key`。
- `PaymentContext` 由測試 Fixture 產生與注入，**標記 `is_test=true`、`provider_mode=mock`**；其中`訂單引用`僅為字串邏輯引用，`payment_intent.order_id` 欄位記為 **logical reference（跨切片，無 FK 約束到不存在的 Order 表）**。
- 正式 Order 模組上線後，如何由真實 Order 產生 `PaymentContext` 屬後續切片，**本階段不得以 Mock 測試冒充已完成對接**。

---

## 6. Payment State Machine

### 6.1 狀態與合法轉換（來源：06 §2，一字不改語義）

```
requires_payment ──createIntent──> processing ──Provider成功──> succeeded
       │                              │                          │
       │(失敗)                        ├─requires_action──(买家操作)─┤
       ▼                              ├─失敗──> failed             │
    failed                            └─超時──> unknown_review     │(退款)─> refund_pending
                                                                    
succeeded ──退款──> refund_pending ──Provider確認──> refunded
         ──拒付──> disputed
unknown_review ──retrieve 權威狀態──> succeeded / failed / refunded / needs_review
```

> 上圖為 **06 凍結狀態機的完整語義展示**，本階段僅實作下表標示為「支付子集」的狀態；其餘狀態保留枚舉但不實作轉換（見 §6.3）。

| 狀態 | 語義 | 關鍵規則（凍結） |
| --- | --- | --- |
| requires_payment / requires_action | 待買家操作 | **返回頁不偽造成功**；success URL/query param 不當證據 |
| processing | 已提交 Provider | 超時先 retrieve，不盲目重試/不重複扣款 |
| succeeded | Provider 權威成功 | 必須核對金額、幣種、帳戶引用；否則 `unknown_review` |
| failed | Provider 權威失敗 | 可重試需新冪等鍵語義 |
| unknown_review | 超時／亂序／金額不符 | 不自動履約；建告警與工單 |
| refund_pending / refunded | 退款中／完成 | API 200 ≠ 到帳；以 Provider 確認標記（**本階段不實作，見 §6.3**） |
| disputed | 拒付 | 進 dispute 狀態機（**本階段僅隔離，不實作完整流程**） |

### 6.2 邊界情境處理策略（凍結規則落地）

| 情境 | 處理 |
| --- | --- |
| 非法狀態轉換 | 回 409 + 審計（from/to/event/actor/tenant_id/timestamp/reason），不修改終態 |
| 重複成功事件 | `external_event_id` 唯一 + inbox/Receipt 命中 → 直接確認，不重放副作用 |
| 失敗後收到延遲成功事件 | 依 Provider 權威狀態與版本推進；`unknown_review` 先 retrieve；不按接收時間覆蓋 |
| 取消後收到成功事件 | 隔離為 `needs_review`/告警；不得自動履約；由授權角色裁決 |
| 金額/幣種/訂單/Provider Reference 一致性 | 任一不一致 → `unknown_review`，不自動履約（PRD F.4 step 7 / 06） |

> 狀態汇总 reducer 必須確定性（06 §7），供訂單列表與報表一致使用。

### 6.3 狀態實作邊界（額外核對 3：不得假裝實作未批准流程）

| 狀態 | 凍結來源 | M1-A.2 邊界 | 理由 |
| --- | --- | --- | --- |
| requires_payment | 06 §2 | **實作**（支付子集） | 建立 Intent 後初始態 |
| processing | 06 §2 | **實作**（支付子集） | 已提交 Mock Provider |
| succeeded | 06 §2 | **實作**（支付子集，一致性檢查後） | 權威成功 + E-04 |
| failed | 06 §2 | **實作**（支付子集） | 權威失敗 + E-05 |
| cancelled | Adapter 方法 | **實作 Intent 取消**（狀態枚舉/事件按 06 語義，不偽造 Payload） | `cancelPaymentIntent` 凍結定義 |
| unknown_review / needs_review | 06 §2/§7 | **實作隔離**（超時/亂序/不一致進隔離態 + 告警，不自動履約） | 凍結隔離語義 |
| requires_action | 06 §2 | **僅保留枚舉，不實作完整流程** | 需買家 3DS/操作互動，未在本階段批准範圍 |
| disputed / dispute_* | 06 §3 | **僅隔離，不實作** | 拒付狀態機屬 Honey Badger / 後續切片 |
| refund_pending / refunded / refund_failed / refund_requested | 06 §2/§3 | **僅保留枚舉，不建立任何轉換/事件/表** | **DR-M1A2-002 OPEN**（見 §3.2/§7.5） |

> 本階段的 Mock 情境（§7.3）**不包含** requires_action、disputed、refund_* 的完整流程；表中「僅保留枚舉」指在狀態定義中保留字串值，使其在 Db schema enum 中可表達，但**不建立驅動它的事件或 API**。

---

## 7. Webhook Event Flow

### 7.1 處理鏈（PRD F.12 / 14 §3）

```
Provider webhook（外部）
  → verifyWebhook（驗簽、時間窗、防重放；本地測試密鑰）
  → 可靠持久化 provider_event（外部 Webhook 原文，敏感欄位脫敏/加密）
  → 快速 ACK        ← 必須在「驗簽通過 + provider_event 持久化成功」之後才可回覆
  → 異步處理（Worker）：
      T3 同事务：inbox 去重(event_id 唯一) + 業務狀態更新 + 下一 outbox 寫入 + Consumer Receipt=PROCESSED
  → 失敗：指數退避 / 最大次數 / DLQ / 人工 replay
      replay 保留 original_event_id + 生成 replay_id
```

> **ACK 邊界（本輪明確）**：驗簽失敗或持久化失敗時**不得回成功 ACK**；ACK 僅代表「已收到並可靠保存」，不代表業務已處理（業務確認以 Consumer Receipt 為準，14 §3.8）。

### 7.2 三種事件記錄的責任邊界（本輪明確定義）

| 物件 | 責任 | 唯一鍵 | 寫入時機 | 與其他兩者的關係 |
| --- | --- | --- | --- | --- |
| `provider_event` | **外部 Provider Webhook 的持久化紀錄**（原始 payload、signature_result、external_event_id） | `external_event_id`（Mock 加 `mock_` 前綴命名空間，見下） | Webhook 到達、驗簽後、ACK 前 | 是外部輸入的證據；**不是**內部事件去重表 |
| `inbox` | **內部事件 Consumer 的去重與處理紀錄** | `event_id`（outbox 事件 ID） | Consumer T3 內，去重時 | 針對「內部事件」；與 provider_event 分層，不混用 |
| `consumer_receipt` | **依 `event_id + consumer_name` 記錄 Consumer 處理結果**（PROCESSED/FAILED…，14 §3.9） | `(event_id, consumer_name)` | 與 T3 的三步**同一事务**提交 | 是每个 consumer 的消費確認；不同 consumer 各自一行 |

- **單一事實源**：三者皆在 **PostgreSQL**；Redis 不得成為唯一事實來源（14 §3.3）。
- **內部 Consumer 單事務原子性**（14 §3.6/§3.9，強制）：同一 T3 完成 ① inbox 去重 ② 業務狀態更新 ③ 下一筆 outbox 寫入 ④ Receipt 更新；任一失敗整體回滾，禁止「先更新狀態再補寫 Receipt」。

### 7.3 幂等唯一範圍（來源：14 §4.1 / §6）

| 事件 | 幂等唯一範圍 | 重複處理 | 本階段 |
| --- | --- | --- | --- |
| E-03 PaymentIntentCreated | `intent_id` / 請求 Idempotency-Key | 先 retrieve，不重複建立 | 實作 |
| E-04 PaymentSucceeded | 全局 `external_event_id` | 先查 Receipt/inbox；已成功則確認不重放；亂序 retrieve 權威 | 實作 |
| E-05 PaymentFailed | `external_event_id` | 冪等更新失敗態，不重複通知 | 實作 |
| E-06 RefundRequested | `refund_request_id` + 請求 Key | 重複請求回同一 ID，禁止新建第二筆退款 | **不實作（P-OPEN）** |
| E-07 RefundCompleted | `external_event_id`；帳本側 `refund_request_id` 唯一 | Ledger 經事件沖回，唯一約束防重複 | **語義保留，不產生事件、不註冊 Ledger 消費（見 §7.5）** |

**external_event_id 唯一性範圍核對（額外核對 2）**：

- 凍結架构（14 §4.1/§6、06 §7）口徑為「**全局 `external_event_id` 唯一**」，本階段**不修改**該語義。
- 為避免未來不同 Provider / 不同 Connected Account 的事件 ID 衝突，Mock 情境產生的 `external_event_id` 一律採用 `mock_` 命名空間前綴（與 `provider_ref` 前綴一致）；此舉**不改變**「全局唯一」口徑，僅降低碰撞機率。
- 是否把唯一鍵升級為 `(provider_id, external_event_id)` 複合唯一屬**凍結架構變更**，需另開 ADR 與創始人批准；本階段登記為 **OPEN-M1A2-01**（見 §14），不自行決定。

### 7.4 十二個支付 Mock 情境（完整定義）

> **scenario_id 命名**：`MOCK-PAY-*`（支付）/ `MOCK-WEBHOOK-*`（Webhook 邊界）。**退款情境不納入**（見 §7.5）。以下 12 個情境**全部可由凍結文件（PRD F.4/F.12、06 §2/§7、14 §3/§4.1）確認**，未發現需自行發明的業務規則。每個情境均可重複執行：由 Mock Adapter 依 `scenario_id` 產生，輸出含 `provider_mode:mock`、`is_test:true`、`scenario_id`、`external_event_id`（`mock_` 前綴），可完整追蹤。

| # | scenario_id | 初始狀態 | 模擬 Provider 結果 | Webhook 類型 | 預期 Payment 狀態 | 預期 Outbox 事件 | 進入 unknown_review | 允許履約 | 可重複執行測試方式 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `MOCK-PAY-CREATED` | 無（新 PaymentContext） | createIntent 成功，回 `mock_` ref | 無（API 直接驅動） | `requires_payment`→`processing` | E-03 | 否 | 否 | 同 Idempotency-Key 重放 → 同一 intent_id，不重複建立 |
| 2 | `MOCK-PAY-PROCESSING` | `processing` | retrieve 回 `processing`（未終態） | 無 | `processing`（保持） | 無新增 | 否 | 否 | 多次 retrieve 結果一致，不重複扣款 |
| 3 | `MOCK-PAY-SUCCEEDED` | `processing` | 權威成功（金額/幣種/帳戶一致） | E-04 PaymentSucceeded | `succeeded` | E-04 | 否 | **是（僅觸發 test-only Harness，無真實履約）** | 相同 external_event_id 重投 → Receipt 命中，不重放副作用 |
| 4 | `MOCK-PAY-FAILED` | `processing` | 權威失敗 | E-05 PaymentFailed | `failed` | E-05 | 否 | 否 | 重投同事件 → 冪等更新 failed，不重複通知 |
| 5 | `MOCK-PAY-CANCELLED` | `processing` | cancel 成功 | 無（Adapter 直接驅動） | `cancelled`（取消路徑） | 取消相關（按 06 語義，不偽造 Payload） | 否 | 否 | 重複 cancel → 冪等，狀態不變 |
| 6 | `MOCK-PAY-EXPIRED` | `processing` | 超時無權威結果 | 無（超時觸發） | `unknown_review` | 無（建告警/工單） | **是** | 否 | 重跑情境 → 隔離態穩定，不自動履約 |
| 7 | `MOCK-WEBHOOK-DUPLICATE` | `processing` | 成功事件 | E-04 × N（同 event_id） | `succeeded` | E-04（僅一次副作用） | 否 | 是（僅 test-only Harness） | 同 event_id 投遞 N 次 → inbox 唯一、Receipt 單筆 |
| 8 | `MOCK-WEBHOOK-DELAYED` | `failed` | 延遲送達成功事件 | E-04（延遲） | 先 retrieve 權威 → `unknown_review` 或按版本推進 | 依權威結果，不盲目新增 | **可能是** | 否（先隔離） | 固定延遲重跑 → 不按接收時間覆蓋，保留 original_event_id |
| 9 | `MOCK-WEBHOOK-OUTOFORDER` | `succeeded` | 先送 succeeded 後送 processing | E-04 → 舊事件 | `succeeded`（不回退） | 不產生回退事件 | 否 | 是（僅 test-only Harness） | 固定亂序重跑 → 狀態不回退，version 校驗 |
| 10 | `MOCK-WEBHOOK-BADSIG` | `processing` | 偽造 HMAC | 偽造 E-04 | `processing`（不變） | 無（拒絕） | 否 | 否 | 重送偽造簽名 → signature_result=INVALID，無 ACK 成功、無狀態變更 |
| 11 | `MOCK-WEBHOOK-RETRY` | `succeeded`（T3 提交前崩潰點） | 消費崩潰後重投 | E-04 重投（同 event_id） | `succeeded` | E-04（副作用不重複） | 否 | 是（僅 test-only Harness） | 崩潰點重跑 → 等價首次，無孤立副作用 |
| 12 | `MOCK-PAY-INCONSISTENT` | `processing` | 成功事件但金額/幣種/帳戶不一致 | E-04（不一致） | `unknown_review` | 無（隔離 + 告警） | **是** | 否 | 固定不一致值重跑 → 隔離、不自動履約（PRD F.4 step 7） |

**情境定義來源核對**：情境 12（一致性不匹配 → unknown_review）由 06 §2「金額/幣種/帳戶引用不一致進 unknown_review」與 PRD F.4 step 7 明確支援，非自行發明。`requires_action`（需買家操作）、`disputed`（拒付）、`refund_*`（退款）不納入 12 情境，邊界見 §6.3/§7.5。

### 7.5 退款事件與 Ledger 範圍隔離（本輪明確）

- **M1-A.2 不實作**：退款 API、`refund_request` 表、退款成功/失敗實際狀態流程、Ledger 寫入、任何真實退款承諾。
- **E-07 架構語義不得被修改**：14 §4.1 仍保留 E-07 RefundCompleted（生產者 payment、消費者 finance 觀察 + ledger 經事件），本方案**一字不改**該凍結定義。
- **但本階段不得建立假退款成功事件或 Ledger 消費流程**：不註冊 E-07 outbox 事件、不建立 ledger consumer、不寫入任何 LedgerEntry；`§4` 依賴圖中 E-07→Ledger 僅為架構語義展示。
- **DR-M1A2-002 維持 OPEN**；退款情境（如 `MOCK-REFUND-SUCCESS`/`MOCK-REFUND-FAILED`）**不納入** §7.4 的 12 個支付情境，僅在批准後於獨立切片定義。

### 7.6 Order / Delivery 邊界（test-only Harness 明確區分）

- **事件方向（凍結，不可改）**：Payment 產生已驗證支付事實（E-04）→ Order 判斷是否符合付款完成條件 → Order 產生 E-09 FulfillmentReleased → Delivery 消費 E-09 → E-10 DeliveryGranted。Payment **不得**直接授權 Delivery，**不得**直寫 Ledger（14 §4/§5、ADR-004）。
- **本階段驗證鏈**：`E-04 → Order Harness（test_only）→ E-09 → Delivery Harness（test_only）`。兩 Harness 僅訂閱事件並驗證方向與冪等，輸出 `test_only` 標記的觀察結果。
- **Harness 禁止事項**：**不得**冒充完整 Order / Delivery 業務模組；**不得**產生真實 DownloadGrant / 簽名 URL / 商品交付 / 正式履約紀錄；**不得**寫入正式 Order/Delivery/Fulfillment 表（它們不存在）；所有 Harness 副作用標 `is_test=true`、`test_only=true`，與正式財務/履約統計隔離。
- 真實 Order / Delivery 業務流程屬後續階段，需另行授權。

---

## 8. 資料模型及 Migration 計畫

> 本節為**規劃**，本輪不建立任何 migration / 資料表。每張表須含下列要素，migration 六要素見 §8.2。所有金額 `BIGINT` minor units，幣種 `CHAR(3)` ISO 4217，`tenant_id CHAR(26)` ULID。

### 8.1 最小資料模型：7 張必要表（本輪修正）

> **原始問題**：v1 §8.1 與 TASK_BREAKDOWN v1 列了「8 張表」，其中第 8 張 `refund_request` 標「僅批准後」。**本輪修正**：明確區分 **7 張必要表**（本階段範圍）與 **`refund_request`（P-OPEN，未批准不得建立）**。不得為湊足 8 張表而新增未批准資料表；migration 數量按 7 張必要表計算。

**7 張必要表：**

| # | 表 | 主鍵／外鍵 | tenant 隔離 | 唯一索引 | 金額/幣種 | 狀態 | 時間 | 保留/刪除 | RLS Policy |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `payment_intent` | `id` ULID PK；`order_id` **logical ref（無 FK，見 §5.2）** | tenant_id | `idempotency_key` partial unique；`provider_ref` unique | `amount_minor`,`currency`,`transaction_currency` | `state`（06 枚舉，邊界見 §6.3） | created/updated/expires_at | 禁止硬刪；審計保留 | ENABLE+FORCE |
| 2 | `payment_attempt` | `id`；`intent_id` FK→payment_intent | tenant_id | `(intent_id, attempt_no)` | `amount_minor`,`currency` | `result` | created_at | 隨 intent 保留 | ENABLE+FORCE |
| 3 | `provider_event`（外部 Webhook 持久化） | `id`；`intent_id` nullable FK | tenant_id | `external_event_id` unique | `amount_minor`,`currency`（payload 核對用） | `signature_result`,`process_state` | received_at,occurred_at | 至少最大重投窗口+審計期；不早於 outbox 清理 | ENABLE+FORCE |
| 4 | `idempotency_record` | `id`；scope=tenant | tenant_id | `(tenant_id, idempotency_key, operation)` | — | `status`,`result_ref` | created_at | 覆蓋最大重試窗口 | ENABLE+FORCE |
| 5 | `outbox` | `id`；`event_type`,`aggregate_id` | tenant_id | `event_id` unique | — | `status`,`published_at` | created_at,published_at | 財務類審計保留；確認缺口不刪 | ENABLE+FORCE |
| 6 | `inbox`（內部事件 Consumer 去重） | `id` | tenant_id | `event_id` unique | — | `processed_at` | created_at,processed_at | ≥ 對應 outbox 保留 | ENABLE+FORCE |
| 7 | `consumer_receipt` | `id` | tenant_id | `(event_id, consumer_name)` unique | — | `state`(RECEIVED/PROCESSING/PROCESSED/FAILED),`result_ref`,`attempts`,`last_error` | processed_at | 與 outbox 同或更長 | ENABLE+FORCE |

**P-OPEN 表（未批准不得建立，不計入必要表）：**

| 表 | 狀態 | 說明 |
| --- | --- | --- |
| `refund_request` | **P-OPEN（DR-M1A2-002）** | 未批准前：migration 中不得建立、不得寫入、不得有 FK 指向它；批准後獨立切片新增 |

> 不建立 GCOS 錢包 / 商戶可提款餘額表；**不建立 Ledger 寫入或任何 LedgerEntry 表**（Ledger 屬後續，且僅經 E-12 事件）。Mock 金額與模擬結算記錄標 `is_test=true`，不得描述為真實資金。

### 8.2 Migration 六要素（名稱統一：版本 / Checksum / 前置條件 / 驗證 / 回滾分析 / 補償方案；每個 migration 必備，缺一不得合入）

> 依創始人 T-A1-01 授權「開始前必須修正」第 1 點，六要素名稱與順序統一為下列六項，全文件一致（TASK_BREAKDOWN T-A1-02 同步）。

1. **版本**：全域遞增唯一（如 `0007_payment_intent.sql`），與 Git commit 綁定。
2. **Checksum**：SHA-256 記入遷移台賬；verify 比對，漂移即阻斷。
3. **前置條件**：目標環境級別（僅 local/CI，見 §8.4）、當前 schema 版本、依賴 migration、所需資料庫角色、**備份快照已生成**。
4. **驗證**：物件數/約束/RLS policy 斷言；失敗即回滾事務。
5. **回滾分析**：逐項標可逆/不可逆；不可逆項禁止假設可直接反向。
6. **補償方案**：forward-fix migration 或補償腳本 + 觸發條件與人工審批。

### 8.3 資料庫角色、RLS 與分區子表（額外核對 4）

- **資料庫角色分離**：migration 執行角色（具 DDL，如 `gcos_migrate`）≠ 應用運行角色（如 `gcos_app`，無 BYPASSRLS/SUPERUSER）；應用角色僅透過 `SET LOCAL app.tenant_id` 取得租戶上下文。`app.tenant_id` 由服務端在認證後解析，**客戶傳入不採信**，非不可偽造憑證。
- **RLS 逐表驗證**：7 張必要表皆須 `relrowsecurity=true` 且 `relforcerowsecurity=true`（FORCE RLS，對表擁有者也生效）；驗收須逐表斷言。
- **分區子表**：本階段 7 張表**不引入分區**（無需分區的資料量與決策依據）。若後續 outbox/inbox 分區，則**每個分區子表**都須單獨 ENABLE+FORCE RLS 並納入 migrate 驗證與 T-PG-01 斷言，不得假設父表政策自動覆蓋子表；此為後續事項，本階段不實作。
- **SECURITY DEFINER 邊界**：若採用 SECURITY DEFINER 函數封裝 RLS 上下文，须固定 `search_path`、限制可呼叫角色、記錄審計；不授予應用角色規避 RLS 的能力（沿用 M0 凍結約束）。

### 8.4 資料庫環境分級（沿用 M1-A.1）

| 級別 | 環境 | M1-A.2 |
| --- | --- | --- |
| 1 Local Dev | Docker Compose PG | 允許 |
| 2 CI Test | Testcontainer PG | 允許 |
| 3 Staging | 非生產 | 需書面審批；M1-A.2 不部署 |
| 4 Production | 生產 | 禁止 |

### 8.5 實際整合測試要求（額外核對 4）

- migration 的「執行結果驗證」與幂等/RLS 斷言必須在**真實 PostgreSQL**（local Docker 或 CI Testcontainer）上執行並留存輸出，不以靜態檢查或 AI 自評替代。
- T-PG-01（migration 六要素 + 逐表 RLS/FORCE RLS 斷言）、T-PG-02（14 §3.10 五故障場景 DB 狀態）須有 **命令輸出 / DB 快照 / 審計紀錄** 作為證據。
- 分區（若未來引入）的 RLS 斷言須逐子表納入整合測試，本階段無分區則明確記錄「本階段不分區」。

---

## 9. API 契約計畫

### 9.1 新增契約（待批准後實作）

| 端點（內部 API） | 方法 | 說明 | 幂等 |
| --- | --- | --- | --- |
| `/api/v1/payment-intents` | POST | 建立 Mock Intent；輸入為 PaymentContext/測試 Fixture（見 §5.2），不接受瀏覽器傳入 account/ref/平台費 | Idempotency-Key |
| `/api/v1/payment-intents/:id` | GET | 查狀態（retrieve 權威） | — |
| `/api/v1/payment-intents/:id/cancel` | POST | 取消 Intent | 冪等 |
| `/api/v1/webhooks/mock` | POST | Mock webhook 入口（僅測試身份，本地測試密鑰驗簽，見 §9.3） | event_id 去重 |
| `/api/v1/mock/scenarios` | POST | 觸發指定情境（test_only，見 §9.3） | scenario_id |

> 退款端點（`/refunds`）與退款 DTO **本階段不新增**（DR-M1A2-002 OPEN）。所有端點遵循 OpenAPI 3.1，統一 Response `{ok}` / Error `{error:{code,message,request_id,retryable,details?}}`；health 端點沿用 M1-A.1。

### 9.2 契約產製

- `packages/contracts` 新增 `payment.ts`、`webhook.ts` DTO；**不新增 `refund.ts`**（P-OPEN）。
- `docs/07_OPENAPI_P0.yaml` 為 M0 設計骨架；M1-A.2 啟用子集另立契約（類比 `openapi.m1a1.yaml`），不修改凍結的 07。
- `@nestjs/swagger` 執行期風險：產生 3.0.0，契約以靜態 3.1.0 檔為權威（列入後續待辦）。

### 9.3 Mock API 環境與權限隔離（本輪明確，額外核對 6 要求）

> **前提**：M1-A.1 **沒有完整 RBAC**（見 §1.2）。以下門禁**不依賴**完整 RBAC，而是以明確、最小化、可測試的方式實作。

| 要求 | 具體規定 |
| --- | --- |
| 僅 local/CI 可用 | Mock API 路由與 `/mock/scenarios` 僅在 `NODE_ENV`/`APP_ENV` ∈ {local, ci} 時註冊 |
| 非測試環境啟動即拒絕 | 啟動時檢查環境旗標；非 local/CI 且 `MOCK_API_ENABLED=true` 時**啟動失敗（fail-closed）**，不得降級為可用 |
| 不公開 Mock 支付成功入口 | 無任何可匿名/公開觸發「支付成功」的端點；成功僅由 `MOCK-PAY-SUCCEEDED` 情境在測試身份下產生，並標 `is_test=true` |
| 測試密鑰僅用測試值 | `verifyWebhook` 密鑰僅本地測試值；真實 Secret 不得出現；CI secret scan 阻斷 |
| 不得由請求參數切換 Live | `provider_mode` 僅由服務端配置注入；請求中的 `provider_mode`/`live_enabled`/`env` 參數一律忽略並記審計；Live Provider 不實作、不註冊 |
| B 路徑保持禁用 | 所有 B 路徑 capability `DISABLED`、`live_enabled=false` |
| 最小化測試身份 | 以明確標記的測試身份標識（如測試專用 header/token，值為測試值）+ 服務端解析的 tenant 上下文授權；不假設既有 RBAC 角色 |

---

## 10. 測試矩陣

> 每個測試須列出測試 ID、前置條件、操作、預期結果、資料庫驗證、失敗判定。**AI 自我評估不算 PASS**；須實際執行並留存命令輸出/DB 快照/審計紀錄。

| 測試 ID | 類別 | 前置條件 | 操作 | 預期結果 | DB 驗證 | 失敗判定 |
| --- | --- | --- | --- | --- | --- | --- |
| T-ADP-01 | Adapter Unit | Mock adapter 實例化 | getCapabilities | B 全 DISABLED、live_enabled=false | 無 Live 寫入 | 任一 capability 啟用即 FAIL |
| T-ADP-02 | Adapter Unit | valid PaymentContext | createPaymentIntent | 回 `provider_mode:mock` ref | intent 列存在、金額幣種一致 | ref 無 mock 標記 FAIL |
| T-ADP-03 | Adapter Unit | 兩次同 Idempotency-Key | createPaymentIntent ×2 | 同一 intent_id，不重複扣款 | intent 列唯一 | 產生第二筆 FAIL |
| T-SM-01 | State Machine Unit | requires_payment | createIntent→succeeded | 合法轉換 | state=succeeded | 非法跳轉未拒 FAIL |
| T-SM-02 | State Machine Unit | succeeded | 送 cancelled | 409 + 審計 | 狀態不變、有 history | 終態被改 FAIL |
| T-SM-03 | State Machine Unit | succeeded 事件重複 | 再送 E-04 | 冪等確認，不重放 | Receipt=PROCESSED，副作用不變 | 重複履約/入帳 FAIL |
| T-SM-04 | State Machine Unit | failed + 延遲 succeeded | 送延遲成功 | unknown_review，不自動履約 | state=unknown_review | 自動放行 FAIL |
| T-SM-05 | State Machine Unit | cancelled + succeeded | 送成功事件 | needs_review 告警 | state=needs_review | 自動履約 FAIL |
| T-SM-06 | State Machine Unit | 金額/幣種不符 | 送 E-04 | unknown_review | 狀態隔離 | 不一致仍 succeeded FAIL |
| T-WH-01 | Webhook Signature | 正確本地測試密鑰 | verifyWebhook | 通過 | signature_result=VALID | 誤判 FAIL |
| T-WH-02 | Webhook Signature | 偽造 HMAC | verifyWebhook | 拒絕、不回成功 ACK | signature_result=INVALID | 通過即 FAIL |
| T-WH-03 | Duplicate Webhook | 同 event_id ×N | 投遞多次 | 僅首次生效 | provider_event/inbox 唯一、Receipt 單筆 | 重複副作用 FAIL |
| T-WH-04 | Delayed Webhook | failed 後送 succeeded | 投遞 | 依權威狀態，不按接收時間 | event_version 推進 | 盲目覆蓋 FAIL |
| T-WH-05 | Out-of-order | succeeded 先於 processing | 投遞 | 不回退新狀態 | retrieve 校驗 | 狀態回退 FAIL |
| T-WH-06 | Webhook Retry | T3 提交前崩潰 | 重投 | 從頭消費，等價首次 | 無孤立副作用 | 業務重複 FAIL |
| T-IDEM-01 | Idempotency | 重複請求 | 同 key 請求 | 同一 result_ref | idempotency_record 唯一 | 重複建立 FAIL |
| T-TEN-01 | Tenant Isolation | 租戶 A context | 讀租戶 B intent | 拒絕/0 行 | RLS 生效 | 越權讀取 FAIL |
| T-TEN-02 | Tenant Isolation | 無 context | 查詢 | 0 行 | relforcerowsecurity=true | 返回資料 FAIL |
| T-TEN-03 | Tenant Isolation | 跨租戶 webhook | 送 B 的 event 到 A | 拒絕 | tenant_id 不符被擋 | 串租戶 FAIL |
| T-PG-01 | PG Integration | 本地 PG | migration 執行 | 版本/checksum/約束/RLS 驗證過 | 7 表物件數與 policy 斷言 | 漂移/缺 policy FAIL |
| T-PG-02 | PG Integration | outbox+inbox+receipt | 類 14 §3.10 五故障場景 | 狀態與 14 一致 | event_id 守恆、Receipt 正確 | 事件丟失/重複 FAIL |
| T-WRK-01 | Worker Restart/Retry | worker 崩潰點 | 重啟+重投 | at-least-once 恢復 | Outbox 行守恆 | 事件遺失 FAIL |
| T-WRK-02 | Worker Retry | DLQ 事件 | 人工 replay | original_event_id 不變、 replay_id 生成 | 審計鏈完整 | 改 event_id FAIL |
| T-ISO-01 | Mock/Live Isolation | mock 事件 | 寫入 | 不進 Live 財務統計 | 無 Live ledger 列 | 污染 Live FAIL |
| T-ISO-02 | Mock/Live Isolation | live_enabled=false | 呼叫 Live 路徑 | 無 Live 觸發路徑 | 無真實請求 | 真實請求 FAIL |
| T-MOCKENV-01 | Mock API 門禁 | 非 local/CI 環境 | 啟動 + 呼叫 Mock API | 啟動失敗/路由不存在 | 無 Mock 端點註冊 | Mock API 在非測試環境可用 FAIL |
| T-MOCKENV-02 | Mock API 門禁 | 請求帶 `provider_mode=live` | 呼叫建立端點 | 忽略參數、僅 mock | 無 live 寫入、有審計 | 可由參數切 Live FAIL |
| T-OOS-01 | Event Direction | E-04 處理 | 觀察事件 | 仅 order Harness 消費；Delivery Harness 僅消費 E-09 | 無直接 Delivery 授權、無真實 Grant/履約 | Payment 直達 Delivery / 產生真實履約 FAIL |

> 退款相關測試（T-REF-01…）在 DR-M1A2-002 批准後補充；本階段無 Ledger 消費測試。Signature 測試密鑰為本地測試專用值，不得冒充真實 Provider 簽名。

---

## 11. 安全與故障恢復策略

- **RLS**：所有含 tenant_id 表 ENABLE+FORCE；`app.tenant_id` 由服務端解析後 `SET LOCAL`，客戶傳入不採信；資料庫角色分離（§8.3）。**本階段無完整 RBAC，測試身份為最小化門禁（§9.3），不得假設已有 RBAC 可直接複用。**
- **Secret**：本地測試簽名密鑰僅測試專用值；真實 API Key/Secret/Webhook Secret/銀行/KYB 不得進入程式、Git、日誌、AI 對話。CI secret scan 阻斷。
- **冪等**：createPaymentIntent / webhook 全部冪等；`external_event_id`（`mock_` 前綴）、`idempotency_key` 唯一約束；退款冪等屬 P-OPEN 不實作。
- **At-least-once**：不宣稱 Exactly-once；Consumer Receipt 為消費確認；通道選型未決前以 PG outbox 輪詢為權威（OPEN-M0-07/08/09）。
- **故障恢復**：五場景（14 §3.10）逐一落地；未確認事件先 retrieve 權威狀態再重投；DLQ + 人工 replay + maker-checker；重放保留 original_event_id。
- **不修改已發布 payload**：事件不可變；更正用新事件/reversal。
- **Redis 不可用**：事件仍在 PG outbox，可恢復；Redis 僅可選加速，**不作唯一事實源**。
- **測試資料標記**：所有 Mock 記錄 `provider_mode:mock`、`is_test:true`、`scenario_id`；Harness 副作用標 `test_only`；與 Live 財務/履約統計隔離。
- **退款/Ledger 隔離**：本階段無退款事件、無 Ledger 寫入（§7.5）。

---

## 12. 任務拆分與建議執行順序

見 `docs/M1A2_TASK_BREAKDOWN.md`（9 個 P0 任務 T-A1-01…T-A1-09）。建議順序：

```
T-A1-01 契約與 DTO（contracts + OpenAPI 子集，無 Refund DTO）
   ↓
T-A1-02 最小資料模型 + Migration（7 張必要表 + 六要素 + RLS + 角色 + 環境級別）
   ↓
T-A1-03 Provider Adapter Interface（含 PaymentContext 輸入，createRefund 僅佔位）
   ↓
T-A1-04 Mock Provider + 12 支付情境產生器
   ↓
T-A1-05 Payment State Machine（支付子集 + 隔離態；邊界見 §6.3）
   ↓
T-A1-06 Outbox/Inbox/ConsumerReceipt + Relay/Consumer Worker
   ↓
T-A1-07 Webhook 處理鏈（驗簽/持久化/ACK/異步）
   ↓
T-A1-08 API 端點 + Mock API 門禁（payment-intents/webhooks/mock）
   ↓
T-A1-09 測試矩陣全套 + PG 整合 + 隔離驗證 + Harness 事件鏈
```

> T-A1-02~T-A1-09 相依於 T-A1-01；退款任務（T-A1-10，可選）相依於 DR-M1A2-002 批准，**未批准不啟動**。

---

## 13. 每項任務驗收條件（客觀可判定）

| 任務 | 驗收條件（節選，詳見 TASK_BREAKDOWN） |
| --- | --- |
| T-A1-01 | OpenAPI 3.1 校驗通過、**DTO 欄位逐項追溯 PRD v2.2 + 凍結文件（04/06/07/08/14），不要求與 07 骨架 diff 為空**、**無 Refund DTO**、無新增未批准欄位、07 SHA-256 不變 |
| T-A1-02 | **僅 7 張必要表**、refund_request 不存在；migration 六要素齊全、verify checksum PASS、逐表 relrowsecurity+relforcerowsecurity=true（含角色分離、無分區則記錄） |
| T-A1-03 | Adapter 方法與 F.10 逐項對應、createPaymentIntent 輸入為 PaymentContext 不依賴 Order 模組、無 Airwallex endpoint 字串、B 全 DISABLED、createRefund 僅佔位 |
| T-A1-04 | **12 支付情境**可重現（§7.4 八項欄位齊全）、輸出含 mock 標記與 `mock_` 前綴 external_event_id、退款情境不納入 |
| T-A1-05 | 06 狀態機支付子集合法/非法轉移測試全過、終態不回退、409+審計；requires_action/disputed/refund_* 僅枚舉不實作 |
| T-A1-06 | 14 §3.10 五場景 DB 狀態一致、event_id 守恆、inbox 去重 + Receipt 同 T3、Receipt 命中不重做 |
| T-A1-07 | 驗簽後持久化再 ACK、ACK 與處理分離、provider_event/inbox/receipt 邊界正確、無效簽名不回成功 ACK |
| T-A1-08 | 端點契約匹配、Idempotency 生效、無瀏覽器可信輸入、**Mock API 僅 local/CI、非測試環境啟動拒絕、不可由參數切 Live** |
| T-A1-09 | §10 全部測試 ID 實際通過、DB 驗證與失敗判定有證據、Harness 事件鏈 E-04→E-09 驗證、無真實履約/Grant、無 AI 自評冒充 |
| T-A1-10（選） | DR-M1A2-002 批准**後**才可啟動：退款冪等、原幣原通道、Ledger 沖回唯一；未批准不建立 refund_request/退款端點/事件 |

---

## 14. 未解決決策及風險

| ID | 事項 | 狀態 | 未決行為 | 影響 |
| --- | --- | --- | --- | --- |
| DR-M1A2-002 | 退款模擬是否納入 M1-A.2（含 refund_request 表 / 退款 API / 退款狀態流程 / Ledger） | **OPEN（維持）** | 僅留 createRefund 介面擴展點；不建表、不建端點、不建事件、不寫 Ledger；E-07 語義保留 | 不影響支付範圍；退款延後至批准後獨立切片 |
| OPEN-M1A2-01 | external_event_id 唯一範圍是否由「全局」升級為 `(provider_id, external_event_id)` 複合唯一 | **OPEN（本輪新增）** | 維持凍結「全局唯一」口徑；Mock 用 `mock_` 前綴降低碰撞；升級需新 ADR + 批准 | 不影響本階段；影響未來多 Provider/帳戶 |
| DR-M1A-001 | docs/11 K 切片主歸屬（8 未分配 + 6 重複） | OPEN | 保持 fail-closed | 不影響 M1-A.2 底座；影響後續排期歸屬 |
| EXT-002/006/009 | Provider 產品/資金流/退款責任書面批准 | OPEN | Mock only、B 全 DISABLED、退款 fail-closed | 阻斷 B 路徑與 Live Payment |
| EXT-004/005/010 | 幣種/費率/FX | OPEN | fail closed、disabled | 影響真實支付，不影響 Mock |
| OPEN-M0-07/08/09 | 通道選型/Relay 阈值/確認缺口 | OPEN | PG outbox 輪詢為權威 | 影響延遲與運維，不影響冪等正確性 |
| BASE-006 | MVP 不做複雜功能 | PROPOSED | 不預留隱式依賴 | 排除項 |
| 風險 | 測試 Harness 被誤當完整 Order/Delivery | 緩解 | 標 `test_only`、不產生真實 Grant/履約 | 防止冒充業務模組 |
| 風險 | Mock 事件污染 Live 財務統計 | 緩解 | is_test 標記 + 隔離驗證 T-ISO-01 | 防止假數據進帳 |
| 風險 | 未授權 RbAC 假設導致權限門禁失效 | 緩解 | 明確最小化測試身份門禁 + 非測試環境 fail-closed（§9.3） | 防止 Mock API 越環境暴露 |

> 本方案**不修改**任何上述決策，僅標記與引用；DR-M1A2-002 與 OPEN-M1A2-01 維持 OPEN。

---

## 15. M1-A.2 Definition of Done

M1-A.2 只有在以下全部滿足時才算 Done（本輪均未達成，因未授權開發）：

1. 狀態經創始人書面批准由 PROPOSAL → 開發中 → Done；本輪維持 **PROPOSAL**。
2. §3.1 範圍內模組全部實作並通過 §13 驗收條件；退款相關（§3.2）全部未實作。
3. §10 測試矩陣全部實際執行通過，留有命令輸出/DB 快照/審計證據，無 AI 自評冒充。
4. **7 張必要表** migration 六要素齊全、refund_request 不存在、RLS 逐表生效、verify:baseline PASS（凍結基線未改）。
5. Mock/Live 四維隔離驗證通過；B 路徑全部 `DISABLED`、`live_enabled=false`；真實連接數=0；Mock API 僅 local/CI、非測試環境拒絕、不可由參數切 Live。
6. 所有 Mock 資料標 `provider_mode:mock`、`is_test:true`；Harness 標 `test_only`；不進 Live 財務/履約統計。
7. Order/Delivery 事件方向符合凍結架構；Harness 驗證 E-04→E-09、Payment 不直達 Delivery、無真實 Grant/履約。
8. At-least-once 語義如實、未宣稱 Exactly-once；重放保留 original_event_id；provider_event/inbox/receipt 邊界正確。
9. 無真實 Secret 進入程式/Git/日誌/AI；無 Production DB/部署。
10. 每一改动有 Git Commit、遷移審查、安全審查、回滾方案。
11. 後續待辦（3.0/3.1 差異、遠端 CI、覆蓋率、external_event_id 唯一範圍 ADR）已登記。
12. 未決決策（DR-M1A-001、DR-M1A2-002、OPEN-M1A2-01、EXT-*、OPEN-M0-*）維持 OPEN，不擅自決定。

---

**結論**：M1-A.2 第二輪差異修訂已完成（v1→v2），六項修訂與五項額外核對全部落實；設計與凍結基線一致、邊界清晰、測試標準客觀，sha256sum 複核 9 份凍結檔全部 OK。**狀態維持 PROPOSAL，等待創始人書面批准後才可進入正式開發；本輪未編碼、未建 migration、未改配置/基線、未建立 refund_request/Ledger、未連接真實 Provider、未宣告批准或開始。**
