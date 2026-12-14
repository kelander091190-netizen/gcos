# GCOS M1-A.2 — 任務拆分（Task Breakdown · v2 第二輪差異修訂）

> 狀態：**PROPOSAL — 等待創始人另行批准**。本文件把 `M1A2_ENGINEERING_PLAN.md`（v2）拆分為可獨立驗收的工程任務，**僅供批准後執行**。本輪未編碼、未建 migration、未改配置/基線/凍結 ADR。
>
> 依賴來源：PRD v2.2、docs/01–19（凍結）、M1-A.1 底座、14 §3/§4、06 狀態機、08 Adapter、12 決策。
>
> 優先級：P0 = M1-A.2 強制範圍；P-OPEN = 待決策批准後才啟動。複雜度：低/中/高（相對工作量，非工時承諾）。
>
> 每項任務均列出 **前置條件（precondition）** 與 **可重現驗收標準（reproducible acceptance）**（額外核對 5）：前置條件含環境/決策/相依任務；驗收標準以退出碼、計數、DB 斷言、命令輸出等客觀判定，**AI 自評不算通過**。

---

## 1. 任務總覽

| 任務 | 名稱 | 優先級 | 複雜度 | 依賴 | 交付物 |
| --- | --- | --- | --- | --- | --- |
| T-A1-01 | 契約與 DTO（contracts + OpenAPI 子集） | P0 | 低 | 無 | DTO 檔 + OpenAPI 3.1 契約子集（無 Refund DTO） |
| T-A1-02 | 最小資料模型 + Migration（含 RLS/角色/環境級別） | P0 | 高 | T-A1-01 | **7 張必要表** migration + 六要素 + 還原腳本；refund_request 不建立 |
| T-A1-03 | Provider Adapter Interface | P0 | 中 | T-A1-01 | Adapter 介面 + getCapabilities + PaymentContext 輸入；createRefund 僅佔位 |
| T-A1-04 | Mock Provider + 12 支付情境產生器 | P0 | 高 | T-A1-03 | Mock Adapter + 12 情境註冊 + 測試密鑰 |
| T-A1-05 | Payment State Machine（支付子集） | P0 | 高 | T-A1-02, T-A1-03 | 狀態機 reducer + 轉換守衛 + 審計 |
| T-A1-06 | Outbox/Inbox/Receipt + Relay/Consumer Worker | P0 | 高 | T-A1-02 | Relay + Dedup Consumer + 五場景恢復 |
| T-A1-07 | Webhook 處理鏈（驗簽/持久化/ACK/異步） | P0 | 高 | T-A1-04, T-A1-06 | provider_event 持久化 + 快速 ACK + 異步 T3 |
| T-A1-08 | API 端點 + Mock API 門禁 | P0 | 中 | T-A1-05, T-A1-07 | payment-intents/webhooks/mock 端點 + 環境/身份門禁 |
| T-A1-09 | 測試矩陣全套 + PG 整合 + 隔離驗證 + Harness 事件鏈 | P0 | 高 | T-A1-01…08 | 全部測試 ID 實作與執行證據 + E-04→E-09 驗證 |
| T-A1-10 | 退款模擬（可選，P-OPEN） | P-OPEN | 高 | T-A1-05 + **DR-M1A2-002 書面批准** | refund 端點/表/情境/測試（未批准不啟動） |

> **資料表數字核對**：必要表 7 張（§8.1 表 #1–#7）；`refund_request` 為 P-OPEN，**不計入**、不得為湊 8 張而建立。migration 數量按 7 張必要表計算。

---

## 2. 任務依賴圖

