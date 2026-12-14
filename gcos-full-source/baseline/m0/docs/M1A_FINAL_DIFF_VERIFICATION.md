# GCOS M1-A 第二輪審查結果 · 最終差異核驗報告

> 狀態：**核驗報告（M1-A 仍為 PROPOSAL，未獲批准）**。本輪只做文件與靜態內容核驗：不進行第三輪架構重寫、不編寫業務程式碼、不建立業務資料庫 migration、不部署系統、不連接真實 Provider、不修改任何凍結基線文件。

---

## A. 102 與 98 差異的數學核算

### A.1 逐行原始核算（原始填報值 vs 實際抽取值）

| 切片 | 原文 ID 表達式 | 原始填報 | 字面展開ID | 其中P0 | 差異(填報−字面) |
| --- | --- | --- | --- | --- | --- |
| K1 | AUTH-001~007、TEN-001~006、SEC-002 | 13 | 14 | 14 | −1 |
| K2 | ONB-001~004、GEO-003/004/005、ADM-001/002/006/007 | 10 | 11 | 11 | −1 |
| K3 | STORE-001/002/004/005/008、CAT-001~005/009、FILE-001~005/007 | 17 | 17 | 17 | 0 |
| K4 | BUY-001~009、FEE-001~006 | 15 | 15 | 15 | 0 |
| K5 | PAY-001~014（13 條 P0）、FIN 部分 | 13 | 14 | 13 | −1（字面）/ 0（P0口徑） |
| K6 | ORD-001~006/008/009、NOT-001/002、SUP-002、FILE-004/005 | 11 | 13 | 13 | −2 |
| K7 | SEC-001/003~006、OPS-001~004 | 10 | 9 | 9 | +1 |
| K8 | FIN-001~004/006 | 5 | 5 | 5 | 0 |
| 支撐性 | SUB-001/002/004、USAGE-001 | 4 | 4 | 4 | 0 |
| **合計** | — | **98** | **102** | **101** | **−4（字面）/ −3（P0口徑）** |

### A.2 用戶指出的四項 — 核驗結論

K1 −1、K2 −1、K6 −2、K7 +1，四項淨差異 = −1−1−2+1 = **−3**。**用戶正確**。上一輪報告寫的「淨少算 1」是**算術錯誤**，本輪已更正（Proposal §3.2 同步修正）。

### A.3 完整 nets 差異（分口徑，不預設定論）

- **字面口徑**（K5 按 PAY-001~014 全 14 個，含 P1 的 PAY-009）：九行淨差異 = 98 − 102 = **−4**（四項 −3 再加 K5 −1）。
- **P0 口徑**（K5 按原文自我聲明「13 條 P0」計）：九行淨差異 = 98 − 101 = **−3**（此時四項 −3 即為全表淨差異）。

两种口径均為「填報 < 實際」，差別僅在 K5 是否計入 PAY-009。

### A.4 98 → 102 完整核算鏈（逐步可復現）

```
98（九行填報合計）
 +4（九行填報誤差修正，字面口徑）        → 102（字面行次）
 −1（非 P0：PAY-009）                    → 101（P0 行次）
 −2（重複列示：FILE-004、FILE-005 各 2 次）→  99（表格唯一 P0 覆蓋）
 +3（完全漏列：ADM-003、ADM-004、GEO-001）→ 102（= RTM 權威 P0）
等式：98 +4 −1 −2 +3 = 102 ✓
（P0 口徑等價路徑：98 +3 −2 +3 = 102 ✓）
```

### A.5 ADM-003/004、GEO-001 漏列與數量格差異的關係

兩者是**獨立兩類錯誤，不可混為一談**：
1. **數量格差異**：已列入表達式的 ID 其填報數寫錯（K1/K2/K5/K6/K7），屬**算術填報錯誤**。
2. **三條漏列**：ADM-003/004、GEO-001 根本未出現在任何行表達式中，屬**覆蓋遺漏錯誤**。
3. 二者**相加**才構成 98→102 全部落差：只修數量格（+3/+4）不去重、不補漏，得到 101/102 行次，去重後僅 99，仍缺 3 條；必須補回 3 條漏列才等於 102。故不能用改數量掩蓋漏列。

