# GCOS AI Engineering Rules v2.2 — Full Consolidated Baseline

## Source of truth
- **唯一正式主需求基線**：`01_PRD/GCOS_Core_Product_Production_PRD_v2.2.docx`（84 頁完整整合版）。
- **AI 全文檢索版**：`01_PRD/GCOS_Core_Product_Production_PRD_v2.2.md`，由上述完整 DOCX 抽取，含表格。
- Provider funds-flow：`02_PROVIDER_MONEY_FLOW/Airwallex_Platform_Merchant_Money_Flow_Spec_v1.0.docx`。
- Growth：`03_GROWTH_OPERATIONS/GCOS_Growth_Operations_Spec_v1.0.docx`。
- Trust/Safety：`04_TRUST_SAFETY/GCOS_Trust_Safety_Copyright_SOP_v1.0.docx`。
- `08_ARCHIVE/` 僅供歷史追溯，不得將精簡稿或舊版當作主基線。
- v2.2 明確覆蓋 v2.1 的地方依 v2.2；未被明確覆蓋的 v2.1 詳細需求繼續有效。

## Product invariants
1. 不添加廣告產品或廣告模組。
2. 四種收入維持獨立：買家平台服務費、商戶訂單抽成、SaaS 訂閱、資源服務費。
3. 商戶原則上為商品／服務賣方；GCOS 法律角色依首發市場及法律審查確定，不默認 MoR。
4. A 路徑 Mock 可開發；B 路徑 Airwallex Platform Merchant/Connected Account 預先設計但預設 DISABLED。
5. API Key 不等於平台商戶、Connected Account、分帳或 Payout 已獲批准。
6. 不得由普通 GCOS 商戶帳戶代收第三方商戶本金再自行轉付。
7. 不建立 GCOS 可儲值、內部轉帳或自行代付的商戶錢包。
8. Creator Payout Center 只展示 Provider 來源的資金狀態；只有 Provider 正式支援且 GCOS 獲批時才可觸發 Provider payout。
9. 不得虛構 Provider endpoint、欄位、國家覆蓋或資金流。
10. 不得將真實 API Key、Secret、Webhook Secret、銀行資料或 KYB 原件放入 AI 聊天、文件、源碼、Git 或日誌。
11. P0 僅按 v2.2 定義的首筆真實交易窄線實作；P0.5/P1/P2 不得擅自提升範圍。
12. 定價幣種、展示幣種、實際扣款幣種、Provider 結算幣種必須分開保存；FX 使用報價快照，不得重寫歷史訂單。

## Engineering rules
- 多租戶授權必須在服務端執行；不信任客戶端 tenant_id。
- Quote、Order、費率、合約、政策和 FX 使用不可變快照。
- 金額使用最小貨幣單位或精確 Decimal；禁止 IEEE-754 浮點金額運算。
- 支付、退款、Webhook 操作必須具備冪等。
- Provider 事件必須經簽章驗證、金額／幣種／帳戶一致性檢查。
- 財務分錄 append-only；更正用 reversal/adjustment。
- 侵權流程必須保留證據、審核者、決策理由及商戶申辯歷程。
- 每項改動都要有測試、遷移審查、安全審查及回滾方案。
- 未實際執行測試不得聲稱通過。
- 未確認事項標記 `OPEN_DECISION`；未批准 Provider 能力標記 `DISABLED`。

## Required task workflow
1. 先讀取相關 Requirement ID 和全文 Markdown/DOCX。
2. 檢查現有專案檔案和實際執行能力。
3. 提出方案、影響檔案、資料遷移、風險和測試。
4. 涉及資金流、租戶邊界、認證、API 契約或定價的改動，先提交 Decision Request。
5. 一次實作一條垂直業務切片。
6. 執行 typecheck、lint、unit、integration 及相關 E2E。
7. 回報 diff、執行命令與輸出、剩餘缺口和 rollback。
8. 人工驗收後才可提交或合併。

## 雙區域工作與備份制度（GCOS-INFRA-DUAL-AREA-BACKUP-POLICY-004）
狀態：P0 / 永久強制。本節為實際執行規則，取代此前所有「每輪對話備份」「每份報告備份」「retention=30」「I:/GCOS 只增不 prune」等相互矛盾描述。完整制度原文：`docs/recovery/post-zip-history/GCOS_INFRA_DUAL_AREA_BACKUP_POLICY_004/GCOS-INFRA-DUAL-AREA-BACKUP-POLICY-004.md`。

區域定義：
- PRIMARY WORKSPACE（唯一權威開發源）：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`。
- BACKUP AREA（僅備份，禁止開發）：`I:/GCOS`，獨立盤符，存放 CURRENT、歷史完整備份與清單校驗。

永久規則（逐條強制執行）：
1. E 盤專案工作區是唯一權威開發源；所有開發在此進行，不得轉移到備份 ZIP 內，不得為備份而替換、遷移或重建工作區。
2. 所有程式碼、文件、報告、測試與決策檔案都在專案工作區完成與維護。
3. 普通報告、對話、任務書、ADR、文件、測試結果**不建立**新的完整備份包；備份數量保持不變。
4. 普通產出物更新後，只將變化檔案安全地增量同步到最新正式備份包 CURRENT 的對應位置，更新 SHA-256 與清單並驗證完整性。命令：`gcos_backup.py update-current --file <相對路徑>`。
5. 只有實際程式碼更新才允許建立新的正式完整備份包；同一連續開發任務的多檔案程式碼修改合併為一次備份。命令：`gcos_backup.py backup --code-change --code-change-summary "..."`。
6. 新完整備份必須從專案工作區產生，成功驗證（SHA、完整性、恢復）後才能成為 CURRENT；驗證失敗不得設為 CURRENT。
7. 歷史完整備份不可被普通更新修改（對 CURRENT 以外目錄唯讀）；最多保留最近 20 份有效、可恢復的正式完整備份（`config.json` 的 `retention = 20`）。
8. 只有新完整備份成功驗證後才能輪換舊備份；普通產出物更新 CURRENT 不觸發輪換。
9. CURRENT 更新必須採用臨時副本、安全重建、SHA 與完整性校驗、原子替換；失敗必須保留原 CURRENT 並清理臨時目錄。
10. 不允許在備份 ZIP 內開發。
11. 不允許因每句話、每輪對話、每份普通產出物建立備份；`backup` 必須顯式帶 `--code-change`，否則 `CODE_CHANGE_DECLARATION_REQUIRED` fail-closed。

腳本與設定：`GCOS_BACKUP_SYSTEM/gcos_backup.py`（備份入口、current 指針、update-current、代碼變更門禁、驗證後設 CURRENT、20 份輪換、失敗保護），`GCOS_BACKUP_SYSTEM/config.json`（`policy_id=POLICY-004`、`retention=20`）。`CHAT-TRIGGERED BACKUP: DISABLED`。
