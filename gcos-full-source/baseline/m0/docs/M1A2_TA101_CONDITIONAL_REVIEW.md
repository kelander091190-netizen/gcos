# GCOS M1-A2-α · T-A1-01 條件修訂執行指令

## 一、任務定位

現在執行 GCOS M1-A2-α · T-A1-01 的條件修訂。

目前 Git HEAD：`45b8e2c`

上一輪獨立審查結論：PASS WITH CONDITIONS。

本輪只處理已提交的條件修訂，不代表 T-A1-02 已獲批准。

本輪目標：

1. 落實金額精度安全限制。
2. 修正 OpenAPI 3.1 規範錯誤並加入真正的 Validator。
3. 修正 Webhook 狀態的錯誤追溯，將未獲批准的枚舉明確標記為 OPEN。
4. 提交 WebhookAck 語義修訂方案，但不得自行擴大契約。
5. 完成測試、文件追溯、Git 證據與創始人審查報告。

## 二、嚴格禁止事項

本輪禁止：

- 不得開始 T-A1-02。
- 不得建立任何 Migration。
- 不得建立任何業務資料表。
- 不得建立 Mock Provider。
- 不得建立 Payment API。
- 不得建立 Webhook Handler。
- 不得實作退款。
- 不得接入 Airwallex 或任何真實支付服務。
- 不得建立真實支付流程。
- 不得修改 M0 凍結文件。
- 不得修改 PRD v2.2。
- 不得擅自修改 M1-A.1 已完成的 shared/money.ts。
- 不得擅自改變已批准的欄位語義。
- 不得將 OPEN_DECISION 寫成已批准決策。
- 不得執行 Production 部署。
- 不得加入任何真實密鑰或支付憑證。

如遇到必須修改 M0 凍結文件、M1-A.1 已完成契約或其他已批准基礎文件的情況，立即停止該項工作，提交影響分析，不得自行修改。

## 三、D-01：金額精度修訂

採用方案 A 作為本階段的候選執行方案。

要求：

1. 保留現有 TypeScript `amount_minor: number` 契約。
2. 所有 amount_minor 輸入邊界必須驗證：
   - `Number.isSafeInteger(amount_minor) === true`
   - `amount_minor >= 0`
   - 不得接受超過 `Number.MAX_SAFE_INTEGER` 的值。
3. OpenAPI 的 amount_minor 必須明確增加：
   - `maximum: 9007199254740991`
   - 與安全整數限制一致的 description。
4. 不得繼續宣稱目前 number DTO 完整支援 int64。
5. 補充邊界測試：
   - 0
   - 1
   - Number.MAX_SAFE_INTEGER
   - Number.MAX_SAFE_INTEGER + 1
   - 負數
   - 小數
   - NaN
   - Infinity
6. 不得使用一般 JavaScript number 進行未經控制的金額計算。
7. 費率、分帳、匯率、退款、累計金額等計算，必須在後續實作中使用 BigInt 或確定性 Decimal，並遵循已批准的捨入規則。
8. 本輪只修訂 DTO 邊界驗證與契約文件，不實作支付業務計算。
9. 超出安全整數範圍時，使用既有 VALIDATION_ERROR，並提供明確拒絕語義；不得擅自新增錯誤碼。

注意：方案 A 是目前階段的契約限制，不代表永久放棄方案 B。正式支付／退款上線前仍須重新審查金額表示方式。

## 四、D-02：OpenAPI 3.1 修訂

1. 修正 `packages/contracts/openapi.m1a2.yaml` 中不符合 OpenAPI 3.1 的 `nullable: true`。
2. 使用符合 OpenAPI 3.1／JSON Schema 2020-12 的 null 表達方式。
3. 不得為了讓 Validator 通過而刪除必要欄位或改變既有業務語義。
4. `info.license`：
   - 只有在專案已確定真實授權資訊時才填寫。
   - 未確定時不得編造授權名稱或 URL。
