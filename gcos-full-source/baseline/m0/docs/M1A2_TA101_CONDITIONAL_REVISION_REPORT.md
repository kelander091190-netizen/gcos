# GCOS M1-A2-α · T-A1-01 條件修訂執行報告

> **任務**：T-A1-01 創始人獨立審查（PASS WITH CONDITIONS）後的條件修訂。
>
> **開工 HEAD**：`45b8e2c22a4ac9628b661391b535dcdcba1d71f2`（已確認）。
>
> **範圍**：落實 D-01（金額精度）、D-02（OpenAPI 3.1 Validator）、D-03（Webhook 狀態追溯與 OPEN 標記）；D-04（WebhookAck）僅提交提案。
>
> **未進入 T-A1-02**；未建立任何 Migration／業務資料表／Mock Provider／Payment API／Webhook Handler；未實作退款；未接真實 Provider；未部署 Production；未加入真實密鑰。

---

## 1. 本輪實際完成項目

| # | 項目 | 狀態 |
| --- | --- | --- |
| D-01 | 金額安全整數邊界守衛 + OpenAPI maximum + 邊界測試 | ✅ 已完成 |
| D-02 | 修正 `nullable` OAS 3.1 錯誤 + 固定 `@redocly/cli@2.82.0` + lint/bundle + CI | ✅ 已完成 |
| D-03 | 修正錯誤追溯 + provider_event.process_state 列 OPEN-M1A2-02 + 三者責任邊界 | ✅ 已完成（僅追溯與標記，枚舉值未改） |
| D-04 | WebhookAck 七狀態語意修訂提案 | ✅ 已提交提案（未改契約） |
| 測試 | 11 項命令全數實際執行 | ✅ 全 PASS |
| Git | 分修訂獨立 Commit | ✅ 見 §13 |

## 2. 未完成項目及原因

| 項目 | 原因 |
| --- | --- |
| D-03 枚舉值最終選擇 | 指令要求「不自行選擇最終枚舉，不得藉由修改程式碼使 OPEN_DECISION 變成既定契約」；列 OPEN-M1A2-02，待創始人裁決。 |
| D-04 WebhookAckDto 正式欄位／HTTP 契約修改 | 指令要求「書面批准前不得修改」；僅提交提案。 |
| 方案 B（十進位字串 + BigInt）切换 | 需改 M1-A.1 `shared/money.ts`（凍結已完成契約）並涉及凍結 07；本輪禁止，已停止該方向並提交影響分析（見報表 D-01 / 決策表）。 |
| 真實支付計算（費率／分帳／匯率／退款／累計） | 屬 T-A1-05 之後，本輪僅 DTO 邊界驗證；依 PRD FEE-004 future work 用 BigInt／Decimal。 |

## 3. D-01～D-04 決策狀態

| 決策 | 狀態 | 說明 |
| --- | --- | --- |
| D-01 | **已修訂（待批准）** | 方案 A 落地：保留 `number`，`validateAmountMinor()` 守衛（safe integer／≥0／≤MAX_SAFE_INTEGER），超限用既有 `VALIDATION_ERROR`；OpenAPI `minimum:0`/`maximum:9007199254740991`。方案 B 未永久放棄。 |
| D-02 | **已修訂（待批准）** | `nullable:true` → `type:[object,'null']`；固定 Validator；未编造 license（配置關掉 `info-license` 警告）；真正的 struct 錯誤保持 error，未忽略。 |
| D-03 | **OPEN_DECISION（枚舉值未改）** | 追溯修正完成；`provider_event.process_state`／`signature_result` 標 CANDIDATE（OPEN-M1A2-02）；枚舉值一字未動。 |
| D-04 | **提案（待批准）** | 七狀態區分、建議 DTO、回應矩陣、HTTP 建議、追溯、相容性；`WebhookAckDto` 未改。 |

## 4. 修改檔案清單

### 新增（5）

| 檔案 | 用途 |
| --- | --- |
| `packages/contracts/src/amount.ts` | D-01 金額邊界守衛 `validateAmountMinor()` + `MAX_SAFE_AMOUNT_MINOR` |
| `packages/contracts/src/amount.test.ts` | D-01 邊界測試（11 tests） |
| `packages/contracts/redocly.yaml` | D-02 Validator 配置（固定 2.82.0；僅關非規範警告，struct 保持 error） |
| `docs/M1A2_OPEN_DECISIONS.md` | OPEN-M1A2-02 決策紀錄（新建，非凍結 docs/12） |
| `docs/M1A2_TA101_CONDITIONAL_REVISION_REPORT.md` | 本報告 |