```
T-A1-01 (契約/DTO，無 Refund DTO)
   ├──> T-A1-02 (資料模型/Migration：7 張必要表)
   │        ├──> T-A1-05 (狀態機：支付子集)
   │        └──> T-A1-06 (Outbox/Inbox/Receipt + Worker)
   ├──> T-A1-03 (Adapter Interface + PaymentContext)
   │        └──> T-A1-04 (Mock + 12 支付情境)
   │                 └──> T-A1-07 (Webhook 處理鏈)  ← 相依 T-A1-06
   ├──> T-A1-05 ──> T-A1-08 (API 端點 + Mock API 門禁) ← 相依 T-A1-07
   └──> T-A1-09 (測試全套 + Harness 事件鏈) ← 相依 T-A1-01…08
   
   DR-M1A2-002 書面批准 ──> T-A1-10 (退款模擬，可選) ← 相依 T-A1-05
```

關鍵路徑：T-A1-01 → T-A1-02 → T-A1-06 → T-A1-07 → T-A1-08 → T-A1-09。

---

## 3. 任務詳情

### T-A1-01 — 契約與 DTO

- **優先級/複雜度**：P0 / 低
- **依賴**：無
- **前置條件**：M1-A.1 contracts（health.ts）可 build；凍結 `07_OPENAPI_P0.yaml` 可讀；DR-M1A2-002 未批准（故無 Refund DTO）
- **交付物**：`packages/contracts/src/payment.ts`、`webhook.ts`；OpenAPI 3.1 契約子集（類 `openapi.m1a1.yaml`）；**不建立 `refund.ts`**
- **範圍**：PaymentIntent/Webhook DTO；統一 Response/Error；API 版本前綴；**不修改凍結的 07**
- **禁止**：新增未批准欄位；新增 Refund DTO；把 Mock 方法設計成 Airwallex 特有欄位
- **可重現驗收標準**：`pnpm --filter contracts build` 退出碼 0；OpenAPI 3.1 validator 通過（退出碼 0）；**每個 DTO 欄位逐項追溯至 PRD v2.2 需求 ID 與凍結文件（04/06/07/08/14），以追溯表核對，不要求與整份 M0 OpenAPI 骨架 diff 為空**（新增契約為 M1-A.2 子集，本來就不等於 07 骨架）；`grep -c refund packages/contracts/src` = 0；`docs/07_OPENAPI_P0.yaml` SHA-256 不變

### T-A1-02 — 最小資料模型 + Migration（含 RLS/角色/環境級別）

- **優先級/複雜度**：P0 / 高
- **依賴**：T-A1-01
- **前置條件**：目標為 local Docker PG 或 CI Testcontainer（Level 1/2）；備份快照已生成；migration 角色與應用角色分離已定義；DR-M1A2-002 未批准（故不建 refund_request）
- **交付物**：**7 張必要表** migration（version + checksum + 前置條件 + 驗證 + 回滾分析 + 補償）；還原腳本
- **範圍**：payment_intent / payment_attempt / provider_event（外部 Webhook）/ idempotency_record / outbox / inbox（內部事件去重）/ consumer_receipt；`payment_intent.order_id` 為 logical ref 無 FK；本階段不分區
- **禁止**：建立 refund_request 或任何第 8 張表；建 GCOS 錢包/商戶可提款餘額表；建 Ledger 寫入；假設所有 migration 可反向回滾
- **可重現驗收標準**：migration 執行退出碼 0；**六要素（版本 / Checksum / 前置條件 / 驗證 / 回滾分析 / 補償方案）逐項在台賬可查**；verify checksum PASS；對 7 表逐一 `SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname=...` 全部 = true；`SELECT to_regclass('refund_request')` IS NULL；金額欄位型別為 BIGINT；T-TEN-01~03 過

### T-A1-03 — Provider Adapter Interface