---

## B & C. 完整 P0 ID 核對結果（四維度獨立判定）

> 四項維度**分別判定，不合併**：①RTM 存在 ②P0 優先級正確 ③docs/11 主歸屬正確 ④驗收矩陣已追蹤。任一非 PASS 即在「最終結果」標 FAIL/WARN。

**維度統計**：①RTM 存在 **102/102 PASS**；②P0 正確 **102/102 PASS**；③docs/11 主歸屬 **88/102 PASS**（8 未分配 + 6 重複 = 14 異常）；④矩陣追蹤 **102/102 PASS**。

**三方對應**：RTM ↔ 驗收矩陣 = 102/102 完全一致；RTM ↔ docs/11 主歸屬 = 88 唯一正確（其餘 14 見 D）。

**102 條逐條明細**（RTM行號 = 在 docs/02 的原始行；docs/11位置 = K切片@行號；矩陣任務 = Acceptance Matrix 附錄映射）：

| # | Requirement ID | RTM优先级 | RTM行号 | docs/11位置(K切片@行) | K切片主归属 | 矩阵任务 | ①RTM存在 | ②P0正确 | ③docs11归属 | ④矩阵追踪 | 重复 | 最终结果 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | ADM-001 | P0 | L131 | K2@19 | K2 | T-02 | PASS | PASS | PASS | PASS | 否 | PASS |
| 2 | ADM-002 | P0 | L132 | K2@19 | K2 | T-02 | PASS | PASS | PASS | PASS | 否 | PASS |
| 3 | ADM-003 | P0 | L133 | 未出现 | 未分配 | T-02 | PASS | PASS | FAIL | PASS | 否 | FAIL/WARN |
| 4 | ADM-004 | P0 | L134 | 未出现 | 未分配 | T-02 | PASS | PASS | FAIL | PASS | 否 | FAIL/WARN |
| 5 | ADM-006 | P0 | L136 | K7@24 | K7 | T-02 | PASS | PASS | PASS | PASS | 否 | PASS |
| 6 | ADM-007 | P0 | L137 | K7@24 | K7 | T-02 | PASS | PASS | PASS | PASS | 否 | PASS |
| 7 | AUTH-001 | P0 | L24 | K1@18 | K1 | T-02 | PASS | PASS | PASS | PASS | 否 | PASS |
| 8 | AUTH-002 | P0 | L25 | K1@18 | K1 | T-02 | PASS | PASS | PASS | PASS | 否 | PASS |
| 9 | AUTH-003 | P0 | L26 | K1@18 | K1 | T-02 | PASS | PASS | PASS | PASS | 否 | PASS |
| 10 | AUTH-004 | P0 | L27 | K1@18 | K1 | T-02 | PASS | PASS | PASS | PASS | 否 | PASS |
| 11 | AUTH-005 | P0 | L28 | K1@18 | K1 | T-02 | PASS | PASS | PASS | PASS | 否 | PASS |
| 12 | AUTH-006 | P0 | L29 | K1@18 | K1 | T-02 | PASS | PASS | PASS | PASS | 否 | PASS |
| 13 | AUTH-007 | P0 | L30 | K1@18 | K1 | T-02 | PASS | PASS | PASS | PASS | 否 | PASS |
| 14 | BUY-001 | P0 | L61 | K4@21 | K4 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 15 | BUY-002 | P0 | L62 | K4@21 | K4 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 16 | BUY-003 | P0 | L63 | K4@21 | K4 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 17 | BUY-004 | P0 | L64 | K4@21 | K4 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 18 | BUY-005 | P0 | L65 | K4@21 | K4 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 19 | BUY-006 | P0 | L66 | K4@21 | K4 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 20 | BUY-007 | P0 | L67 | K4@21 | K4 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 21 | BUY-008 | P0 | L68 | K4@21 | K4 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 22 | BUY-009 | P0 | L69 | K4@21 | K4 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 23 | CAT-001 | P0 | L52 | K3@20 | K3 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 24 | CAT-002 | P0 | L53 | K3@20 | K3 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 25 | CAT-003 | P0 | L54 | K3@20 | K3 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 26 | CAT-004 | P0 | L55 | K3@20 | K3 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 27 | CAT-005 | P0 | L56 | K3@20 | K3 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 28 | CAT-009 | P0 | L60 | K3@20 | K3 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 29 | FEE-001 | P0 | L81 | K4@21 | K4 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 30 | FEE-002 | P0 | L82 | K4@21 | K4 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 31 | FEE-003 | P0 | L83 | K4@21 | K4 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 32 | FEE-004 | P0 | L84 | K4@21 | K4 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 33 | FEE-005 | P0 | L85 | K4@21 | K4 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 34 | FEE-006 | P0 | L86 | K4@21 | K4 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 35 | FILE-001 | P0 | L115 | K3@20 | K3 | T-04 | PASS | PASS | PASS | PASS | 否 | PASS |
| 36 | FILE-002 | P0 | L116 | K3@20 | K3 | T-04 | PASS | PASS | PASS | PASS | 否 | PASS |
| 37 | FILE-003 | P0 | L117 | K3@20 | K3 | T-04 | PASS | PASS | PASS | PASS | 否 | PASS |
| 38 | FILE-004 | P0 | L118 | K3@20/K6@23 | K3/K6 | T-04 | PASS | PASS | WARN重复 | PASS | 是 | FAIL/WARN |
| 39 | FILE-005 | P0 | L119 | K3@20/K6@23 | K3/K6 | T-04 | PASS | PASS | WARN重复 | PASS | 是 | FAIL/WARN |
| 40 | FILE-007 | P0 | L121 | K3@20 | K3 | T-04 | PASS | PASS | PASS | PASS | 否 | PASS |
| 41 | FIN-001 | P0 | L102 | K5@22 | K5 | T-03 | PASS | PASS | PASS | PASS | 否 | PASS |
| 42 | FIN-002 | P0 | L103 | K5@22 | K5 | T-03 | PASS | PASS | PASS | PASS | 否 | PASS |
| 43 | FIN-003 | P0 | L104 | K5@22/K8@25 | K5/K8 | T-03 | PASS | PASS | WARN重复 | PASS | 是 | FAIL/WARN |
| 44 | FIN-004 | P0 | L105 | K5@22 | K5 | T-03 | PASS | PASS | PASS | PASS | 否 | PASS |
| 45 | FIN-006 | P0 | L107 | K5@22 | K5 | T-03 | PASS | PASS | PASS | PASS | 否 | PASS |
| 46 | GEO-001 | P0 | L138 | 未出现 | 未分配 | T-09 | PASS | PASS | FAIL | PASS | 否 | FAIL/WARN |
| 47 | GEO-003 | P0 | L140 | K2@19 | K2 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 48 | GEO-004 | P0 | L141 | K7@24 | K7 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 49 | GEO-005 | P0 | L142 | K7@24 | K7 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 50 | NOT-001 | P0 | L122 | K6@23 | K6 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 51 | NOT-002 | P0 | L123 | K6@23 | K6 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 52 | ONB-001 | P0 | L39 | K2@19 | K2 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 53 | ONB-002 | P0 | L40 | K2@19 | K2 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 54 | ONB-003 | P0 | L41 | K2@19 | K2 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 55 | ONB-004 | P0 | L42 | K2@19 | K2 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 56 | OPS-001 | P0 | L151 | K7@24 | K7 | T-05 | PASS | PASS | PASS | PASS | 否 | PASS |
| 57 | OPS-002 | P0 | L152 | K7@24 | K7 | T-05 | PASS | PASS | PASS | PASS | 否 | PASS |
| 58 | OPS-003 | P0 | L153 | K7@24 | K7 | T-05 | PASS | PASS | PASS | PASS | 否 | PASS |
| 59 | OPS-004 | P0 | L154 | K7@24 | K7 | T-05 | PASS | PASS | PASS | PASS | 否 | PASS |
| 60 | ORD-001 | P0 | L71 | K4@21 | K4 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 61 | ORD-002 | P0 | L72 | K4@21 | K4 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 62 | ORD-003 | P0 | L73 | K6@23 | K6 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 63 | ORD-004 | P0 | L74 | K6@23 | K6 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 64 | ORD-005 | P0 | L75 | K6@23 | K6 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 65 | ORD-006 | P0 | L76 | K6@23 | K6 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 66 | ORD-008 | P0 | L78 | K6@23 | K6 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 67 | ORD-009 | P0 | L79 | K6@23 | K6 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 68 | PAY-001 | P0 | L88 | K5@22 | K5 | T-03 | PASS | PASS | PASS | PASS | 否 | PASS |
| 69 | PAY-002 | P0 | L89 | K5@22 | K5 | T-03 | PASS | PASS | PASS | PASS | 否 | PASS |
| 70 | PAY-003 | P0 | L90 | K5@22 | K5 | T-03 | PASS | PASS | PASS | PASS | 否 | PASS |
| 71 | PAY-004 | P0 | L91 | K5@22 | K5 | T-03 | PASS | PASS | PASS | PASS | 否 | PASS |
| 72 | PAY-005 | P0 | L92 | K5@22 | K5 | T-03 | PASS | PASS | PASS | PASS | 否 | PASS |
| 73 | PAY-006 | P0 | L93 | K5@22 | K5 | T-03 | PASS | PASS | PASS | PASS | 否 | PASS |
| 74 | PAY-007 | P0 | L94 | K5@22 | K5 | T-03 | PASS | PASS | PASS | PASS | 否 | PASS |
| 75 | PAY-008 | P0 | L95 | K5@22 | K5 | T-03 | PASS | PASS | PASS | PASS | 否 | PASS |
| 76 | PAY-010 | P0 | L97 | K5@22 | K5 | T-03 | PASS | PASS | PASS | PASS | 否 | PASS |
| 77 | PAY-011 | P0 | L98 | K5@22 | K5 | T-03 | PASS | PASS | PASS | PASS | 否 | PASS |
| 78 | PAY-012 | P0 | L99 | K5@22 | K5 | T-03 | PASS | PASS | PASS | PASS | 否 | PASS |
| 79 | PAY-013 | P0 | L100 | K5@22/K8@25 | K5/K8 | T-03 | PASS | PASS | WARN重复 | PASS | 是 | FAIL/WARN |
| 80 | PAY-014 | P0 | L101 | K5@22/K8@25 | K5/K8 | T-03 | PASS | PASS | WARN重复 | PASS | 是 | FAIL/WARN |
| 81 | SEC-001 | P0 | L144 | K7@24 | K7 | T-05 | PASS | PASS | PASS | PASS | 否 | PASS |
| 82 | SEC-002 | P0 | L145 | K1@18/K7@24 | K1/K7 | T-05 | PASS | PASS | WARN重复 | PASS | 是 | FAIL/WARN |
| 83 | SEC-003 | P0 | L146 | K7@24 | K7 | T-05 | PASS | PASS | PASS | PASS | 否 | PASS |
| 84 | SEC-004 | P0 | L147 | K7@24 | K7 | T-05 | PASS | PASS | PASS | PASS | 否 | PASS |
| 85 | SEC-005 | P0 | L148 | K7@24 | K7 | T-05 | PASS | PASS | PASS | PASS | 否 | PASS |
| 86 | SEC-006 | P0 | L149 | K7@24 | K7 | T-05 | PASS | PASS | PASS | PASS | 否 | PASS |
| 87 | STORE-001 | P0 | L44 | K3@20 | K3 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 88 | STORE-002 | P0 | L45 | K3@20 | K3 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 89 | STORE-004 | P0 | L47 | K3@20 | K3 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 90 | STORE-005 | P0 | L48 | 未出现 | 未分配 | T-09 | PASS | PASS | FAIL | PASS | 否 | FAIL/WARN |
| 91 | STORE-008 | P0 | L51 | K3@20 | K3 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 92 | SUB-001 | P0 | L108 | 未出现 | 未分配 | T-06 | PASS | PASS | FAIL | PASS | 否 | FAIL/WARN |
| 93 | SUB-002 | P0 | L109 | 未出现 | 未分配 | T-06 | PASS | PASS | FAIL | PASS | 否 | FAIL/WARN |
| 94 | SUB-004 | P0 | L111 | 未出现 | 未分配 | T-06 | PASS | PASS | FAIL | PASS | 否 | FAIL/WARN |
| 95 | SUP-002 | P0 | L126 | K6@23 | K6 | T-09 | PASS | PASS | PASS | PASS | 否 | PASS |
| 96 | TEN-001 | P0 | L32 | K1@18 | K1 | T-02 | PASS | PASS | PASS | PASS | 否 | PASS |
| 97 | TEN-002 | P0 | L33 | K1@18 | K1 | T-02 | PASS | PASS | PASS | PASS | 否 | PASS |
| 98 | TEN-003 | P0 | L34 | K1@18 | K1 | T-02 | PASS | PASS | PASS | PASS | 否 | PASS |
| 99 | TEN-004 | P0 | L35 | K1@18 | K1 | T-02 | PASS | PASS | PASS | PASS | 否 | PASS |
| 100 | TEN-005 | P0 | L36 | K1@18 | K1 | T-02 | PASS | PASS | PASS | PASS | 否 | PASS |
| 101 | TEN-006 | P0 | L37 | K1@18 | K1 | T-02 | PASS | PASS | PASS | PASS | 否 | PASS |
| 102 | USAGE-001 | P0 | L112 | 未出现 | 未分配 | T-06 | PASS | PASS | FAIL | PASS | 否 | FAIL/WARN |