5. 保留原有 16 項契約內容一致性測試。
6. 加入真正的 OpenAPI 3.1 Validator：
   - 使用 `@redocly/cli@2.82.0`。
   - 優先採用專案可重現的固定版本。
   - 加入 CI 驗證步驟。
   - 不得使用浮動版本。
7. 驗證必須包含：
   - OpenAPI 3.1 lint。
   - `$ref` 完整性。
   - 現有 16 項契約測試。
8. 對 `paths: {}` 和暫時未被引用的 components：
   - 保留目前階段設計。
   - 明確說明是 T-A1-01 契約定義階段的預期狀態。
   - 不得把真正的規範錯誤設定成忽略。
9. 最終必須提交實際 Validator 命令、版本、exit code、錯誤數及警告數。

不得修改 M0 凍結的 `docs/07_OPENAPI_P0.yaml`。

## 五、D-03：Webhook 狀態追溯修訂

目前發現：

`WEBHOOK_PROCESS_STATES` 的五個值：

- RECEIVED
- PROCESSING
- PROCESSED
- FAILED
- DEAD_LETTER

沒有得到 M0 凍結文件明確批准。

而原追溯來源 docs/14 §3.9 定義的是 consumer_receipt 狀態，不是 provider_event 狀態。

本輪要求：

1. 修正錯誤的追溯表述。
2. 不得宣稱上述五個值已獲 M0 凍結文件批准。
3. 將 `provider_event.process_state` 列為 OPEN_DECISION。
4. 建立或更新 `OPEN-M1A2-02` 決策紀錄。
5. 明確區分：
   - provider_event：外部 Provider Webhook 持久化紀錄。
   - inbox：內部 Consumer 去重紀錄。
   - consumer_receipt：單一 Consumer 處理結果。
6. 不得把 consumer_receipt 的狀態枚舉直接複製到 provider_event。
7. DEAD_LETTER 暫時只視為待決定的隔離／處理機制，不得自行加入已批准枚舉。
8. `SIGNATURE_RESULTS` 的 VALID / INVALID / UNVERIFIED 也必須標記為候選契約值，直到有明確批准依據。
9. 保留已正確追溯的 WEBHOOK_EVENT_TYPES（E-03/E-04/E-05）。

本輪不自行選擇最終枚舉，不得藉由修改程式碼使 OPEN_DECISION 變成既定契約。

如果現有 DTO 已包含未批准枚舉，應提出最小修訂方案及相容性分析，等待創始人批准後才可修改。

## 六、D-04：WebhookAck 語義修訂方案

本輪只提交完整修訂提案，不自行改變尚未批准的契約。

必須清楚區分：

1. 請求已收到。
2. 驗簽成功。
3. 驗簽失敗。
4. 驗簽結果未知。
5. 原始事件已可靠持久化。
6. 事件已接受非同步處理。
7. Consumer 業務處理完成。

硬性要求：

- 成功 ACK 不代表付款成功。
- 成功 ACK 不代表訂單完成。
- 成功 ACK 不代表交付完成。
- 驗簽失敗不得回傳成功 ACK。
- 驗簽結果未知不得偽裝為驗簽成功。
- 只有在滿足已批准的驗簽、持久化及接收條件後，才可回傳接受處理的 ACK。
- Consumer 後續處理失敗，不應被混淆為原始 Webhook 接收失敗。

請提交：

1. 現有 WebhookAckDto 問題分析。
2. 建議 DTO 欄位及型別。
3. 成功、驗簽失敗、驗簽未知、持久化失敗等情境的回應矩陣。
4. HTTP 狀態碼建議及其依據。
5. 與 PRD v2.2、docs/04、docs/07、docs/14 的追溯表。
6. 向後兼容性分析。
7. 是否需要新增 OPEN_DECISION。

在創始人書面批准之前，不得修改 WebhookAckDto 的正式欄位、HTTP 契約或業務語義。

## 七、測試要求

完成後至少執行：

1. contracts 全部測試。
2. workspace 全部測試。
3. TypeScript typecheck。
4. lint。
5. format check。
6. build。
7. baseline 驗證。
8. Secret scan。
9. OpenAPI 3.1 Validator。
10. OpenAPI bundle／$ref 驗證。
11. 金額安全整數邊界測試。