- **優先級/複雜度**：P0 / 中
- **依賴**：T-A1-01
- **前置條件**：contracts build 通過；08 §4 / PRD F.10 可讀
- **交付物**：Adapter 介面（getCapabilities/createPaymentIntent/retrievePayment/cancelPaymentIntent/verifyWebhook/parseWebhookEvent）；createRefund 僅介面佔位
- **範圍**：内部接口；`createPaymentIntent(payment_context, capability)` 輸入為測試 Fixture/Payment Context（§5.2），不依賴正式 Order 模組；B 能力 DISABLED
- **禁止**：虛構 Airwallex endpoint/欄位；Mock 方法帶 Airwallex 特有欄位；createRefund 有任何實作或註冊
- **可重現驗收標準**：方法與 F.10 逐項對應（diff 為空）；`grep -ri airwallex` 命中 0 個 endpoint 字串；getCapabilities 對 DISABLED 回 NOT_SUPPORTED；createRefund 方法體為空/throw NOT_IMPLEMENTED；T-ADP-01 過

### T-A1-04 — Mock Provider + 12 支付情境產生器

- **優先級/複雜度**：P0 / 高
- **依賴**：T-A1-03
- **前置條件**：Adapter 介面就緒；測試環境旗標 local/CI；本地測試簽名密鑰（測試專用值）已配置
- **交付物**：MockProviderAdapter；12 個支付情境註冊（§7.4）；本地測試簽名密鑰
- **範圍**：12 支付情境（含 MOCK-PAY-INCONSISTENT）；每情境輸出八項欄位（初始狀態/Provider 結果/Webhook 類型/預期 Payment 狀態/預期 Outbox/是否 unknown_review/是否允許履約/可重複測試方式）；外部 `external_event_id` 用 `mock_` 前綴；退款情境不註冊
- **禁止**：連接真實金融機構；使用真實 Provider 簽名密鑰；冒充真實 Provider；註冊退款情境
- **可重現驗收標準**：12 個 scenario_id 逐一可重跑（12/12 通過）；每情境輸出含 provider_mode:mock、is_test:true、scenario_id、external_event_id(mock_ 前綴)；情境定義八欄位齊全（§7.4 表）；退款情境註冊數 = 0；T-ADP-02/03 過

### T-A1-05 — Payment State Machine（支付子集）

- **優先級/複雜度**：P0 / 高
- **依賴**：T-A1-02, T-A1-03
- **前置條件**：資料表與 Adapter 介面就緒；06 §2 凍結狀態機可讀；§6.3 狀態邊界已確認
- **交付物**：狀態機 reducer；合法/非法轉換守衛；一致性檢查；審計紀錄
- **範圍**：06 §2 狀態機**支付子集**；重複成功/延遲成功/取消後成功/金額幣種不一致處理；unknown_review/needs_review 隔離態
- **禁止**：以 success URL/query param 當成功證據；終態回退；不一致仍標 succeeded；實作 requires_action 完整流程、disputed 拒付流程、refund_* 退款轉換（僅保留枚舉）
- **可重現驗收標準**：T-SM-01~06 過；非法轉換回 409 + 審計（有 history 列）；終態不回退；不一致進 unknown_review；enum 中 refund_*/disputed/requires_action 無任何轉換處理器（grep/code 斷言）

### T-A1-06 — Outbox/Inbox/Receipt + Relay/Consumer Worker

- **優先級/複雜度**：P0 / 高
- **依賴**：T-A1-02
- **前置條件**：7 張表 migration 已套用且 RLS/FORCE RLS 斷言過；PG 為唯一事實源；OPEN-M0-07/08/09 未決（以 PG 輪詢為權威）
- **交付物**：outbox-relay Worker；inbox Consumer；Consumer Receipt；重試/DLQ/受控 replay
- **範圍**：provider_event（外部）/inbox（內部）/receipt（依 event_id+consumer_name）責任邊界正確；Consumer 在**同一 T3** 完成 inbox 去重+業務狀態+下一 outbox+Receipt 更新；At-least-once；14 §3 五場景
- **禁止**：宣稱 Exactly-once；Redis 作唯一事實源；修改已發布 payload；重放改 event_id；拆分 T3 為多事務
- **可重現驗收標準**：T-PG-02 五場景 DB 狀態與 14 §3.10 一致；event_id 守恆；Receipt 命中不重做（PROCESSED 單筆）；T-WRK-01/02 過；同一 T3 的事務邊界有程式碼/追蹤證據