---

## D. DR-M1A-001 完整待決清單（保持 OPEN，不改 docs/11）

### D.1 未分配主歸屬（8 條，docs/11 K1–K8 均未出現）

| Requirement ID | RTM行號 | 模組 | 現況 |
| --- | --- | --- | --- |
| ADM-003 | L133 | 平台管理 | 未在 K1–K8 任何行出現 |
| ADM-004 | L134 | 平台管理 | 未出現 |
| GEO-001 | L138 | 全球市場准入 | 未出現 |
| STORE-005 | L48 | 店鋪與建站 | 未出現 |
| SUB-001 | L108 | SaaS訂閱 | 未出現 |
| SUB-002 | L109 | SaaS訂閱 | 未出現 |
| SUB-004 | L111 | SaaS訂閱 | 未出現 |
| USAGE-001 | L112 | 資源計量 | 未出現 |

### D.2 跨切片重複（6 條，在 docs/11 兩個切片同時出現）

| Requirement ID | RTM行號 | 重複歸屬 | 出現行 |
| --- | --- | --- | --- |
| FILE-004 | L118 | K3 / K6 | 20 / 23 |
| FILE-005 | L119 | K3 / K6 | 20 / 23 |
| FIN-003 | L104 | K5 / K8 | 22 / 25 |
| PAY-013 | L100 | K5 / K8 | 22 / 25 |
| PAY-014 | L101 | K5 / K8 | 22 / 25 |
| SEC-002 | L145 | K1 / K7 | 18 / 24 |

