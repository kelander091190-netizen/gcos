# GCOS M1-A2-α · T-A1-01 驗收報告（Accepted-Delivery Record）

> 任務：**T-A1-01 契約與 DTO** — 創始人已批准（本輪狀態：T-A1-01 APPROVED；T-A1-02 PENDING；其餘 NOT AUTHORIZED）。
>
> 本報告如實記錄實際執行命令與輸出，**不以 AI 自我評估代替測試**。T-A1-01 完成後立即停止，未進入 T-A1-02。

---

## 0. 開始前必須修正（創始人指定，已完成）

| # | 要求 | 修正位置 | 狀態 |
| --- | --- | --- | --- |
| 1 | Migration 六要素統一為六項（版本 / Checksum / 前置條件 / 驗證 / 回滾分析 / 補償方案） | `M1A2_ENGINEERING_PLAN.md` §8.2（原「版本號/checksum/執行前置條件/執行結果驗證/回滾可行性分析/不可逆操作補償」統一）；`M1A2_TASK_BREAKDOWN.md` T-A1-02（原誤寫「七要素」→ 六要素） | 已完成 |
| 2 | OpenAPI 不得要求新增契約與整份 M0 OpenAPI 骨架 diff 為空，改為逐項追溯 PRD v2.2 與凍結文件 | `M1A2_TASK_BREAKDOWN.md` T-A1-01 驗收標準；`M1A2_ENGINEERING_PLAN.md` §13 T-A1-01；新增追溯表 `M1A2_TA101_DTO_TRACEABILITY.md` | 已完成 |
| 3 | 不得修改 `docs/07_OPENAPI_P0.yaml` 或其他凍結文件 | 未修改；sha256 驗證見 §7 | 已完成 |

---

## 1. 新增與修改文件清單

### 新增（9 個）

| 檔案 | 用途 |
| --- | --- |
| `packages/contracts/src/response.ts` | 共用 Response/Error 契約（OkEnvelope / ERROR_CODES / ErrorEnvelope） |
| `packages/contracts/src/payment.ts` | PaymentIntent / PaymentContext / MoneyMinor DTO + PAYMENT_STATES |
| `packages/contracts/src/webhook.ts` | WebhookEvent / ProviderEventRecord / WebhookAck DTO + 事件/驗簽/狀態枚舉 |
| `packages/contracts/src/payment.test.ts` | PaymentIntent DTO 單元測試（5 tests） |
| `packages/contracts/src/webhook.test.ts` | Webhook DTO 單元測試（6 tests） |
| `packages/contracts/src/openapi.m1a2.test.ts` | OpenAPI 3.1 契約結構/字段/追溯/退款排除驗證（16 tests） |
| `packages/contracts/openapi.m1a2.yaml` | 獨立 OpenAPI 3.1 M1-A.2 契約（`paths: {}`，僅 components.schemas） |
| `docs/M1A2_TA101_DTO_TRACEABILITY.md` | DTO 欄位與來源文件追溯表 |
| `docs/M1A2_TA101_ACCEPTANCE_REPORT.md` | 本驗收報告 |

### 修改（5 個）

| 檔案 | 變更 |
| --- | --- |
| `packages/contracts/src/index.ts` | 匯出 response / payment / webhook |
| `packages/contracts/package.json` | 新增 `test` 腳本 + `vitest` devDependency（僅測試配置） |
| `pnpm-lock.yaml` | 反映 contracts 新增 vitest（復用既有 2.1.9，未引入新版本） |
| `docs/M1A2_ENGINEERING_PLAN.md` | 開始前修正 §8.2 六要素、§13 T-A1-01 追溯口徑 |
| `docs/M1A2_TASK_BREAKDOWN.md` | 開始前修正 T-A1-01/T-A1-02 驗收標準 |

> 未新增退款 DTO/API、未建立 Payment API、未實作 Mock Provider、未實作 Webhook 處理流程、未建立任何業務 migration/資料表、未修改 package 配置以外的工程配置。