每一項都必須提供真實命令與實際結果。

測試失敗不得隱藏、跳過或改寫成成功。

## 八、Git 管理要求

1. 開始前確認 HEAD 是否仍為 `45b8e2c`。
2. 記錄當前工作目錄狀態。
3. 修改前先列出預計變更檔案。
4. 不得修改 M0 凍結文件。
5. 不得修改 M1-A.1 已批准契約。
6. 將不同修訂分開提交，方便回溯。
7. 每次提交後記錄完整 commit hash。
8. 最後確認 `git status`。
9. 不得把尚未批准的方案或 OPEN_DECISION 偷渡進正式實作。

## 九、最終交付報告

請建立：

`docs/M1A2_TA101_CONDITIONAL_REVISION_REPORT.md`

報告必須包含：

1. 本輪實際完成項目。
2. 未完成項目及原因。
3. D-01～D-04 各項決策狀態。
4. 修改檔案清單。
5. 未修改的凍結文件核驗。
6. 金額精度測試結果。
7. OpenAPI Validator 實際結果。
8. Webhook 狀態追溯表。
9. WebhookAck 修訂提案。
10. 向後兼容性分析。
11. 所有測試命令與結果。
12. Secret scan 結果。
13. Git commit hash。
14. 最終 Git 工作目錄狀態。
15. 仍待創始人批准的事項。

最後提供一份簡明的創始人決策表，明確標記：

- 已完成且可接受。
- 已修正但待批准。
- OPEN_DECISION。
- 尚未執行。
- 不得進入 T-A1-02 的原因。

## 十、停止條件

本輪完成後立即停止。

不得自行開始 T-A1-02。

不得建立 Migration、資料表、Mock Provider、Payment API 或 Webhook Handler。

等待創始人審查並書面授權下一階段。


### 4.2 問題診斷

目前 `WebhookAckDto = { ok: true, external_event_id, request_id, accepted_for_async_processing: true }` 有兩處語義風險：

1. **S2/S3/S4 被壓縮**：驗簽三態在 ACK 中完全消失。docs/07 PAY-006 定義 `202 Persisted for async processing` 與 `400 Invalid signature or payload`——這兩個 HTTP 結果才承載「驗成/驗敗」區分，但 DTO 本身並未反映，易導致「一律回 202 + ok:true」的誤實作。
2. **S1/S5 與 S6 混淆風險**：欄位名 `ok: true` 過於籠統，可能被誤讀為「業務成功」。PLAN §7.1 已明文「ACK 僅代表已收到並可靠保存，不代表業務已處理」，但 DTO 型別未把這條約束固化。

### 4.3 契約修訂提案（**僅提案，不擴張 API、不建 Handler**）

提案：**把 ACK 拆分為「驗簽/持久化結果」與「非同步接受」兩層，且明確排除業務完成語意**。

```
// 提議（未實作）
WebhookAckDto =
  | { ok: true, external_event_id, request_id,
      signature_result: 'VALID',                 // S2 顯式
      persisted: true,                            // S1 顯式
      accepted_for_async_processing: true }       // S5 顯式
  // S3/S4 不回成功 ACK：由 400/422 錯誤 envelope 表達（沿用 docs/07 400）
  // S6 永不進 ACK：業務完成由 Consumer Receipt 查詢（docs/14 §3.9）
```

配套約束（書面化）：

- **S3/S4** → 不回 `WebhookAckDto`，改回 Error envelope（`code` 可用既有 `SIGNATURE_INVALID` 或 `VALIDATION_ERROR`；需決策是否新增碼，新增碼涉及凍結 07，本輪禁止）。
- **S6** → 禁止在 ACK 中出現 `completed`／`succeeded` 等欄位；文件與註解明示「ACK ≠ 履約／入帳」。
- 保留 `accepted_for_async_processing` 並加註「不代表業務完成」。