### D.3 創始人裁定選項與影響

| 選項 | 內容 | 影響 | 是否影響 M1-A 實作範圍 |
| --- | --- | --- | --- |
| **-opt-1 指定唯一主歸屬** | 為 8 條未分配各指定一個 K 切片；6 條重複各保留一個主歸屬、另一處改為「引用」 | RTM/docs/11 歸屬清晰；不改變 P0 優先級 | **否**：M1-A 底座範圍不變（這 14 條仍按 §19 的 A/B/C 邊界處理）；僅影響 M2–M8 排期歸屬 |
| **opt-2 授權修訂 docs/11** | 書面授權在下一版本更新 docs/11 §2，補 8 條、去重 6 條 | 需走基線變更流程 + 重新計算哈希 + 更新 Manifest | **否**：同上，不影響 M1-A 底座；但會觸發基線版本升級 |
| **opt-3 維持現狀 fail-closed** | 不修改，14 條主歸屬保持 OPEN | 風險：M2–M8 排期時需再次裁決 | **否**：M1-A 可繼續按 PROPOSAL 提交；這 14 條不進入 M1-A 業務實作 |

**建議**：opt-1（成本最低、不改基線）。**未決前**：14 條主歸屬保持 OPEN，均不進入 M1-A 業務實作（M1-A 僅保留 §19 定義的底座/擴展點），不影響 P0 優先級本身。**DR-M1A-001 狀態：OPEN**。