### 修改（9）

| 檔案 | 變更摘要 |
| --- | --- |
| `packages/contracts/src/payment.ts` | MoneyMinorDto 補 D-01 安全整數限制註解 |
| `packages/contracts/src/index.ts` | 匯出 amount |
| `packages/contracts/src/openapi.m1a2.test.ts` | 強化 amount_minor int64 斷言（多行格式）+ 新增 maximum / OPEN 標記檢查 |
| `packages/contracts/openapi.m1a2.yaml` | D-01 maximum/minimum（3 處）；D-02 nullable→type array；D-03 追溯標記 |
| `packages/contracts/package.json` | 新增 `@redocly/cli:2.82.0`（固定）+ `validate:openapi` 腳本 |
| `pnpm-lock.yaml` | 反映固定版本 @redocly/cli |
| `.github/workflows/ci.yml` | 新增 OpenAPI 3.1 lint + bundle 步驟 |
| `docs/M1A2_TA101_DTO_TRACEABILITY.md` | D-01 金額行；D-03 兩處錯誤追溯修正 |

> 另有前兩輪未跟蹤的審查文檔：`docs/M1A2_TA1_01_FOUNDER_REVIEW_PACKAGE.md`、`docs/M1A2_TA101_CONDITIONAL_REVIEW.md`（本輪一併提交為文檔）。

## 5. 未修改的凍結文件核驗

| 驗證 | 命令／結果 |
| --- | --- |
| 21 檔基線 | `pnpm verify:baseline` → PASS（21 baseline files verified OK） |
| `docs/07_OPENAPI_P0.yaml` | `sha256sum` = `ccb6d3031bec831265c8fa01ed77ac8de8906839bfb7acbaf42eb85e4e107a7a`，與 Manifest 一致，**未修改** |
| PRD v2.2 | 未触碰 |
| docs/01–19 | 未触碰（含 docs/12_OPEN_DECISIONS.md 凍結未改；OPEN-M1A2-02 另立新檔） |
| M1-A.1 `shared/money.ts` | `git diff --name-only -- packages/shared/` = 空，**未修改** |
| 凍結 ADR | 未触碰 |

## 6. 金額精度測試結果

`pnpm --filter @gcos/contracts exec vitest run src/amount.test.ts` → **11 tests PASS**：

| 案例 | 輸入 | 預期 | 結果 |
| --- | --- | --- | --- |
| 常數 | — | `MAX_SAFE_AMOUNT_MINOR` = 9007199254740991 | PASS |
| 下界 | 0 | 接受 | PASS |
| 正常 | 1 | 接受 | PASS |
| 上界 | MAX_SAFE_INTEGER | 接受 | PASS |
| 上界+1 | MAX_SAFE_INTEGER+1 | `VALIDATION_ERROR`／EXCEEDS | PASS |
| 負數 | -1 | `VALIDATION_ERROR`／NEGATIVE | PASS |
| 小數 | 1.5 | `VALIDATION_ERROR`／NOT_AN_INTEGER | PASS |
| NaN | NaN | `VALIDATION_ERROR`／NOT_A_FINITE_NUMBER | PASS |
| Infinity | +∞ | `VALIDATION_ERROR`／NOT_A_FINITE_NUMBER | PASS |
| 其他 | -∞/字串/undefined/null | 拒絕 | PASS |
| 精度丟失字面量 | 9007199254740993 | 拒絕 | PASS |

> 拒絕一律使用既有 `VALIDATION_ERROR`，**未新增錯誤碼**。

## 7. OpenAPI Validator 實際結果