**待批准決策 D-04**：是否採用拆分 ACK；驗簽失敗的錯誤碼（沿用既有 vs 新增需改凍結 07）；是否調整 `WebhookAckDto` 欄位。

---

## 問題五：PaymentContextDto 安全檢查

### 5.1 現況確認

`PaymentContextDto` 定義於 `payment.ts`，含 `tenant_id: Ulid`、`payment_context_id`、`amount_minor`、`currency`、`transaction_currency`、`quote_snapshot_hash?`、`idempotency_key`、`is_test: true`、`provider_mode: 'mock'`。

- PLAN §5.2 明確：這是 **createPaymentIntent 的 test fixture / Payment Context**，且 order_id 僅 logical ref。
- PLAN §9.1：端點不接受瀏覽器傳入 account／provider ref／平台費。
- PLAN §9.3：`provider_mode` 僅由服務端配置注入，請求中的 `provider_mode`/`live_enabled`/`env` 一律忽略並記審計。
- `docs/04` + AGENTS.md：租戶隔離必須服務端執行，不信任客戶端 `tenant_id`。

> **結論**：設計意圖上 `PaymentContextDto` 是**服務端 test fixture**，不是「允許瀏覽器直接提供 tenant_id 的公開 API DTO」。但**型別本身無法阻止誤用**：`tenant_id`、`amount_minor`、`provider_mode` 都是普通欄位，若直接把此 DTO 當作 HTTP body 的型別，瀏覽器即可填寫 `tenant_id`（越權風險）與 `provider_mode`（繞過 mock 隔離）。

### 5.2 防止錯誤使用的型別／註解方案（提請批准）

| 方案                | 做法                                                                                                                                                    | 優點                               | 限制                          |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | --------------------------- |
| F-1 拆分輸入/內部型別（推薦） | 另立 `CreatePaymentIntentRequest`（瀏覽器可見，**不含** tenant_id / provider_mode / is_test / 平台費），服務端組裝成 `PaymentContextDto`（標 `test_only` / `server_derived`）。 | 從型別根源切開信任邊界；與 PLAN §9.1/§9.3 一致。 | 需新增 DTO（仍屬契約，不涉及 API 實作）。   |
| F-2 Branded type  | `tenant_id: Ulid & { __serverDerived: unique symbol }`，服務端工廠函式唯一產出。                                                                                   | 編譯期阻止客戶端憑空構造。                    | 需搭配工廠函式；跨包序列化需小心。           |
| F-3 `Omit` 公開型別   | `type PublicIntentInput = Omit<PaymentContextDto, 'tenant_id' \| 'provider_mode' \| 'is_test'>`。                                                      | 改動小、語意清楚。                        | `Omit` 僅编译期，執行期仍需驗證。        |
| F-4 註解 + 執行期守衛    | JSDoc `@server-only`／`@test-only` + 執行期忽略並審計請求中的 tenant_id/provider_mode（PLAN §9.3）。                                                                  | 雙保險，貼近 M0「服務端執行授權」。              | 需與 T-A1-08（API 門禁）配合，本輪不實作。 |

**建議組合**：F-1（推薦）＋ F-4（註解與執行期守衛在 T-A1-08 落實）；若要求編譯期更強約束可加 F-2。

**待批准決策 D-05**：是否新增 `CreatePaymentIntentRequest` 公開 DTO 並把 `PaymentContextDto` 標為 server-only test fixture；是否採用 branded type。

---

## 凍結文件追溯依據總表