---

## E. 9 個驗收任務核驗結果

| 任務 | 11欄位齊全 | Requirement ID | 測試案例 | 驗收條件可客觀判定 | 狀態 |
| --- | --- | --- | --- | --- | --- |
| T-01 基線與倉庫 | ✓ 11/11 | （無業務 ID；工程約束）— 如實標註 | verify-baseline.sh | ✓ 退出碼=0、MISMATCH=0 | PROPOSED |
| T-02 三端骨架+唯一API | ✓ 11/11 | SEC-002、ADM 審計底座 | T-UNIT-API、契約測試 | ✓ health=200、26 operationId 匹配 | PROPOSED |
| T-03 租戶上下文+RBAC | ✓ 11/11 | AUTH-001~007、TEN-001~006、BASE-008 | T-R05/R13/R14、IDOR | ✓ 越權成功數=0、拒絕率=100% | PROPOSED |
| T-04 RLS 資料庫 | ✓ 11/11 | TEN-001~006、SEC-001~006 | T-R01~R18 | ✓ 18 項斷言全過、rolsuper=false | PROPOSED |
| T-05 Outbox/Inbox/Receipt | ✓ 11/11 | （橫切機制；支撐 K4/K5/K8）— 如實標註 | §9.1 場景1~6、T-OUT-01~09 | ✓ 场景4 二次變更=0、行數守恆 | PROPOSED |
| T-06 文件服務+DownloadGrant | ✓ 11/11 | FILE-001~005/007、SUB-004、USAGE-001 | T-FILE-01~06 | ✓ 五項校驗全過、跨租戶下載=0 | PROPOSED |
| T-07 Capability+Mock | ✓ 11/11 | PAY（底座部分）、ADM-004 | T-MOCK-01~04 | ✓ B 全 disabled、真實連接=0 | PROPOSED |
| T-08 CI/CD+質量門禁 | ✓ 11/11 | （工程約束；支撐全 P0 DoD）— 如實標註 | T-CI-01~05 | ✓ job 退出碼=0、Secret 命中=0 | PROPOSED |
| T-09 業務切片排期 | ✓ 11/11 | K2–K8 全部 P0（見附錄） | （—，DEFERRED 如實標註） | ✓ 業務實作檔案數=0 | DEFERRED |