---

## 2. DTO 欄位與來源文件追溯表

詳見 `docs/M1A2_TA101_DTO_TRACEABILITY.md`（逐欄位追溯 PRD-PAY-002/004/005/006 與 D04/D06/D07/D08/D14/PLAN）。摘要：

| DTO | 欄位數 | 主要來源 | 備註 |
| --- | --- | --- | --- |
| Response/Error | OkEnvelope 3 + ErrorEnvelope 5 + 15 錯誤碼 | D07 schemas.Error/responses.Ok；shared/response.ts | 錯誤碼全為既有值，未新增 |
| PaymentIntent | 13 | PRD-PAY-004/005；D04 §2.4；D06 §2；D07 Money | order_id 為 logical ref 無 FK |
| PaymentContext | 9 | PLAN §5.2；PRD-PAY-004/005；D14 §4.1 | test_only fixture |
| WebhookEvent | 9 | PRD-PAY-006；D14 §4.1；PLAN §7.3 | external_event_id `mock_` 前綴 |
| ProviderEventRecord | 10 | D04 §2.4；PLAN §7.2 | 外部 Webhook 持久化紀錄 |
| WebhookAck | 4 | PRD-PAY-006；D14 §3.8 | ACK ≠ 業務完成 |

**退款排除**：無 Refund DTO；`ERROR_CODES` 中 `REFUND_NOT_ALLOWED` 為 D07 既有錯誤碼機械保留；`PAYMENT_STATES` 中 refund_*/disputed 僅詞彙保留（PLAN §6.3 明確不實作轉換）。

---

## 3. OpenAPI 3.1 驗證結果

以 `packages/contracts/src/openapi.m1a2.test.ts`（16 tests）驗證：

| 檢查項 | 結果 |
| --- | --- |
| `openapi: 3.1.0` | PASS |
| M1-A.2 title / version | PASS |
| `paths: {}`（無端點，T-A1-01 僅授權契約） | PASS |
| 明確宣告「非 07 骨架 diff」 | PASS |
| PaymentState 14 值完整詞彙 | PASS |
| PaymentContext/PaymentIntent/MoneyMinor schema 存在 | PASS |
| amount_minor = integer/int64（無浮點） | PASS |
| WebhookEventType 僅 E-03/E-04/E-05 | PASS |
| `mock_` 命名空間 + persist-then-ACK 語義 | PASS |
| provider_event 與 inbox/consumer_receipt 區分說明 | PASS |
| 無 Refund schema 名稱 | PASS |
| enum 無 E-06/E-07 | PASS |
| 每個 schema 帶 `x-trace` 且引用 PRD/凍結文件 | PASS |

> `pnpm --filter @gcos/contracts test`：3 files / **27 tests PASS**。

---

## 4. DTO 單元測試結果

| 檔案 | tests | 結果 |
| --- | --- | --- |
| `payment.test.ts` | 5 | PASS |
| `webhook.test.ts` | 6 | PASS |
| `openapi.m1a2.test.ts` | 16 | PASS |
| **合計** | **27** | **PASS（0 failed）** |

---

## 5. 現有 CI 完整測試結果（模擬 CI workflow 全部步驟）

| 步驟 | 命令 | 結果 |
| --- | --- | --- |
| 1 | `pnpm verify:baseline` | PASS（21 baseline files verified OK） |
| 2 | `pnpm typecheck` | PASS（contracts/shared/api/web/worker 全過） |
| 3 | `pnpm lint` | PASS（apps/api/web/worker 全過） |
| 4 | `pnpm format:check` | PASS（All matched files use Prettier code style） |
| 5 | `pnpm test` | PASS（全量 36 tests：contracts 27 + shared 5 + api 2 + web 1 + worker 1） |
| 6 | `pnpm build` | PASS（5 workspaces build 成功，含 Next.js 靜態生成） |
| 7 | secret scan | **見下方「尚未解決問題」——M1-A.1 既有描述性文本命中，非本輪引入新增 Secret** |