### T-A1-07 — Webhook 處理鏈（驗簽/持久化/ACK/異步）

- **優先級/複雜度**：P0 / 高
- **依賴**：T-A1-04, T-A1-06
- **前置條件**：Mock 情境與測試密鑰就緒；provider_event/inbox/receipt 表就緒；Consumer T3 原子性已驗證
- **交付物**：verifyWebhook（HMAC 本地測試密鑰）；parseWebhookEvent；provider_event 可靠持久化；快速 ACK + 異步處理
- **範圍**：PRD F.12；**先驗簽 + 可靠持久化 provider_event，後回 ACK**；ACK 與處理分離；event_id 去重；敏感欄位脫敏
- **禁止**：用真實 Provider 簽名密鑰；同步處理阻塞 ACK；驗簽/持久化失敗仍回成功 ACK；跳過去重
- **可重現驗收標準**：T-WH-01~06 過；無效簽名 signature_result=INVALID 且不回成功 ACK；重複事件無副作用；亂序不回退；provider_event 每行有 signature_result 與 process_state；ACK 時間點在持久化之後（時序追蹤證據）

### T-A1-08 — API 端點 + Mock API 門禁

- **優先級/複雜度**：P0 / 中
- **依賴**：T-A1-05, T-A1-07
- **前置條件**：支付狀態機與 Webhook 處理鏈就緒；**M1-A.1 無完整 RBAC（如實認知）**；測試身份門禁設計已確認（§9.3）
- **交付物**：POST/GET payment-intents、cancel、webhooks/mock、mock/scenarios 端點；Mock API 環境/身份門禁
- **範圍**：後端按 PaymentContext 建立；Idempotency-Key；不接受瀏覽器傳入 account/ref/平台費；僅 local/CI 註冊 Mock API，非測試環境啟動 fail-closed；`provider_mode` 不可由請求參數切換；測試身份最小化門禁
- **禁止**：新增未批准業務/退款 API；前端直連 DB；公開 Mock 支付成功入口；假設已有完整 RBAC；Live Provider 註冊
- **可重現驗收標準**：端點與 OpenAPI 子集匹配（校驗退出碼 0）；T-IDEM-01 過；無瀏覽器可信輸入；**T-MOCKENV-01/02 過（非測試環境啟動失敗、帶 provider_mode=live 被忽略並記審計）**；health 端點不受影響

### T-A1-09 — 測試矩陣全套 + PG 整合 + 隔離驗證 + Harness 事件鏈

- **優先級/複雜度**：P0 / 高
- **依賴**：T-A1-01…08
- **前置條件**：全部前置任務完成；local PG / CI Testcontainer 可用；Harness 標記 test_only 已落實
- **交付物**：§10 全部測試 ID 的自動化腳本 + 執行證據（命令輸出/DB 快照/審計）；E-04→E-09 Harness 事件鏈驗證
- **範圍**：Adapter/狀態機/Webhook/幂等/Tenant/PG 整合/Worker 重啟/Mock-Live 隔離/事件方向；Harness 驗證 E-04 → Order Harness → E-09 → Delivery Harness
- **禁止**：AI 自我評估冒充 PASS；假測試結果；Harness 產生真實 DownloadGrant/商品交付/正式履約紀錄；Payment 直接觸發 Delivery
- **可重現驗收標準**：全部測試 ID 實際通過（退出碼 0）；每項有 DB 驗證與失敗判定證據；Harness 事件鏈僅觀測到 E-04→E-09、無 Delivery 消費 E-04、無真實 Grant/履約記錄；verify:baseline PASS（21 檔）；無 Secret 命中

### T-A1-10 — 退款模擬（可選，P-OPEN，**未批准不啟動**）