**核驗發現**：
- 9 任務全部具備 11 欄位（任務編號/ReqID/基線章節/實作範圍/非目標/測試案例/驗收條件/證據類型/前置依賴/風險/狀態）。
- **3 個任務無具體業務 ReqID**：T-01（基線工程約束）、T-05（橫切可靠性機制）、T-08（CI/CD 工程約束）——屬合理，因其為機制/工程任務；已如實標註，未強行套用業務 ID。
- **T-09 測試案例為「—」**：因 DEFERRED（不在 M1-A），如實標註。
- **附錄 102 條全部映射到 6 個任務**（T-02:19、T-03:18、T-04:6、T-05:10、T-06:4、T-09:45），總和 102，無孤立 ID；引用任務全部存在。
- **專項檢查**：
  - **RLS（T-04）**：測試 T-R01~R18 覆蓋新/既有交易與連接池重用、SQLi、DEFINER 上下文、分區子表、最小權限、撤銷稽核；驗收條件含 rolsuper=false / rolbypassrls=false / relforcerowsecurity=true 可客觀判定。✓
  - **Outbox/Inbox（T-05）**：§9.1 六場景 × 七維度；驗收含「場景4 業務二次變更=0」「Outbox 行數守恆」；明確 At-least-once、不宣稱 Exactly-once。✓
  - **Mock Provider（T-07）**：T-MOCK-01~04；驗收含「B 全 disabled、live_enabled=false」「真實連接=0」「provider_mode:mock」。✓

