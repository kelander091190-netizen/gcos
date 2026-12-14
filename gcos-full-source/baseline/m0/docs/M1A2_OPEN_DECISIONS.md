# GCOS M1-A2-α · OPEN_DECISION 登記表

> 本文登記 **M1-A.2 階段**的未決決策（OPEN_DECISION）。它是 M1-A.2 新建文件，**不是** M0 凍結的 `docs/12_OPEN_DECISIONS.md`；凍結擋一律不改。
>
> 紀律：OPEN_DECISION **不得**被寫成已批准；相關枚舉／欄位在本階段僅為 provisional／候選，未經書面批准不得升格為既定契約。
>
> 建立依據：T-A1-01 獨立審查後條件修飾（PASS WITH CONDITIONS）D-03。

---

## OPEN-M1A2-02 — provider_event.process_state 與 signature_result 枚舉

| 欄位 | 值 |
| --- | --- |
| 狀態 | **OPEN_DECISION（未批准）** |
| 提出 | T-A1-01 條件修訂 D-03（獨立審查發現追溯錯誤） |
| 影響物件 | `provider_event`（外部 Webhook 持久化紀錄） |
| 影響檔案 | `packages/contracts/src/webhook.ts`、`packages/contracts/openapi.m1a2.yaml`、`docs/M1A2_TA101_DTO_TRACEABILITY.md` |

### 問題

`WEBHOOK_PROCESS_STATES`（`RECEIVED/PROCESSING/PROCESSED/FAILED/DEAD_LETTER`）與 `SIGNATURE_RESULTS`（`VALID/INVALID/UNVERIFIED`）在 T-A1-01 初稿中被標註「已追溯至凍結文件」，但核對後發現：

1. **錯誤追溯**：原將 `WEBHOOK_PROCESS_STATES` 來源標為 `docs/14 §3.9 Receipt status`。§3.9 定義的其實是 **`consumer_receipt` 的 status（4 值：RECEIVED/PROCESSING/PROCESSED/FAILED）**，是**不同物件**，不可直接複製為 `provider_event.process_state`。
2. **DEAD_LETTER 無凍結枚舉依據**：僅來自 DLQ 機制（docs/14 §3.7、PRD PAY-006 L2388「隔離到 dead-letter 並告警」），為待決定的隔離／處理機制，非已批准枚舉值。
3. **SIGNATURE_RESULTS 僅部分可追溯**：docs/04 §2.4 只欄位名 `signature_result`；PRD PAY-006 描述驗簽／失敗語意，均未逐字凍結 `VALID/INVALID/UNVERIFIED` 三個字面值。

### 本輪已做（僅修正追溯與標記，不改枚舉值）

- 修正 `webhook.ts`／`openapi.m1a2.yaml`／追溯表中的錯誤追溯表述。
- 明確標註兩組枚舉為 **CANDIDATE／NOT frozen（OPEN-M1A2-02）**。
- **枚舉值一字未改**（依指令：不得藉由修改程式碼使 OPEN_DECISION 變成既定契約）。

### 三者責任邊界（凍結＋PLAN 對照，已釐清）

| 物件 | 責任 | 唯一鍵 | 狀態來源 |
| --- | --- | --- | --- |
| `provider_event` | 外部 Provider Webhook 持久化紀錄（原始 payload、驗簽結果、external_event_id） | `external_event_id` | `signature_result`＋`process_state`（**枚舉待決定**） |
| `inbox` | 內部事件 Consumer 去重紀錄 | `event_id` | 僅 `processed_at`（docs/14 §3.6）；無狀態枚舉 |
| `consumer_receipt` | 單一 Consumer 處理結果 | `(event_id, consumer_name)` | `RECEIVED/PROCESSING/PROCESSED/FAILED`（docs/14 §3.9，**已凍結 4 值**） |

### 待創始人裁決

- **選項 i**：`provider_event` 不設 `process_state` 枚舉，僅保留 `signature_result` 與持久化事實；DLQ 屬 Worker 處理狀態，不進 DTO。
- **選項 ii**：定義 `provider_event` 專用 process_state（如 RECEIVED/PROCESSED/FAILED），並與 consumer_receipt 的 4 值**顯式區分命名**，避免混淆。
- **選項 iii**：沿用現有 5 值，但需另開 ADR 鬆綁（涉及凍結文件，本輪禁止）。
- SIGNATURE_RESULTS 三值是否升格為凍結枚舉，或另立 ADR。

裁決前：現有枚舉保持 provisional，不得宣稱已批准，不得作為正式驗收依據。

---

## 既有未決（引用，不改動）

| 決策 | 狀態 | 來源 |
| --- | --- | --- |
| DR-M1A2-002 | OPEN（退款，維持） | `docs/12_OPEN_DECISIONS.md`／`docs/M1A2_ENGINEERING_PLAN.md` |
| OPEN-M1A2-01 | OPEN（`external_event_id` 唯一範圍） | `docs/M1A2_ENGINEERING_PLAN.md` §7.3／§14 |
| DR-M1A-001 | OPEN（既有） | `docs/12_OPEN_DECISIONS.md` |