- **優先級/複雜度**：P-OPEN / 高
- **依賴**：T-A1-05 + **DR-M1A2-002 書面批准**
- **前置條件**：**DR-M1A2-002 已批准（書面）**——未滿足則本任務不得啟動、不得建立任何退款產物
- **交付物（僅批准後）**：createRefund 實作；refund_request 表（獨立 migration）；Refund Success/Failure 情境；退款測試
- **範圍（僅批准後）**：原幣原通道；累計退款 ≤ captured；refund_request_id 全局唯一；Ledger 沖回唯一（僅經 E-07 事件）；E-07 語義不改
- **禁止**：未批准前實作任何退款；API 200 當到帳；Mock 退款進真實帳本；修改 E-07 凍結語義
- **可重現驗收標準（僅批准後）**：退款冪等、原幣、沖回唯一、T-REF 系列過；未批准時 `SELECT to_regclass('refund_request')` IS NULL 且無退款端點（作為 fail-closed 證據）

---

## 4. 建議執行順序與里程碑

| 階段 | 任務 | 里程碑產出 |
| --- | --- | --- |
| M1-A2-α 契約與資料 | T-A1-01, T-A1-02 | 契約 + 7 表 migration 通過 verify |
| M1-A2-β 支付核心 | T-A1-03, T-A1-04, T-A1-05 | Mock Adapter（PaymentContext）+ 12 情境 + 狀態機可跑 |
| M1-A2-γ 事件與 webhook | T-A1-06, T-A1-07 | Outbox/Inbox/Receipt + Webhook 鏈通過五場景 |
| M1-A2-δ API 與測試 | T-A1-08, T-A1-09 | 端點 + Mock API 門禁 + 全套測試證據 + Harness 事件鏈 |
| M1-A2-ε 退款（選） | T-A1-10 | **DR-M1A2-002 批准後**才啟動 |

---

## 5. 跨任務約束（全任務適用）

1. 每任務完成須有 Git Commit；遷移審查、安全審查、回滾方案齊備。
2. 7 張必要表 RLS ENABLE+FORCE；`app.tenant_id` 服務端解析 SET LOCAL，非不可偽造憑證；資料庫角色分離；本階段不分區。
3. 金額 minor units/Decimal，禁止 IEEE-754；四幣種分離。
4. At-least-once，不宣稱 Exactly-once；重放保留 original_event_id；Redis 非唯一事實源。
5. provider_event（外部 Webhook）/inbox（內部事件去重）/consumer_receipt（event_id+consumer_name）責任邊界不得混用；Consumer 同一 T3 完成去重+状態+outbox+Receipt。
6. Payment 不放行 Delivery、不直寫 Ledger；Harness 僅 test_only，E-04→E-09 事件鏈，不產生真實 Grant/履約。
7. 12 支付情境完整定義；退款情境不納入；`external_event_id` 用 `mock_` 前綴；requires_action/disputed/refund_* 僅枚舉不實作。
8. Mock API 僅 local/CI；非測試環境啟動 fail-closed；不可由請求參數切 Live；不假設完整 RBAC；B 全 DISABLED、live_enabled=false；Live Provider 不實作不註冊。
9. 無真實 Secret/Provider/Production DB/部署；refund_request 未批准不得建立；無 Ledger 寫入。
10. 未決決策（DR-M1A-001、DR-M1A2-002、OPEN-M1A2-01、EXT-*、OPEN-M0-*）維持 OPEN，不擅自決定。
11. 未實際執行測試不得標 PASS；驗收條件客觀可判定（退出碼/計數/DB 斷言/命令輸出）。

---

**結論**：9 個 P0 任務 + 1 個可選 P-OPEN 任務，每項具備前置條件與可重現驗收標準；必要表 7 張（refund_request 為 P-OPEN 不計入），依賴清晰、可獨立驗收。**狀態維持 PROPOSAL，等待創始人書面批准；未批准前不得開始任何任務的實際開發。**