| 主題                               | 凍結依據                                        | 得到的結論                                | 是否有凍結定義                    |
| -------------------------------- | ------------------------------------------- | ------------------------------------ | -------------------------- |
| 金額禁 IEEE-754                     | PRD v2.2 FEE-004 L2209；E3 L4245             | 禁止浮點金額                               | ✅ 明確                       |
| 金額型別 int64                       | docs/07 L339 `Money.amount_minor`           | OAS int64                            | ✅ 明確                       |
| 金額精確類型                           | docs/04 L131「integer minor units 或 Decimal」 | 整數最小單位或 Decimal                      | ✅ 明確                       |
| DB 金額 BIGINT                     | PLAN §8 L338                                | 規劃（未實作）                              | ⚠ 規劃，非凍結                   |
| Webhook 驗簽/持久化/ACK               | PRD PAY-006 L2380-2388；PLAN §7.1 L262-270   | 先持久化再 ACK；驗敗不回成功 ACK                 | ✅ 明確                       |
| 202/400 回應                       | docs/07 L245-246                            | 202 Persisted / 400 Invalid          | ✅ 明確                       |
| Consumer Receipt 4 態             | docs/14 §3.9 L139                           | RECEIVED/PROCESSING/PROCESSED/FAILED | ✅ 明確                       |
| DLQ 機制                           | docs/14 §3.7 L111；PRD PAY-006 L2388         | 隔離/告警機制                              | ✅ 機制明確，**枚舉值無**            |
| provider_event.process_state 5 值 | docs/04/07/14、PLAN 均未定義                     | 追溯表誤植                                | ❌ **無 → OPEN-M1A2-02**     |
| SIGNATURE_RESULTS 三值逐字           | docs/04 僅欄位名；PRD 僅語意                        | 值為自訂                                 | ⚠ **部分 → OPEN-M1A2-02/03** |
| E-03/E-04/E-05 事件型別              | docs/14 §4.1 L253-255                       | 明確定義                                 | ✅ 明確                       |

---

## 向後兼容性分析

| 決策                              | 若批准的向後相容性                             | 受影響檔案                                | 遷移風險                              |
| ------------------------------- | ------------------------------------- | ------------------------------------ | --------------------------------- |
| D-01 金額方案 A                     | 完全相容（僅加驗證 + `maximum`）                | `payment.ts`、`openapi.m1a2.yaml`、追溯表 | 低                                 |
| D-01 金額方案 B                     | **破壞性**（number→string）                | 上述 + `shared/money.ts` + 所有測試夾具      | 中～高                               |
| D-02 修 E-1（nullable→type array） | 契約語義等價，相容                             | `openapi.m1a2.yaml`（+ CI）            | 低                                 |
| D-03 process_state 改定義          | 若改 DTO 值集合，型別相容但語意變                   | `webhook.ts`、追溯表、OpenAPI             | 中（需同步 12 情境的 signature_result 預期） |
| D-04 WebhookAck 拆分              | 新增必要欄位，**破壞**依賴舊 ACK 形狀的 consumer（尚無） | `webhook.ts`、OpenAPI                 | 低（尚無 consumer）                    |
| D-05 PaymentContext 拆分          | 新增公開 DTO，向後相容                         | `payment.ts`、OpenAPI                 | 低                                 |

> 所有修訂均**不觸及 M0 凍結文件**（docs/01–19、PRD、Manifest、凍結 ADR）；涉及凍結檔的選項（如 D-03 方案 iii、D-04 新增錯誤碼）已標明需另行 ADR，本輪不執行。

---

## 尚待創始人批准的決策

| 決策       | 主題                                               | 建议                                                      | 必須書面批准 |
| -------- | ------------------------------------------------ | ------------------------------------------------------- | ------ |
| **D-01** | 金額精度路線                                           | Mock 階段採 A + safe-integer guard + 服務端 BigInt；正式上線前重評 B  | ✅      |
| **D-02** | OAS 3.1 錯誤修正                                     | 修 `nullable`（E-1）、補 license、加 ignore 註解、CI 納入 validator | ✅      |
| **D-03** | `OPEN-M1A2-02` process_state／signature_result 枚舉 | 選方案 i/ii，改 DTO 與追溯表；不得宣稱已批准                             | ✅      |
| **D-04** | WebhookAck 語義                                    | 採拆分提案；驗敗錯誤碼策略                                           | ✅      |
| **D-05** | PaymentContextDto 安全                             | 採 F-1＋F-4（可加 F-2）                                       | ✅      |

**既有 OPEN 維持不變**：DR-M1A2-002（退款）、OPEN-M1A2-01（external_event_id 唯一範圍）、DR-M1A-001、EXT-*、OPEN-M0-*。