| 項目 | 值 |
| --- | --- |
| Validator | `@redocly/cli` lint/bundle |
| 版本 | **2.82.0（固定，無浮動）** |
| 命令 | `pnpm --filter @gcos/contracts validate:openapi`（= `redocly lint --config redocly.yaml openapi.m1a2.yaml && redocly bundle ...`） |
| lint 結果 | `validated in 16ms` → `Woohoo! Your API description is valid.`；**0 error / 0 warning**；exit **0** |
| bundle 結果 | `Created a bundle ... 15ms`；exit **0**；bundle `openapi: 3.1.0` |
| 修正前對照 | 上一輪 Redocly 2.82.0 報 **1 error**（`OkEnvelope.data.nullable` 不合 3.1）+ 10 warnings；本輪修正後為 0/0 |

> `info-license`／`no-server-example.com`／`no-unused-components` 為**非規範**警告，配置中關閉並逐項註記原因（license 未定不编造、localhost 為 Mock 預期、`paths:{}` 為 T-A1-01 契約階段預期）。**真正的 `struct` 錯誤與 `$ref` 解析保持 error，未被忽略**。

## 8. Webhook 狀態追溯表

| 物件 | 責任 | 唯一鍵 | 狀態來源 | 凍結與否 |
| --- | --- | --- | --- | --- |
| `provider_event` | 外部 Provider Webhook 持久化紀錄 | `external_event_id` | `signature_result` + `process_state` | **枚舉 CANDIDATE（OPEN-M1A2-02）** |
| `inbox` | 內部 Consumer 去重紀錄 | `event_id` | 僅 `processed_at`（docs/14 §3.6） | 無狀態枚舉 |
| `consumer_receipt` | 單一 Consumer 處理結果 | `(event_id, consumer_name)` | `RECEIVED/PROCESSING/PROCESSED/FAILED`（docs/14 §3.9） | ✅ 凍結 4 值 |
| `WEBHOOK_EVENT_TYPES` | 支付子集事件 | — | E-03/E-04/E-05（docs/14 §4.1） | ✅ 正確追溯，保留 |

**追溯修正**：
- 原 `WEBHOOK_PROCESS_STATES` → docs/14 §3.9 為**錯誤**（§3.9 是 consumer_receipt，4 值，不同物件）。已改標 OPEN-M1A2-02／CANDIDATE。
- `DEAD_LETTER` 僅來自 DLQ 機制（docs/14 §3.7、PRD PAY-006 L2388），為待決定隔離狀態，非已批准枚舉。
- `SIGNATURE_RESULTS` 標為候選（docs/04 僅欄位名，PRD PAY-006 僅語意，未逐字凍結）。
- 枚舉值**本輪未改**。

## 9. WebhookAck 修訂提案（D-04，僅提案未實作）

### 9.1 現有 DTO 問題分析

現行 `WebhookAckDto = { ok:true, external_event_id, request_id, accepted_for_async_processing:true }`。問題：
1. `ok:true` 過於籠統，易被誤讀為「付款／訂單／交付完成」。
2. 驗簽三態（成功／失敗／未知）在 ACK 中完全消失；docs/07 PAY-006 以 202/400 區分，但 DTO 未反映，易致「一律 202 + ok:true」誤實作。
3. Consumer 後續處理失敗與原始 Webhook 接收失敗易混淆。

### 9.2 建議 DTO 欄位及型別（未實作）

```
AckSuccess = {
  ok: true, external_event_id, request_id,
  signature_result: 'VALID',        // 顯式：驗簽成功
  persisted: true,                   // 顯式：原始事件已可靠持久化
  accepted_for_async_processing: true // 顯式：接受非同步處理（≠業務完成）
}
// 驗簽失敗／未知／持久化失敗 → 不回 AckSuccess，走 Error envelope（見 9.3）
// 「業務處理完成」永不進 ACK：由 consumer_receipt 查詢（docs/14 §3.9）
```

### 9.3 回應矩陣

| 情境 | 是否已收到 | 驗簽 | 持久化 | ACK 回應 | HTTP |
| --- | --- | --- | --- | --- | --- |
| 成功接收 | 是 | 成功 | 成功 | AckSuccess | 202 |
| 驗簽失敗 | 是 | 失敗 | 不應持久化 | Error（`VALIDATION_ERROR`，不回成功 ACK） | 400 |
| 驗簽未知 | 是 | 未知 | 隔離 dead-letter | Error／隔離回應，不偽裝成功 | 400/422 |
| 持久化失敗 | 是 | 成功 | 失敗 | Error（不回 ACK，讓 Provider 重投） | 500/503 |
| 重複事件 | 是 | 成功 | 已存在 | AckSuccess（冪等確認，無新副作用） | 202 |
| Consumer 後續失敗 | — | — | — | **不影響原 ACK**；由 Receipt/DLQ 記錄 | — |

