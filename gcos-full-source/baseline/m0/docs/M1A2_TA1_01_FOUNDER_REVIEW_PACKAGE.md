現在進行 GCOS M1-A.2 · T-A1-01 創始人獨立審查後的條件修訂。

審查結論：PASS WITH CONDITIONS。

本輪只處理以下四項問題，不得進入 T-A1-02。

## 一、金額精度審查

檢查：

- packages/contracts/src/payment.ts
- packages/contracts/openapi.m1a2.yaml
- M0 凍結 Money 契約
- PRD v2.2 金額精度規則

確認 TypeScript number 與 OpenAPI int64 的精度差異。

先提出兩種方案的相容性分析：  
A. 保留 number，明確限制並驗證 Number.MAX_SAFE_INTEGER。  
B. JSON 契約使用十進位字串，服務端使用 BigInt 或精確十進位運算。

不得自行選擇並修改凍結契約。先提出推薦方案、兼容性影響和遷移風險，等待創始人批准。

## 二、OpenAPI 3.1 真正驗證

使用真正支援 OpenAPI 3.1 的 Validator，驗證完整的：

packages/contracts/openapi.m1a2.yaml

必須記錄：

- Validator 名稱及版本。
- 實際執行命令。
- 完整驗證輸出。
- 退出碼。
- 若有錯誤，逐項列出。

原有 16 項文字／結構測試保留，但不得再把它們單獨描述成完整 OpenAPI 規範驗證。

不得修改 docs/07_OPENAPI_P0.yaml。

## 三、Webhook 狀態來源核對

重新核對：

- docs/04_DATA_MODEL_ERD.md
- docs/14_DATA_AND_EVENT_FLOW.md
- docs/07_OPENAPI_P0.yaml
- M1A2_ENGINEERING_PLAN.md

明確區分：

1. provider_event 的外部 Webhook 持久化及處理狀態。
2. inbox 的內部事件去重狀態。
3. consumer_receipt 的單一 Consumer 處理結果。

核對 WEBHOOK_PROCESS_STATES 的來源是否正確。

若凍結文件沒有明確定義，不得自行創造或宣稱已獲批准，應列為 OPEN_DECISION。

## 四、WebhookAck 語義修訂提案

分析以下狀態：

- 收到並持久化。
- 驗簽成功。
- 驗簽失敗。
- 驗簽結果未知。
- 接受非同步處理。
- 業務處理完成。

提出不混淆上述狀態的契約修訂方案。

本輪先提交方案，不得自行擴張 API 或建立 Webhook Handler。

## 五、其他安全檢查

確認 PaymentContextDto 是服務端 test fixture，不是允許瀏覽器直接提供 tenant_id 的公開 API DTO。

檢查並提出防止錯誤使用的型別或註解方案。

## 六、交付

建立：  
docs/M1A2_TA101_CONDITIONAL_REVIEW.md

內容包括：

1. 四項問題逐項分析。
2. 凍結文件追溯依據。
3. 修訂建議。
4. 向後兼容性分析。
5. 尚待創始人批准的決策。
6. 實際測試和 Validator 證據。
7. 本輪 Git 狀態。

## 七、嚴格禁止

- 不得進入 T-A1-02。
- 不得建立 Migration。
- 不得建立業務資料表。
- 不得建立 Mock Provider。
- 不得建立 Payment API。
- 不得建立 Webhook Handler。
- 不得實作退款。
- 不得修改 M0 凍結文件。
- 未獲批准前不得擅自改變金額契約。

完成報告後立即停止，等待創始人審核。