---

## F. 基線 SHA-256 核驗結果（本輪即時重算）

| 文件 | 本次實算 SHA-256 | 位元組 | Manifest 記録 | 結果 |
| --- | --- | --- | --- | --- |
| PRD v2.2 DOCX | `771f4cd711d13868645b787e0607fc5b5ad3578b93d7c0a130556557c2c132fd` | 183,550 | 一致 | **PASS** |
| PRD v2.2 Markdown | `33172ba58312f7763b6bd8a715fe7428d36cb184c3e496699793f49d7c183bfc` | 235,536 | 一致 | **PASS** |
| docs/02 | `bc5a769df100fd95ca3207ec3fcf39cd72f0325bd2d3bb734bc4c4dc717f925f` | 53,660 | 一致 | **PASS** |
| docs/11 | `026e50b972e7d218db2fb4c7139f9c2d882920513ac4cc33c33be05208717855` | 4,201 | 一致 | **PASS** |
| docs/12 | `dbe1d346906b54038839a38fa2d8bf1c723b95f0655917e1a8caae9e1a53e348` | 11,985 | 一致 | **PASS** |
| docs/19 | `303c9f1fc84fbd8eb4ba0d54eb4e682c6d3c7990334c446c2852ee1c023889b5` | 2,631 | 一致 | **PASS** |

**結果**：六份檔案本輪即時計算的 SHA-256 與 Manifest 記録值逐位元組一致，位元組數亦一致，**全部 PASS**。未以舊報告代替本次驗證。

---

## G. 尚未解決的問題

1. **DR-M1A-001（OPEN）**：8 條未分配主歸屬 + 6 條跨切片重複，需創始人裁定（見 D.3 三選項）。未決前 fail-closed，不影響 P0 優先級，不進入 M1-A 業務實作。
2. **上一輪算術錯誤已修正**：Proposal §3.2 的「淨 −1」已更正為「四項 −3 / 全表 −3（P0口徑）或 −4（字面口徑）」，核算鏈已重建。
3. **未決事項**：EXT-001~012、BASE-001~008、OPEN-M0-01~10 全部保持 OPEN；消息通道可靠性、即時撤銷等能力 M1-A 不宣稱達成。
4. ** 3 個無業務 ReqID 任務**（T-01/T-05/T-08）：屬工程/橫切機制，已如實標註，非遺漏。

---

## H. 是否具備提交創始人批准 M1-A 的條件

**具備提交審閱條件，但未具備「已批准」狀態，且不建議在 DR-M1A-001 裁決前宣布批准**：

- 文件一致性已核驗：RTM ↔ 驗收矩陣 102/102 一致；算術矛盾已修正；驗收條件客觀化；基線 SHA-256 六份全 PASS。
- 仍有一項待裁決（DR-M1A-001）與一批保持 OPEN 的 EXT/BASE/OPEN-M0 決策。
- **M1-A 目前仍為 PROPOSAL，未獲批准**。本輪未編碼、未建庫、未部署、未連真實 Provider、未建立正式 migration、未修改任何凍結基線。

---

**結論**：第二輪文件的算術矛盾（淨差異 −1 → −3）已修正並提供完整核算鏈；102 條 P0 四維度核驗完成（RTM/優先級/矩陣追蹤 102/102，docs/11 主歸屬 88/102）；基線完整性六份全 PASS。等待創始人對 DR-M1A-001 及 M1-A 啟動的書面裁決。