---

## 實際測試與 Validator 證據

### 9.1 16 項契約內容一致性檢查（重新定性，**保留**）

命令：`pnpm --filter @gcos/contracts exec vitest run --reporter=verbose`

| 項目                     | 結果                                        |
| ---------------------- | ----------------------------------------- |
| OpenAPI 結構類（4）         | PASS                                      |
| 支付契約 schema 類（4）       | PASS                                      |
| Webhook 契約 schema 類（3） | PASS                                      |
| 退款排除類（3）               | PASS                                      |
| 追溯 x-trace 類（2）        | PASS                                      |
| 合計                     | **16/16 PASS**（3 files / 27 tests 全 PASS） |

> 定性更正：這 16 項是**文字/結構一致性檢查**，不構成完整 OAS 規範驗證；完整規範驗證以 §9.2 的 Redocly 結果為準。

### 9.2 OAS 3.1 規範驗證（真正 Validator）

| 命令                                                     | 退出碼   | 結果                                 |
| ------------------------------------------------------ | ----- | ---------------------------------- |
| `npx @redocly/cli@2.82.0 lint <openapi.m1a2.yaml>`     | **1** | 1 error（E-1 nullable）+ 10 warnings |
| `npx @redocly/cli@2.82.0 lint --extends=minimal <...>` | **1** | 1 error（E-1，兩套規則一致）+ 9 warnings    |
| `npx @redocly/cli@2.82.0 bundle <...> -o bundled.yaml` | **0** | $ref 解析完整，bundle 成功                |

- Validator：`@redocly/cli` **2.82.0**；安裝於 `/tmp/oas31-validator`，未污染 workspace 依賴。
- 錯誤與警告逐項見 §2.3、§2.4。**本輪未修正 E-1**（待 D-02 批准）。

### 9.3 金額精度實測

命令：`node -e "…"`（見 §1.2）。結果：`MAX_SAFE=9007199254740991`；字面量 `9007199254740993` 解析後為 `9007199254740992`；`JSON.parse` 大整數丟精度；int64 上界約為 safe 上界的 1024 倍。**證明 number/int64 精度落差真實存在**。

### 9.4 凍結基线完整性

命令：`pnpm verify:baseline` → `[verify-baseline] PASS: 21 baseline files verified OK`。本輪**未修改**任何凍結檔；`docs/07_OPENAPI_P0.yaml` 未被触碰。

---

## 本輪 Git 狀態

| 項目       | 實際值                                                                                                     |
| -------- | ------------------------------------------------------------------------------------------------------- |
| 分支       | `main`                                                                                                  |
| HEAD     | `45b8e2c22a4ac9628b661391b535dcdcba1d71f2`（**未變，本輪無 Commit**）                                           |
| 工作區      | 未跟蹤檔案：`docs/M1A2_TA1_01_FOUNDER_REVIEW_PACKAGE.md`（上一輪審查包）、`docs/M1A2_TA101_CONDITIONAL_REVIEW.md`（本報告） |
| 已跟蹤檔案改動  | **無**（`git status` 無 `M`/`A`/`D` 條目）                                                                    |
| 凍結檔改動    | **無**                                                                                                   |
| 程式碼／配置改動 | **無**（未改 `package.json`／`pnpm-lock.yaml`／任何 `.ts`／`.yaml` 交付物）                                          |

> 本輪**不建立 Git Commit**（僅提交分析與提案，等待創始人批准後再决定是否連同修訂一併提交）。validator 安裝於 `/tmp`，不進入版本庫。

---

## 停止聲明

本報告完成後**立即停止**：未進入 T-A1-02、未建立 Migration／業務資料表、未建立 Mock Provider／Payment API／Webhook Handler、未實作退款、未修改 M0 凍結文件、未改變金額契約、未建立 Git Commit。五項決策（D-01～D-05）**全部等待創始人書面批准**；批准前 T-A1-01 現有交付物保持不變，`WEBHOOK_PROCESS_STATES` 等自訂列舉應視為 `provisional / OPEN`。