> M1-A.1 現有 CI 未被破壞：typecheck/lint/format/test/build/baseline 全 PASS；僅新增 contracts 的 test 腳本與既有 vitest 依賴，未改動 CI workflow 或其他包配置。

---

## 6. Git Commit ID

| Commit | 範圍 | ID |
| --- | --- | --- |
| Commit 1 | 方案文檔修訂與開始前修正（PLAN v2 / TASK v2 / REVISION_REPORT） | `d9452ccfd7f899b2c90c37bc7be30185e90581ef` |
| Commit 2 | T-A1-01 契約與 DTO 實作（本任務） | `ef205478b43dda349e1895fba02947b351871c0c` |

> 兩個 Commit 均為本輪建立；T-A1-01 實作（DTO/OpenAPI/測試/追溯表）為**獨立 Commit** `ef20547`，未混合 T-A1-02 或任何 migration。Commit ID 由 `git rev-parse HEAD` 實際取得。

---

## 7. 凍結基線完整性驗證

| 驗證 | 命令 | 結果 |
| --- | --- | --- |
| 21 檔基線 | `pnpm verify:baseline` | PASS |
| 9 檔 sha256sum -c（PRD DOCX/MD、03/12/14/16/17/18/19） | `sha256sum -c` | 9/9 OK |
| `docs/07_OPENAPI_P0.yaml` | `sha256sum` 比對 manifest | `ccb6d303…e107a7a` 一致，未修改 |
| 凍結 ADR（docs/13） | 未觸碰 | PASS |
| 本輪新增檔 secret scan | 逐檔 grep | 0 hit |
| dist 產物 | `git ls-files packages/contracts/dist` | 未追蹤（符合 .gitignore） |

---

## 8. 尚未解決的問題清單

1. **DR-M1A2-002（OPEN，維持）**：退款 DTO/API/表/事件/流程均未建立；`REFUND_NOT_ALLOWED` 僅為 D07 既有錯誤碼保留，非退款獲批。退款情境不納入 12 支付情境。
2. **OPEN-M1A2-01（OPEN，維持）**：external_event_id 唯一範圍（全局 vs `(provider_id, external_event_id)`）待 ADR；本契約維持全局口徑 + `mock_` 前綴。
3. **CI secret scan 誤報（M1-A.1 既有）**：`.github/workflows/ci.yml` 第 29 行本身含 `sk_live_`/`whsec_`/`AKIA…` 正則字面量，且 `docs/ENVIRONMENT_VARIABLES.md`、`docs/M1A1_PROGRESS_REPORT.md`、`docs/TESTING_GUIDE.md` 含掃描規則描述文字，`git grep` 會命中。此為 M1-A.1 既有狀態（Progress Report 第 14 項記為 PASS），非本輪引入；本輪新增檔逐檔掃描 0 hit。因「不得破壞 M1-A.1 現有 CI」且不在 T-A1-01 授權範圍，**本輪未修改 CI workflow**。建議後續獨立處理（讓掃描排除 CI 腳本自身與文檔描述）。
4. **Swagger 3.0/3.1 差異（後續待辦）**：`@nestjs/swagger` 執行期產生 3.0.0，靜態契約以 3.1 為權威；T-A1-01 未涉及執行期 swagger，僅靜態契約。
5. **T-A1-02 未啟動**：七張必要表 Migration 尚未建立，等待創始人下一階段書面授權。

---

## 9. 停止聲明

T-A1-01 完成後**立即停止**：未開始 T-A1-02，未建立任何資料表或 migration，未建立 Payment API，未實作 Mock Provider 或 Webhook 處理流程，未連接任何真實 Provider，未新增真實 Secret，未部署 Production，未修改 PRD v2.2 / M0 Manifest / docs/01–19 / 凍結 ADR。等待創始人審核 DTO、OpenAPI 契約與測試結果。