### 9.4 HTTP 狀態碼建議及依據

- **202 Accepted**：已驗簽 + 已持久化 + 接受非同步 → 依 docs/07 PAY-006 `'202': Persisted for async processing`、PRD PAY-006「快速 ACK，再由佇列非同步處理」。
- **400 Bad Request**：驗簽失敗／payload 無效 → 依 docs/07 PAY-006 `'400': Invalid signature or payload`；PLAN §7.1「驗簽失敗不得回成功 ACK」。
- **500/503**：持久化失敗（基礎設施）→ 讓 Provider 重投，不回成功 ACK（PLAN §7.1 ACK 邊界）。
- 硬約束：成功 ACK **不代表**付款／訂單／交付完成；驗簽未知不得偽裝成功；Consumer 後續失敗不混淆為接收失敗。

### 9.5 追溯表

| 狀態/規則 | 來源 |
| --- | --- |
| 收到並持久化 | PRD PAY-006 L2384；PLAN §7.1 L262-270 |
| 驗簽成功/失敗 | docs/07 PAY-006 202/400；PRD PAY-006 L2380/L2392 |
| 驗簽未知隔離 | PRD PAY-006 L2388；docs/14 §3.7 |
| 接受非同步 | docs/14 §3.8；PLAN §7.1 |
| 業務完成＝Receipt | docs/14 §3.9；PLAN §7.2 |
| 不回成功 ACK | PLAN §7.1 L270「驗簽失敗或持久化失敗時不得回成功 ACK」 |

### 9.6 向後相容性與 OPEN_DECISION

- 向後相容：新增 `[signature_result, persisted]` 必要欄位會破壞既有 AckSuccess 形狀；**尚無 consumer**（API 未實作，T-A1-08），風險低；可選欄位過渡向後相容。
- 是否需要新 OPEN_DECISION：**需要**（驗敗錯誤碼沿用 `VALIDATION_ERROR` 或新增需改凍結 07；ACK 形狀升格）。建議登记為 `OPEN-M1A2-04`（待批准）。
- **書面批准前：`WebhookAckDto` 正式欄位、HTTP 契約、業務語意一律不改**（本輪遵守）。

## 10. 向後兼容性分析

| 修訂 | 相容性 | 影響 | 風險 |
| --- | --- | --- | --- |
| D-01 方案 A | 向後相容（保留 number 欄位） | 新增守衛函式 + OpenAPI maximum/minimum | 低；超限輸入改拒絕（fail-closed） |
| D-02 nullable 修正 | 語意等價 | `data` 型別改 3.1 null 表達 | 低（可選負載不變） |
| D-03 追溯標記 | 相容（枚舉值未改） | 註解／x-trace／OPEN 記錄 | 低 |
| D-04 ACK 提案 | 未實作，無相容性影響 | — | 待批准 |
| 方案 B（未執行） | **破壞性**（number→string） | 需改 M1-A.1 shared/money.ts + 凍結 07 | 高；已停止並提交影響分析 |

## 11. 所有測試命令與結果（11 項）

| # | 項目 | 命令 | 結果 |
| --- | --- | --- | --- |
| 1 | contracts 測試 | `pnpm --filter @gcos/contracts test` | 4 files / **40 PASS** |
| 2 | workspace 測試 | `pnpm test` | **49 PASS**（contracts40+shared5+api2+web1+worker1） |
| 3 | typecheck | `pnpm typecheck` | 全 workspace Done，exit 0 |
| 4 | lint | `pnpm lint` | api/web/worker Done，exit 0 |
| 5 | format check | `pnpm format:check` | All matched files use Prettier style |
| 6 | build | `pnpm build` | 5 workspaces build 成功（含 Next.js 5/5 靜態頁） |
| 7 | baseline | `pnpm verify:baseline` | PASS：21 baseline files verified OK |
| 8 | Secret scan | `git grep -nE ...` + 逐檔 | 本輪 12 檔逐檔 **0 hit**；全倉命中為 M1-A.1 既有描述文字 |
| 9 | OpenAPI 3.1 lint | `pnpm --filter @gcos/contracts validate:openapi`（redocly 2.82.0） | valid，**0 error/0 warning**，exit 0 |
| 10 | OpenAPI bundle/$ref | 同上 bundle 段 | bundle 成功，exit 0，`openapi: 3.1.0` |
| 11 | 金額邊界測試 | `pnpm --filter @gcos/contracts exec vitest run src/amount.test.ts` | **11 PASS** |

