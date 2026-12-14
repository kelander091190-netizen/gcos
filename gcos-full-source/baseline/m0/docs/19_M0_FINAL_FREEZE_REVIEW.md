# GCOS M0-01 創始人審批決議

**決議名稱：GCOS M0-01 設計基線有條件凍結**

基線版本：

- GCOS PRD v2.2 完整整合版
- GCOS M0-01 R2.2 工程設計文件
- GCOS M0 Final Freeze Review
- GCOS_M0_BASELINE_MANIFEST.md

## 一、批准事項

創始人原則批准將以下文件作為 GCOS 後續工程工作的唯一設計基線：

- PRD v2.2
- M0-01 文件 01–16
- M0-01 文件 19
- GCOS_M0_BASELINE_MANIFEST.md

本次批准包含 R2.2 的以下增量修訂：

1. ConsumerSetVersion 與歷史 Backfill 管理。
2. SECURITY DEFINER 與 RLS 執行上下文約束。
3. DownloadGrant、簽名 URL 和 CDN 撤銷邊界。
4. 其他已經通過靜態一致性檢查的 R2/R2.1/R2.2 設計。

## 二、17/18 號文件處置

17_R2_1_ENGINEERING_REVIEW.md 與 18_R2_2_ENGINEERING_REVIEW.md 目前存在正文被指令文本覆蓋的完整性異常。

處理規則：

1. 優先從原始歷史版本恢復。
2. 恢復後重新計算 SHA-256。
3. 如果無法恢復，標記為 INVALID / ARCHIVED。
4. 不得憑記憶重建並冒充原始報告。
5. 17/18 不作為 ACTIVE 工程規格。

19 號文件標記為 REVIEW_RECORD，不作為獨立業務需求來源。

## 三、未決事項處理

EXT-001～012、BASE-001～008、OPEN-M0-01～10 全部繼續保持原狀。

本次凍結不代表任何未決事項已獲批准。

所有未決支付能力、國家准入、費率、資金分配及 Provider 能力繼續採用 fail-closed 原則。

Airwallex B 路徑維持 capability DISABLED、live_enabled=false。

## 四、凍結後修改規則

任何改變已凍結需求或架構決策的修改，必須：

1. 提交 Decision Request。
2. 評估影響範圍。
3. 新增或升級 ADR。
4. 更新相關架構文件及 OPEN_DECISIONS。
5. 更新 Baseline Manifest 與 SHA-256。
6. 取得創始人書面批准。

WorkBuddy 與 Cursor 必須遵循相同的基線。

## 五、本次不批准事項

本決議不批准：

- M1 工程初始化。
- 正式資料庫建立。
- 真實 Provider 連接。
- 真實支付密鑰建立或使用。
- 商戶真實資金代收、分配或出款。
- Live Payment。
- 未經審批的市場准入。

## 六、後續階段

在本次決議完成後，GCOS 進入 M0-01 基線管理階段。

後續應另行提交 M1-A 非支付工程底座啟動申請，明確範圍、測試門檻、部署環境及安全要求。

M1-B 支付與資金流工程必須在相關外部決策和 Provider 授權完成後另行審批。

**最終原則：設計文件凍結不等於系統已經通過工程驗證；工程驗證通過不等於已獲得支付業務許可。**
