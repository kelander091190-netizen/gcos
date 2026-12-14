# GCOS v2.2 完整 AI 開發交付包（完整整合版）

## 重要：當前唯一主需求基線

`01_PRD/GCOS_Core_Product_Production_PRD_v2.2.docx` 是 **84 頁完整整合版**，不是先前 19 頁的精簡稿。它以使用者提供的完整 v2.1（69 頁）為詳細基線，保留原 30 個主體章節、既有 Requirement ID、工程條款與附錄 A–E，並追加 v2.2 的 Provider B 路徑、Live Transaction Proof、P0 窄線、四層幣種、Growth、Trust & Safety 及 AI 開發治理修訂。

配套的 `01_PRD/GCOS_Core_Product_Production_PRD_v2.2.md` 是由這份 84 頁 DOCX 抽取的全文檢索版，包含正文與表格文字，供 AI 搜尋與引用。正式排版以 DOCX 為準。

## 這個套件包含

1. **完整核心 PRD v2.2**：84 頁 DOCX + 全文 Markdown。
2. **Airwallex Platform Merchant Money Flow & Connected Account Spec v1.0**：獨立資金流與能力映射規格；真實 API 欄位需依正式文件確認。
3. **Growth & Operations Spec v1.0**：獲客、UTM、註冊漏斗、商戶激活、留存及定價實驗。
4. **Trust, Safety & Copyright SOP v1.0**：侵權投訴、證據、臨時限制、申辯、裁決、恢復及重複侵權流程。
5. **新手傻瓜式開發手冊**：WorkBuddy 網頁版（國內主路線）及 Cursor 本地開發（國際／備用路線）。
6. **逐階段 AI 提示詞、工程規則、OpenAPI、測試、安全、Provider evidence register 和 Live Gate。**

## 兩條開發路線

- A 國內主路線：WorkBuddy 網頁版。先做能力檢測，再導入主 PRD、規則與提示詞。
- B 國際／備用路線：Cursor + 本地 Git 工作區 + 雲端 Staging/Production。
- 兩條路線共用同一份 84 頁 v2.2 完整 PRD 和同一套驗收規則。

## 開始方式

1. 在 WorkBuddy 網頁版建立 GCOS 專案。
2. 優先上傳完整 PRD DOCX、全文 Markdown、`AGENTS.md`。
3. 再上傳 Airwallex 資金流、Growth、Trust & Safety 和工程規格。
4. 貼上 `06_AI_PROMPTS/00_WORKBUDDY_CAPABILITY_AUDIT.md`，先確認網頁版是否真的有持久化檔案、程式修改、終端、Git、預覽和部署能力。
5. 通過能力檢測後，再執行 `01_M0_REQUIREMENT_ANALYSIS_WORKBUDDY.md`。第一輪只做分析，不寫業務程式。

## Airwallex 安全邊界

API Key、Client Secret、Webhook Secret、銀行資料及 KYB 原件不得貼入 AI 聊天、PRD、程式碼、Git 或日誌。Key 的存在不代表 Platform Merchant、Connected Account、分帳或 Payout 已獲准。B 路徑規格預先設計但預設 DISABLED；未取得正式產品文件、合約及書面批准前只使用 Mock Provider。