> 16 項契約內容一致性测试保留於 `openapi.m1a2.test.ts`（其中 amount_minor 斷言因多行格式強化更新，檢查意圖不變、並新增 maximum 檢查）。

## 12. Secret scan 結果

- 本輪新增／修改的 12 個檔案逐檔掃描（精確正則）：**全部 0 hit**。
- 全倉 `git grep` 命中 5 處：`.github/workflows/ci.yml`（掃描命令自身）、`docs/ENVIRONMENT_VARIABLES.md`、`docs/M1A1_PROGRESS_REPORT.md`、`docs/TESTING_GUIDE.md`、`docs/M1A2_TA101_ACCEPTANCE_REPORT.md`（皆為掃描規則的**描述文字**），為 **M1-A.1 既有誤報**，非本輪引入的真實密鑰。
- 未加入任何真實密鑰或支付憑證；無 `.env` 實體檔。

## 13. Git commit hash

| Commit | 範圍 | Hash |
| --- | --- | --- |
| C1 | 條件修訂實作（D-01/D-02/D-03 contracts+CI+lock） | `2b09a769c0c22a9c795ebc4a30afc1cfdfab44cb` |
| C2 | 文檔（OPEN 決策記録／追溯表／前兩輪審查報告） | `0ee73b0a52f550eb3b21eafe7fbce2b9b2338dcc` |
| C3 | 本最終報告 | `git rev-parse HEAD`（本報告所在提交，見最終回覆） |

> 開工 HEAD 為 `45b8e2c22a4ac9628b661391b535dcdcba1d71f2`；上方 C1/C2/C3 為本輪新增提交。

## 14. 最終 Git 工作目錄狀態

提交完成後確認（見最終回覆 `git status`）：所有修訂已提交，工作區 CLEAN；凍結檔零改動。

## 15. 仍待創始人批准的事項

1. **D-01**：確認方案 A 為現階段契約限制；超大額拒絕語意（`VALIDATION_ERROR`）與日後方案 B 重審時點。
2. **D-02**：確認 OAS 3.1 修正與固定 Validator 接入 CI。
3. **D-03／OPEN-M1A2-02**：裁決 `provider_event.process_state`／`signature_result` 枚舉最終定義（選項 i/ii/iii）。
4. **D-04／建議 OPEN-M1A2-04**：批准 WebhookAck 七狀態契約修訂與 HTTP 矩陣後才可改 DTO。
5. 既有 OPEN 維持：DR-M1A2-002、OPEN-M1A2-01、DR-M1A-001、EXT-*、OPEN-M0-*。

---

## 創始人決策表

| 類別 | 項目 | 說明 |
| --- | --- | --- |
| **已完成且可接受** | D-01 金額守衛、D-02 OAS 3.1 修正＋Validator、D-03 追溯修正、11 項測試 | 已實際執行並留存命令／輸出／exit code |
| **已修正但待批准** | D-01 方案 A 契約限制、D-02 CI 接入、D-03 追溯標記 | 實作完成，待書面確認 |
| **OPEN_DECISION** | OPEN-M1A2-02（provider_event 枚舉）、DR-M1A2-002、OPEN-M1A2-01 | 不得寫成已批准 |
| **尚未執行** | D-04 WebhookAckDto 正式修改（僅提案）、方案 B 切換、真實支付計算 | 待批准／所屬階段未授權 |
| **不得進入 T-A1-02 的原因** | 本輪授權僅 T-A1-01 條件修訂；T-A1-02（七表 Migration）需另行書面授權；且 D-03 枚舉、D-04 ACK 仍有 OPEN，前置未定不得往下 | — |

---

**停止聲明**：本輪完成後立即停止，未進入 T-A1-02，未建立任何 Migration／資料表／Mock Provider／Payment API／Webhook Handler，等待創始人審查並書面授權下一階段。
