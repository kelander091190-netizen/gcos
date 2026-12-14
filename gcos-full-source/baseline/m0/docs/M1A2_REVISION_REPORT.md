# GCOS M1-A2-α 正式開發授權 — T-A1-01

創始人已批准 GCOS M1-A2-α 第一項任務：T-A1-01 契約與 DTO。

本次授權僅限 T-A1-01，不代表整個 M1-A.2 或其他任務已獲批准。

## 一、正式授權範圍

允許：

1. 建立 PaymentIntent DTO。
2. 建立 Webhook DTO。
3. 建立必要的共用 Response / Error 契約。
4. 建立獨立的 OpenAPI 3.1 M1-A.2 契約文件。
5. 編寫 DTO 單元測試及 OpenAPI 驗證測試。
6. 更新必要的測試配置，但不得破壞 M1-A.1 現有 CI。
7. 建立獨立 Git Commit。

## 二、開始前必須修正的文件問題

1. Migration 六要素統一為六項：版本、Checksum、前置條件、驗證、回滾分析、補償方案。
2. OpenAPI 不得要求新增契約與整份 M0 OpenAPI 骨架 diff 為空。應改為逐項追溯 PRD v2.2 與凍結文件。
3. 不得修改 docs/07_OPENAPI_P0.yaml 或其他凍結文件。

## 三、嚴格禁止

1. 不得開始 T-A1-02 或建立任何業務 Migration。
2. 不得建立任何業務資料表。
3. 不得建立 Payment API。
4. 不得實作 Mock Provider。
5. 不得實作 Webhook 處理流程。
6. 不得實作退款 DTO 或退款 API。
7. 不得連接 Airwallex 或其他真實 Provider。
8. 不得新增真實 Secret。
9. 不得部署 Production。
10. 不得修改 PRD v2.2、M0 Manifest、docs/01–19、凍結 ADR。

## 四、完成後驗收

必須提供：

- 新增與修改文件清單。
- DTO 欄位與來源文件追溯表。
- OpenAPI 3.1 驗證結果。
- DTO 單元測試結果。
- 現有 CI 完整測試結果。
- Git Commit ID。
- 凍結基線完整性驗證結果。
- 尚未解決的問題清單。

不得以 AI 自我評估代替實際測試。

## 五、停止條件

T-A1-01 完成後立即停止，不得自行進入 T-A1-02。

等待創始人審核 DTO、OpenAPI 契約及測試結果，取得下一階段書面授權後，才可建立七張必要表的 Migration。

本次狀態：T-A1-01 APPROVED；T-A1-02 PENDING；其餘任務 NOT AUTHORIZED。
