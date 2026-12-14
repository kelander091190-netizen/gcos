# GCOS 完整端到端生產級產品需求文件（完整整合版）

**FULL CONSOLIDATED PRODUCTION PRD | v2.2**

> 本 Markdown 為 AI 檢索用文字版。正式版面、頁碼、表格視覺結構以同目錄 DOCX 為準。v2.2 保留 v2.1 的完整詳細基線，並在明確覆蓋處追加 v2.2 規則。

GCOS

全球创作者商业操作系统

完整端到端生產級產品需求文件（完整整合版）

FULL CONSOLIDATED PRODUCTION PRD | v2.2

| 文件属性 | 内容 |
| --- | --- |
| 版本 | v2.2｜完整整合版：完整保留 v2.1 全部需求與工程附錄，並納入 Provider B 路徑、真實交易窄線、FX、增長及 Trust & Safety 規格。 |
| 状态 | 供产品、设计、工程、QA、安全、运营及合作方评审 |
| 产品范围 | 全球创作者数字商品与数字服务 SaaS 商务系统 |
| 市场策略 | 亚洲优先；逐国准入；满足条件后扩展全球 |
| 交易关系 | 商户为商品／服务卖方；GCOS 为技术与 SaaS 平台，不默认承担 MoR |
| 支付状态 | 研发与验收使用 Mock Provider；真实交易需支付服务商书面批准与逐市场审查 |
| 收入来源 | 买家平台服务费、商户订单抽成、SaaS 订阅、资源服务费；不设广告模块 |
| 适用团队 | 创始人、产品、UX/UI、前后端、QA、DevOps、安全、财务运营、法务及支付合作方 |

| 重要声明｜本文件定义软件应实现的产品行为、工程边界与验收标准，不构成法律／税务意见、支付牌照或支付服务商批准，也不等于已经完成生产安全认证。任何真实资金流必须逐市场审查并取得支付服务商正式批准。 |
| --- |

版本日期：2026-11-21

文档管理与使用说明

| 版本 | 日期 | 变更内容 | 状态 |
| --- | --- | --- | --- |
| v1.0 | 2026-11-21 | 原始产品规划与工程基线。 | 由 v2.0 扩展 |
| v2.0 | 2026-11-21 | 补齐角色与权限、端到端流程、状态机、费用公式、支付例外、API、数据、安全、运维、测试、部署和上线 Gate。 | 本次基线 |
| v2.1 | 2026-11-21 | 补充访客认领、退款矩阵、安全编码、OpenAPI骨架、测试用例、运维告警及工程落地边界。 | 合并版工程基线 |
| v2.2 | 2026-11-21 | 完整保留 v2.1 全章、全部需求 ID、表格與附錄；增加 Provider B 資金流、LTP 商業閉環、P0 窄線、四幣種 FX、Growth、Trust & Safety 及雙路線 AI 開發治理。 | 完整整合版／當前基線 |

规范用语

| 术语 | 定义 |
| --- | --- |
| 必须 / MUST | 对应阶段验收必需；未满足不得上线。 |
| 应该 / SHOULD | 强烈建议；偏离需记录理由、风险与批准人。 |
| 可以 / MAY | 依市场、套餐或平台配置启用。 |
| P0 / P1 / P2 | P0 为 MVP／生产交易闭环必需；P1 为重要增强；P2 为后续版本。 |
| 已确认决策 | 创始人已明确的产品选择，AI 和工程不得擅自更改。 |
| 建议默认 | 工程初始行为，正式生产前由产品负责人批准。 |
| 外部依赖 | 需法务、税务、Provider、云服务商或主体资格确认。 |

目录

## 0.1 本版定位与文件完整性声明

本文件不是以 19 页精简版替代 69 页 v2.1 的删减文件。v2.2 以使用者提供的完整 v2.1（69 页）为详细基线，完整保留其 30 个主体章节、全部既有需求编号、数据／安全／API／运维／测试条款及附录 A–E；在此基础上新增本版总控修订和附录 F–N。若因 v2.1 旧条款与 v2.2 新规则出现冲突，以 v2.2 的明确覆盖条款为准；没有被明确覆盖的 v2.1 详细规则继续有效。

任何旧章节的优先级标注、默认值或范围描述，均须按照本章优先级覆盖矩阵重新解释。不得删除 v2.1 的需求 ID；需要降级的需求保留 ID、验收定义与数据兼容性要求，仅将其实施阶段调整至 P0.5／P1／P2。

| 强制版本规则｜GCOS v2.2 FULL 是当前唯一工作基线。v2.1 是完整继承的详细需求正文，不再独立作为当前版本；v2.0／v1.0 仅作历史档案。 |
| --- |

## 0.2 v2.2 修訂內容總覽

| 修訂領域 | v2.1 已有基礎 | v2.2 覆蓋／新增規則 |
| --- | --- | --- |
| Provider B 路徑 | Provider Adapter、Connected Account 狀態、書面批准 Gate、結算展示與不可變帳本。 | 補全帳戶生命週期、資金流決策模型、費用分配、商戶本金歸屬、reserve/hold、Payout、退款、拒付、負餘額、對帳與 capability registry。 |
| 商業閉環 | 主要成功指標包含 Mock E2E。 | Mock E2E 僅代表工程測試；新增 Live Transaction Proof（LTP）與 Commercial Pilot Exit，須有 Provider 端資金歸屬和結算證據。 |
| MVP 範圍 | 大量頁面和管理模組標註 P0。 | P0 收斂為六條垂直流程；高級 CMS、按量計費、自訂域名、更多模板、完整里程碑和推薦獎勵降級。安全、退款、風控和財務對帳不得降級。 |
| 幣種與 FX | 有交易幣種、結算幣種和 FX 資料欄位，但不默認換匯。 | 將定價、展示、實際扣款、Provider 結算四幣種分離；FX Quote、固定匯率快照、短 TTL、重新報價與原幣退款成為可執行規則。 |
| 增長運營 | 有分析報表及基本事件概念。 | 增加 UTM、落地頁、商戶註冊／激活漏斗、留存／流失定義和營運儀表板；完整增長策略由獨立規格管理。 |
| 內容信任 | 風險清單提及侵權與下架。 | 新增完整投訴、證據、臨時限制、商戶申辯、獨立複核、裁決、恢復、重複侵權流程。 |
| AI 工程治理 | 有 AI 開發品質風險和基本規則。 | 所有開發任務必須追蹤 Requirement ID；雙路線 WorkBuddy Web／Cursor Local 共用同一需求基線、測試和資金安全規則。 |

## 0.3 P0／P0.5／P1／P2 優先級覆蓋矩陣

本矩陣優先於 v2.1 舊章節中的 P0 標籤。降級不是刪除要求：P0.5／P1 項目仍需保留資料模型擴展點、權限邊界和既有訂單相容性；法律、安全、支付及消費者保護硬要求不因「首筆交易窄線」而延後。

| 優先級 | 範圍／對應需求 ID | 本階段必須交付 | 範圍限制／延後項 |
| --- | --- | --- | --- |
| P0-A 商戶准入 | AUTH-001~007（必要子集）；TEN-001~006；ONB-001~004 | 帳戶、Tenant、Membership、基本 RBAC/MFA、GCOS 審核、Provider onboarding 狀態、商品類別准入、商戶資料與審計。 | 不自建完整 KYB 判讀引擎；敏感 KYB 優先使用 Provider-hosted onboarding（如獲批准）。 |
| P0-B 建店上架 | STORE-001、STORE-002、STORE-004（兩套固定模板）、STORE-008；CAT-001~005、CAT-009 | 每 Tenant 一個 active Store、GCOS 子域名、兩套固定模板、靜態政策頁、商品草稿／發布、數字商品與基本委託需求表單。 | STORE-003 自訂域名降級 P0.5；多模板市場、任意 HTML/JS、複雜 Schema 版本管理降級。 |
| P0-C 買家結帳 | BUY-001~008（核心）；QUOTE／CART 規則；FX 基本快照 | 公開商品、單商戶購物車、Quote、價格披露、結帳身份／條款、付款方式展示、交易幣種固定、Idempotency。 | 跨商戶購物車、優惠券／推薦碼折扣、複雜促銷規則排除；買家參考幣種可顯示但不能假裝已換匯扣款。 |
| P0-D 支付與費率 | FEE-001~006；PAY-001~008、PAY-010~014；Provider capability registry | Mock 完整路徑；B 路徑 Provider-ready 契約、Connected Account 引用、費用快照、Live 關閉閘門、退款流程。 | 未批准 capability 一律 Disabled；不提供 GCOS 自營錢包或代收代付。 |
| P0-E 交付履約 | ORDER／DELIVERY 核心需求；FILE 安全需求；OrderMessage | 數字商品安全下載；委託服務 accepted／delivered／completed 三態；訂單留言；基本通知。 | 完整多層里程碑、工時、協作工具與高級客戶管理降級 P0.5/P1。 |
| P0-F 退款爭議與對帳 | PAY-008~012；PAY-009 的事件接收子集；FIN-001~004、FIN-006；TRUST 基本流程 | 退款申請／決策／Provider 狀態、dispute case、不可變帳本、交易—Provider—settlement 三方對帳、差異工單、基本侵權舉報。 | 高級 BI、複雜客服 SLA 平台和全自動風險評分延後；退款／拒付基本控制不可延後。 |
| P0.5 | CMS-001~003 的高級工作流；USAGE-001 詳細計量；STORE-003；CAT-006~007；NOT/SUP 高級功能 | 簡單 CMS；儲存硬配額；更多委託階段；自訂域名技術驗證；更多模板；通知合併。 | 須在首筆交易後排期；不影響 P0 的政策披露、審計與安全。 |
| P1 | 推薦計畫、優惠碼、留存自動化、完整客服 SLA、進階分析、進階 CMS/usage billing | 有真實交易數據後再做產品驗證。 | 不阻擋首筆 LTP。 |
| P2 | SSO、企業級組織層級、實物物流、跨商戶結帳、複雜 BI、API 商店 | 規模化後評估。 | 不進首筆交易工程範圍。 |

## 0.4 成功指標分層：工程 E2E、LTP 與商業試點

| 指標 | 定義 | 所需證據 | 不可替代項 |
| --- | --- | --- | --- |
| Mock E2E | 測試商戶完成註冊、建店、上架、測試買家下單、Mock 支付、交付和完成。 | CI 測試報告、事件紀錄、Mock Provider 回應。 | 不得稱為真實商業閉環。 |
| LTP / Live Transaction Proof | 指定 corridor 中，獲批准商戶由真實買家真實付款，Provider 證明商戶資金歸屬與結算狀態，GCOS 自身費用可核對。 | Provider transaction、connected account activity、payout/settlement report、GCOS fee evidence、三方對帳。 | Mock、sandbox、GCOS 自行計算的餘額。 |
| Commercial Pilot Exit | 在 LTP 之外，證明運營可處理退款、拒付、客服、事故、資金核對及試點風險。 | 商戶 UAT、退款／爭議演練、告警、Runbook、對帳、批准紀錄。 | 僅部署成功、僅一筆付款截圖。 |

LTP 僅對已批准的特定 GCOS 簽約主體、Provider 簽約實體、商戶國家／類型、買家國家、商品類型、交易幣種、付款方式和 Provider 產品有效。任何一項變更，須建立新 corridor review，不得推論全球可用。

## 0.5 首發 Corridor 必須先決策

| 決策欄位 | 填寫規則 | 未填寫時系統行為 |
| --- | --- | --- |
| GCOS contracting entity | 完整法律名稱、註冊地、註冊編號、簽字授權。 | 不得簽支付／商戶資金協議，不得開 Live。 |
| Provider contracting entity / product | 以 Airwallex 合同與官方產品文件為準；不得僅以品牌名或 API Key 推定。 | Provider capability = UNKNOWN / DISABLED。 |
| Merchant corridor | 商戶國家、法律形態、實際業務類型、受益所有人與 KYC/KYB 流程。 | 商戶只能建立 draft；無 Live payment。 |
| Buyer corridor | 允許買家所在地及可用付款方式；IP 只能作風險訊號，不能單獨判定法律居住地。 | 未批准來源地不結帳。 |
| Product vertical | 第一筆真實交易只選一個垂直產品（建議數位商品或數位委託服務二選一）。 | 另一商品類型先保留但 Live disabled。 |
| Currencies | pricing_currency、display_currency、transaction_currency、settlement_currency 四欄分開。 | 沒有已批准幣種組合不結帳。 |
| Fee model | 買家費、商戶抽成、SaaS／資源費是否於該 corridor 啟用，需合約、法務和 Provider 證據。 | 費用政策 disabled，或結帳 fail closed。 |

## 0.6 本版完整閱讀方式

- 先讀本章 v2.2 控制規則，理解 P0/P0.5 優先級和 LTP 定義。

- 再讀 01–30 章完整繼承的 v2.1 詳細需求；所有舊需求 ID 仍然有效，但需套用本版優先級覆蓋矩陣。

- 讀附錄 F–N，完成 Provider B 路徑、Creator Payout Center、FX、Growth、Trust & Safety、測試與 AI 開發規則。

- 對 Airwallex 的具體 API endpoint、參數、帳戶模型、費用分配和資金流，必須以正式合同、官方 API 文檔和書面批准逐項映射；本文件不虛構 Provider 字段。

# 附录 F Provider B 路径与平台资金流详细规格

| 本附录定位｜完整定义获批后的目标行为及其工程接口；所有真实能力默认 DISABLED。Airwallex 的实际产品、账户模型、端点和字段仅在取得正式文档后映射，本附录不表示 Airwallex 已批准任何特定资金流。 |
| --- |

## F.1 目标、边界與不可假設事項

GCOS 需要同时维护 A（Mock）与 B（获批 Provider）两条执行路径。A 路径服务于开发、测试和运营演练；B 路径用于在签约实体、国家覆盖、商户 KYB、平台产品、Connected Account、费用收取、资金分配、退款、拒付、储备、负余额和结算均获书面批准后启用。两条路径共用订单、Quote、费率快照、领域事件和账务抽象，但禁止 Mock 事件进入 Live 财务统计。

| 规则 ID | 强制规则 | 验收 |
| --- | --- | --- |
| PMF-001 | API Key 的存在仅代表某种 API 凭证可用，不等于 Platform Merchant 合同、Connected Account、sub-merchant、split、Payout 或某国家资格获批。 | 系统不根据 key 是否配置自动打开任何 Live capability。 |
| PMF-002 | 每一种资金流必须记录付款人、交易创建主体、Provider 商户账户、商户资金归属、平台费用受益方、处理费承担方和结算账户。 | 每笔 Live 交易可重建资金流图。 |
| PMF-003 | GCOS 不使用普通自有 Merchant Account 收取第三方商户全部本金后再人工或自动代付。 | 架构与代码扫描无此资金流；不提供内部 merchant wallet。 |
| PMF-004 | Provider 余额与状态仅作外部事实展示；GCOS 内部 ledger 是审计性子账，不创建可支配商户余额。 | UI 文案、API Schema 和数据库实体均不得将 ledger total 标为 withdrawable balance。 |
| PMF-005 | Provider 未提供／未批准的余额、reserve、hold、payout 或 settlement 字段，不可由 GCOS 自行推导并伪装成 Provider 状态。 | 字段缺失时显示 Not provided / Unknown，并记录能力缺口。 |
| PMF-006 | 所有未确认责任项必须在上线前由 Provider 合同、商户协议及法律／财务书面确认。 | 未决项对应 capability 保持 disabled。 |

## F.2 商戶與 Connected Account 生命週期

| 生命週期步驟 | GCOS 職責 | Provider 事實／證據 | 失敗與例外 |
| --- | --- | --- | --- |
| 1. 建立商戶檔案 | 建立 Tenant、MerchantProfile、商業類別、法定所在地與聯絡資料；公開資料與 KYB 敏感資料分離。 | Provider 對該主體、國家和業務類別的 onboarding 要求。 | 資料不完整時僅存 draft；不得發 Live。 |
| 2. 建立 Provider Account Reference | 依正式流程建立 provider_account_reference；若 Provider-hosted onboarding，只保存受控 reference 和短效 onboarding link。 | 官方回傳 account/customer reference、建立時間和狀態。 | 超時先 retrieve，避免重複建立帳戶。 |
| 3. 商戶提交 KYC/KYB | 跳轉 Provider-hosted form 或採書面批准方式收集最小資料；GCOS 不自行複製不必要證件。 | requirements_due、action_required、review status、disabled reason。 | action_required 顯示商戶待辦，Live disabled。 |
| 4. 審核與啟用 | 同步 Provider 狀態並保存來源、時間和證據 reference；GCOS 平台審核獨立。 | Provider 端 enabled/active 及允許產品、國家、幣種等。 | GCOS approved 不等於 Provider enabled。 |
| 5. 持續監控 | 定期／事件觸發同步 account status、capability、限制與待補件。 | Provider webhook／retrieve 權威狀態。 | 帳戶 restricted/suspended/revoked 時停止新 Live payment，既有交易轉售後流程。 |
| 6. 商戶變更 | 變更法律實體、受益人、銀行帳戶、國家或商品類別時重新評估。 | Provider 是否要求重新 KYB 或暫停結算。 | 未完成復審時不得假定舊批准延續。 |

內部正規化欄位建議：provider_id、provider_product_id、provider_contract_version、provider_account_reference、provider_customer_reference、legal_entity_country、merchant_category、onboarding_mode、account_status、capability_status、requirements_due、disabled_reasons、last_synced_at、evidence_reference。以上為 GCOS 內部欄位，不宣稱是 Airwallex 原生字段；實際映射需由官方資料逐項確認。

## F.3 交易資金流模式的決策框架

Provider 可提供的資金流模式必須由合同及產品文档决定。以下列出的模式是 GCOS 用于比较和记录的抽象模式，不是对 Airwallex 产品能力的陈述，也不代表可以任意组合。最终只允许选中被正式批准的一种或多种模式，并在 Market Launch Record 中限定适用范围。

| 抽象模式 | 资金路径问题 | GCOS 必须保存的证据 | 默认状态 |
| --- | --- | --- | --- |
| M1 商户账户直接承接交易 | Provider 是否允许以 Connected Account / 商户账户作为交易收款方？GCOS 是否仅收取 SaaS 或独立合同费用？ | 交易创建主体、merchant account reference、商户资金归属证据、Provider 费用报告、平台收费合同依据。 | OPEN / DISABLED |
| M2 Provider 管理的交易与费用分配 | Provider 是否允许一笔交易按批准规则将商户 proceeds 与平台费用分配到不同受益方？ | fee recipient、fee basis、fee currency、allocation timing、split reference、失败回滚和退款冲回规则。 | OPEN / DISABLED |
| M3 Provider 明确支持的其他平台模式 | 是否存在其他由 Provider 合同定义的 marketplace/platform product 或 settlement construct？ | 正式产品名称、合同条款、官方 API 文档、资金流图、账户持有人、负余额责任。 | OPEN / DISABLED |

| 不可采用的模式｜GCOS 普通商户账户先收全部买家款，再由 GCOS 形成内部商户余额并自行转账／代付。无论 UI 如何命名，都不得用该模式绕过 Provider 审批或当地监管。 |
| --- |

## F.4 買家付款至 Provider 的執行順序

- 1. Checkout eligibility：验证 corridor、商户 GCOS 状态、Provider account status、国家、商品类别、实际扣款币种、付款方式、buyer fee policy、merchant fee agreement 和对应 Provider capabilities。任何 UNKNOWN／DISABLED／RESTRICTED 均 fail closed。

- 2. Quote freeze：锁定商品版本、数量、交易币种、税费政策版本、买家服务费版本、商户合同费率版本、FX snapshot（如启用）、退款政策和条款同意版本。

- 3. Order creation：在数据库事务中创建 Order、OrderItem、FeeLine、PaymentIntent 本地记录与 Outbox message；Quote 仅能成功转成一张有效订单。

- 4. Payment initiation：后端按已映射的 Provider Adapter 创建支付；不得从浏览器传入 Provider account id、平台费金额或商户分配金额作为可信输入。

- 5. Provider response：记录 provider payment reference、账户 reference、交易金额和币种、状态、创建时间及 idempotency reference。超时先查询状态，不盲目重试。

- 6. Webhook：验签、去重、持久化、快速 ACK、异步处理；成功后再次核对金额、币种、订单引用和 Provider account reference。

- 7. Fulfillment release：仅在权威 Provider 状态确认成功且金额、币种、商户关联均匹配后，允许数字商品交付或委托接单。

- 8. Fee and finance events：根据已批准合同和 Provider 事件记录 GCOS 费用收入、Provider processing fee、FX、refund、reserve、dispute 等，严禁把预估值当现金结算事实。

## F.5 平台费用与商户本金分配规格

| 项目 | 必须明确的合同／技术字段 | GCOS 处理原则 |
| --- | --- | --- |
| 买家平台服务费 | 是否允许向买家收取；fee recipient；计算基数；是否 mandatory；是否可按套餐／订单类型差异化；币种；退款处理；支付失败处理。 | 与商品本金及商户抽成分开保存；缺政策／Provider capability 不结账；价格披露遵循 corridor 规则。 |
| 商户订单抽成 | merchant agreement id/version；费率、固定费、最低／最高额；计算基数；承担方；币种；退款冲回。 | 这是商户合同费用，不表示 GCOS 可从商户本金任意扣留；仅按获批资金流或独立合同结算。 |
| 支付处理费 | Provider 实际费率、固定费、退款手续费、拒付费、计费币种、是否退还。 | 实际值与预估值分开；不可混入 GCOS 收入。 |
| FX 与价差 | 汇率提供方、rate id、时间、价差、收费承担方、原始／目标币种、舍入差额。 | 保存报价快照；买家在确认前看到实际扣款币种与金额。 |
| 商户本金 | Provider 定义的 gross/net proceeds、税费、退款、reserve、hold、dispute、payout 的处理顺序。 | GCOS 只保存 Provider reference 和核对记录；不能自行生成可提现本金数。 |

## F.6 Provider settlement / Payout 状态模型

| 内部标准状态 | 语义 | 页面可用文案 | 必须具备的来源 |
| --- | --- | --- | --- |
| not_reported | Provider 没有返回相关状态或暂不支持。 | Provider 尚未提供此项状态 | capability registry / response metadata |
| pending | Provider 明确回报待结算或处理中前置状态。 | 待结算（Provider 状态） | Provider API/report event |
| available | Provider 明确回报可进入 payout 的状态；不是 GCOS 自算。 | Provider 显示可结算 | Provider API/report；并记录可用余额定义 |
| payout_requested | Provider 确认已收到 payout request。 | 已提交结算请求 | Provider payout reference |
| payout_processing | Provider 回报结算处理中。 | 结算处理中 | Provider payout status |
| paid | Provider 回报已完成／已付款；若可取得银行到账证据则另记录。 | Provider 显示已完成 | Provider payout report/event |
| failed | Provider 回报结算失败。 | 结算失败，需要处理 | Provider failure code/reason |
| on_hold / reserved | Provider 明确回报资金受限／储备。 | 资金受限／储备中 | Provider balance / reserve evidence |
| unknown | 查询异常、状态缺失或无法确认。 | 状态待核实 | 同步查询与对账 case |

不得把 available 映射成 GCOS 的 withdrawable wallet balance。该状态仅可在 Provider 明确提供且 GCOS 已获准展示时呈现，并必须标示 Provider 来源、查询时间、币种、适用账户和状态定义。

## F.7 Refund / Dispute / Reserve / Negative Balance 责任闭环

| 场景 | 触发方／执行主体需确定 | 资金责任需确定 | GCOS 系统行为 | 禁止行为 |
| --- | --- | --- | --- | --- |
| 买家／商户退款申请 | Buyer request、Merchant approval、Platform-authorized support 或 Provider automation，具体按合同。 | 本金、买家服务费、merchant commission、tax、processing fee、FX 各由谁承担。 | 创建 refund case；验证可退余额与原 transaction；使用 idempotency；以 Provider 确认标记完成。 | 不得仅因 API 请求返回 200 就标记到账；不得对未知状态重复发起。 |
| Provider refund pending/failed | 谁可查询、重试、取消或升级。 | 退款处理中资金是否仍属原账户；失败后是否恢复 proceeds。 | 记录原交易 reference、退款 reference、状态和原因；超时先 retrieve。 | 不得人工修改 Provider 事实或账本历史。 |
| Chargeback / dispute | Provider 事件、商户举证、平台协助和最终提交主体。 | 本金、chargeback fee、汇兑及外部罚款由合同指定。 | 建立 Dispute Case、截止日、证据 checklist、责任人、提交记录和结果。 | 不得保证争议结果；不得漏掉 Provider deadline。 |
| Reserve / rolling reserve | 由 Provider 按合同设置或释放。 | 保留比例／金额、计算基数、期限、释放条件、适用交易。 | 记录 Provider source、effective date、release date、reason、currency。 | 不得由 GCOS 自行扣留或释放第三方本金。 |
| Negative balance | Provider 向哪个合同主体追索；是否向商户追索；是否 offset 未来 proceeds。 | 责任上限、追索顺序、保证金／reserve、 insolvency 处置。 | 显示 Provider 回报的负余额事实；创建风险和财务 case；暂停风险范围内新交易。 | 不得未经授权从另一商户资金或 GCOS 账户填补。 |
| Merchant account restricted/closed | Provider 或 GCOS 风险决策。 | 未结款项、退款、拒付、reserve、客户订单义务。 | 停止新支付；既有售后继续可访问；保留证据并跟进 Provider。 | 不得因账号关闭删除订单、财务和争议记录。 |

## F.8 Provider Capability Registry 数据结构

| 字段 | 类型／要求 | 说明 |
| --- | --- | --- |
| capability_id / provider_id | ULID / FK | 唯一能力记录及 Provider 身份。 |
| provider_legal_entity / contracting_entity | 受控文本引用 | Provider 签约实体名称、注册地和合同编号；不由 AI 猜测。 |
| product_name / api_version | 文本 | 正式产品名和 API 版本。 |
| platform_entity / merchant_country / buyer_country | 国家代码 + 法律实体引用 | 限定获批 corridor。 |
| merchant_type / product_category | 受控枚举 | 限定商户法律形态和业务种类。 |
| transaction_currency / settlement_currency | ISO 4217 | 分别管理扣款及结算币种。 |
| account_model / onboarding_mode | 受控枚举 | 平台账户、Connected Account 或 Provider 文件定义的其他模型；Provider hosted/direct/assisted onboarding。 |
| capabilities | JSONB + normalized child rows | payment_create、fee_allocation、connected_account、refund、dispute、payout、reserve、negative_balance、settlement_report。 |
| evidence_refs | 文档 ID / SHA256 / URL / received_at | 合同、官方 API、Webhook、产品说明、批准邮件/函件和 Sandbox 结果。 |
| approval_status / valid_from / valid_until | 状态 + 时间 | NOT_REVIEWED、EVIDENCE_PENDING、UNDER_LEGAL_REVIEW、UNDER_TECH_REVIEW、APPROVED_SANDBOX、APPROVED_LIVE_LIMITED、SUSPENDED、REVOKED。 |
| maker / checker / approvers | User reference | 创建、法律审查、技术审查、财务和最终审批责任人。 |
| last_verified_at / version | 时间 + 整数 | 复核时间和版本。 |

## F.9 Provider 字段映射登记（不得虚构 Airwallex 字段）

GCOS 先定义内部 canonical field，再由已取得的 Airwallex 官方文档把每个字段映射到 request path、response path、webhook event type、required scope、API version 和 source document。若官方文档中没有该字段，填写 NOT_EXPOSED；若合同未确认，填写 NOT_APPROVED。

| GCOS canonical field | 官方映射需填写 | 当前状态／处理 |
| --- | --- | --- |
| provider_account_reference | 官方 account id 字段路径、创建方式、生命周期、是否敏感。 | OPEN：等待 Platform Merchant onboarding 文档。 |
| payment_reference | 官方 payment/transaction id、merchant reference、幂等字段。 | OPEN：不得手写 endpoint 或 payload。 |
| fee_allocation_reference | 费用分配／平台费的正式对象、金额、币种、受益方字段。 | OPEN：需合同与官方 API 双重证据。 |
| merchant_proceeds_reference | 商户资金归属记录／交易活动／账单行引用。 | OPEN：需 Provider 说明其权威性。 |
| payout_reference | 结算请求、状态、失败原因、银行到账 reference。 | OPEN：未批准不得展示主动 payout。 |
| refund_reference | 退款创建与检索字段、部分退款限制、状态事件。 | OPEN：以官方退款文档映射。 |
| dispute_reference | 争议对象、证据提交、截止时间、结果字段。 | OPEN：以官方争议文档映射。 |
| reserve / negative_balance | 余额、hold、reserve、负余额及追索字段。 | OPEN：若 Provider 不提供则不自行推导。 |
| settlement_report_reference | 报告下载、时间范围、币种、对账字段和文件格式。 | OPEN：等待正式报表规范。 |

## F.10 API Adapter 必须提供的内部接口

| 内部接口（非 Airwallex endpoint） | 职责 | 必须的幂等／验证 |
| --- | --- | --- |
| getCapabilities(corridor, merchant) | 读取获批 capability registry 与生效版本。 | 无唯一可用 capability 时返回 NOT_SUPPORTED / DISABLED。 |
| createConnectedAccountOnboarding(merchant) | 按获批 onboarding 模式生成账户引用／session。 | merchant + onboarding request id 幂等；不保存不必要 KYB 原件。 |
| retrieveMerchantAccountStatus(reference) | 同步账户状态和 requirements。 | 记录 Provider source、retrieved_at、status version。 |
| createPaymentIntent(order, quote, capability) | 按已核准资金流建立交易。 | Idempotency-Key、金额币种和 account reference 校验。 |
| retrievePayment(reference) | 处理未知状态、超时和乱序事件。 | 不得重复扣款；结果需核对金额币种。 |
| createRefund(payment, refund_request) | 创建退款申请。 | 退款累计不超过可退额；同一退款请求幂等。 |
| retrieveDispute(reference) / submitEvidence(case) | 同步争议状态、提交证据（仅获批能力）。 | Provider deadline、证据 hash、操作者和审批记录。 |
| retrievePayouts(account, period) | 同步 Provider 结算与 Payout 状态。 | 只读 Provider facts；支持分页和重复导入检测。 |
| importSettlementReport(batch) | 导入 Provider settlement/reconciliation report。 | 文件 hash、batch id 唯一、行级 source reference。 |

## F.11 財務帳本與三方對帳口徑

GCOS 财务子账必须将「交易经济金额」「Provider 实际资金事件」「GCOS 合同费用收入」分层记录。商户本金不是 GCOS 的钱包负债或可支配余额。若 Provider 将资金直接归属商户账户，GCOS 只保存外部 reference、报表证据和应收费用记录；若经批准的产品另有账务安排，必须按合同和会计意见重新配置分录，不得用通用假设。

| 记录域 | 必须记录 | 不允许的简化 |
| --- | --- | --- |
| Order / Quote | 商品本金、折扣、税、买家平台服务费、预计商户费用、交易币种、政策版本、报价 hash。 | 将所有金额合并为一个 total_fee。 |
| Provider transaction | Provider transaction reference、实际金额币种、支付状态、账户 reference、实际 provider fee。 | 用本地订单状态推断 Provider 已收款。 |
| Merchant proceeds observation | Provider 报表行、商户账户 reference、金额币种、hold/reserve/adjustment 和有效时间。 | GCOS 自行算 merchant withdrawable balance。 |
| GCOS revenue subledger | buyer fee receivable/collected、merchant commission receivable/collected、SaaS、resource fee、reversal/adjustment。 | 将商户商品本金计入 GCOS 营收。 |
| Settlement / payout | Provider payout reference、净额、币种、状态、日期、费用、失败代码。 | 用订单金额直接表示实际结算金额。 |
| Reconciliation case | 预期与实得差额、source refs、原因、owner、SLA、审批和关闭证据。 | 人工改账后删除差异历史。 |

## F.12 Webhook、事件与恢复要求

- Provider webhook 先验证签名、时间窗和防重放，再保存事件原文（敏感字段脱敏／加密），然后快速 ACK；业务处理异步执行。

- provider_event_id 建立唯一约束；若 Provider 没有唯一 event id，则建立经官方文档确认的复合去重键。

- 事件乱序时不能按接收时间盲目覆盖；必要时调用 retrieve authoritative status，以 Provider 权威状态及版本推进。

- Provider 请求 timeout 后先查询既有 reference；不得在未知状态下生成新的付款／退款请求。

- 队列重试采用指数退避、最大次数、DLQ、人工 replay；重放不等于重复业务动作，必须保留 original_event_id 与 replay_id。

- Provider API、Webhook、对账文件三种来源互相校验；冲突进入 reconciliation case，不允许自动忽略。

## F.13 B 路徑驗收測試

| Case ID | 場景 | 預期結果 |
| --- | --- | --- |
| B-001 | Provider capability 未审批。 | Live payment endpoint 不被调用，checkout 显示当前市场不可用。 |
| B-002 | GCOS 审核通过但 Provider account 未 enabled。 | 允许草稿店铺；禁止创建 Live Payment Intent。 |
| B-003 | Provider account restricted / action_required。 | 暂停新 Live 交易，显示待补件，已付款订单继续售后。 |
| B-004 | 交易金额或币种与 Quote 不符。 | 进入 unknown_review，禁止自动交付，建立告警和工单。 |
| B-005 | Webhook 重复／乱序／签名错误。 | 重复无副作用；乱序不回滚新状态；签名错误拒绝并告警。 |
| B-006 | Provider 返回付款成功但商户资金归属证据缺失。 | 不得通过 LTP；创建财务差异 case。 |
| B-007 | Payout 状态未提供。 | 显示 Not reported/Unknown，不展示虚构可结算金额。 |
| B-008 | 商户发起 Payout，但 capability 未批准。 | 隐藏／禁用主动结算按钮，返回 NOT_SUPPORTED。 |
| B-009 | 退款提交超时。 | retrieve 原交易／退款状态；不重复提交。 |
| B-010 | Chargeback 触发负余额。 | 保存 Provider 事实、合同责任字段和风险 case；不跨租户扣款。 |
| B-011 | Reserve 释放。 | 仅依据 Provider 事件更新展示和对账。 |
| B-012 | Provider 合同／capability 被暂停。 | 立即关闭相关 corridor 新交易，保留历史和售后。 |
| B-013 | Settlement report 重复导入。 | 文件 hash/batch id 去重，无重复分录。 |
| B-014 | Live key 误配置到 staging。 | 环境隔离门禁拒绝启动或拒绝 Provider Live call。 |

## F.14 Airwallex 正式文件清單

| 文件／證據 | 需要回答的问题 | 接收／核验记录 |
| --- | --- | --- |
| Platform Merchant 产品与合作协议 | GCOS 法律实体是否被接受；允许国家／商户类型／商品类型；双方角色和责任。 | 文件名、版本、日期、签约方、审核人、文件 hash。 |
| Connected Account / sub-merchant onboarding guide | 开户主体、KYC/KYB、Hosted onboarding、状态事件、所需字段、补件和限制。 | 官方链接／文件版本／字段映射表。 |
| Platform funds flow diagram | 买家付款进入哪里；商户本金归属哪个账户；平台费、merchant commission、Provider fee 的位置和结算方式。 | Provider 书面确认的资金流图及生效范围。 |
| Platform fees / split / commission spec | 费用是否可同时收取、收费对象、费基、币种、计算时机、失败及退款冲回。 | 合同条款 + API 文档双重映射。 |
| Payout / settlement guide | 自动／商户主动、频率、cut-off、hold、reserve、可用余额、失败状态、银行到账。 | 正式文档与 Sandbox evidence。 |
| Refund / dispute / chargeback guide | 谁可发起、部分退款、期限、争议证据、费用、负余额和追索。 | 责任矩阵与合同条款。 |
| API / Webhook / reconciliation reference | 准确 endpoint、字段、签名、event types、幂等、分页、报告格式及版本。 | API version、request/response sample、contract test result。 |
| Data processing / privacy / security pack | 数据控制／处理角色、跨境数据、保留、审计、事故通知和安全要求。 | DPA、政策、审计报告及审查结果。 |

# 附录 G Creator Payout Center（创作者结算中心）详细规格

## G.1 产品目标与命名

Creator Payout Center 是商户侧收入和结算状态的透明展示入口。它不是 GCOS 钱包、托管账户、电子货币账户或 GCOS 对商户的无条件付款承诺。所有资金状态必须注明来自 Provider、最后同步时间、适用账户和币种。

## G.2 页面信息架构

| 頁面區塊 | 字段／功能 | 数据来源 | 权限 |
| --- | --- | --- | --- |
| 账户状态卡 | Provider account status、KYC/KYB status、requirements_due、disabled reasons（经允许展示的摘要）。 | Provider status + capability registry。 | Tenant Owner、授权 Finance；PII 遮罩。 |
| 资金状态卡 | pending、available、reserved、held、negative balance；只显示 Provider 确实提供的数据。 | Provider balance API / report。 | 授权商户角色；缺字段不显示，不自行计算。 |
| 预计结算 | estimated date、settlement schedule、cutoff、timezone、币种。 | Provider schedule 或官方回报。 | estimated 必须标注估计，不得伪装确定到账。 |
| Payout 动作 | 打开 Provider portal、发起 Provider payout（如明确批准）、查看请求状态。 | Approved capability + Provider action。 | 强认证；必要时二次确认；审计。 |
| 历史结算 | payout/settlement reference、amount、currency、status、created/updated/completed_at、failure reason code。 | Provider payout / settlement events。 | 只读；通过新事件更正，不编辑历史。 |
| 异常事项 | action required、failed payout、hold、reserve、negative balance、restricted account。 | Provider response + risk case。 | 展示可执行下一步，不暴露不必要风控细节。 |

## G.3 不同结算模式下的交互

| Provider 模式 | GCOS UI 表现 | 不得表现为 |
| --- | --- | --- |
| Provider automatic payout | 显示 Provider 预计／实际结算 schedule；商户无 GCOS 主动提款操作。 | 「点击提现」或「GCOS 已为你打款」。 |
| Provider merchant-initiated payout（已批准） | 显示 Provider 可用动作；点击后调用经批准 Adapter，并展示 Provider request reference。 | GCOS 自有付款按钮或内部划转。 |
| Provider portal only | 跳转 Provider 官方门户；GCOS 记录跳转/回归状态，不抓取或保存门户密码。 | 要求商户向 GCOS 提供 Provider 登录密码。 |
| No payout status capability | 显示「Provider 尚未提供结算状态」及客服路径。 | 推算可结算余额或虚构预计到账。 |

## G.4 Payout 权限与安全

- Tenant Finance 默认只读；Tenant Owner 可查看并按 Provider 规则发起已批准操作。

- 改变收款银行账户、结算账户或 payout destination 的操作必须走 Provider 控制的验证流程，不得由 GCOS 后台直接覆盖。

- Payout action 必须重认证、展示金额／币种／目的地摘要、确认风险提示并记录 actor、request id、Provider reference。

- GCOS 不显示自算的 merchant withdrawable balance；内部账务报表使用「Provider reported amount」或「contractual fee receivable」等准确标签。

- 如 Provider 只有定期自动结算，页面说明「自动结算」及 Provider 时间，不提供并不存在的手动提现功能。

## G.5 Payout Center 验收

| ID | 测试 | 预期 |
| --- | --- | --- |
| PC-001 | Provider 返回 pending / available / reserved。 | 准确展示 Provider 状态、来源和更新时间。 |
| PC-002 | Provider 不返回 available balance。 | 不显示余额数字，不以 GCOS 计算替代。 |
| PC-003 | 商户 Finance 角色访问 payout action。 | 权限拒绝或仅只读。 |
| PC-004 | Payout capability 未批准。 | 操作不可见／禁用，API 返回 NOT_SUPPORTED。 |
| PC-005 | Payout request 超时。 | 查询原 request reference，不重复提交。 |
| PC-006 | Provider 报告 payout failed。 | 显示失败状态和可用原因；创建商户待办／支持事件。 |
| PC-007 | 商户账号被限制。 | 停止新 payout 操作（按 Provider 规则），保留历史记录。 |

# 附录 H 四币种与 FX Quote 详细规格

## H.1 四币种定义与数据模型

| 字段 | 定义 | 写入时点 | 可变性 |
| --- | --- | --- | --- |
| pricing_currency | 商户在商品后台设置的原始定价币种。 | ProductVersion / PriceVersion。 | 商品新版本可变；历史订单不可变。 |
| display_currency | 买家选择／系统呈现的本地参考币种。 | Session / Quote。 | 可切换；切换后必须重建 Quote。 |
| transaction_currency | Provider 对买家实际扣款的交易币种。 | Quote freeze / PaymentIntent。 | 付款创建后不可变。 |
| settlement_currency | Provider 对商户结算时回报的币种。 | Provider transaction/settlement event。 | 仅由 Provider 事实更新；每笔结算可能另有实际币种。 |

如产品需要商户在不同国家以多种币种销售，可为同一商品建立多组 PriceOption，但 MVP 首发 corridor 应限制为一个经过验证的价格／扣款组合，避免在首笔真交易之前引入复杂多币种负债和价差风险。买家端参考展示币种与实际扣款币种必须视觉上明确区分。

## H.2 FX Quote 数据结构

| 字段 | 说明 | 是否必须 |
| --- | --- | --- |
| fx_quote_id | 唯一报价 ID。 | 如使用 FX 必须 |
| source_amount/source_currency | 原始商户定价金额及币种。 | 必须 |
| display_amount/display_currency | 买家参考展示金额及币种。 | 展示换算时必须 |
| transaction_amount/transaction_currency | 最终将由 Provider 扣取的金额与币种。 | 真实结账必须 |
| rate / rate_source / provider_reference | 汇率值、来源、外部引用。 | 使用 FX 必须 |
| rate_timestamp / quoted_at / expires_at | 汇率时间、报价时间、失效时间。 | 使用 FX 必须 |
| spread / fee / rounding_mode / rounding_delta | 价差、费用、舍入模式及差额。 | 适用时必须 |
| approval_policy_version | FX 策略与国家／Provider capability 版本。 | 必须 |
| quote_hash | 对报价关键字段形成 hash，检测篡改。 | 建议必需 |

## H.3 报价和结账行为

- 商品列表页可显示商户定价币种；若展示本地参考价，旁边必须标注「参考价格／估算」并显示来源或更新时间（适用时）。

- 买家进入结账时，后端根据当前 corridor、Provider 支持币种、支付方式和 FX capability 决定 transaction_currency；不能只根据浏览器 locale 自动决定。

- 如果 transaction_currency 与 display_currency 不同，结账主按钮附近必须显示实际扣款金额和币种；不得让买家误以为本地币种扣款。

- Quote 使用固定 FX snapshot；建议初始 TTL 5–15 分钟为 Proposed，不是法定或 Provider 规定。TTL 必须按汇率源和支付创建延迟调整。

- Quote 过期、汇率超阈值变动、商品价格变更、税务政策变更或付款方式变更时，旧 Quote 失效，生成新 Quote 并重新确认。

- 同一个 Quote 只允许一次有效下单；多标签页并发由数据库事务与唯一约束处理。

- 支付一旦创建，transaction_currency、amount 和 FX snapshot 固定；Provider 最终返回值必须匹配，否则进入 unknown_review。

- 退款优先用原交易币种、原交易通道和原交易 reference；Provider 不支持时转人工流程，并在执行前说明费用和换汇影响，不静默改币种。

## H.4 汇率来源、价差与舍入治理

| 控制项 | 规范 |
| --- | --- |
| FX Source | 必须登记来源、产品/接口、报价时间、更新频率、允许币种、服务可用性和合同限制；未经批准的第三方 FX 服务不能作为结账权威。 |
| Spread / FX fee | 是否收取价差、由谁承担、是否计入 buyer total、是否计入 merchant proceeds，需市场法律、合同及 Provider 审查。 |
| Rounding | 使用 Decimal 或整数最小货币单位；币种小数位以货币注册表为准；金额舍入模式统一且有版本。 |
| Stale rate | 超过有效期、来源中断或报价时间异常时拒绝 FX 结账，不使用最后缓存值静默收费。 |
| Historical integrity | 历史订单保存原始金额、展示金额、实际交易金额、FX 快照与结算事实；禁止按当前汇率重算历史订单。 |
| Settlement FX | Provider 实际结算币种和金额以 Provider report 为准；不可根据 transaction amount × 当前市场汇率自算替代。 |

## H.5 FX 测试矩阵

| Case | 场景 | 预期结果 |
| --- | --- | --- |
| FX-001 | JPY 定价，SGD 参考展示，Provider 只支持 JPY 交易。 | 显示 SGD 参考价，但结账明确显示 JPY 实际扣款。 |
| FX-002 | Provider 支持 SGD 交易并返回有效 FX 能力。 | 使用已批准汇率快照生成 SGD 交易 Quote。 |
| FX-003 | 汇率源过期或不可用。 | 拒绝创建新的 FX Quote／checkout；提示刷新。 |
| FX-004 | Quote 过期后买家再次提交。 | 重新报价并要求确认；旧 Quote 不被改写。 |
| FX-005 | 支付创建后 Provider currency 与 Quote 不同。 | unknown_review，禁止履约，建立差异 case。 |
| FX-006 | 原交易 SGD，买家要求以 JPY 退款。 | 默认原币 SGD 退款；若 Provider 不支持则人工审查，禁止静默换汇。 |
| FX-007 | 零小数／三位小数币种舍入。 | 依据 currency registry 与统一 rounding mode 计算，无浮点差异。 |

# 附录 I Growth & Operations 增长与商户运营规格

| 范围声明｜此附录定义产品需要提供的增长事件、仪表板和商户激活能力；渠道投放策略、具体预算和创意实验应由独立运营计划管理。GCOS 不建设广告库存或广告收入模块。 |
| --- |

## I.1 增长目标与漏斗定义

| 漏斗阶段 | 事件／定义 | 必要分母与指标 |
| --- | --- | --- |
| Acquisition | landing_view：官方站、功能页、定价页或商户店铺落地页访问。 | Unique landing visitors、渠道来源、landing-to-signup conversion。 |
| Signup | signup_started、signup_completed；邮箱验证成功后才计 completed。 | Signup conversion、verification completion、CAC（外部成本输入）。 |
| Merchant application | merchant_application_started/submitted、review_approved、provider_onboarding_enabled。 | Application completion、approval rate、time to approval、provider enablement rate。 |
| Activation | store_published + first_product_published + store_shared；定义商户激活时间窗。 | 24h/7d activation rate、time-to-first-product、activation checklist completion。 |
| First value | first_checkout、first_paid_order（Mock 与 Live 分开）、first_delivery_completed。 | Time-to-first-order、paid conversion、delivery completion。 |
| Settlement proof | first_settlement_confirmed。 | Time-to-first-settlement、settlement failure rate、reconciliation exception rate。 |
| Retention | 7-day / 30-day active merchant；以产生有效经营行为定义。 | Merchant retention、repeat order rate、active store rate。 |
| Churn | 取消套餐、关闭店铺、连续无有效运营行为或风险终止需分别定义。 | Voluntary churn、non-payment churn、risk suspension，不得混合。 |

## I.2 商户激活清单（Activation Checklist）

| 步骤 | 商户动作 | 系统事件 | 建议完成时限（运营目标，非法律期限） |
| --- | --- | --- | --- |
| A1 | 创建商户组织并完成邮箱验证。 | tenant_created / email_verified | 注册当日 |
| A2 | 提交商户基本资料及业务类别。 | merchant_application_submitted | 注册后 24 小时内 |
| A3 | 完成 Provider onboarding 所需步骤（如适用）。 | provider_onboarding_action_completed | 取决于 Provider 审核时长 |
| A4 | 创建店铺、选择固定模板、上传品牌资料。 | store_created / store_configured | 注册后 24 小时内 |
| A5 | 发布首个商品或委托服务。 | first_product_published | 注册后 24–72 小时 |
| A6 | 复制店铺链接并完成首次分享。 | store_link_copied / store_shared | 发布后 24 小时 |
| A7 | 完成首笔买家订单。 | first_paid_order（区分 mock/live） | 按试点周期观察 |
| A8 | 完成首次交付与结算查看。 | first_delivery_completed / payout_center_viewed | 首笔订单完成后 |

以上时间仅是产品运营建议目标，不是对商户的 SLA 承诺。分析事件须避免包含商品私密内容、买家敏感资料或 KYB 文件。

## I.3 UTM 与 attribution 规则

| 字段 | 含义 | 规则 |
| --- | --- | --- |
| utm_source | 流量来源，如 youtube、instagram、partner、creator_referral。 | 标准化小写枚举；保留原值用于审计。 |
| utm_medium | 渠道类型，如 social、video、email、organic、referral。 | 不得将广告归因数据与产品内广告收入混同。 |
| utm_campaign | 活动／批次标识。 | 统一命名规则 campaign_slug。 |
| utm_content | 素材、创意版本或 CTA。 | 不存放个人资料。 |
| utm_term | 关键词（确实使用时）。 | 不得记录敏感健康、身份或其他敏感类别信息。 |
| first_touch / last_touch | 首次来源与最近来源。 | 同时保存；归因窗口由运营配置并标注。 |
| consent_state | 用户对非必要分析追踪的同意状态。 | 按市场隐私规则执行；拒绝同意不应阻断核心交易。 |

## I.4 核心事件规范

| 事件 | 触发时机 | 核心属性 |
| --- | --- | --- |
| landing_view | 官方站或店铺落地页访问。 | anonymous_id、consent_state、utm_*、landing_page、locale、country_hint。 |
| signup_started/completed | 注册开始／邮箱验证完成。 | signup_method、source_touch_id、locale。 |
| merchant_application_submitted | 商户提交 GCOS 审核。 | tenant_id、merchant_country、merchant_type、source_touch_id。 |
| provider_onboarding_status_changed | Provider account 状态改变。 | provider_id、status、country、timestamp；不放 KYB 原件。 |
| store_published | 首次发布店铺。 | tenant_id、template_id、time_to_publish。 |
| first_product_published | 首个商品发布。 | tenant_id、product_type、category。 |
| checkout_created / quote_expired | 开始结账／报价过期。 | order_type、pricing_currency、display_currency、transaction_currency、policy version。 |
| first_paid_order | 付款成功。 | tenant_id、order_id、transaction_currency、is_live_transaction、provider_reference_hash。 |
| first_settlement_confirmed | Provider 结算状态成功。 | tenant_id、currency、settlement_reference_hash、status。 |
| merchant_churned/reactivated | 流失／重新激活。 | reason_code、plan、last_active_at、reactivation_source。 |

## I.5 仪表板定义与实验治理

| 仪表板 | 展示指标 | 权限／边界 |
| --- | --- | --- |
| Acquisition | 按 source/medium/campaign 的访问、注册、注册成本（若输入广告支出）。 | 营销／运营；不展示不必要买家个人资料。 |
| Activation | 新商户数、建店率、首品上架率、Provider onboarding 完成率、时间至激活。 | 产品／运营；按国家与商户类型分群。 |
| Revenue | GMV（商品交易额）、四类 GCOS 收入、退款、Provider fee、FX、净收入估算。 | 财务权限；GMV 不得误称 GCOS 营收。 |
| Retention | 7/30/90 天活跃商户、重复购买率、复购订单、流失／重新激活。 | 产品／运营；定义版本化。 |
| Pricing experiment | 套餐转化、费率接受度、买家结账转化、退款／投诉变化。 | 需实验预注册、样本规则、停止条件；不能对受限市场测试未批准费用。 |

# 附录 J Trust & Safety：版权侵权与内容合规 SOP

## J.1 目标与适用对象

本 SOP 适用于 Store、Product、数字文件、买家需求附件、委托交付物、商户品牌内容和公开页面。系统提供可追溯的投诉及案件处理工具；具体法定通知程序、反通知权利、下架期限和披露义务由各市场法律顾问确认并配置，不以本 SOP 取代法律意见。

## J.2 投诉入口和表单字段

| 字段组 | 必须／可选内容 | 校验与数据处理 |
| --- | --- | --- |
| 投诉人身份 | 姓名／组织、联系邮箱、权利人或授权代理人身份、国家／地区。 | 验证邮箱；仅收集处理投诉必要资料；限制内部访问。 |
| 权利标识 | 作品名称、作品类别、权利类型、注册／创作／首次发布信息（如适用）。 | 允许附件；保留原始提交和时间戳。 |
| 被投诉对象 | Store URL、Product ID/URL、File/Delivery reference、具体内容定位。 | 至少定位一项可审核资产；避免笼统举报整个商户。 |
| 理由与声明 | 说明为何侵权、权利归属／授权关系、善意声明及真实性声明。 | 按市场配置法定声明文本；不得自动生成法律声明并默认接受。 |
| 证据附件 | 原始作品、授权文件、对比图、公开链接、通信记录等。 | 文件隔离扫描；hash、上传者、时间、版本和访问日志。 |
| 处理联系 | 希望的处理方式、补充说明、紧急风险说明。 | 不得要求投诉人公开个人敏感信息。 |

## J.3 案件状态机

| 状态 | 含义 | 允许动作／迁移 |
| --- | --- | --- |
| submitted | 投诉提交成功，尚未完成完整性检查。 | 生成 case id、自动回执、证据快照。 |
| needs_information | 材料不足或无法定位对象。 | 向投诉人请求补充；计时规则按市场政策配置。 |
| triage | 已进入初步分流，评估紧急程度和对象范围。 | 检查是否需临时限制、转安全／法律／风险团队。 |
| temporarily_restricted | 按风险或法律要求先限制指定商品／文件／销售。 | 记录范围、理由、执行人、时间和复审时间；不删除证据。 |
| merchant_notified | 已向商户发出通知和申辩入口。 | 商户可提交反证／授权文件；保存送达证据。 |
| counter_notice_received | 商户申辩材料已收。 | 由不同审核人复核；涉及法定程序时交法律团队。 |
| under_review | 事实和证据审查中。 | 可能要求补件、维持限制或准备裁决。 |
| upheld | 投诉成立／平台决定维持限制。 | 移除／继续限制内容，通知各方，创建侵权记录。 |
| reinstated | 投诉不成立或限制解除。 | 恢复内容（如合法且安全），通知双方，记录原因。 |
| appealed | 任一方提交申诉。 | 由不同审核人或法律顾问复核；保留原决定。 |
| closed | 程序完成。 | 证据、通知、决定、政策版本和审计记录封存。 |

## J.4 SLA 与升级

| SLA 性质｜下表是内部服务目标建议值（Proposed），不是全球法定期限。实际时限按投诉类型、经营市场、法院／监管命令和当地法律顾问配置；法定期限优先。 |
| --- |

| 案件等级 | 例子 | 内部首轮目标（建议） | 升级路径 |
| --- | --- | --- | --- |
| Critical | 法院／监管紧急命令、明确严重侵权、恶意文件、安全风险。 | 工作时段 4 小时内分流；必要时立即临时保护。 | Trust Lead + Legal + Security + Platform Owner。 |
| High | 权利人提供较完整证据，内容仍公开销售或可下载。 | 1 个工作日内初步检查。 | Trust Reviewer + Legal queue。 |
| Normal | 材料需补充、争议范围有限或非紧急投诉。 | 2 个工作日内确认受理状态。 | Trust Reviewer。 |
| Low / Information | 一般咨询、未定位资产或不构成具体权利主张。 | 3 个工作日内回应或请求补充。 | Support -> Trust triage。 |

## J.5 临时限制、证据保存与商户申辩

- 临时措施必须针对具体 Store/Product/File/Delivery，优先采取最小必要范围；若只能全店暂停，必须记录原因。

- 下架／停止销售／撤销 Download Grant 的动作必须记录 action id、范围、操作者、原因、时间、触发依据、自动到期／复审时间。

- 不得删除投诉资产的原始文件、hash、版本、下载事件、商品版本、交易关联和通知证据；证据访问需额外权限。

- 商户通知应说明被投诉对象、主要理由、临时措施范围、回复渠道、所需材料和适用期限；不应泄露投诉人不必要的个人信息。

- 申辩可包含原创源文件、授权合同、许可范围、创作时间、第三方授权和相关通信；不得鼓励伪造或回填证据。

- 原决定审核人与申辩复核人原则上分离；高风险案件要求双人或 Legal review。

## J.6 裁决、恢复与重复侵权

| 结论 | 系统动作 | 必需记录 |
| --- | --- | --- |
| 投诉成立 | 按法律／政策移除或限制内容；必要时限制商户新商品发布或交易。 | reason_code、决定人、证据引用、政策版本、通知送达。 |
| 投诉不成立 | 解除临时限制；在确认安全后恢复页面／文件权限。 | 恢复时间、复核意见、通知双方、恢复范围。 |
| 证据不足／无法确定 | 维持适当临时状态或解除限制，按案件风险决定；不得无限期无理由冻结。 | 证据缺口、复核日期、升级记录。 |
| 重复侵权 | 按照公布规则累积 strike；可要求加强审核、限制上架、暂停或终止。 | 关联历史案件、相似性证据、申辩记录、决定依据。 |
| 恶意投诉 | 按证据处理并限制滥用投诉入口；不能仅因商户申诉就认定投诉恶意。 | 滥用证据、独立审核和复核。 |

## J.7 数据保留、申诉和审计

- 证据文件采用私有存储、访问控制、hash 校验和不可变事件；下载行为全程审计。

- 案件保留期限按法律、争议和合同义务配置；数据主体删除请求与法定保留例外由隐私流程协调。

- 所有通知使用可证明送达的渠道；记录发送、退信、打开（如合法允许）和用户回复。

- 每次决定必须能由案件时间线还原：投诉 -> 证据 -> 临时措施 -> 商户申辩 -> 复核 -> 结论 -> 恢复／封禁。

# 附录 K P0 开发任务、自动化测试与商业验收矩阵

## K.1 P0 纵向切片顺序

| 順序 | 縱向切片 | 必須完成的端到端結果 | 依賴／Gate |
| --- | --- | --- | --- |
| K0 | 工程蓝图与决策冻结 | ERD、OpenAPI、资金流 B 规格、状态机、权限矩阵、退款矩阵、首发 corridor 决策草案。 | M0；未完成不得创建核心业务 schema。 |
| K1 | 身份与多租户 | 用户注册、邮箱验证、Tenant 创建、Membership、RBAC、租户 A/B 隔离。 | M1；IDOR 失败不得进入下一切片。 |
| K2 | 商户准入与 Provider reference | 商户申请、GCOS 审核、Provider onboarding 状态、补件入口、Live disabled。 | M2；Provider 未启用不能付款。 |
| K3 | Store/Product 发布 | 两套模板、子域名、商品版本、数字文件扫描、公开页面。 | M2；商品版本快照通过。 |
| K4 | Buyer Quote / Checkout | 单商户购物车、Quote、完整价格、交易币种、条款同意、订单创建。 | M3；无重复订单、无静默改价。 |
| K5 | Mock Payment / Fee / Refund | Mock payment、Webhook、费用快照、退款矩阵、ledger、对账模拟。 | M4；资金相关自动化全部通过。 |
| K6 | Delivery / Trust / Payout Center | 安全下载、委托三态、订单留言、侵权投诉、Provider 状态展示。 | M6；未经批准 Payout action 关闭。 |
| K7 | Staging / Pilot readiness | 真实商户 UAT（可在 sandbox）、监控、恢复、值班、财务对账 runbook。 | M7；Critical/High bug 和恢复失败阻断。 |
| K8 | Live corridor pilot | 小额真实交易、LTP、结算、费用确认、对账、退款与争议演练。 | M8；所有外部 Gate 签字。 |

## K.2 需求追踪字段

| 字段 | 说明 |
| --- | --- |
| requirement_id | 沿用 v2.1 稳定 ID；v2.2 新增需求分配 V22- 前缀。 |
| priority / release | P0/P0.5/P1/P2 和目标 milestone。 |
| owner / reviewer | 产品负责人、工程责任人、QA、安全／财务／法务 reviewer。 |
| data_model / migration | 实体、字段、约束、索引、RLS、数据回填和回滚。 |
| api_contract | OpenAPI operationId、request/response、error code、idempotency。 |
| acceptance / test_case | 可观察验收标准与自动化测试 ID。 |
| provider_evidence | 若涉及 Live capability，关联合同、官方文档、书面批准和 Sandbox evidence。 |
| deployment / runbook | 环境变量、feature flag、数据库迁移、告警、回滚步骤。 |

## K.3 核心自动化测试矩阵

| 领域 | 必须覆盖的测试 | 通过条件 |
| --- | --- | --- |
| 商户准入 | GCOS approved / Provider not enabled；action_required；restricted；country/category denied。 | 草稿可用；Live payment 一律关闭；状态和 evidence 可追溯。 |
| 租户权限 | 篡改 tenant id、URL、Header、search、cache、file key、export。 | A/B 租户跨域访问全部拒绝。 |
| 商品版本 | 订单前商品变更、下架、文件替换、表单 schema 修改。 | 历史 Quote/Order 使用原版本；新报价才使用新版本。 |
| Quote | 过期、重复提交、多标签页、购物车跨商户、价格变化、FX 过期。 | Quote immutable；同 Quote 最多一张有效 Order；过期须重报价。 |
| 费用 | 四种收入分离；buyer fee 与 merchant commission 同时存在；政策冲突。 | 订单、商户账单、GCOS ledger 金额可复算，无浮点差异。 |
| 退款 | 全额／部分／多次部分／拒绝／失败／超时／退款与拒付并发。 | 原交易币种、费用冲回矩阵和幂等正确；Provider 未确认不标完成。 |
| 支付事件 | 成功、失败、processing、requires_action、重复／乱序／无效签名、late success、amount mismatch。 | 状态不被伪造；无重复扣款／履约；异常进入 case。 |
| Payout | Provider balance 未提供、pending、reserved、failed、payout capability disabled。 | 不生成虚拟余额；未批准按钮不可用。 |
| 文件安全 | 伪装 MIME、恶意文件、扫描超时、隔离文件、下载链接过期、越租户下载。 | 未扫描／感染文件不可发布或下载；签名链接短效。 |
| Trust/Safety | 投诉材料缺失、临时下架、商户申辩、独立复核、恢复和重复侵权。 | 完整案件时间线；未经授权角色不能决定或访问证据。 |
| 运营 | UTM 同意状态、注册漏斗、激活事件、删除请求。 | 无不必要 PII；拒绝非必要追踪不影响核心交易。 |
| 运维 | 队列积压、DLQ、Provider timeout、DB failover、备份恢复、密钥扫描。 | 告警可达；恢复后订单、支付、账本和文件引用一致。 |

## K.4 Live Go/No-Go 最终验收

| 签核角色 | 签核内容 | 未通过时 |
| --- | --- | --- |
| Legal / Corporate | 签约主体、实际控制人、签字授权、商户协议、卖方角色、消费者与隐私义务。 | 禁止相关市场 Live。 |
| Airwallex / Provider owner | 正式产品、平台商户权限、Connected Account、资金流、收费、退款、拒付、reserve、负余额、Payout 和数据处理书面证据。 | Provider capability DISABLED。 |
| Finance | 费用确认、退款会计映射、Provider fee/FX、三方对账、差异处理、关账。 | 禁止相关资金流上线。 |
| Security | 渗透测试、tenant isolation、secret scanning、Webhook security、文件安全、备份恢复。 | Critical/High 未关闭则 No-Go。 |
| Operations / Support | 商户客服、投诉／侵权、事故、值班、Provider escalation、退款和 dispute runbook。 | 禁止扩大商户白名单。 |
| Product / Founder | 首发 corridor、P0 功能、定价、买家披露、商户合同和试点限额。 | 不得部署 Live feature flag。 |

# 附录 L Airwallex 官方证据登记與 API 安全規格

## L.1 官方證據登記表

| Evidence ID | 证据类别 | 文档名称／版本／日期 | 适用实体／国家／币种 | 审查人／状态 |
| --- | --- | --- | --- | --- |
| AWX-E-001 | Platform Merchant agreement | 待取得 | 待确认 | OPEN |
| AWX-E-002 | Connected Account / sub-merchant onboarding | 待取得 | 待确认 | OPEN |
| AWX-E-003 | Funds flow / fee allocation | 待取得 | 待确认 | OPEN |
| AWX-E-004 | Payment API / idempotency | 待取得 | 待确认 | OPEN |
| AWX-E-005 | Webhook signature / event catalog | 待取得 | 待确认 | OPEN |
| AWX-E-006 | Refund / dispute / chargeback | 待取得 | 待确认 | OPEN |
| AWX-E-007 | Payout / settlement / reserve | 待取得 | 待确认 | OPEN |
| AWX-E-008 | Negative balance / liability | 待取得 | 待确认 | OPEN |
| AWX-E-009 | Reconciliation report / fees | 待取得 | 待确认 | OPEN |
| AWX-E-010 | Data processing / security / incident | 待取得 | 待确认 | OPEN |

## L.2 API Key 和 Secret 的管理边界

- API Key / Client ID / Client Secret / Webhook Secret / certificate / private key 均属于敏感凭证；不得上传 WorkBuddy、Cursor、ChatGPT、项目知识库或 Git 仓库。

- 开发者向 AI 提供脱敏后的 API schema、字段定义、错误码和官方文档摘录；不得提供真实 secret、完整请求签名、客户数据或 KYB 原件。

- 凭证仅保存在云端 Secret Manager 或等效密钥管理服务；开发、Staging、Production 使用不同凭证和不同权限。

- 后端以服务身份读取 secret；前端 bundle、浏览器、日志、错误响应、issue tracker 和截图不得包含 secret。

- 密钥访问需最小权限、MFA、访问审计、轮换、撤销流程；疑似泄露即撤销和重新发行，并保留 incident record。

- Airwallex Live key 只允许在 Live Gate 通过后配置；在此之前仅使用 Sandbox credentials（如 Provider 批准）。

## L.3 API 映射交付模板

| 映射列 | 必填内容 |
| --- | --- |
| GCOS operationId | 如 createProviderAccountOnboarding；不得直接将 Provider endpoint 当业务 API。 |
| Provider product / API version | 合同确认的产品名称和官方 API 版本。 |
| Official endpoint / method | 从官方文档逐字映射；未取得时写 OPEN。 |
| Auth scope / permission | 需要的 API scope、账户权限和密钥角色。 |
| Request mapping | GCOS canonical fields 到 Provider request path、类型、必填、枚举映射。 |
| Response mapping | Provider response path 到 GCOS canonical model。 |
| Webhook event mapping | 官方 event type、签名验证方法、重试、事件唯一性。 |
| Idempotency / retry | 幂等字段、范围、保留时间、超时查询行为。 |
| Funds / responsibility | 关联资金流图、费用归属、退款／拒付／负余额责任。 |
| Evidence and contract test | 文档版本、Sandbox 请求响应样本、测试结果、批准人。 |

# 附录 M Live Transaction Proof 与商业试点 Runbook

## M.1 LTP 准备阶段

- 建立唯一 corridor_id，并确认 GCOS contracting entity、Airwallex contracting entity、国家、商户主体、商品类别、买家范围、transaction currency、settlement currency 和支付方式。

- 建立 merchant allowlist，仅包含已完成 GCOS 与 Provider 审核且 capability enabled 的试点商户。

- 配置金额／交易量／国家／商品类别限额；设置一键停止新支付的 kill switch。

- 完成真实商户 UAT、Sandbox contract tests、退款／争议演练、财务对账、Webhook 重放与备份恢复演练。

- 客服、财务、风控、安全负责人和 Provider escalation 联系方式进入值班表。

## M.2 首笔交易执行清单

| 步骤 | 操作者 | 操作 | 需要保存的证据 |
| --- | --- | --- | --- |
| 1 | Merchant Owner | 登录、确认 Provider account enabled、检查商品和退款政策。 | account status snapshot、merchant id、store/product version。 |
| 2 | Buyer | 从允许的买家国家购买指定商品，核对实际扣款币种与全价。 | quote hash、terms version、buyer receipt、order id。 |
| 3 | GCOS / Provider | 创建并确认真实支付。 | PaymentIntent reference、Provider transaction reference、amount/currency/status。 |
| 4 | Provider / GCOS | 验证商户资金归属和费用分配。 | Connected Account activity、Provider fee/settlement line、platform fee evidence。 |
| 5 | Merchant / Provider | 等待或申请 Provider 结算（仅按批准模式）。 | Payout/settlement reference、状态、金额、币种、时间。 |
| 6 | GCOS Finance | 执行交易—Provider—settlement 三方对账。 | reconciliation batch、match report、差异 case。 |
| 7 | Support / Finance | 进行退款／争议流程演练或受控真实售后测试。 | refund/dispute case、Provider events、ledger reversal。 |
| 8 | Pilot Owner | 签署 LTP 结果。 | LTP evidence pack、审批签名和适用 corridor。 |

## M.3 LTP 通过标准

| 检查项 | 通过条件 | 阻断条件 |
| --- | --- | --- |
| 真实交易 | 真实买家和真实资金，非 Sandbox、非测试卡／模拟事件。 | 仅 Mock 或 Sandbox。 |
| 商户资金归属 | Provider 端可核实指定商户账户／受益方资金活动。 | 只能从 GCOS ledger 推算。 |
| Provider 结算 | Provider 提供 payout/settlement 状态或报告；未到周期则如实为 pending。 | GCOS 自算「可提现余额」。 |
| GCOS 收入 | 买家服务费／商户抽成依合同和 Provider 证据可独立追溯。 | 仅 Quote 预估。 |
| 对账 | 交易、Provider fee、FX、refund、settlement、GCOS fees 逐笔核对；差异为零或均有审批 case。 | 未解释资金差异。 |
| 售后和运维 | 退款、争议、告警、kill switch、联系人与 runbook 可用。 | 无法处理退款／拒付或事故。 |

## M.4 Pilot Exit 和后续决策

LTP 通过后，不代表可以开放所有亚洲国家或所有商户。Pilot Exit 必须评估交易成功率、退款率、拒付率、Provider settlement failure、reconciliation exception、support contact rate、merchant activation、merchant retention 和净收入。扩市场／扩币种／扩付款方式必须建立新的 Market Launch Record 与 capability review。

# 附录 N AI Agent 双路线开发、文件治理与变更控制

## N.1 两条开发路线的统一基线

| 项目项 | 国内版 A：WorkBuddy 网页版 | 国际版 B：Cursor 本地／云端 |
| --- | --- | --- |
| 工作方式 | 在网页项目／工作区内导入知识、项目指令、任务提示词；实际文件读写、终端、Git、预览和部署能力须先做 capability audit。 | Windows 本地项目目录、Cursor Agent、Git、Docker、云端 Staging/Production。 |
| 唯一需求基线 | 同一份 GCOS v2.2 FULL；不能只上传 19 页精简版。 | 同一份 GCOS v2.2 FULL；Markdown 抽取文本可辅助检索但不替代 DOCX。 |
| 项目级规则 | AGENTS.md 内容放入 WorkBuddy 可持久化项目指令；若无长期指令则每任务引用。 | 根目录 AGENTS.md + Cursor 项目规则。 |
| 版本管理 | 若 WorkBuddy 支持 Git 则使用；若不支持，必须定期导出完整源码和迁移文件到外部仓库。 | GitHub private repository；功能分支、PR、tag 和回滚。 |
| 执行能力 | 先验证文件读写、终端、依赖、数据库、浏览器预览、Git 和部署权限。 | 本机执行测试、数据库迁移、浏览器自动化和部署流程。 |
| 验收方式 | 必须交付真实文件、diff、测试日志和可访问 Staging URL；聊天回复不算完成。 | 必须交付代码 diff、CI 记录、测试报告和 Staging 预览。 |

## N.2 AI 主控 Agent 的职责和禁止行为

- 主控 Agent 负责读需求、拆任务、维护 Requirement Traceability Matrix、提出架构决策、协调前后端与 QA，不能替创始人批准商业、法律或 Provider 资金流决策。

- 每项任务输出：需求 ID、范围、变更文件、数据库迁移、API、测试、截图／预览、未完成事项和回滚方案。

- 不允许 AI 自行把 MUST 降成 SHOULD；不允许删除需求 ID；不允许编造 Provider endpoint、字段、Connected Account 能力、Payout 或资金分配。

- 不允许上传真实 API Key、Secret、Webhook Secret、银行资料、客户数据、KYB 原件或未脱敏合同附件。

- 未执行测试不得声称通过；仅静态阅读不得声称已运行；仅 Mock 成功不得宣称 LTP。

## N.3 每项开发任务的标准模板

| AI 任务模板｜任务编号 + Requirement ID + 本次目标 + 明确范围 + 排除范围 + 依赖决策 + 数据模型/API 影响 + 验收标准 + 自动化测试 + 安全检查 + 实际测试结果 + 文件清单 + 回滚步骤。 |
| --- |

## N.4 M0–M8 開發 Gate

| 阶段 | 交付物 | 禁止进入下一阶段条件 |
| --- | --- | --- |
| M0 | 完整需求追踪、ERD、OpenAPI 3.1、Provider B 资金流、RBAC、状态机、退款矩阵、FX 模型、安全清单、测试计划、首发 corridor 决策。 | 资金规则未决未登记；B 路径没有 account/fund-flow/settlement/refund/dispute 设计；无测试用例。 |
| M1 | 代码仓库、CI、Auth/Tenant/RBAC、错误码、审计、限流、密钥、环境隔离。 | IDOR 失败、secret 泄漏、CI 红灯。 |
| M2 | 商户准入、Store、两套模板、商品版本和发布。 | 商户权限或文件安全测试失败。 |
| M3 | 买家店铺、购物车、Quote、FX/币种快照、结账价格披露。 | 报价金额、币种和条款快照不一致。 |
| M4 | Order、Mock Payment、费率、退款、Ledger、Reconciliation simulation。 | 退款矩阵、支付状态机、Webhook 幂等或财务测试失败。 |
| M5 | Airwallex 文档映射、Provider sandbox contract tests、capability registry。 | 没有正式文档／合同批准；不得转 Live。 |
| M6 | 数字交付、Payout Center、订单留言、Trust/Safety。 | 下载越权、侵权工单和结算状态不准确。 |
| M7 | Staging pilot、真实商户 UAT、监控、恢复演练、Runbooks。 | Critical/High 缺陷、告警或灾备恢复失败。 |
| M8 | 限定 corridor 的 Live pilot、LTP 和 Commercial Pilot Exit。 | 任何 Legal/Provider/Finance/Security/Operations Gate 未签核。 |

# v2.2 完整整合版結語與使用規則

| 最终规则｜本文件保留 v2.1 完整需求正文，并以 v2.2 总控修订与附录 F–N 解决新增的商业资金流、首笔真交易、P0 范围、FX、增长和 Trust & Safety 缺口。若版本间存在冲突，以 v2.2 明确覆盖项为准；其他 v2.1 条款继续有效。 |
| --- |

本文件可以作为 GCOS 产品、工程、QA、安全、运营、财务和 Provider 合作评审的统一需求基线。它不能替代 Airwallex 合同、官方 API 规范、书面批准、市场法律／税务意见、支付牌照或独立安全审计。任何真实资金流必须以正式证据完成字段映射和 corridor 审批。

- 01 产品概述、愿景与原则

- 02 产品目标、范围与非目标

- 03 用户、组织与权限模型

- 04 信息架构与页面清单

- 05 端到端业务流程

- 06 身份认证与账户安全

- 07 多租户与团队管理

- 08 商户准入与审核

- 09 店铺、域名与页面构建器

- 10 商品目录与委托服务

- 11 买家商城与结账

- 12 订单、履约、交付与售后

- 13 费率引擎与四种收入

- 14 支付、退款、拒付与结算

- 15 平台账务与对账

- 16 SaaS 订阅与资源计量

- 17 文件和安全下载

- 18 通知与客户支持

- 19 CMS 与平台后台

- 20 国家准入、全球化与税务

- 21 数据模型与治理

- 22 API、Webhook 与系统契约

- 23 安全、隐私与合规工程

- 24 非功能需求与 SLO

- 25 云端部署与 CI/CD

- 26 监控、事故与灾备

- 27 分析与报表

- 28 QA 与测试验收

- 29 发布路线图与生产 Gate

- 30 风险与待决策

- 附录 A 状态机

- 附录 B 领域事件

- 附录 C API 错误模型

- 附录 D 数据保留

- 附录 E MVP 验收清单

- v2.2 总控修订与优先级覆盖规则

- 附录 F Provider B 路径与资金流详细规格

- 附录 G Creator Payout Center 结算中心规格

- 附录 H 四币种与 FX Quote 详细规格

- 附录 I Growth & Operations 增长运营规格

- 附录 J Trust & Safety 侵权治理 SOP

- 附录 K P0 开发任务、测试与验收矩阵

- 附录 L Airwallex 官方证据与 API 映射登记

- 附录 M Live Transaction Proof / Commercial Pilot Runbook

- 附录 N AI Agent 双路线开发与变更治理

| 阅读建议｜工程先读 1–5、21–26 章，再按模块读 6–20 章；QA 以 28–29 章及每条需求的验收标准执行。 |
| --- |

01 产品概述、愿景与原则

1.1 产品定义

GCOS（Global Creator Operating System，全球创作者商业操作系统）是一套面向数字创作者、工作室、小型品牌及数字服务商的多租户 SaaS 商务系统。每个商户组织可建立独立店铺，管理数字商品与服务、承接订单、收集委托需求、交付数字文件、管理客户、查看交易数据，并订阅平台套餐及资源。买家可在商户店铺浏览、获取报价、下单、付款、跟进履约、下载交付内容及申请售后。

GCOS 的长期定位不是单纯的约稿撮合或商品展示，而是将创作者经营所需的店铺、商品目录、交易、订单、履约、数字交付、客户、订阅、资源、分析与平台治理能力整合成可扩展的全球商业基础设施。Live2D、插画、VTuber 相关内容可作为初期验证场景，但核心数据模型必须能扩展到其他数字创作和数字服务。

1.2 产品原则

- 商户直售定位：商户是商品／服务的实际卖方；GCOS 提供 SaaS 和技术平台服务。各市场法律角色须经审查。

- 多租户隔离：业务数据、客户信息、文件、域名和员工权限必须按 tenant 隔离。

- 无广告：不建设广告位、广告投放、竞价、广告追踪、广告分润或广告后台。

- 四类收入独立：买家平台服务费、商户订单抽成、SaaS 订阅费和资源服务费分别定义、计费、展示、记账和报告。

- 价格透明：买家付款确认前看到完整应付金额；国家价格展示由政策引擎控制。

- 支付能力不可假设：Provider 未书面批准的平台商户、分账、抽成、退款、结算能力不得宣称支持。

- 不持有第三方商户资金：不使用普通 GCOS 商户账户代收第三方本金后自行转付；不创建可充值／提现的钱包。

- 默认拒绝：未配置或未审批的国家、商户类别、付款方式和费用组合默认 DENY 或 REVIEW_REQUIRED。

- 模块化单体优先：先建立清晰模块边界和一致性，不在 MVP 无必要拆成微服务。

- 可审计、可回滚：政策、费率、套餐、内容发布、权限和资金相关操作必须有版本及审计记录。

02 产品目标、范围与非目标

2.1 产品表面与产品范围

| 产品面 | 职责 | 核心路由 | 主要用户 |
| --- | --- | --- | --- |
| GCOS 官方站 | 产品介绍、功能、套餐、文档、帮助、法律页面和注册入口。 | /、/features、/pricing、/docs、/help、/legal/* | 访客、潜在商户 |
| 商户店铺前台 | 商户品牌页面、商品、服务、购买和政策披露。 | /{storeSlug}、/products/* | 访客、买家 |
| 买家中心 | 买家账户、订单、下载、退款与支持。 | /account/* | 买家 |
| 商户工作台 | 店铺、目录、订单、履约、文件、客户、团队、账单和用量。 | /app/* | Owner、商户员工 |
| 平台 CMS | GCOS 官方多语言页面、公告、FAQ、文档内容发布。 | /cms/* | 内容编辑、发布审批人 |
| 平台管理后台 | 商户审核、国家政策、费率、Provider、支付、对账、风险、客服、审计。 | /admin/* | 平台运营、财务、风险、安全 |
| 后台 Worker | 邮件、Webhook、扫描、对账、计量、通知、缓存刷新。 | 内部队列，无公开页面 | 系统服务 |

2.2 初始成功指标与质量基线

| 维度 | 初始目标 | 测量口径 | 约束 |
| --- | --- | --- | --- |
| 端到端闭环 | 至少一个测试商户跑通建店、上架、买家下单、Mock 支付、交付、完成。 | 关键 E2E 100% 通过。 | 模拟支付不代表真实资金能力。 |
| 租户隔离 | Tenant A 无法从 UI/API/搜索/缓存/导出/文件访问 Tenant B。 | 跨租户负向测试全部通过。 | P0 阻断。 |
| 金额一致 | 报价、订单快照、Mock 支付金额和财务报表无差异。 | 差异为 0 个最小货币单位。 | P0 阻断。 |
| 可用性 | 初始月度 SLO 99.5%。 | 合成探测与生产监控。 | 按云架构最终校准。 |
| 性能 | 普通读 API P95 <500ms；普通写 API P95 <800ms。 | 固定 Staging 规格和数据集；排除 Provider 外部延迟。 | 必须记录环境条件。 |
| 负载 | 初始基线 100 并发用户、50 RPS。 | 压力报告含 P50/P95/P99、错误率、CPU、内存和 DB 指标。 | 不是无限容量承诺。 |
| 测试质量 | 整体单元覆盖率建议≥80%；权限、计价、状态机核心分支完整覆盖。 | CI 自动生成报告。 | 覆盖率不替代测试质量。 |
| 灾备 | 建议 RPO≤15 分钟、RTO≤4 小时。 | 恢复演练并记录。 | 以预算和云服务能力为准。 |

2.3 MVP 明确不做

- 公开创作者社交网络、粉丝动态、直播、推荐信息流或实时社区。

- GCOS 自营创作者经纪、代替商户履约或撮合市场。

- 第三方商户本金的 GCOS 钱包、充值、提现、内部转账或人工代付。

- 跨多商户购物车及一次付款拆分多个商户订单；MVP 一张订单只属于一个商户。

- 任意 HTML／ZIP／JavaScript 整站导入或在 GCOS 主域执行商户代码。

- 实物库存、物流、仓储、运费和退货管理。

- 声称可以防止买家复制已下载文件；只承诺访问控制、审计与风险降低。

- Provider 未批准的真实平台收款、分账、第三方资金归集和商户结算。

- 任何广告模块。

03 用户、组织与权限模型

3.1 用户与目标

| 用户 | 核心任务 | 主要风险 |
| --- | --- | --- |
| 访客 | 浏览店铺、商品、服务、价格和政策；注册或购买。 | 价格不透明、虚假商品、隐私追踪。 |
| 买家 | 报价、下单、付款、提交需求、查看进度、下载、退款与申诉。 | 重复扣款、文件泄露、交付争议。 |
| 商户 Owner | 组织准入、店铺、商品、团队、订单、订阅与账单。 | 账户接管、费用不清、越权。 |
| 商户 Admin／运营 | 页面、目录、订单、客户及团队日常运营。 | 权限过宽、误改订单。 |
| 履约人员 | 查看分配订单、进度更新、上传交付文件。 | 不必要访问其他客户或财务。 |
| 商户财务 | 查看订单抽成、SaaS 账单、资源用量、Provider 状态。 | 误认为 GCOS 显示的是可提现余额。 |
| 平台客服 | 工单、买家／商户问题、订单摘要。 | 超范围访问敏感材料。 |
| 平台审核／风险 | 商户准入、商品类别、投诉、申诉和限制。 | 审核冲突、缺审计。 |
| 平台财务 | GCOS 自身收入、Provider 交易事件、退款、对账。 | 单人错账、资金归属混淆。 |
| 政策管理员／审批人 | 国家、费用、支付能力策略的草拟、审批、发布。 | 错误开放国家或费率。 |
| 超级管理员／安全管理员 | 系统级权限、安全、紧急停用与恢复。 | 超级权限滥用。 |

3.2 RBAC 角色矩阵

| 角色 | 权限范围 | 可执行操作 | 明确限制 |
| --- | --- | --- | --- |
| Buyer | 本人账号和本人订单。 | 个人资料、需求表单、订单、下载、退款申请、客服。 | 不得访问他人订单或商户后台。 |
| Tenant Owner | 单一 tenant。 | 全部商户功能、成员角色、店铺、商品、订单、套餐和导出。 | 无平台后台权限；高风险财务操作需复核。 |
| Tenant Admin | 单一 tenant。 | 店铺、目录、订单、内容、成员（受限）。 | 默认不能转让 Owner、变更 Provider 账户或平台费率政策。 |
| Catalog Manager | 单一 tenant 的目录资源。 | 商品、分类、价格草稿、商品文件。 | 不能访问敏感财务或全客户资料。 |
| Order Fulfillment | 单一 tenant 中被分配的订单。 | 查看需求、更新进度、上传交付、订单留言。 | 不能批量导出客户或调整价格。 |
| Tenant Support | 单一 tenant。 | 查看订单沟通和客服事项。 | 不能查看支付凭证或改账务。 |
| Tenant Finance | 单一 tenant 的平台费用信息。 | 查看抽成明细、订阅、资源账单和 Provider 引用。 | 不能发起提款或查看虚构的商户余额。 |
| Platform Support | 平台最小客服范围。 | 工单、必要订单摘要、身份辅助。 | 默认隐藏 KYB 原件和不相关 PII。 |
| Platform Reviewer | 指定审核案件。 | 资料审查、补件、审核决定、商品限制。 | 不得审批自己创建的政策变更。 |
| Platform Finance | 平台财务数据。 | 收入子账、Provider 事件、退款队列、对账。 | 不得单独发布国家政策。 |
| Policy Admin | 政策草稿范围。 | 创建国家、费率和 Provider capability 草稿。 | 高风险发布需另一人批准。 |
| Publisher / Approver | 明确授权审批范围。 | 审批并发布 CMS、费用和政策版本。 | 不得批准自身提交的变更。 |
| Security Admin | 身份和安全控制。 | MFA、访问审查、事故处理、密钥轮换审批。 | 业务数据访问须有理由并审计。 |
| Super Admin | 全局平台范围。 | 授权、紧急暂停、系统级配置。 | MFA、短时会话、原因、审计、定期复核。 |

3.3 授权判定规则

- 授权必须同时满足：身份有效、角色允许、资源 scope 匹配、tenant 归属匹配、资源状态允许、国家及风险政策未禁止。

- 所有商户 API 服务端检查 tenant_id；前端隐藏菜单不是安全控制。

- 平台角色和商户角色使用不同权限域。

- 成员移除、账号停用或权限降级后，相关 session、refresh token 和 API token 必须及时撤销。

- 费用政策发布、国家开放、Provider live 开关、大额退款、权限提升、批量导出和永久删除执行 Maker-Checker。

- Break-glass 只用于重大事故，限时授权、实时告警、完整审计并事后复核。

04 信息架构与页面清单

| 模块 | 核心页面／路由 | 功能范围 | 优先级 |
| --- | --- | --- | --- |
| 官方站 | /、/features、/pricing、/docs、/help、/legal/* | 介绍、套餐、文档、FAQ、法律文本、注册入口。 | P0 |
| 店铺前台 | /{store}、/products/*、/checkout | 首页、分类、商品详情、价格、商户信息、购物车、结账。 | P0 |
| 买家中心 | /account/* | 资料、订单、进度、交付下载、退款、支持、通知设置。 | P0 |
| 商户工作台 | /app/overview、/app/onboarding/* | 经营摘要、商户资料、审核状态、待办。 | P0 |
| 商户工作台 | /app/store/*、/app/domains/* | 店铺主题、模板、页面、子域名、自定义域名、SEO 和发布。 | P0 |
| 商户工作台 | /app/catalog/*、/app/orders/* | 商品、委托表单、订单、里程碑、交付、客户和文件。 | P0 |
| 商户工作台 | /app/billing/*、/app/team/*、/app/settings/* | 套餐、订阅、资源、账单、团队权限、账户安全。 | P0 |
| CMS | /cms/* | 官方页面区块、多语言、草稿、审批、发布、回滚。 | P0 |
| Admin | /admin/overview、/admin/merchants/* | 运营总览、商户审核、补件、限制和申诉。 | P0 |
| Admin | /admin/policies/*、/admin/providers/* | 国家、付款方式、费率、Provider capability、审批版本。 | P0 |
| Admin | /admin/payments/*、/admin/finance/* | 交易事件、退款、争议、对账、平台账务、导出。 | P0 |
| Admin | /admin/support/*、/admin/risk/*、/admin/audit/* | 工单、风险案件、审计、系统开关、运维。 | P0/P1 |

05 端到端业务流程

5.1 商户注册到首笔测试订单

1. 访客查看 GCOS 条款、隐私政策、套餐与市场说明。

1. 创建统一用户账户并完成邮箱验证；商户 Owner 启用 MFA。

1. 创建 tenant，登记组织、所在地、业务类型、品牌、联系人及必要主体资料。

1. 提交商户审核；未批准时可完善店铺草稿，但真实付款必须关闭。

1. 创建店铺、选择模板、配置品牌、语言、币种和子域名。

1. 创建数字商品或委托服务，设置价格、选项、需求表单、交付方式、授权及退款政策。

1. 买家访问店铺，查看卖方信息、主标价、收费明细和条款。

1. 后端生成 Quote，固定费用与政策版本；买家确认后创建订单。

1. Mock Provider 返回成功／失败／处理中事件，系统执行幂等和金额校验。

1. 付款确认后数字商品发放安全下载，或委托订单进入待履约；通知买卖双方。

1. 买家下载／验收，商户完成履约，订单进入完成；平台保留事件、账务和审计。

5.2 委托服务流程

1. 买家选择服务与套餐，填写需求表单及参考文件。

1. 系统验证商品状态、选项、费用、字段长度和文件安全。

1. 付款成功后商户接受、要求补充信息或按条款拒绝订单。

1. 商户更新阶段：已接单、制作中、待确认、修改中、最终交付、完成。

1. 里程碑记录操作者、时间、说明、交付版本和延期原因。

1. 修改次数、时间窗口、额外费用依据订单快照；新增收费必须通过新 Quote 由买家确认。

1. 取消／退款按商户条款、订单进度、市场政策及 Provider 能力处理。

5.3 退款流程

1. 买家或商户发起退款请求，选择原因、范围和金额。

1. 系统校验权限、原支付状态、累计退款、争议状态、市场规则和订单快照。

1. 按角色和金额阈值决定自动批准、商户审批、财务 Maker-Checker 或人工审查。

1. 通过 Provider Adapter 提交退款，并记录 Provider refund reference。

1. 提交成功不等于退款完成；必须等待 Provider 确认或可靠对账确认。

1. 确认后新增不可变退款事件、费用冲回／税务调整，更新订单汇总状态并通知双方。

1. 失败／超时进入查询和重试队列，必须使用幂等键，禁止重复退款。

5.4 市场与支付能力启用流程

1. 创建市场政策草稿，明确买家国家、商户国家、商品类型、币种、付款方式和费用类别。

1. 法务／税务完成卖方身份、价格、退款、税务、隐私和跨境数据审查并附证据。

1. 支付负责人取得 Provider 正式文件与书面批准，逐项确认 onboarding、付款、平台费、退款、拒付、结算、webhook 和责任分配。

1. 工程在 Provider capability registry 中录入已核实能力；不能通过 Country Enabled 自动打开真实支付。

1. QA 在 Staging 验证成功、失败、认证跳转、重复／乱序事件、退款、争议、对账及恢复。

1. 政策创建者提交；独立审批人批准；Publisher 发布版本并设置生效时间。

1. 上线后监控支付成功率、退款、拒付、投诉和对账差异；必要时关闭单一国家／方法／费用。

06 身份认证与账户安全

AUTH-001｜邮箱注册与唯一身份 [P0]

适用角色：访客、买家、商户成员

需求：支持一个统一用户身份，可同时作为买家及多个商户的成员。

业务规则与校验：

- 邮箱规范化后唯一，大小写与空格处理规则一致。

- 记录用户同意的服务条款／隐私版本、时间和语言。

- 密码使用成熟安全哈希存储；不明文、不进日志。

- 注册响应不得暴露邮箱是否已经注册。

验收标准：

- 新用户验证邮箱后可登录。

- 重复邮箱不会建立重复身份。

AUTH-002｜邮箱验证与滥用防护 [P0]

适用角色：所有用户

需求：使用一次性验证链接或验证码确认邮箱。

业务规则与校验：

- 令牌高熵、短时有效、单次使用，数据库只保存哈希。

- 按 IP、邮箱、设备和时间窗口限流。

- 验证码错误次数有上限；异常进入风险日志。

验收标准：

- 过期／已用令牌不能重复验证。

AUTH-003｜登录、会话和登出 [P0]

适用角色：所有用户

需求：提供登录、刷新、单设备登出、全设备登出和强制撤销。

业务规则与校验：

- Cookie 设置 Secure、HttpOnly、SameSite；按架构配置 CSRF。

- 登录后轮换 Session ID；刷新令牌轮换并检测重用。

- 支持闲置超时和绝对生命周期；高风险变更后可撤销全部会话。

验收标准：

- 被撤销会话不能再访问受保护 API。

AUTH-004｜多因素认证 [P0]

适用角色：平台管理员、财务、政策审批人；商户 Owner 建议

需求：支持 TOTP 或经安全评审的 MFA。

业务规则与校验：

- 高风险平台角色必须启用 MFA。

- 绑定、重置和恢复要求重新验证身份。

- 恢复码只显示一次并安全保存。

验收标准：

- 未启用强制 MFA 不能进入敏感后台。

AUTH-005｜密码重置与账户恢复 [P0]

适用角色：所有用户

需求：通过已验证邮箱重置密码。

业务规则与校验：

- 链接短时有效、一次使用；成功后撤销相关会话。

- 通知原邮箱；账户恢复不能跳过管理员 MFA。

验收标准：

- 旧密码失效；过期链接不可用。

AUTH-006｜账户资料与联系方式变更 [P0]

适用角色：所有用户

需求：管理姓名、语言、时区和联系邮箱。

业务规则与校验：

- 邮箱变更须验证新地址并通知旧地址。

- 主体／支付资料变更不能混入普通个人资料编辑。

验收标准：

- 资料变更记录 actor、时间和字段。

AUTH-007｜账号限制与申诉 [P0]

适用角色：平台风险、客服、用户

需求：支持登录锁定、风控冻结、解除和申诉。

业务规则与校验：

- 账户锁定与商户暂停分开。

- 暂停后撤销 session 和 token；按政策限制新订单／文件访问。

- 财务和争议记录不能因此被删除。

验收标准：

- 限制用户可见状态说明和申诉入口。

AUTH-008｜数据导出与账户关闭 [P1]

适用角色：买家、商户 Owner、隐私管理员

需求：提供数据访问、导出及关闭请求。

业务规则与校验：

- 身份验证后生成加密或短效导出；导出范围依权限。

- 法定、财务、争议保留项不得一键抹除。

- 商户关闭前检查未完成订单、账单、域名、文件和订阅。

验收标准：

- 导出只含请求人有权访问数据。

07 多租户、组织与团队管理

TEN-001｜Tenant 创建 [P0]

适用角色：商户 Owner、系统

需求：一个商户组织对应一个 tenant，作为数据隔离边界。

业务规则与校验：

- tenant_id 使用不可预测唯一标识。

- 建立时分配唯一 Owner 和初始状态。

- 同一用户加入多个 tenant 时每个请求都需解析当前 membership。

验收标准：

- 创建 Tenant 和 Owner 关联在同一事务内完成。

TEN-002｜Tenant 上下文解析 [P0]

适用角色：商户用户

需求：每个商户请求从已验证的 session membership 解析 tenant。

业务规则与校验：

- 不得信任客户端 header/query/body 自报 tenant_id。

- 域名映射必须验证 StoreDomain 为 active。

- 平台权限域与商户权限域隔离。

验收标准：

- 修改 ID、Header 或 URL 不能越权。

TEN-003｜团队邀请 [P0]

适用角色：Tenant Owner、Admin

需求：支持邮箱邀请、角色预设、接受、拒绝、撤销和过期。

业务规则与校验：

- 邀请 token 单次使用、有期限、可撤销。

- 接受前不得授予 Tenant 权限。

- 接受时验证邀请邮箱与当前登录身份。

验收标准：

- 重复接受幂等；过期邀请失效。

TEN-004｜角色分配和撤销 [P0]

适用角色：Owner、授权 Admin

需求：按允许的角色授予和撤销成员权限。

业务规则与校验：

- 不能删除唯一 Owner；Owner 转让需强认证。

- 权限更改后刷新／撤销相关 session。

- 记录前后权限值、actor、reason。

验收标准：

- 成员移除后旧 token 不能继续使用原权限。

TEN-005｜组织状态 [P0]

适用角色：平台审核、Owner

需求：支持 draft、pending_review、active、limited、suspended、closed。

业务规则与校验：

- limited 必须标明限制能力；suspended 阻止新交易。

- 暂停不删除历史订单和依法需保存的数据。

验收标准：

- 前台、API、后台对状态表现一致。

TEN-006｜多租户隔离 [P0]

适用角色：所有商户用户

需求：Tenant 数据、缓存、搜索、队列与文件全部绑定 tenant。

业务规则与校验：

- 业务表 tenant_id + 复合索引／外键；PostgreSQL RLS 作为纵深防御。

- 后台任务必须携带 tenant context。

- 缓存键和搜索查询包含 tenant scope。

- 日志不得将其他租户内容暴露给当前租户。

验收标准：

- 跨租户读取、写入、搜索、导出、下载、缓存污染测试通过。

TEN-007｜租户导出与关闭 [P1]

适用角色：Tenant Owner、平台审核

需求：关闭前检查订单、争议、退款、账单、订阅和保留要求。

业务规则与校验：

- 导出异步生成、短效下载、记录审计。

- 未处理财务／争议事项不能被关闭流程绕过。

验收标准：

- 导出不含其他 Tenant；关闭可追踪。

08 商户准入与审核

ONB-001｜商户资料表单 [P0]

适用角色：商户 Owner

需求：收集品牌、业务类型、所在地、主体和联系信息。

业务规则与校验：

- 字段依国家和 Provider 实际要求配置，不硬编码全球通用必填项。

- 公开资料与敏感资料分开存储和授权。

- 受益所有人／证件仅在确有依据时收集；提交必须真实，不得借名。

验收标准：

- 可保存草稿；提交执行字段和附件校验。

ONB-002｜平台审核工作流 [P0]

适用角色：商户、平台 Reviewer

需求：支持 draft、submitted、under_review、more_info、approved、rejected、suspended、appeal。

业务规则与校验：

- 补件请求列明字段、理由和期限。

- 原始提交快照只读；补充材料形成新版本。

- 拒绝／限制须填原因及内部证据。

验收标准：

- 每次状态变更含 actor、时间、reason、evidence、version。

ONB-003｜Provider onboarding 独立状态 [P0]

适用角色：平台 Reviewer、商户 Owner

需求：单独显示 Provider KYB／Connected Account 状态，不与 GCOS 审核混为一谈。

业务规则与校验：

- 状态含 not_started、in_progress、action_required、pending_provider_review、enabled、restricted、rejected、unknown。

- GCOS 审核通过不代表 Provider 批准。

- 展示状态来源及更新时间。

验收标准：

- Provider 未 enabled 不得发真实 Payment Intent。

ONB-004｜商品类别准入 [P0]

适用角色：商户、平台 Reviewer

需求：按国家政策及可接受使用政策管理商品类别。

业务规则与校验：

- 类别状态 allowed、restricted、review_required、prohibited。

- 类别策略版本跟订单快照关联。

- 禁止或高风险类别需要发布前审核。

验收标准：

- 禁止类别不能发布／结账。

ONB-005｜复审与申诉 [P1]

适用角色：商户、平台审核

需求：支持重大资料变更、风险事件触发复审及商户申诉。

业务规则与校验：

- 主体、所在地、受益权或商品范围变化可冻结 live payment。

- 申诉由不同审核人处理；是否恢复交易单独判断。

验收标准：

- 复审原因、证据和决定可追溯。

09 店铺、域名与页面构建器

STORE-001｜店铺创建和标识 [P0]

适用角色：Tenant Owner、Admin

需求：建立店铺并设置名称、Logo、品牌色、封面、简介、联系方式、语言和币种。

业务规则与校验：

- MVP 可限制每 Tenant 一个活跃店铺；slug 全局唯一并保留系统保留词。

- 草稿和已发布版本分离。

验收标准：

- 草稿不能公开索引；slug 冲突明确报错。

STORE-002｜GCOS 子域名 [P0]

适用角色：商户、买家

需求：平台为店铺提供子域名。

业务规则与校验：

- Host header 只能映射已验证 Domain 记录；不得用 URL 参数切换 Tenant。

- 未知域名 404；暂停店铺依状态显示。

- 防止域名接管和保留字冲突。

验收标准：

- 一个 hostname 不能绑定多个 active store。

STORE-003｜自定义域名 [P1]

适用角色：Owner、平台系统

需求：允许商户提交自定义域名并证明所有权。

业务规则与校验：

- DNS TXT/CNAME 验证 token 短时有效、可撤销。

- HTTPS 证书 active 后才服务。

- 状态 pending、verified、provisioning、active、failed、suspended、removed。

- 删除域名前验证 DNS 脱离及域名重用风险。

验收标准：

- 未验证域名不能绑定；不能映射错误 Tenant。

STORE-004｜模板和区块编辑 [P0]

适用角色：商户 Admin

需求：MVP 使用 schema 驱动固定模板与预定义区块。

业务规则与校验：

- 支持首页、商品列表、商品详情、关于、FAQ、联系和政策页。

- 支持允许区块排序、显示与编辑；schema 有版本。

- 支持响应式预览；禁止任意 JavaScript 与服务器插件。

验收标准：

- 非法 schema 服务端拒绝；可保存／预览／发布。

STORE-005｜页面发布和回滚 [P0]

适用角色：商户 Admin、平台运营

需求：店铺内容发布生成不可变版本。

业务规则与校验：

- 发布校验商品状态、链接、政策页、SEO 和国家政策。

- 发布失败不影响现有线上版本。

- 记录发布者、时间、版本和差异摘要。

验收标准：

- 可以回滚到最近成功发布版本。

STORE-006｜SEO 与搜索 [P1]

适用角色：商户 Admin

需求：设置 title、description、OG、canonical、sitemap、robots。

业务规则与校验：

- 草稿、暂停和私有页面 noindex。

- 每个店铺 sitemap 只列已发布页面。

- SEO 不得泄露跨租户数据。

验收标准：

- metadata 与访问域名一致。

STORE-007｜品牌主题 [P1]

适用角色：商户 Admin

需求：设置安全范围内品牌色、主题、Logo 和 favicon。

业务规则与校验：

- 颜色对比度提示；不能覆盖价格和安全提示样式。

- 只允许批准字体和主题变量，不载入任意外部脚本。

验收标准：

- 主题配置异常时回退默认主题。

STORE-008｜店铺暂停 [P0]

适用角色：商户 Owner、平台运营

需求：支持商户主动暂停、平台限制和系统维护页。

业务规则与校验：

- 暂停阻止新订单；已有订单和售后仍可按权限访问。

- 买家不应因店铺暂停失去已付款订单入口。

验收标准：

- 已有交付访问除非风险冻结，否则继续可用。

10 商品目录、数字商品与委托服务

本节定义可售卖对象。MVP 仅支持数字商品和数字创作／委托服务；实体物流、库存仓储、税务发票自动化和复杂多供应商订单作为后续扩展。

CAT-001｜商品类型与分类 [P0]

适用角色：商户、买家、平台审核

需求：支持 digital_product（即刻／延迟交付的数字商品）和 commission_service（定制委托服务）。

业务规则与校验：

- 商品有 tenant_id、store_id、type、status、category、title、description、SKU、语言、展示币种。

- 平台分类与商户自定义分类分开；平台分类有 allowed/restricted/review_required/prohibited 状态。

- MVP 不支持需要物流的实体商品；不得通过数字商品类型规避受限商品审查。

验收标准：

- 两种类型在表单、详情页、订单和履约流程正确分流。

CAT-002｜商品草稿与发布 [P0]

适用角色：商户 Admin

需求：创建、保存草稿、预览、提交审核、发布、下架和归档商品。

业务规则与校验：

- 状态 draft、pending_review、published、unpublished、rejected、archived。

- 发布前验证必填项、价格、商品类别、交付说明、退款政策引用和商户状态。

- 有审核要求的类别必须审批通过后发布。

- 更新已售商品不改写历史订单快照。

验收标准：

- 未发布商品不可通过公开 API 或猜测 ID 购买。

CAT-003｜价格与可售范围 [P0]

适用角色：商户 Admin、买家

需求：设置商品价格、可售国家、语言、报价有效期和购买限制。

业务规则与校验：

- 金额使用 ISO 4217 币种及精确金额类型；币种小数位规则由 currency registry 提供。

- 价格版本变更创建新版本；旧 Quote 按过期时间和规则处理。

- MVP 每个商品一个销售币种；跨币种报价必须由经批准的 FX 规则决定，不能默默换算。

- 可设置 min/max quantity；委托服务数量通常固定为 1。

验收标准：

- 零价、负价、非法币种、超过限额的价格拒绝。

CAT-004｜数字商品文件关联 [P0]

适用角色：商户 Admin

需求：将已扫描的私有文件版本关联到商品交付包。

业务规则与校验：

- 文件未完成安全扫描不能发布。

- 商品可以引用多个交付文件及版本；发布时固定引用的文件版本。

- 文件不可通过公开原始对象 URL 暴露。

验收标准：

- 替换文件创建新版本，不改变已付款订单的交付版本，除非按售后补发流程操作。

CAT-005｜委托服务需求表单 [P0]

适用角色：商户 Admin、买家

需求：商户为委托服务配置自定义需求字段。

业务规则与校验：

- 字段类型限文本、长文本、单选、多选、日期、参考图附件、复选确认；每字段有 label、help、required、validation 和 sort。

- 表单 schema 有版本；下单时保存 schema 与答案快照。

- 禁止收集与服务无关的敏感个人信息；附件走私有文件扫描流程。

验收标准：

- 修改表单不会改变历史订单问题和答案。

CAT-006｜委托套餐与加购项 [P1]

适用角色：商户 Admin、买家

需求：支持基础套餐、可选加购、交付期限说明和服务范围。

业务规则与校验：

- 每个选项定义价格、币种、数量限制、是否必选、退款属性和履约影响。

- 报价必须逐项快照，并明确税费与买家服务费如何计算。

- 禁止未显示的结账后附加收费。

验收标准：

- 加购项变化产生新 Quote，不修改既有订单。

CAT-007｜商品库存与购买限制 [P1]

适用角色：商户 Admin

需求：数字商品支持总可售数量／每买家限购；委托服务可配置接单名额。

业务规则与校验：

- 并发扣减通过原子事务或预留机制，避免超卖。

- 支付失败、过期订单按策略释放 reservation。

- 不能用客户端状态控制库存。

验收标准：

- 并发购买测试不超过库存上限。

CAT-008｜折扣与优惠码 [P1]

适用角色：商户 Admin、买家

需求：支持固定金额或百分比折扣及有效期、使用次数、适用商品。

业务规则与校验：

- 折扣的适用范围、叠加规则、币种和上限明确；默认不叠加。

- 折扣不能生成负商品小计；买家服务费和税基按国家政策配置。

- 使用次数预留及核销必须防并发超用。

验收标准：

- 无效、过期、超限、跨币种优惠码拒绝。

CAT-009｜商品版本与审计 [P0]

适用角色：商户 Admin、平台审核

需求：保存商品版本与发布记录。

业务规则与校验：

- 版本快照包含价格、描述、交付说明、分类、文件版本和表单 schema。

- 记录 actor、reason、published_at；审核证据与商品版本关联。

验收标准：

- 历史订单可追溯下单时所见商品与条款。

11 买家商城、购物车、报价与结账

BUY-001｜公开店铺浏览 [P0]

适用角色：访客、买家

需求：买家可在公开店铺浏览首页、商品分类、列表和详情。

业务规则与校验：

- 公开接口只返回已发布字段；不返回内部审核备注、成本、私有文件位置。

- 支持分页、搜索、筛选、排序；所有查询按 store scope。

- 暂停店铺显示状态页，同时保留已购订单入口。

验收标准：

- 匿名访问不能读取草稿或他店商品。

BUY-002｜买家账户与订单归属 [P0]

适用角色：买家

需求：买家注册后查看订单、提交需求、下载交付和申请售后。

业务规则与校验：

- 买家可在注册后认领符合邮箱验证和风控条件的 guest order；不得仅凭订单号认领。

- 买家只能看本人订单；商户只能看其 Tenant 订单。

- 账户删除请求受财务／争议数据保留义务约束。

验收标准：

- 跨买家 IDOR 测试通过。

BUY-003｜购物车范围 [P0]

适用角色：买家

需求：MVP 每个购物车一次只包含一个商户店铺。

业务规则与校验：

- 添加其他店铺商品时要求分开结账或清空当前购物车，不生成跨商户聚合订单。

- 每行保存商品版本引用、quantity 和选项；价格显示以重新 Quote 为准。

- 购物车不锁定价格和库存。

验收标准：

- 跨商户混合购物车被明确阻止或拆分，不产生混淆订单。

BUY-004｜结账前报价 [P0]

适用角色：买家、系统

需求：所有下单前必须由服务端创建 Quote。

业务规则与校验：

- Quote 包含 items_subtotal、discount_total、tax_total、shipping_total（MVP 为 0／不适用）、buyer_platform_fee、other_mandatory_fee、grand_total、currency、fee_policy_version、tax_policy_version、price_expiry。

- 服务端重新校验商品状态、库存／名额、可售国家、商户状态、套餐、订单类型和政策。

- Quote 使用唯一 quote_id、生成时间及过期时间；客户端不得自行计算金额。

验收标准：

- 篡改客户端价格、税费、折扣和 fee 字段不能改变最终报价。

BUY-005｜强制费用主价展示 [P0]

适用角色：买家、商户

需求：依适用国家政策决定主标价与费用分项展示。

业务规则与校验：

- 当法规要求将可预先计算的强制费用纳入主标价时，列表页、详情页、购物车和结账统一展示含费价格；明细仍可拆分。

- 若法律允许且服务费必须另列，必须在消费者作出购买决定前清晰、醒目展示金额或计算方式。

- 服务费是否 mandatory、是否可计算、展示方式由 Country Fee Policy 决定；缺政策时不开放结账。

- 支付方式特有 surcharge 必须单独评估，不得改名为 platform service fee。

验收标准：

- 页面、移动端、语言和币种切换后总价一致，无临门增加强制费用。

BUY-006｜结账身份、条款与确认 [P0]

适用角色：买家

需求：在支付前确认买家资料、服务条款、退款政策、隐私说明和价格明细。

业务规则与校验：

- 记录条款版本、语言、时间、用户及订单关联；按司法辖区决定明确同意方式。

- 数字内容即时履约所需的消费者明确同意／权利确认须按国家规则配置，未经审核不得全球启用。

- Guest checkout 是否允许按市场策略配置；涉及文件访问仍需可验证身份。

验收标准：

- 订单保存同意快照；未勾选必需条款不能下单。

BUY-007｜订单创建与防重复提交 [P0]

适用角色：买家

需求：由有效 Quote 创建 Order。

业务规则与校验：

- 创建接口必须支持 Idempotency-Key；同一买家、同一 key 和同一请求返回同一结果。

- 订单行、金额快照、费率快照、条款快照、需求答案、库存预留和待支付 Payment Intent 通过事务／可靠 Outbox 创建。

- 同一 Quote 是否可重复下单必须防护；一个 Quote 默认只能成功转成一个 Order。

验收标准：

- 网络重试不会创建重复订单或重复收费。

BUY-008｜结账异常及过期 [P0]

适用角色：买家、系统

需求：处理 Quote 过期、价格变更、商户暂停、商品下架、库存不足及地区不可售。

业务规则与校验：

- 失效时返回可理解错误和重新报价入口；不得静默改价。

- 支付过程中商品下架不自动取消 Provider 已成功的付款；转人工／自动补偿流程。

验收标准：

- 所有异常不会生成未解释的订单总价。

BUY-009｜买家订单中心 [P0]

适用角色：买家

需求：展示订单列表、详情、付款状态、履约进度、交付文件、退款和争议状态。

业务规则与校验：

- 状态描述不能误导；付款成功与交付完成分开显示。

- 隐去商户内部备注、Provider 密钥、风险分值。

- 下载使用短效、授权、可撤销链接。

验收标准：

- 买家只看到自身可访问订单。

BUY-010｜本地化显示 [P1]

适用角色：访客、买家

需求：根据用户选择或可信区域推断显示语言、时区和币种。

业务规则与校验：

- 地区推断不得作为唯一法律判断依据；结账前锁定 Country Context 并允许必要时修正。

- 金额显示遵循 Intl／currency registry；存储统一使用 ISO currency code。

- 时间存储 UTC，前端按用户时区显示。

验收标准：

- 页面语言切换不更改订单币种或已锁定报价。

12 订单、履约、交付与售后

ORD-001｜订单主数据与快照 [P0]

适用角色：买家、商户、平台

需求：订单保存买卖双方、Tenant、Store、商品行、金额、币种、地区、条款和政策快照。

业务规则与校验：

- MVP 一单一商户；订单行保留商品版本、名称、选项、单位价格和数量快照。

- 订单不可通过普通编辑接口修改金额；需通过有权限的退款、调整或更正交易。

- 订单编号面向用户可读但不可预测；内部主键独立。

验收标准：

- 历史订单不随商品、套餐、国家政策变化而变化。

ORD-002｜订单与付款状态分离 [P0]

适用角色：系统、商户、买家

需求：分别维护 order_status、payment_status、fulfillment_status、refund_status 和 dispute_status。

业务规则与校验：

- 不得用单一 status 表示所有生命周期。

- Provider 事件、履约事件和退款事件分别驱动对应状态；状态汇总按确定性 reducer 计算。

- 发生冲突进入 needs_review，不允许客户端直接写状态。

验收标准：

- 支付成功但订单仍待履约；退款不自动伪造交付状态。

ORD-003｜订单状态机 [P0]

适用角色：系统、商户、买家

需求：订单状态支持 draft、pending_payment、payment_processing、paid、in_fulfillment、delivered、completed、cancelled、expired、partially_refunded、refunded、disputed、late_payment_review。

业务规则与校验：

- 每个转移定义触发事件、角色权限、前置状态、业务校验、审计与副作用。

- 终态不得回到普通处理中；late_payment_review 仅由系统／授权运营解除。

- 金额和支付状态不得由商户 UI 手动标记为 paid。

验收标准：

- 非法状态转移返回 409 且留下可审计事件。

ORD-004｜商户工作队列 [P0]

适用角色：商户成员

需求：商户查看待处理、已接单、需补充资料、待交付及售后队列。

业务规则与校验：

- 队列默认 tenant scoped；支持筛选、排序、cursor pagination。

- 内部备注与买家可见消息分栏存储。

- SLA／逾期提醒按订单类型配置，不自动改变订单状态。

验收标准：

- 商户成员权限按 role 控制查看、回复、交付和退款申请。

ORD-005｜委托履约阶段 [P0]

适用角色：商户、买家

需求：委托订单支持 accepted、in_progress、awaiting_buyer_info、review_requested、revision、ready_for_delivery 等里程碑。

业务规则与校验：

- 里程碑类型及是否可买家查看可配置；状态变化留事件。

- 修改范围、修订轮次和额外费用必须事先在订单／合同条款约定；新增费用必须建立新报价／新订单或经批准的变更单。

- 沟通内容保存 actor、时间与附件访问控制。

验收标准：

- 买家与商户双方看到一致的里程碑，不可越权修改。

ORD-006｜数字交付 [P0]

适用角色：商户、买家

需求：商户对订单提交一个或多个交付包，买家收到可验证交付通知。

业务规则与校验：

- 交付引用私有文件版本、hash、文件名、大小、扫描状态；交付版本不可静默覆盖。

- 发布交付前校验订单付款状态及交付权限。

- 高风险／争议冻结订单可禁止交付下载，需政策定义。

验收标准：

- 仅已授权买家下载交付文件；商户无法替换历史交付包。

ORD-007｜验收与自动完成 [P1]

适用角色：买家、商户、系统

需求：支持买家确认完成与按合同配置的自动完成期限。

业务规则与校验：

- 自动完成期限、暂停条件及例外由商户协议和国家政策核准后配置。

- 售后申请、拒付、风险冻结或平台争议可暂停自动完成。

- 自动完成由后台任务幂等处理并记录原因。

验收标准：

- 重复任务不重复改变订单或重复入账。

ORD-008｜取消与过期 [P0]

适用角色：买家、商户、系统

需求：处理未付款取消、未履约取消、服务不可提供和支付迟到。

业务规则与校验：

- 未付款订单按 Quote／支付期限过期并释放 reservation。

- 付款后取消必须走 refund／provider reverse 流程，不能直接把 order 设为 cancelled 并删除付款事实。

- 付款在订单过期后迟到成功时进入 late_payment_review。

验收标准：

- 迟到付款不会无声丢失或自动向错误对象交付。

ORD-009｜退款申请与售后入口 [P0]

适用角色：买家、商户、平台支持

需求：买家可提交售后请求及证据，商户可响应，平台按政策升级。

业务规则与校验：

- 保存申请原因、金额、商品行、附件、沟通和截止时间。

- 申请本身不代表 Provider 已退款；展示申请、批准、处理中、成功的差别。

- 退款决定记录操作者、依据和政策版本。

验收标准：

- 重复申请幂等；超权限审批被拒绝。

ORD-010｜订单沟通与争议 [P1]

适用角色：买家、商户、平台支持

需求：在订单上下文提供结构化消息和争议入口。

业务规则与校验：

- 消息、附件分级访问；运营可基于工单权限审查。

- 争议涉及支付拒付时同步 dispute workflow，但不可覆盖 Provider 事实。

- 保存沟通留存期限和导出审计。

验收标准：

- 不相关商户或买家不能读取订单沟通。

13 费率引擎与四类平台收入

费用引擎是 GCOS 商业模式的核心。所有费率必须可版本化、可追踪、可解释，并且在 Quote 生成时锁定。不得将支付手续费、FX 成本或当地强制费用任意混称。

FEE-001｜四类收入独立建模 [P0]

适用角色：平台财务、商户、买家

需求：独立管理 buyer_platform_fee、merchant_transaction_commission、saas_subscription_fee、resource_usage_fee。

业务规则与校验：

- 每类收入有独立 policy、计算基础、付款责任人、账单／订单关联、收入确认状态与退款规则。

- 禁止合并为一个通用 fee 字段；数据库、发票、报表和 API 均需可区分。

- 广告收入模块不得创建、显示或启用。

验收标准：

- 四种收费在 UI、数据、对账和报表可以独立追踪。

FEE-002｜买家端平台服务费 [P0]

适用角色：平台政策管理员、买家

需求：依商户套餐或订单类型设置买家服务费。

业务规则与校验：

- 费率可为 0、固定金额或百分比；定义取整规则、适用范围、上限及币种。

- 支持依据 merchant_plan、order_type、merchant_country、buyer_country、category、currency 与生效时间匹配。

- Quote 生成后保存费率 policy id/version、计算基数、公式、数值与结果金额。

- 若无法判断法律展示方式或支付商允许性，规则为 disabled，不得猜测。

验收标准：

- 规则冲突时按明确 precedence 处理；无唯一匹配时 fail closed。

FEE-003｜商户订单抽成 [P0]

适用角色：平台财务、商户

需求：根据商户套餐、商户协议和订单类别计算 GCOS 商户交易费用。

业务规则与校验：

- 默认建议基数为商品／服务小计减适用卖家折扣，不包含税、物流、买家服务费、支付处理费、FX；最终以双方已接受合同及获批 Provider 流程为准。

- 比例或固定费用、最低／最高额、币种、退款时冲回和负向调整规则全部版本化。

- 订单必须关联生效的 Merchant Fee Agreement 和 fee policy snapshot。

- 抽成只表示 GCOS 对商户的合同费用，不推导 GCOS 可占有／暂存买家本金。

验收标准：

- 无法找到有效商户合约／费率时阻止结账或转平台审批。

FEE-004｜计价与精度 [P0]

适用角色：所有金额服务

需求：使用确定性 Decimal 或最小货币单位进行金额计算。

业务规则与校验：

- 绝不使用 IEEE-754 浮点数进行金额运算。

- 对 ISO 4217 货币小数位、零／三位小数币种、百分比精度和中间精度定义统一策略。

- 取整规则必须明确（例如 half-up 或国家／合同指定），整单与行项目不能各自随意取整。

- 储存原始基数、rate、rounding mode、计算后金额及 currency。

验收标准：

- 相同输入与费率版本产生完全相同结果；边界测试覆盖大额和精度。

FEE-005｜费率优先级与政策命中 [P0]

适用角色：平台政策管理员

需求：确定国家、付款方式、套餐、订单类型、商品类别和商户合约之间的匹配优先级。

业务规则与校验：

- 国家法定限制、Provider capability／contract 是硬约束，高于 GCOS 商业费率。

- 推荐优先级：硬性禁用／地区规则 → Provider 能力 → 商户合约 → 商户套餐 → 订单类型默认 → 平台默认；具体冲突规则写入配置说明。

- 规则重叠、有效期冲突或条件缺失时 fail closed 并产生 policy evaluation trace。

验收标准：

- 可从订单审计到最终命中规则及未命中原因。

FEE-006｜退款、取消与费用冲回 [P0]

适用角色：平台财务、商户、买家

需求：对买家平台服务费与商户抽成分别定义退款处理。

业务规则与校验：

- 每一市场政策明确买家服务费可退／不可退／比例退／条件退及披露措辞；不能设全球默认。

- 商户抽成退回与否依商户协议、已确认履约阶段及 Provider 实际 reverse／refund 结果。

- 原始费用记录不可删除；以反向 entry／credit note 记录调整。

- 分次部分退款要支持累计退款上限和剩余可退金额。

验收标准：

- 重复退款、部分退款和失败退款不会重复冲回收入。

FEE-007｜费率模拟与审计 [P1]

适用角色：平台财务、政策审批人

需求：上线前可模拟给定国家／币种／套餐／商品／订单类型的费用计算。

业务规则与校验：

- 模拟只读、不创建真实交易；显示命中规则与价格披露模式。

- 费率变更采用 maker-checker 双人审批和预约生效时间。

- 历史订单保留原版本；回滚新费率不覆盖已生成快照。

验收标准：

- 未审批变更不能生效；所有模拟和发布动作有日志。

14 支付、退款、拒付与 Provider Adapter

| 提示｜重要限制：GCOS 初版使用 Mock Payment Provider。任何真实支付能力均是外部依赖，必须基于支付服务商对 GCOS 法律实体、业务模式、国家覆盖、商户 KYB、Connected Account、平台收费／分账、退款、拒付和结算的书面批准与正式接口文档逐项实现。普通 Merchant API 不等同平台商户／代收分账授权。 |
| --- |

PAY-001｜Provider Adapter 标准接口 [P0]

适用角色：后端支付模块

需求：建立与业务无关的 Provider Adapter 契约。

业务规则与校验：

- 接口包括 capability discovery、merchant onboarding reference、create payment intent、retrieve payment、cancel/expire payment、refund、verify webhook、list/retrieve dispute、provider settlement reference、reconciliation import。

- 只有被正式批准和官方文档支持的 capability 才可启用；不能用猜测字段模拟真实能力。

- Provider API 凭证在 Secret Manager；日志脱敏。

验收标准：

- Mock Adapter 可覆盖完整接口；未实现能力返回明确 NOT_SUPPORTED。

PAY-002｜Mock Provider [P0]

适用角色：开发、QA、平台运营

需求：提供仅限开发／测试环境的模拟支付服务。

业务规则与校验：

- 可模拟 succeeded、failed、requires_action、processing、timeout、duplicate webhook、out-of-order webhook、late success、refund pending/success/failure、dispute。

- Mock 交易绝不触发真实资金流；页面清晰标注模拟状态。

- 生产环境配置校验阻止 Mock 被误当真实收款启用，除非明确为受控演练。

验收标准：

- 自动化测试可以确定性重现所有支付异常。

PAY-003｜商户支付资格闸门 [P0]

适用角色：平台审核、支付模块

需求：在创建真实支付前检查 Tenant 与 Provider account eligibility。

业务规则与校验：

- GCOS onboarding approved 与 Provider enabled 是两个独立状态。

- 要求 merchant category、country、currency、payment method、connected-account capability 均匹配 active allowlist。

- 任何 unknown、restricted、action_required 或 missing capability 都 fail closed。

验收标准：

- 不符合资格不调用 Provider create payment。

PAY-004｜Payment Intent 生命周期 [P0]

适用角色：买家、支付模块

需求：订单创建时建立本地 Payment Intent，记录外部 Provider intent reference。

业务规则与校验：

- 状态 created、requires_action、processing、succeeded、failed、cancelled、expired、partially_refunded、refunded、disputed、unknown_review。

- 本地状态以经过验证的 Provider 事实更新；不能从浏览器 return URL alone 判定支付成功。

- 每个 Payment Intent 记录预期金额、币种、订单、Idempotency-Key 和 Provider account reference。

验收标准：

- 只能在 Provider 验证的金额和币种匹配后标记成功。

PAY-005｜支付创建幂等与金额校验 [P0]

适用角色：支付模块

需求：创建支付操作必须幂等并校验订单报价。

业务规则与校验：

- 请求幂等键与 Provider idempotency key 关联；网络超时后先查询状态，不盲目创建新支付。

- Provider 回传金额、币种、merchant reference 不匹配时进入 unknown_review 并冻结交付。

- 支付有效期、重复支付和多 intent 处理策略明确。

验收标准：

- 重复请求不会造成重复扣款；错金额不触发履约。

PAY-006｜Webhook 验签与重放保护 [P0]

适用角色：支付模块

需求：接收 Provider webhook 并安全、幂等地处理。

业务规则与校验：

- 验证签名、时间戳、来源和 payload；对支持的签名机制按官方文档实现。

- 使用 provider_event_id 唯一约束；重复事件无副作用。

- 先持久化原始事件（敏感字段脱敏／加密），快速 ACK，再由队列异步处理。

- 处理乱序事件时按 Provider 查询 API／状态版本解决，不按到达时间覆盖新状态。

- 无法验证签名／解析事件隔离到 dead-letter 并告警。

验收标准：

- 签名无效、重放、重复、乱序和队列重试测试通过。

PAY-007｜买家支付返回页 [P0]

适用角色：买家

需求：从 Provider 返回后显示处理中／成功／失败结果。

业务规则与校验：

- 页面必须重新向 GCOS 查询 Payment Intent，不能信任客户端参数。

- Provider 尚未确认时显示 processing，不显示已付款／已完成。

- 支持用户安全重试查看状态，不重复创建支付。

验收标准：

- 伪造 success query 无法改变订单。

PAY-008｜部分退款与全额退款 [P0]

适用角色：商户授权用户、平台财务

需求：在 Provider 能力及权限范围内创建 refund request。

业务规则与校验：

- 校验已捕获金额减成功退款金额；不超过可退余额。

- 部分退款与多商品行分配规则确定并保留审计。

- Provider 异步退款状态逐事件更新；提交成功不等于退款到账。

- 需人工审批的金额阈值和 maker-checker 由平台政策配置。

验收标准：

- 超额、重复、未成功支付的退款请求被拒绝。

PAY-009｜拒付／争议 [P1]

适用角色：平台风险、财务、商户

需求：支持 Provider dispute webhook、资料收集、截止日、响应状态及结果。

业务规则与校验：

- Dispute 与 Order、Payment、Provider case reference 关联。

- 保存证据提交时间、责任人和 Provider decision；截止日有提醒。

- 不得宣称平台能控制发卡行裁决。

- 拒付可能引发负向调整、商户限制和风险调查；按合同及当地规则处理。

验收标准：

- 重复争议事件幂等；未处理截止日产生升级告警。

PAY-010｜Provider settlement 状态展示 [P0]

适用角色：商户、平台财务

需求：仅展示 Provider 回报的结算状态、金额、币种、预计／实际日期和 reference。

业务规则与校验：

- 不得推算为可提现余额；不得给商户提供 GCOS 自有钱包提现。

- 结算信息注明来源和最后同步时间；未知状态标识 unknown。

- 若 Provider 不提供 split／settlement 资料，则不模拟或伪造。

验收标准：

- UI 不将账务记录描述为银行余额或电子货币。

PAY-011｜付款方式开关 [P0]

适用角色：平台运营、支付管理员

需求：按 Provider capability 与国家政策启用／停用付款方式。

业务规则与校验：

- 支付方式白名单按商户国家、买家国家、币种、商品类型和合同能力匹配。

- 必须展示可用性与费用规则；不因方法差异而暗中变更服务费。

- 可紧急关闭新支付但不能删除既有付款记录。

验收标准：

- 停用后新订单不创建对应 payment method。

PAY-012｜支付超时与迟到结果 [P0]

适用角色：支付模块、平台支持

需求：处理 API timeout、用户关闭页面、订单过期后 Provider 成功等场景。

业务规则与校验：

- 状态 unknown 时先同步查询 Provider，再判定失败。

- late success 进入 late_payment_review，禁止自动交付；通知财务／客服按政策决定 refund、履约或联系买家。

- 重试使用同一关联 reference／idempotency，不重复收费。

验收标准：

- 迟到成功有明确工单和可执行处理步骤。

PAY-013｜真实 Provider 上线审批 [P0]

适用角色：平台 Owner、法律、财务、技术

需求：对每个 Provider 和市场建立书面批准记录。

业务规则与校验：

- 保存合同实体、approved product、approved countries、merchant onboarding、fund flow、fee split、settlement、refund、dispute、reserve、negative balance、data processing 与版本日期。

- 对照 API capability matrix 和官方文档建立字段映射及 contract tests。

- 审批范围之外不得启用；商业名称／地区扩张需重新审批。

验收标准：

- 发布 pipeline 检查 provider capability allowlist 与批准文档状态。

PAY-014｜支付密钥和环境隔离 [P0]

适用角色：平台技术管理员

需求：对 sandbox、staging、production Provider 凭证分离存储。

业务规则与校验：

- Secret Manager 存储和轮换；后台 UI 只显示末尾标识。

- 禁止密钥写入数据库明文、前端 bundle、Git、日志或报错。

- 生产密钥访问最小权限并审计。

验收标准：

- 扫描仓库和构建产物无 secret 泄露。

15 平台账务、结算核对与财务控制

| 提示｜GCOS 的内部 ledger 是用于记录平台合同费用、Provider 交易事件及核对差异的审计性子账，不构成商户可支配资金余额、托管账户、银行账户或电子货币账户。商户本金的持有、拆分和结算完全取决于获批 Provider 的法定资金流及结算安排。 |
| --- |

FIN-001｜不可变事件账本 [P0]

适用角色：平台财务、系统

需求：记录 Provider payment/refund/dispute/settlement 和 GCOS 自身费用收入的不可变事件及借贷分录。

业务规则与校验：

- 每条事件唯一 event_id、source、external_reference、amount、currency、effective_at、recorded_at、event_type、related_order、policy_version。

- 更正采用 reversal／adjustment 新分录，不 UPDATE／DELETE 已记账记录。

- 每笔财务分录必须借贷平衡；多币种分别平衡，不强制跨币种净额。

- 禁止显示 merchant withdrawable balance 或可提现钱包。

验收标准：

- 可从汇总报表追溯原事件、分录和审计记录。

FIN-002｜GCOS 收入确认记录 [P0]

适用角色：财务

需求：跟踪四类收入的应计、已收、退款、冲回和待核对状态。

业务规则与校验：

- 收入确认时间与会计政策由财务／专业会计确认；系统提供可配置 event mapping。

- 订单费用和现金实际结算分开记录。

- 支付处理费、FX、税额、拒付费等作为独立成本／调整字段，不与 GCOS 收入混同。

验收标准：

- 收入报表可按费用类别、币种、时期和来源追溯。

FIN-003｜三方对账 [P0]

适用角色：财务运营

需求：按订单／支付 intent／Provider 交易／结算报告执行对账。

业务规则与校验：

- 匹配金额、币种、merchant reference、external transaction id、状态和时间窗口。

- 未匹配、金额不符、重复、缺失、迟到、币种不符生成 reconciliation case。

- 支持 CSV／API 对账导入；导入文件校验 hash、格式和重复批次。

- 自动匹配结果可解释；人工核销需要双人审批。

验收标准：

- 每个 Provider 批次有处理结果和差异清单。

FIN-004｜财务审批与职责分离 [P0]

适用角色：Finance Maker、Finance Checker

需求：高风险退款、调整、费率变更、差异核销和手工分录支持 maker-checker。

业务规则与校验：

- 申请者不能批准自己的高风险操作。

- 批准前展示影响范围、金额、币种、理由和关联对象。

- 阈值按市场与币种配置，默认高风险操作需双人审批。

验收标准：

- 自批、重复批准和审批后数据变化均被阻止。

FIN-005｜财务导出与期间锁定 [P1]

适用角色：财务、审计

需求：导出交易、费用、退款、结算、对账和税务汇总。

业务规则与校验：

- CSV／XLSX 导出有权限、范围、脱敏、文件到期和审计。

- 已关账期间更正通过下期 adjustment，不改写冻结期。

- 导出包含时间范围、过滤条件、汇率来源和生成时间。

验收标准：

- 导出与报表总计一致，可复算。

FIN-006｜差异工单与升级 [P0]

适用角色：财务运营、平台风险

需求：对 reconciliation case 分配 owner、severity、原因、证据、处理期限和结论。

业务规则与校验：

- 差异状态 open、investigating、waiting_provider、resolved、accepted_risk、closed。

- 关闭必须填写原因及审批；关键资金差异未解决时限制对应 Provider／市场新交易。

验收标准：

- 未解决高风险差异触发告警和发布阻断。

16 SaaS 套餐、订阅与资源计量

SUB-001｜套餐与功能 entitlement [P0]

适用角色：平台产品管理员、商户

需求：管理 Free、Starter、Professional、Enterprise 套餐及功能权益。

业务规则与校验：

- 套餐版本含月／年标价、币种、资源额度、功能开关、买家服务费政策引用、商户抽成政策引用。

- 实际费率按商户协议独立确定；套餐变更不重写既有订单快照。

- Enterprise 支持单独合约与审批，不允许在 UI 无审批自定义价格。

验收标准：

- 套餐升级／降级后权益从明确生效时间应用。

SUB-002｜订阅生命周期与账单 [P0]

适用角色：商户 Owner、财务

需求：支持订阅创建、试用（如启用）、active、past_due、paused、cancel_at_period_end、cancelled、expired。

业务规则与校验：

- 保存合同、币种、计费周期、账单周期、invoice、付款状态和 Provider 引用。

- MVP 可先使用 Mock Invoice／订阅付款；真实 SaaS 订阅收款需单独 Provider 与法律确认。

- 付款失败有宽限期政策，超期降权不删除商户数据。

验收标准：

- 重复 webhook 不重复开票或扣款；账单可下载。

SUB-003｜套餐升级／降级／取消 [P1]

适用角色：商户 Owner

需求：管理升降级、按比例计费、取消和续订。

业务规则与校验：

- proration 方法、剩余额度、立即／周期末生效规则必须在购买前披露。

- 降级后超额用量如何限制及数据保留窗口清晰提示。

- 取消不影响已付款订单和法定留存记录。

验收标准：

- 确认页面显示生效时间和金额差异。

SUB-004｜套餐权限执行 [P0]

适用角色：所有业务模块

需求：服务端按 active entitlement 强制执行功能与额度。

业务规则与校验：

- 前端隐藏不是授权机制；API、后台任务和上传接口均检查 entitlement。

- past_due／grace／suspended 状态的权限规则可配置且一致。

验收标准：

- 绕过 UI 直接调用 API 仍无法使用未购买权益。

USAGE-001｜资源事件计量 [P0]

适用角色：平台计量服务

需求：记录 storage_bytes、bandwidth_bytes、API usage、seats、active stores 等可计量项（仅启用实际支持项）。

业务规则与校验：

- 用量事件不可变、幂等、带 tenant、meter、quantity、unit、source、period。

- 重复事件按 event id 去重；采样和聚合可追溯原事件。

- 不计量未定义或未经产品批准的指标。

验收标准：

- 原始事件可重算出周期用量。

USAGE-002｜额度、警告与超额 [P1]

适用角色：商户、平台财务

需求：显示套餐额度、已用量、剩余额度、超额预测和限制状态。

业务规则与校验：

- 80%／100% 阈值通知可配置；真正超额收费需在套餐前披露单价与计量单位。

- 未定义单价或商户未接受超额条款时，禁止自动扣费。

- 超额后是降速、暂停新增上传或额外收费，由 entitlement policy 决定，不得删除已有文件。

验收标准：

- 后台和商户端用量数值一致。

USAGE-003｜资源费用账单 [P1]

适用角色：财务、商户

需求：根据已接受的 meter pricing 生成周期账单和明细。

业务规则与校验：

- 每条明细可追溯用量事件、单价、计量周期、币种和取整。

- 争议用量可暂挂，不静默修改事件；更正使用 adjustment。

验收标准：

- 账单总额可由明细复算并关联对应套餐／价格版本。

17 文件存储、上传与安全下载

FILE-001｜私有对象存储 [P0]

适用角色：所有文件使用者

需求：所有商品源文件、订单交付文件、KYC 附件和支持证据使用私有对象存储。

业务规则与校验：

- 对象 key 随机且不暴露敏感信息；存储 bucket 默认 private，禁用 public ACL。

- 文件对象 metadata 保存 tenant_id、owner、purpose、content_type、size、sha256、storage key、scan status、retention class。

- 不同环境、不同文件用途使用隔离 bucket／prefix 和最小权限 IAM。

验收标准：

- 未认证请求无法直接获取对象；跨 Tenant key 测试通过。

FILE-002｜上传授权与预签名 [P0]

适用角色：商户、买家、平台审核

需求：由后端签发短效上传 URL 或经验证的上传会话。

业务规则与校验：

- 上传前鉴权 tenant、角色、资源额度、文件大小、扩展名、MIME allowlist。

- 预签名 URL 绑定对象 key、有效期、大小／内容约束（Provider 能力允许范围内）。

- 上传完成必须由服务器校验对象存在、大小、hash 和 metadata。

验收标准：

- 过期 URL、篡改 key、未授权对象均失败。

FILE-003｜隔离区与恶意软件扫描 [P0]

适用角色：文件服务、平台安全

需求：新上传文件进入 quarantine，安全扫描通过后才能被公开展示或交付。

业务规则与校验：

- 检测 MIME 与文件签名，不能仅信任客户端 Content-Type。

- 执行恶意软件扫描；可启用 CDR／安全转换的格式按风险评估。

- 扫描失败、无法扫描、超时、压缩炸弹／异常格式进入 blocked／manual_review。

- 上传文件不得自动执行；图片和文档预览用安全隔离处理。

验收标准：

- 未扫描／失败文件不出现在买家交付列表。

FILE-004｜安全下载授权 [P0]

适用角色：买家、商户、审核员

需求：下载前验证用户、订单／商品／工单权限、付款／争议状态与文件归属。

业务规则与校验：

- 短效签名 URL；生成前写 download grant、actor、对象、过期时间、用途。

- 不得使用永久公开链接；可按订单或文件撤销访问。

- 下载事件记录用户、时间、IP 风险信息、对象版本和结果；日志不得记录签名 URL 全文。

验收标准：

- 猜测 file_id 或替换 URL 参数不能下载他人文件。

FILE-005｜文件版本与交付固定 [P0]

适用角色：商户、买家

需求：文件不可变版本化；交付包引用具体版本。

业务规则与校验：

- 替换文件创建新 object version，不覆盖已交付 bytes。

- 保留 hash、版本、上传者、扫描结果和交付关联。

- 删除／保留遵循订单、争议、隐私和法律 retention policy。

验收标准：

- 已交付文件 hash 可复核；版本替换不改变历史交付。

FILE-006｜容量与滥用保护 [P1]

适用角色：系统、商户

需求：按套餐和风险策略限制单文件大小、单日上传量、总存储和下载流量。

业务规则与校验：

- 压缩包展开、嵌套归档、超大图片、恶意文档和重复上传需限流及扫描。

- 超额处理依已披露 entitlement；不自动删除订单文件。

验收标准：

- 超过额度请求被明确拒绝并提示扩容／清理路径。

FILE-007｜保留、删除与法律保全 [P0]

适用角色：隐私管理员、平台运营

需求：管理用户关闭、商户关闭、订单终结和争议保全时的文件生命周期。

业务规则与校验：

- Retention matrix 标明文件类型、业务目的、保留依据、周期、到期动作及例外。

- legal hold／dispute hold 优先于常规删除任务；访问控制继续最小化。

- 删除操作使用 tombstone／销毁记录并由 worker 执行；备份中的删除传播按备份过期策略完成。

验收标准：

- 每次删除、保全、恢复可审计。

18 通知、邮件与客户支持

NOT-001｜通知模板和渠道 [P0]

适用角色：买家、商户、平台运营

需求：支持 Email 为首要通知渠道，站内通知为可选渠道。

业务规则与校验：

- 模板按语言、事件、接收角色和市场版本化；模板变量经过 escaping。

- 支持验证邮件、订单创建、付款状态、履约更新、交付、退款、订阅账单、用量告警、安全事件。

- 关键安全通知不可被营销偏好关闭；营销通知在 MVP 默认不建设。

验收标准：

- 模板缺失时回退默认语言，不影响核心交易事件。

NOT-002｜通知队列与送达日志 [P0]

适用角色：系统、客服

需求：异步发送通知并记录 queued、sent、delivered（若 provider 支持）、bounced、failed、suppressed。

业务规则与校验：

- 使用 transactional outbox；业务事务与通知事件不因邮件服务失败而回滚。

- 重试指数退避、最大次数、dead-letter 和人工重发；同一业务事件防重复通知。

- 不记录邮件密码、下载签名 URL 和完整敏感数据。

验收标准：

- 邮件服务暂时故障不丢失订单／支付状态事件。

NOT-003｜通知偏好与退订 [P1]

适用角色：买家、商户成员

需求：管理非必要通知渠道和频率。

业务规则与校验：

- 法定、交易、安全和账户通知与营销订阅分开；MVP 不启用广告营销。

- 退订链接安全、可验证并遵循适用国家规则。

验收标准：

- 退订不阻断必要订单通知。

SUP-001｜支持工单 [P1]

适用角色：买家、商户、客服

需求：支持 buyer／merchant 创建工单，分类、优先级、分派、状态、内部备注和附件。

业务规则与校验：

- 工单可关联 order、payment、tenant、file、reconciliation case。

- 客户可见回复与内部备注分栏；按工单权限访问附件。

- SLA 与升级规则可配置；敏感支付资料不得通过工单索取。

验收标准：

- 未授权商户不能查看其他租户工单。

SUP-002｜客服角色和受控访问 [P0]

适用角色：客服、平台风险

需求：支持受限的订单／商户查看权限及必要的临时访问。

业务规则与校验：

- 采用 least privilege；敏感数据按需遮蔽。

- 高权限 break-glass 访问必须说明原因、二次认证、限时授权和全程审计。

- 客服不可直接修改支付结果、账务分录或 Provider 事实。

验收标准：

- 客服角色不能批准自己发起的财务操作。

SUP-003｜工单 SLA 与升级 [P1]

适用角色：客服主管、平台运营

需求：按 severity、市场和业务时段配置首次响应与解决目标。

业务规则与校验：

- 即将逾期提醒；高危交易／安全事件走专门 incident path。

- 工单 SLA 暂停／恢复规则明确并记录原因。

验收标准：

- 队列可识别逾期、待 Provider 和需用户补件。

19 官方 CMS 与平台运营管理后台

CMS-001｜官方内容管理 [P1]

适用角色：内容编辑、CMS Admin

需求：管理 GCOS 官方首页、产品页、定价说明、帮助中心、公告、政策和多语言内容。

业务规则与校验：

- draft、in_review、scheduled、published、archived 流程；支持版本、预览、回滚。

- 内容审核与法律政策审批分离；政策文件发布需指定批准人和生效时间。

- 允许媒体文件使用私有／公开分层存储和扫描。

验收标准：

- 未发布内容不可由公开 API 读取。

CMS-002｜多语言内容回退 [P1]

适用角色：内容编辑

需求：按 zh-CN、zh-TW、en、ja、ko 等 locale 管理官方内容，并支持后续扩展。

业务规则与校验：

- 内容 entity 与 translation 分离；明确 fallback 顺序。

- 缺译文提示管理员，不使用机器翻译文本自动发布法律条款。

验收标准：

- 每个页面显示正确语言和版本。

CMS-003｜公告与维护页面 [P1]

适用角色：平台运营

需求：发布服务公告、维护窗口、系统状态链接及紧急通知。

业务规则与校验：

- 紧急公告可指定市场／角色／系统模块；记录发布时间、过期和撤回。

- 公告不能覆盖安全或账务审计日志。

验收标准：

- 维护页可在核心业务故障时独立展示。

ADM-001｜平台管理权限 [P0]

适用角色：Platform Owner、各后台角色

需求：建立 Platform RBAC：Owner、Security Admin、Finance Maker/Checker、Merchant Reviewer、Policy Manager、Support、Content Editor、Read-only Auditor。

业务规则与校验：

- 使用独立 platform permission namespace；商户角色不可隐式获得平台角色。

- 敏感角色 MFA 必须启用；角色分配需要审批与审计。

- 禁止默认超级管理员共享账户。

验收标准：

- 跨角色越权 API 测试通过。

ADM-002｜商户与账户管理 [P0]

适用角色：Merchant Reviewer、Support、Risk

需求：按权限搜索、查看、审核、限制、暂停和恢复商户／账户。

业务规则与校验：

- 平台操作不直接篡改商户原始资料；审核决定以独立 decision record 记录。

- 暂停／恢复必须填写理由、范围、开始和结束／复审时间。

- 所有操作必须撤销会话／权限缓存按策略生效。

验收标准：

- 商户状态在所有界面和 API 一致。

ADM-003｜国家与费率政策台 [P0]

适用角色：Policy Manager、Policy Approver

需求：创建国家／地区、支付方式、费用类型、展示规则、商品类别和商户准入政策。

业务规则与校验：

- 政策具备状态 draft、in_review、approved、scheduled、active、superseded、disabled。

- 创建者不能批准自己的高影响政策；审批依据含法律意见、Provider 书面材料、日期、适用实体和范围。

- 缺少批准证据时只能为 disabled。

验收标准：

- 未批准政策不能被 checkout 与真实支付引用。

ADM-004｜Provider Capability 管理 [P0]

适用角色：Payment Admin、Platform Owner

需求：以版本化 capability matrix 管理 Provider product、country、currency、account model、fee split、refund、dispute、settlement。

业务规则与校验：

- 每项 capability 要有官方文档引用、合同依据、审批人、发布日期与回顾日期。

- unknown 不视为 true；Provider 更新时可禁用对应 capability。

- 生产开关只能引用 approved version。

验收标准：

- 未经审批的 Provider product 无法在生产启动。

ADM-005｜运营看板和风险队列 [P1]

适用角色：平台运营、风险

需求：查看商户审核积压、支付异常、对账差异、退款、拒付、文件扫描和系统事故。

业务规则与校验：

- 指标定义统一、时区明确；不要把订单总额直接描述为 GCOS 净收入。

- 高风险待办有 owner、severity、due_at 和升级规则。

验收标准：

- 看板总数可下钻至来源记录。

ADM-006｜功能开关与紧急关闭 [P0]

适用角色：Platform Owner、SRE

需求：按环境、国家、Tenant、Provider 和模块控制 feature flag。

业务规则与校验：

- 开关变更 RBAC + MFA + reason + audit；高风险开关双人批准。

- Kill switch 可停止新结账／某 Provider／某国家／某费用，但不删除既有交易记录。

- flag 默认关闭，生产不可使用无审批默认开启策略。

验收标准：

- 紧急关闭在目标时间内生效并可验证。

ADM-007｜审计搜索与导出 [P0]

适用角色：Auditor、Security Admin

需求：按 actor、entity、action、time、tenant、request id 搜索审计事件。

业务规则与校验：

- 审计日志 append-only／防篡改存储，限制读取和导出；导出本身也审计。

- 敏感字段脱敏；不能通过审计搜索暴露密码、token 或完整支付卡数据。

验收标准：

- 审计覆盖登录、权限、商户审核、费率、账务、文件和配置修改。

20 国家准入、全球化、税务与消费者信息

本章是产品控制框架，不是法律意见或现行国家准入清单。任何市场正式开放前，必须取得该经营主体在该地经营、平台服务、消费者收费、税务、隐私和支付资金流的专业核查，并取得支付服务商对该具体平台模式的书面批准。

GEO-001｜国家／地区准入对象 [P0]

适用角色：Policy Manager

需求：建立 market policy，维度包括商户注册地、买家所在地、商户服务国家、商品类别、币种、支付方式和费用类型。

业务规则与校验：

- 不可仅用 IP geo 决定所有法律政策；收集必要的 buyer billing/residence context，定义冲突／无法判断处理。

- 每个市场状态 planned、reviewing、sandbox_only、limited_live、live、suspended、closed。

- 新市场 default closed；未知国家不得通过默认全局规则开放。

验收标准：

- 任意交易都能追踪其命中的市场政策版本。

GEO-002｜亚洲优先扩张计划 [P1]

适用角色：创始人、平台运营

需求：产品优先评估新加坡、香港、台湾；随后日本、韩国；再逐个评估东南亚市场。

业务规则与校验：

- 这一顺序是产品商业优先级，不表示任一市场已获法律或 Provider 批准。

- 印度、中国大陆及其他市场在完成专门主体、支付、外汇、税务与数据审查前保持关闭／研究状态。

- 新国家上线必须完成 launch checklist。

验收标准：

- 管理后台显示 market priority 与 legal/provider readiness，二者不可混为一个状态。

GEO-003｜商户准入与市场资格 [P0]

适用角色：商户、平台 Reviewer

需求：判断商户主体所在地、受益所有人／控制信息（仅在有依据时）、业务类别及 Provider eligibility。

业务规则与校验：

- GCOS approval、Provider KYB approval、法定经营资格分别记录。

- 不得鼓励借用他人主体、账户、地址或规避制裁／审核。

- 不能合法验证的信息不应被标记为已验证。

验收标准：

- 任一必要资格未通过即禁止 live交易。

GEO-004｜价格展示与费用披露政策 [P0]

适用角色：Policy Manager、商户、买家

需求：按市场配置含税价格、强制费用主价、费用分项、付款前提示、报价期限与语言。

业务规则与校验：

- Country policy 明确 headline_price_mode、mandatory_fee_included、disclosure_stage、tax_inclusion_mode 和 rounding。

- 在法律要求纳入主标价的情况下，可预先计算的强制费用必须在对应入口展示；不得只在最终 checkout 新增。

- 商品页／列表无法准确展示最终费用时必须展示合规提示和计算方式；不允许政策不明时结账。

- 平台服务费与 payment-method surcharge 是不同业务概念，系统必须分别建模。

验收标准：

- 买家从列表到支付每一步看到的价格符合该市场已批准策略。

GEO-005｜税费与税务职责 [P0]

适用角色：财务、税务顾问、商户

需求：明确 GCOS SaaS／平台服务收入税务与商户商品／服务税务的职责边界。

业务规则与校验：

- 保存税收类别、买卖双方地点、税率来源、计算时间、税额、tax id／凭据（仅适用时）。

- 平台是否为税务征收／代缴方、Merchant of Record 或 deemed supplier，必须逐市场由专业顾问确认；未确认不启用自动税收承诺。

- MVP 可支持外部确认的税额输入／静态 policy，但不能伪称完整全球税务引擎。

验收标准：

- 税务状态未知时阻止对应市场 live 或清晰转人工处理。

GEO-006｜语言、币种与时间本地化 [P1]

适用角色：访客、买家、商户

需求：支持可扩展 locale、currency registry、时区和多语言邮件。

业务规则与校验：

- 语言与币种可分别选择；语言不决定法律居住地。

- 价格以订单 currency snapshot 显示；不得按当前汇率重写历史金额。

- 汇率如需使用，记录来源、时间、报价、有效期限及费率；MVP 不默认提供货币兑换。

验收标准：

- 历史账单和订单语言／币种稳定可追溯。

21 核心数据模型、关系与数据治理

以下为逻辑实体清单，不取代正式 ERD、迁移文件和数据库约束。架构阶段必须补出字段类型、nullable、unique、foreign key、索引、RLS policy、删除策略与迁移顺序。所有业务实体使用稳定 UUID／ULID；时间使用 UTC。

| 领域 | 核心实体 | 关键关系与约束 |
| --- | --- | --- |
| 身份 | User、UserEmail、Session、MFAFactor、RecoveryCode、ConsentRecord | User 统一身份；邮箱唯一；Session 可撤销；同意记录版本化 |
| 多租户 | Tenant、TenantMember、Role、Permission、Invitation、TenantStatusHistory | Tenant 是数据隔离根；membership 关联 User；不能依赖客户端 tenant_id |
| 商户审核 | MerchantProfile、KYBCase、KYBDocument、ReviewDecision、RiskCase | GCOS 审核与 Provider onboarding 分开；敏感文档私有存储 |
| 店铺 | Store、StoreDomain、StorePage、PageVersion、Theme、TemplateSchema | Domain active 唯一映射；页面发布不可变版本 |
| 目录 | Category、Product、ProductVersion、ProductOption、FormSchema、InventoryReservation | 商品版本不可变；Published product 必须对应 active Store |
| 买家 | BuyerProfile、BuyerAddress（按需）、BuyerConsent | 最小化收集；订单保存必要买家快照 |
| 交易 | Cart、Quote、QuoteLine、Order、OrderItem、OrderEvent、OrderMessage | Quote 可过期；Order 保存报价／产品／条款快照 |
| 费用 | FeePolicy、FeePolicyVersion、FeeEvaluation、FeeLine、MerchantAgreement | 费率版本有效期不可重叠冲突；订单引用快照 |
| 支付 | Provider、ProviderCapability、ProviderAccountRef、PaymentIntent、ProviderEvent、Refund、Dispute | Provider Event id 唯一；支付事实来源保留；不存完整卡数据 |
| 账务 | LedgerEvent、LedgerEntry、ReconciliationBatch、ReconciliationCase、FinanceApproval | 分录不可变且借贷平衡；差异与审批独立 |
| 订阅资源 | Plan、PlanVersion、Entitlement、Subscription、Invoice、UsageEvent、UsageAggregate | 用量事件不可变；套餐权益有生效时间 |
| 文件 | FileObject、FileVersion、UploadSession、ScanResult、Delivery、DownloadGrant | 私有存储；tenant scope；扫描通过后使用 |
| 通知支持 | NotificationTemplate、OutboxEvent、EmailDelivery、NotificationPreference、SupportTicket | 发送与业务事务解耦；客户可见内容与内部备注分离 |
| 政策治理 | CountryPolicy、PolicyVersion、LegalEvidence、ProviderApproval、FeatureFlag | 未批准默认关闭；变更双人审批 |
| 审计运维 | AuditLog、RequestLogRef、Incident、Deployment、RetentionJob | 审计 append-only；避免保留秘密和敏感 payload |

21.1 数据约束和索引最低要求

- 所有 Tenant owned 表必须包含 tenant_id，或通过明确、不可绕过的父实体关联到 tenant；高风险场景同时建立复合唯一键，例如 (tenant_id, id)。

- 所有外键必须在数据库层约束；关键状态字段使用枚举／受控字典，并由应用状态机校验转移。

- 关键唯一性：User 规范化 email、Store slug、active hostname、Provider event id、Idempotency key scope、invoice number、外部 Provider reference（按 Provider/账户 scope）。

- 查询索引至少覆盖 tenant_id + created_at、tenant_id + status + created_at、order_id、provider reference、external event id；以真实查询计划调整。

- 金额字段保存 currency、金额精度与单位；不可将不同币种直接加总。原始交易金额与展示转换金额分开。

- 数据删除遵循软删除／保留策略；财务事件、订单、合同证据和争议事实不能因用户删除请求而直接抹除。

21.2 事务、并发与数据一致性

- 订单创建、Quote 消费、库存／名额预留和 Outbox 事件必须在一致性边界内完成；失败整体回滚。

- 支付 webhook 异步处理采用 at-least-once + 幂等消费模型；不得假设 exactly-once。

- 跨服务模块事件使用 transactional outbox/inbox 或等效可靠机制，包含 event id、schema version、occurred_at、tenant_id、correlation_id。

- 状态异步投影允许短暂延迟，但关键支付验证和授权决策必须读取权威数据，不依赖陈旧缓存。

- 数据库迁移采用向前兼容的 expand/contract 方式；先加字段／双读写，再回填和移除，不对线上数据执行未经演练的破坏性迁移。

22 API、Webhook 与系统集成契约

| 规则 | 要求 |
| --- | --- |
| Base path | 统一 /api/v1；REST JSON；OpenAPI 作为可审查的唯一 API 契约 |
| 认证 | 安全 Cookie session 或经安全设计的 token；后台与商户 API 强制服务端授权 |
| Tenant context | 由认证主体的 active membership 解析；不信任客户端提交 tenant_id |
| 幂等 | 会创建交易／账单／退款等副作用的 POST 必须支持 Idempotency-Key 和 scope |
| 关联追踪 | 每次请求有 request_id、trace_id、actor、tenant（如适用）；对外暴露安全的 correlation id |
| 错误 | 统一 code、message、field_errors、request_id、retryable；不得回传 stack trace／Provider secret |
| 分页 | cursor-based pagination；稳定排序；限制 page size；避免任意 offset 深分页 |
| 时间 | RFC 3339 UTC；服务器时间为判定权威；前端本地化仅用于展示 |
| 金额 | amount_minor 或精确 Decimal + currency；不接受客户端最终应付金额为权威值 |
| 版本 | API v1 内保持兼容；不兼容改动新版本并发布 deprecation 时间表 |
| 限流 | 按 IP、User、Tenant、endpoint、风险行为分层；敏感接口严格限速 |
| 超时重试 | Provider 与外部依赖设置 connect/read timeout、退避重试、熔断和人工恢复 |

22.1 最低 API 模块清单

| 模块 | 主要资源与操作（示意，最终以 OpenAPI 为准） |
| --- | --- |
| Auth | POST /auth/register、/verify、/login、/logout、/password/reset；GET /me；MFA 管理 |
| Tenant | POST /tenants、/invites；GET /tenants/current/members；成员和角色管理 |
| Merchant review | POST /merchant-applications；GET／POST /admin/merchant-reviews/{id} |
| Store | GET／POST /stores；POST /stores/{id}/publish；domain verification endpoints |
| Catalog | CRUD /products；POST /products/{id}/publish；category、form schema |
| Buyer | GET /stores/{slug}/catalog；buyer profile、orders |
| Checkout | POST /quotes；POST /orders；GET /orders/{id}；POST /orders/{id}/cancel |
| Payment | POST /payment-intents；GET /payment-intents/{id}；POST /refunds；Provider webhook ingress |
| Fulfillment | POST /orders/{id}/deliveries；POST /deliveries/{id}/acknowledge；download grants |
| Fees | POST /admin/fee-policies；POST /admin/fee-policies/{id}/simulate；approval/publish |
| Finance | GET ledger/entries、reconciliation batches/cases、finance approvals |
| Subscription | plans、subscriptions、invoices、usage/aggregates |
| Admin/CMS | merchants、markets、provider capabilities、feature flags、content publication |
| Files | POST /uploads; POST /uploads/{id}/complete; POST /files/{id}/download-grants |

22.2 Quote API 示例

以下是内部契约示意，不是支付服务商 API，也不应直接作为最终字段实现。最终 Quote 由服务器计算后返回。

POST /api/v1/quotes
Idempotency-Key: 8f...
{
  "store_id": "uuid",
  "items": [{"product_id":"uuid","quantity":1,"options":{}}],
  "buyer_context": {"country":"SG","locale":"en-SG"},
  "currency": "SGD",
  "promotion_code": null
}

200 OK
{
  "quote_id":"uuid", "expires_at":"2026-11-21T12:30:00Z",
  "currency":"SGD",
  "items_subtotal_minor":10000,
  "discount_total_minor":0,
  "tax_total_minor":0,
  "shipping_total_minor":0,
  "buyer_platform_fee_minor":250,
  "other_mandatory_fee_minor":0,
  "grand_total_minor":10250,
  "headline_price_mode":"INCLUSIVE_OF_MANDATORY_FEES",
  "fee_policy_version":"uuid",
  "lines":[...], "policy_trace_id":"uuid"
}

22.3 统一错误模型

{
  "error": {
    "code": "QUOTE_EXPIRED",
    "message": "报价已过期，请重新获取报价。",
    "field_errors": [],
    "request_id": "req_...",
    "retryable": false
  }
}

- 业务错误使用稳定 machine-readable code；HTTP status 与错误码映射写入 OpenAPI。

- 内部异常与外部 Provider 错误分开；外部原始错误在受限日志中脱敏保存，不直接透传买家。

22.4 Webhook 通用处理契约

1. 接收原始请求并记录来源、收件时间和 request id；在验证前不信任 payload。

1. 根据 Provider 官方文档验证签名、时间窗和重放保护；验证失败记录安全事件并拒绝。

1. 按 external event id 做唯一插入；重复时返回已处理／已接收，不重复副作用。

1. 在持久化后快速应答，业务处理交由队列；处理失败按可重试／不可重试分类，进入 dead-letter。

1. 更新状态前检查现有状态、Provider version／retrieval result、金额和币种；事件乱序时查询权威状态。

1. 每个事件处理结果与失败原因可审计；支持受控重放，不直接编辑事件记录。

23 安全、隐私、风险与合规工程

| 提示｜此章节定义技术控制基线，不代表 GCOS 已通过认证，也不构成法律／安全合规认证。上线前必须安排独立安全评估、隐私评估及各经营市场的专业法律意见。 |
| --- |

SEC-001｜安全开发生命周期 [P0]

适用角色：全体开发、Security Admin

需求：所有改动经过 threat modeling、code review、自动扫描、测试与变更审批。

业务规则与校验：

- 依赖锁文件和自动漏洞扫描；高危／严重漏洞不得带入 production。

- Secret scanning、SAST、容器扫描、IaC scanning 集成 CI。

- 上线前对高风险 API、文件、支付和 tenant boundary 做 DAST／渗透测试。

- 所有安全缺陷有 severity、owner、due date、修复证据。

验收标准：

- release pipeline 对未豁免严重问题 fail。

SEC-002｜认证和授权防护 [P0]

适用角色：所有用户、系统

需求：防止弱认证、IDOR、权限提升和会话劫持。

业务规则与校验：

- 密码策略和异常登录检测；管理员、财务、政策角色强制 MFA。

- 服务端 RBAC + resource ownership + tenant context；默认拒绝。

- 关键动作 re-authentication；权限变更撤销相关 session/cache。

- CSRF、XSS、CORS、CSP、clickjacking、open redirect 按 threat model 防护。

验收标准：

- 越权、伪造身份、跨租户读取和写入测试全部通过。

SEC-003｜输入、输出与网络安全 [P0]

适用角色：全部服务

需求：防止注入、SSRF、恶意上传和 API 滥用。

业务规则与校验：

- 参数化查询；服务端 schema validation；输出编码；安全 HTTP headers。

- 服务端请求外部 URL 限制协议、DNS/IP、重定向和私有网段，防 SSRF。

- 后台管理、认证、报价、登录、下载和 webhook 各自限流。

- 生产数据库不直接暴露公网；网络分区和最小端口开放。

验收标准：

- 自动化安全测试与渗透测试无未处理严重缺陷。

SEC-004｜密钥、加密与敏感资料 [P0]

适用角色：系统管理员、平台安全

需求：保护凭证、个人资料、商户审核文件和业务秘密。

业务规则与校验：

- 传输使用 TLS；静态数据和备份加密，密钥与数据分离托管。

- 密码用抗暴力哈希；PII／KYC 视敏感级别加密或 tokenization。

- 密钥轮换、访问审计、泄露撤销和恢复流程定义。

- 支付卡数据尽量完全由 Provider 托管组件处理；GCOS 不存 CVV／完整 PAN，除非经过专门 PCI 评估与授权。

验收标准：

- 仓库、客户端 bundle、日志及备份抽查无明文密钥。

SEC-005｜审计、防篡改与安全监控 [P0]

适用角色：安全团队、审计员

需求：记录身份、授权、配置、交易、财务、文件及管理员操作。

业务规则与校验：

- 审计日志 append-only／WORM 或等效防篡改策略；访问和导出审计。

- 日志字段包括 actor、action、entity、timestamp、request id、result、reason；不包含密码、token、签名 URL、完整支付卡数据。

- 高风险事件接入 SIEM／告警：管理员异常登录、MFA 变更、tenant 越权、Webhook 验签失败、密钥泄露和账务差异。

验收标准：

- 审计覆盖率通过事件清单抽样验证。

SEC-006｜隐私与数据主体权利 [P0]

适用角色：隐私管理员、用户

需求：管理隐私告知、处理目的、最小化、访问／更正／导出／删除请求和数据主体请求期限。

业务规则与校验：

- 每项数据列明 purpose、legal basis（经法律确认）、retention、recipient、transfer location。

- Consent 与其他处理依据分开；撤回同意不能破坏法定保存义务。

- 跨境传输、第三方处理商、cookie／analytics 等按市场审查。

- 隐私请求有身份验证、范围、例外、审批、执行和审计。

验收标准：

- 可从数据目录追踪用户信息位置和保留依据。

SEC-007｜风险管理与滥用防护 [P1]

适用角色：平台风险、商户、系统

需求：检测欺诈注册、撞库、盗卡攻击、异常购买、恶意文件、刷量及商户异常活动。

业务规则与校验：

- 规则引擎先从可解释规则起步；风险分数不作为唯一自动封禁依据。

- 风险 action 包括 step-up、限流、人工 review、暂停交易；保存 reason code。

- 不得用用户国籍／敏感属性做不当自动决策；具体风险特征经法律和公平性审查。

验收标准：

- 风险事件可申诉、复核、解除且保留证据。

24 非功能需求、性能、可用性与可访问性

| 类别 | 初始目标／要求 | 验证方法 |
| --- | --- | --- |
| 可用性 | MVP 初始目标 99.5% 月度业务 API availability；正式目标按架构和预算重新批准 | APM uptime probe、排除／纳入窗口定义 |
| 性能 | 一般读 API P95 < 500ms；写 API P95 < 800ms（不含外部 Provider 等待）；P99 单独监控 | 生产等效负载测试、APM tracing |
| 容量 | 初始基线 100 concurrent users、约 50 requests/sec；以真实业务模型压测，不是长期上限 | k6／等效压测、CPU/DB/queue 监控 |
| 扩展性 | Web、API、Worker 可独立水平扩容；数据库按连接池和查询计划扩容 | 容量测试、故障演练 |
| 一致性 | 订单、金额、支付授权及账务事实强约束；搜索／看板可最终一致 | 并发、事件重放和故障测试 |
| 可恢复性 | 建议初始 RPO ≤ 15 min、RTO ≤ 4h；须以云服务能力和成本确认 | 备份恢复演练并记录实际结果 |
| 备份 | 每日加密备份、建议 30 天保留；关键数据库支持 PITR；配置与密钥独立备份 | 恢复抽测、备份完整性检查 |
| 可访问性 | 目标 WCAG 2.2 AA；键盘操作、焦点、对比度、表单错误标签、屏幕阅读器 | 自动检测 + 人工辅助技术测试 |
| 兼容性 | 支持当前及上一主要版本 Chrome、Edge、Safari、Firefox；移动优先响应式 | 浏览器矩阵 E2E |
| 国际化 | Unicode、RTL 预留、可扩展 locale；日期／数字／币种格式正确 | 多语言回归和伪本地化测试 |
| 维护性 | 模块边界、类型检查、代码 review、迁移策略、API 文档和 runbook | CI quality gate、文档检查 |
| 可观测性 | structured logs、metrics、distributed tracing、audit events、business events | 仪表板与告警演练 |

上表性能与恢复数字是首轮工程预算目标，必须在选定云服务商、区域、数据库层级、对象存储与预算后由技术负责人确认。不得仅凭开发环境测试宣称生产 SLA。

25 云端部署、环境隔离与 CI/CD

25.1 环境定义

| 环境 | 目的 | 数据与凭证规则 |
| --- | --- | --- |
| local | 开发者本地运行与单元测试 | 使用假数据和 Mock Provider；不得导入生产 PII／支付数据 |
| CI | 每次 PR 自动构建、静态检查、测试和安全扫描 | 一次性测试数据库；无生产 Secret |
| staging | 生产拓扑近似的集成与验收 | 独立 Provider sandbox（获批后）、独立数据库、脱敏／合成数据 |
| production | 正式服务 | 仅批准的市场、商户和 Provider capability；Secret Manager；最小权限 |

25.2 部署架构最低要求

- Web、API、Worker 独立运行单元；允许模块化单体先共用代码仓库，但不得由浏览器直接访问数据库。

- PostgreSQL 私有网络部署，TLS、加密、连接池、PITR 和自动备份；迁移在发布前受控执行。

- Redis 用于缓存／队列，不作为唯一业务事实来源；关键 Outbox 事件必须持久化。

- S3 兼容文件存储 private by default，生命周期规则、版本／删除策略与备份策略明确。

- CDN 仅缓存安全的公开静态资源；绝不缓存用户私有订单、管理页面、下载授权和敏感 API 响应。

- 域名、DNS、TLS、WAF／rate limiting、secret manager、日志／APM 和状态页均纳入运维清单。

25.3 CI/CD 流程

1. 开发分支提交 PR；必须通过 lint、type check、unit test、integration test、SAST、dependency scan、secret scan 和 build。

1. QA 验证 staging，运行数据库迁移向前兼容检查、E2E smoke 和支付异常测试。

1. 生产发布由授权人员审批；生产部署需要可追踪 release id、commit SHA、migration version 和配置版本。

1. 采用 rolling／blue-green／canary 中经平台支持的发布方式；新版本异常时可回滚应用。

1. 数据库迁移不能简单自动 down；必须提供备份、兼容方案和数据恢复计划。

1. 发布后自动 smoke test、业务指标检查和错误率监控；触发阈值时暂停 rollout／回滚。

25.4 生产发布权限

- 开发者默认无生产数据库写权限；紧急访问限时、审批、MFA 并审计。

- 生产配置和费率变更通过双人审批，不允许直接在数据库手工修改业务记录。

- 部署 Secret 与运行 Secret 分离；前端只可暴露明确公开变量。

26 监控、事故响应、备份与灾难恢复

OPS-001｜应用与基础设施监控 [P0]

适用角色：SRE、平台运营

需求：监控错误率、延迟、吞吐、数据库连接、队列堆积、存储、CPU、内存、邮件失败和 Provider 故障。

业务规则与校验：

- 所有服务有 health/readiness/liveness；健康检查不可泄露 Secret。

- 日志结构化并关联 trace/request id；生产日志级别和采样策略可控。

- 告警按 SLO 和业务影响设置，防止无意义噪声。

验收标准：

- 故障能定位到服务、版本、依赖和影响范围。

OPS-002｜关键业务告警 [P0]

适用角色：SRE、财务、风险

需求：支付 webhook 验证失败／积压、支付状态未知、退款失败、对账差异、异常管理员操作、扫描失败和队列 DLQ 触发告警。

业务规则与校验：

- 告警需包含 severity、tenant／market（安全脱敏）、owner、runbook 链接和关联 ID。

- 资金异常或跨租户泄露作为最高优先级事件。

验收标准：

- 演练事件能触发对应值班通知和升级。

OPS-003｜事故管理 [P0]

适用角色：Incident Commander、SRE

需求：定义 SEV-1 至 SEV-4 事故、负责人、通信、止损、恢复和复盘流程。

业务规则与校验：

- SEV-1 包含疑似资金损失、跨租户数据泄露、Provider 凭证泄露、大面积交易不可用。

- 先使用 kill switch 限制新增风险，再保全日志与证据。

- 事后形成 timeline、root cause、用户影响、修复任务和复发预防。

验收标准：

- 重大事故有复盘和行动项追踪。

OPS-004｜备份和恢复演练 [P0]

适用角色：SRE、数据库管理员

需求：备份数据库、必要对象元数据、配置、基础设施定义和加密密钥恢复材料。

业务规则与校验：

- 每日加密备份；数据库 PITR 能力按托管服务方案确认。

- 建议备份保留 30 天，重要归档及法律保留另行配置。

- 每季度至少一次全流程恢复演练；记录实际 RPO、RTO 和差异。

- 备份访问与生产访问分离，防止攻击者同时删除主库和备份。

验收标准：

- 抽样可成功恢复数据库和关键文件 metadata。

OPS-005｜灾备与服务连续性 [P1]

适用角色：Platform Owner、SRE

需求：建立数据库故障、云区域故障、Provider 中断、域名／证书问题和文件存储异常 runbook。

业务规则与校验：

- RTO/RPO 是正式批准指标；未完成恢复演练不得对外承诺。

- Provider 中断时可关闭新支付，保留订单查看、已有交付与客服能力（按安全状态）。

- 恢复后执行事件补拉、账务对账和状态一致性检查。

验收标准：

- 故障恢复后无重复支付、订单丢失或未核对金额。

OPS-006｜容量与成本管理 [P1]

适用角色：SRE、财务

需求：跟踪每商户存储、带宽、队列、数据库和云服务成本。

业务规则与校验：

- 设预算告警、容量阈值和扩容流程；不因成本保护删除业务记录。

- 套餐资源费的计量逻辑与云账单成本核算分开，定期复核毛利。

验收标准：

- 成本报告与平台资源计量可以对照解释。

27 分析、报表与平台经营指标

AN-001｜业务事件分析 [P1]

适用角色：产品、平台运营

需求：跟踪匿名化或假名化的漏斗事件：store_view、product_view、quote_created、checkout_started、order_created、payment_result、delivery_completed。

业务规则与校验：

- 不在 analytics event 发送邮箱、文件内容、支付卡数据、自由文本需求或 KYC 信息。

- 事件 schema 版本化；用户 consent／地区政策影响采集。

- 核心交易数字以业务数据库／财务事实为权威，不依赖埋点统计。

验收标准：

- 漏斗指标与后台订单数能够解释差异。

AN-002｜商户经营报表 [P1]

适用角色：商户 Owner、Finance

需求：展示订单量、销售额、退款、已交付订单、平台费用、订阅费和资源用量。

业务规则与校验：

- GMV、商户收入、GCOS 平台收入和 Provider settlement 分开展示。

- 收入定义、税额、折扣、退款时间口径和时区明确。

- 商户仅看本 Tenant 数据。

验收标准：

- 报表支持按日／月、商品和订单状态筛选，可下钻原始记录。

AN-003｜平台运营报表 [P1]

适用角色：平台 Owner、财务、运营

需求：汇总注册商户、活跃店铺、订单、支付成功率、费用收入、退款／拒付、用量和市场状态。

业务规则与校验：

- 不得把买家支付总额作为 GCOS 收入；必须显示报表口径。

- 多币种不得无 FX 规则直接合计；若折算展示必须记录 rate source/date。

- 高风险运营指标有数据权限和导出审计。

验收标准：

- 平台经营报表与财务对账口径一致或明确标记差异。

28 QA、测试策略与验收标准

28.1 测试金字塔

| 测试类型 | 覆盖范围 | 要求 |
| --- | --- | --- |
| Unit | 金额计算、费率匹配、状态机、权限 policy、税费展示模式、数据校验 | 核心领域逻辑覆盖率建议 ≥ 80%；关键金额／状态分支接近全覆盖 |
| Integration | 数据库约束、RLS、事务、Outbox、队列、对象存储、Provider Adapter | 使用真实 PostgreSQL 测试，不只用 mock DB |
| Contract | REST/OpenAPI、Provider Adapter、Webhook schema | Consumer/provider contract 与版本兼容检查 |
| E2E | 注册→审核→建店→上架→Quote→下单→Mock 支付→交付→验收→售后 | 使用浏览器自动化；桌面和移动视口 |
| Security | 租户隔离、IDOR、权限提升、CSRF、XSS、SSRF、上传、密钥、rate limit | 关键接口安全测试与独立渗透测试 |
| Resilience | Provider timeout、队列暂停、数据库重连、邮件故障、重复／乱序 webhook | 验证降级、恢复和幂等 |
| Performance | 并发结账、商户列表、商品搜索、后台报表、下载 grant | 验证目标并记录硬件／数据规模 |
| Accessibility / i18n | 键盘、屏幕阅读器、对比度、多语言、长文本、币种和日期 | 自动 + 人工测试；不得用纯自动扫描代替 |

28.2 必须覆盖的端到端场景

- 新商户申请、补件、通过 GCOS 审核，但 Provider 尚未批准；必须能建草稿店铺，但不得创建真实支付。

- 商户 A 与 B 并存，交叉修改 URL、ID、Header、缓存 key 和文件 key，任何跨租户访问均失败。

- 买家创建 Quote 后商户更改价格／套餐／商品状态；旧 Quote 依有效期和 policy 规则处理，不静默改价。

- 买家重复点击结账、网络重试、浏览器刷新；不能出现重复订单或重复支付。

- Mock Provider 支付成功回调重复、乱序、迟到、金额不匹配、Webhook 验签失败；状态正确且不重复履约。

- 支付成功但交付文件扫描失败／文件不存在；订单进入待处理且不能下载。

- 部分退款、多次部分退款、全额退款、退款失败、重复退款请求及退款与拒付并发。

- 商户暂停、店铺域名证书失效、商品下架时，已有订单和买家售后仍按规则可访问。

- 买家服务费与商户抽成同时存在；列表价、详情页、Quote、订单快照、商户账单和财务账本逐项一致。

- 国家政策关闭买家服务费，但仍允许其他已批准业务；系统不错误套用其他市场政策。

- 订阅逾期、套餐降级、资源超额；权益一致且不删除已购商品或订单交付。

- 备份恢复后订单、支付事件、账务和文件引用一致；执行对账补偿流程。

28.3 缺陷等级与上线标准

| 严重程度 | 示例 | 发布处理 |
| --- | --- | --- |
| Critical / P0 | 跨租户数据泄露、错误扣款／重复收费、未经授权资金流、敏感密钥泄漏、账务无法核对 | 阻断上线；修复并复测 |
| High / P1 | 核心交易流程不可用、退款错误、文件越权、权限绕过、数据丢失风险 | 阻断对应功能／市场上线；须负责人书面接受例外 |
| Medium / P2 | 非关键流程异常、局部显示问题、报表延迟 | 有修复期限和 workaround，产品负责人审批 |
| Low / P3 | 轻微样式、文案或低影响体验问题 | 记录 backlog，不影响核心安全／交易 |

29 交付阶段、MVP 范围与生产 Go／No-Go

| 阶段 | 交付范围 | 退出条件 |
| --- | --- | --- |
| M0 产品与架构基线 | PRD traceability、架构、ERD、权限、OpenAPI、Threat model、决策记录 | 创始人批准核心商业规则；高风险外部依赖已列明 |
| M1 工程底座 | Monorepo、CI、Docker local、PostgreSQL、Redis、日志、迁移、测试基线 | 一键本地启动；CI 绿灯；无 Secret 泄露 |
| M2 身份与多租户 | 注册、MFA、Tenant、membership、RBAC、RLS、审核基础 | 跨 Tenant 全部安全测试通过 |
| M3 店铺与商品 | 商户工作台、模板页面、域名、商品／委托表单、文件上传扫描 | 商户可建店、上架；未扫描文件无法发布 |
| M4 买家与订单 | 店铺浏览、Quote、价格展示、购物车、下单、订单状态 | 完整订单快照与价格一致性测试通过 |
| M5 Mock 支付与费率 | 四类费用、费率 policy、Mock payment、webhook、refund、ledger、reconciliation | 所有异常支付和费用回归通过；明确非真实资金 |
| M6 履约与客户运营 | 交付、下载授权、订单验收、售后、邮件、客服工单 | 买家能安全收到交付；客服和审计流程可运作 |
| M7 平台管理与全球政策 | CMS、商户／政策／Provider 管理台、市场 allowlist、用量报表 | 管理台角色权限和政策审批可追溯 |
| M8 试点 staging | 生产等效部署、监控、备份、事故演练、商户 UAT、安全测试 | 所有 P0/P1 缺陷清零；UAT 签字；恢复演练通过 |
| M9 Provider 审批与集成（条件阶段） | 依据书面批准和官方 API 文档实现真实 Provider Adapter | 逐市场／逐产品能力通过 contract test 与法律财务签字；否则保持 Mock |
| M10 受控 live pilot | 仅一个已批准市场、一组通过审核商户、限额／人工监控 | 财务对账、退款、拒付及客服流程在真实交易下验证 |
| M11 市场扩张 | 逐国家扩展、更多支付方式和语言 | 每个国家单独完成 market launch checklist |
| M12 规模化 | 容量、自动化运营、套餐、资源计量、可观测性增强 | SLO、成本和运营成熟度达到已批准目标 |

29.1 正式生产 Go／No-Go 必备清单

- ☐ 经营主体、签约主体、控制人／受益所有人、董事或授权签署人及责任边界已经核实，签约资格有效。

- ☐ 各上线市场的消费者收费、平台／商户交易关系、税务、隐私、数据跨境、电子商务和争议规则获得专业法律／税务确认，并归档意见及适用范围。

- ☐ 支付服务商书面批准 GCOS 具体平台商业模式、商户入驻方式、资金流、平台费用收取／分配、结算、退款、拒付、储备金与负余额处理；官方 API 与合同 capability 完整映射。

- ☐ 若没有获批的第三方资金分配／结算模式，不以 GCOS 普通账户代收商户本金；真实交易保持关闭。

- ☐ 商户合同、买家条款、隐私政策、退款政策、价格披露、数字交付许可、商户知识产权授权和受限商品政策经律师审阅并有版本。

- ☐ 数据处理协议、分包商清单、跨境数据传输和用户请求处理流程可执行。

- ☐ 身份、tenant isolation、RBAC、MFA、密钥管理、文件扫描、Webhook 验签及安全测试通过；没有未豁免 Critical／High 缺陷。

- ☐ 所有关键 E2E、对账、退款、拒付、重复／迟到 webhook 和备份恢复测试通过。

- ☐ 监控、告警、值班、客服、事故响应、SLA 与 Provider escalation contact 准备就绪。

- ☐ 真实商户 UAT、财务 reconciliation、上线资金限额、紧急 kill switch 和回滚方案已签署。

- ☐ 正式上线国家、商户范围、币种、产品类型和支付方式被逐项 allowlist；未批准项默认关闭。

| 提示｜生产上线是 Go／No-Go 审批，不是工程师部署成功。任何一项涉及经营资格、消费者收费、真实资金流或安全关键控制未通过，都必须保持相关市场／真实支付功能关闭。 |
| --- |

30 重大风险、明确不做事项与创始人待决策

30.1 重大风险清单

| 风险 | 影响 | 控制与责任 |
| --- | --- | --- |
| 平台角色与资金流未获 Provider 批准 | 可能被认定为未经许可的资金处理／聚合；资金被冻结或终止合作 | 创始人 + 法律 + Provider：书面确认平台模式；未获批只 Mock |
| 买家服务费各地定性不同 | 消费者投诉、价格披露或支付 surcharge 违规风险 | Legal/Policy：按市场／订单／付款方式审查；country policy default off |
| 多租户隔离缺陷 | 跨商户商业秘密、客户数据和文件泄露 | Tech/Security：RLS、后端授权、独立渗透测试 |
| Webhook 重复／乱序／迟到 | 重复交付、重复退款或错误订单状态 | Backend：事件幂等、outbox/inbox、Provider retrieve reconciliation |
| 账务与资金状态混淆 | 商户误认平台账本为可提余额；财务错报 | Finance：显示 Provider 报告状态；禁止 merchant wallet 表述 |
| 未成年创始人签约／控制资格 | 签约和支付服务商尽调不通过，责任不清 | 创始人及监护／合法代表、律师：确认合规主体和真实控制关系 |
| 跨境数据与税务复杂 | 市场不能上线或需要额外主体／代表 | Legal/Tax：逐市场审查，不宣称全球自动合规 |
| 文件恶意内容／侵权交付 | 安全感染、版权纠纷和平台责任 | Security/Trust：扫描、下架、投诉、证据保存和处理流程 |
| AI 生成代码质量不足 | 隐蔽权限错误、测试不足、债务快速累积 | AI 使用治理：代码 review、测试、架构决策和人工验收 |

30.2 明确不在 MVP 范围

- 不建设广告系统、广告位、广告竞价、广告推荐或广告收入模块。

- 不默认成为 Merchant of Record；不默认承担商户商品履约、税务主体或资金托管角色。

- 不以 GCOS 普通商户账户收取第三方商户全部货款，再由平台自行提现／转账。

- 不提供可随意充值、提现、转账的 GCOS 商户钱包或储值余额。

- 不在支付服务商书面批准前进行真实平台分账或真实商户收款。

- 不导入任意 HTML/ZIP/JavaScript 插件作为商户网站模板；MVP 仅 schema-driven 组件。

- 不做实体商品仓储、物流、复杂多商户购物车和多供应商拆单。

- 不宣称全球税务、隐私、消费者保护或支付规则已由单一配置自动覆盖。

- 不在未经评估时引入复杂微服务、区块链、自动做市、跨境钱包或自主换汇。

30.3 待创始人最终确认的产品决策

| 决策项 | 建议初始默认 | 确认前的系统行为 |
| --- | --- | --- |
| MVP 商品类型 | 数字商品 + 数字委托服务；单商户一单 | 实体商品／多商户订单关闭 |
| 买家注册 | 可评估 guest checkout，但交付下载必须可靠身份验证 | 按市场 feature flag 控制 |
| 币种策略 | MVP 每个商品一个销售币种，先选定受支持币种白名单 | 不自动换汇、不混币结账 |
| 买家平台服务费费率 | 由市场／套餐／订单类型 policy 配置；未批准市场为 0／禁用 | 上线费率必须由创始人和法律／Provider 审核 |
| 商户抽成基数 | 建议按商品／服务小计扣除卖家折扣，不含税、物流、买家服务费和支付成本 | 需写入商户协议并确认 Provider 可行性 |
| 退款策略 | 各国家、订单类型及履约阶段分别配置 | 无审核政策不自动宣称不可退／可退 |
| 自动完成期限 | MVP 可关闭，先由买家手动确认／运营处理 | 在合同和当地法律审查前不自动完成 |
| 商户套餐与价格 | 功能结构先建，正式价格由创始人批准 | Enterprise 个别合约审批 |
| 资源超额 | 先计量和提醒，不自动扣费 | 正式单价和用户授权完成后才收费 |
| 亚洲首发市场 | 新加坡、香港、台湾作为优先评估候选 | 每个市场通过 Legal + Provider + Tax Gate 后才 live |
| 支付 Provider | 保留抽象接口，Mock first | 无书面批准不启用真实平台交易 |
| 签约和控制主体 | 需由具备法律资格的实体及授权代表处理 | 不得使用不真实／借用主体资料 |

附录 A：关键状态机

A1 订单状态

| 当前状态 | 允许转移 | 触发条件／副作用 |
| --- | --- | --- |
| draft | pending_payment、cancelled | Quote 校验通过，原子创建订单 |
| pending_payment | payment_processing、paid、cancelled、expired、late_payment_review | 支付开始／Provider success／用户取消／过期／迟到成功 |
| payment_processing | paid、pending_payment、cancelled、late_payment_review | Provider 成功／失败／确认取消／状态不确定 |
| paid | in_fulfillment、refunded、partially_refunded、disputed | 允许履约；退款或争议事件单独更新子状态 |
| in_fulfillment | delivered、partially_refunded、refunded、disputed | 商户提交交付／售后／拒付 |
| delivered | completed、partially_refunded、refunded、disputed | 买家验收／按批准策略自动完成／售后 |
| completed | partially_refunded、refunded、disputed | 完成后仍可能退款／拒付 |
| cancelled / expired | late_payment_review | 付款迟到成功时转人工，不静默丢弃 |
| late_payment_review | paid、refunded、cancelled | 财务／支持确认履约或退款方案 |
| partially_refunded | refunded、disputed、completed（视履约事实） | 累计退款达到可退总额或其余流程完成 |

A2 支付、退款与其他状态

| 对象 | 状态集合（最低要求） | 说明 |
| --- | --- | --- |
| Payment Intent | created、requires_action、processing、succeeded、failed、cancelled、expired、partially_refunded、refunded、disputed、unknown_review | 支付以 Provider 已验证事件为事实；unknown_review 禁止履约 |
| Refund | requested、pending_approval、submitted、processing、succeeded、failed、rejected、cancelled | submitted 不等于 succeeded；每次部分退款有独立 reference |
| Merchant/Tenant | draft、pending_review、active、limited、suspended、closed | GCOS 审核、Provider onboarding 和法规资格分别记录 |
| Product | draft、pending_review、published、unpublished、rejected、archived | 只有 published 且商户／店铺 active 可购买 |
| Country Policy | planned、reviewing、sandbox_only、limited_live、live、suspended、closed | 缺 Legal／Provider 证据不能 live |
| Subscription | incomplete、trialing（如启用）、active、past_due、paused、cancel_at_period_end、cancelled、expired | 权益按 subscription + entitlement 状态决定 |
| File | initiated、uploaded_quarantine、scanning、clean、blocked、manual_review、deleted、legal_hold | 下载仅 clean 且授权有效；legal_hold 防自动删除 |

附录 B：领域事件清单与幂等策略

| 事件族 | 事件示例 | 处理约束 |
| --- | --- | --- |
| Identity | user.registered、email.verified、session.revoked、mfa.changed | 事件含 actor；账户安全事件告警；敏感 token 不入事件 |
| Tenant | tenant.created、member.invited、member.role_changed、tenant.suspended | 角色变更审计；通知异步可靠投递 |
| Merchant Review | merchant.submitted、review.requested_info、merchant.approved、provider_account.enabled | GCOS 和 Provider 状态分离 |
| Store/Catalog | store.published、product.published、product.unpublished、product.versioned | 公开缓存按版本 purge；历史订单快照不变 |
| Quote/Order | quote.created、quote.expired、order.created、order.cancelled、order.late_payment_detected | Idempotency-Key；库存 reservation 原子处理 |
| Payment | payment.created、payment.requires_action、payment.succeeded、payment.failed、payment.unknown | Provider event id 去重；金额币种核验；不能仅靠浏览器回跳 |
| Refund/Dispute | refund.requested、refund.succeeded、refund.failed、dispute.opened、dispute.closed | 每笔有 provider reference；财务 reversal 不可删除 |
| Fulfillment | delivery.created、file.scan_passed、delivery.released、order.completed | 只允许付款状态合格且 file clean 的交付 |
| Fees/Finance | fee.evaluated、ledger.entry.posted、reconciliation.case.opened、case.resolved | 费用快照和 ledger entry immutable；审批双人分离 |
| Subscription/Usage | subscription.activated、invoice.paid、usage.recorded、quota.warning | 事件去重；权益按 effective period 运作 |
| Governance | country_policy.approved、provider_capability.changed、feature_flag.changed | maker-checker、证据与版本记录 |

事件 envelope 至少包含 event_id、event_type、schema_version、occurred_at、recorded_at、tenant_id（适用时）、actor_id（适用时）、correlation_id、causation_id、payload version。事件消费必须可重试、幂等、可观测；需要重放时记录操作者和原因。

附录 C：数据保留矩阵（初始模板）

| 数据类别 | 初始处理原则 | 正式期限由谁确认 |
| --- | --- | --- |
| 账户基础资料 | 账户有效期间保留；关闭后按必要性最小保留或删除／匿名化 | 隐私／法律 |
| 登录与安全日志 | 安全调查和防滥用需要；按风险及法律最小化保存 | Security + Privacy |
| 商户 KYB／审核材料 | 仅限获批人员访问；加密存储；删除／长期保留依 Provider、反洗钱及当地规则 | Legal + Provider |
| 订单、合同和财务记录 | 交易、消费者争议、会计／税务要求范围保留；不可因账户关闭直接删除 | Legal + Tax |
| 支付事件／退款／拒付 | Provider reference、状态、金额、币种和证据按合同／争议期限保存 | Finance + Provider |
| 文件交付 | 依商户服务协议、用户购买权益、争议与存储条款保留；可设置下载期但不能擅自抹除权利 | Product + Legal |
| 支持工单与消息 | 按解决争议、安全和客户服务目的保存；内部备注限权 | Support + Privacy |
| Analytics | 优先汇总／假名化；用户级事件依 consent／市场政策 | Privacy |
| 备份 | 加密，访问隔离；删除通过备份生命周期到期完成并记录 | SRE + Privacy |

不得在未完成当地法律核查前填写一个声称全球适用的统一保留年限。数据清单、保留期限和合法依据必须作为每个市场上线材料。

附录 D：关键页面与角色清单

| 页面空间 | 核心页面 | 主要角色 |
| --- | --- | --- |
| GCOS 公共官网 / | 首页、产品功能、方案／定价、帮助中心、政策、状态页、联系入口 | 访客、内容编辑 |
| 买家店铺 /store/:slug | 店铺首页、分类／搜索、商品详情、Quote／购物车、Checkout、结果页 | 访客、买家 |
| 买家账户 /account | 注册／登录、安全设置、订单、订单详情、交付、售后、数据请求 | 买家 |
| 商户工作台 /app | 概览、商户资料、成员／角色、店铺／域名、页面、商品、订单、履约、文件、费用、订阅、用量、设置 | Tenant Owner/Admin/Staff/Finance |
| 平台 CMS /cms | 内容列表、编辑、翻译、审核、定时发布、媒体、政策版本 | Content Editor/Approver |
| 平台后台 /admin | 仪表板、商户审核、风险、国家政策、费率、Provider 能力、订单查询、退款审批、对账、财务、审计、功能开关 | Platform roles |

附录 E：PRD 到工程交付的完成定义

- ☐ 每项 P0/P1 功能都有唯一 requirement ID、产品行为、边界条件、权限、失败响应和验收用例。

- ☐ 数据库 ERD 和 Prisma schema 同步；所有 migration 可在空库和前一版本数据上演练。

- ☐ OpenAPI 文档与实际控制器一致；契约测试在 CI 强制执行。

- ☐ 前端关键表单包含 loading、empty、error、success、permission denied、expired、offline／retry states。

- ☐ 关键业务操作具有审计日志、幂等保护、权限检查、错误码和 runbook。

- ☐ 所有外部集成使用 adapter；无密钥硬编码；mock 和 production adapter 环境隔离。

- ☐ 自动化测试覆盖正常、异常、并发、重试、越权、退款、迟到事件和状态恢复。

- ☐ 产品文案、价格披露、合同条款与政策由产品／法律审批；机器生成文案不能直接上线为法律条款。

- ☐ 部署、迁移、备份恢复、告警、客服 SOP、事故响应和回滚方案已经演练。

- ☐ 每个上线市场的法律、税务、Provider、经营主体、数据跨境和消费者政策 Gate 均有签字证据。

附录 F：文件定位与使用说明

本 PRD 是 GCOS 产品行为、业务规则和工程验收的主基线。实现时应与架构决策记录、ERD、OpenAPI、威胁模型、市场政策证据和运维手册组成完整交付包。发生冲突时，先登记 change request，不得由 AI 或工程师静默修改已确认的商业／资金规则。

本文将要求标记为 P0（MVP／生产安全底线）、P1（首发后强化或按首发需求纳入）、建议默认／待创始人决策及外部阻挡项。Requirement ID 应同步录入项目管理工具并在 PR、测试报告和发布记录中引用。

最终提醒：一份详尽 PRD 不能单独使网站自动达到生产级。生产级来自符合本文件的实现、真实环境测试、主体与法律审查、支付服务商书面批准、财务对账、运行监控与应急演练全部完成。

GCOS PRD v2.1

工程落地补充规格与生产运行规则

ENGINEERING IMPLEMENTATION ADDENDUM

本补充文件与《GCOS 完整端到端生产级 PRD v2.0》合并阅读。若本文对实现边界给出更具体的规则，以本补充文件为后续工程实现基线；涉及创始人确认、法律意见或支付服务商批准的事项，不因写入本文而视为已获批准。

版本：v2.1｜日期：2026-11-21｜状态：工程基线草案（部分政策需创始人确认）

| 规范标记｜[MUST] 必须实现；[SHOULD] 推荐实现；[DEFAULT] 建议默认值，需经创始人确认后冻结；[EXTERNAL-GATE] 需外部法律／支付服务商材料；[OUT] 不纳入当前 MVP。 |
| --- |

# A. 本次补充的范围与决策状态

本补充文件针对用户复核提出的业务边界、安全规则、工程契约、运维可观测性与外部合规依赖，提供可执行的默认规则、字段要求、流程、测试点和里程碑门槛。所有默认值均为工程起点，不自动构成法律意见、支付网络规则或商户合同条款。

| 类别 | 处理方式 | 里程碑 |
| --- | --- | --- |
| M0 写代码前 | 冻结 MVP 范围；定义访客订单认领、ULID、软删除、OpenAPI 3.1 骨架、退款矩阵、安全编码清单、子域名保留规则 | M0 Gate |
| M1 技术底座 | 限流、PII 掩码、审计禁记字段、错误码、i18n JSONB、BullMQ 重试与 DLQ、环境隔离、CI 门禁 | M1 Gate |
| M4 Mock 交易闭环前 | Quote TTL／并发、购物车跨商户策略、委托状态超时、金额舍入、跨币种退款规则、退款矩阵单测 | M4 Gate |
| M7 内测前 | 通知合并、订单消息、域名降级、客服最小运营流程、UAT 与故障演练 | M7 Gate |
| M8 真实支付前 | 国家法律／税务矩阵、服务商平台模式书面批准、隐私删除流程、真实资金流、争议与拒付处理 | 硬性 Go/No-Go |
| P2 后续 | SSO、高级 BI、实体物流、高级工单 SLA、复杂优惠券、多商户购物车 | 后续版本 |

# B. 用户身份、访客下单与账户连续性

## B1. 访客下单与订单认领（M0 / P0）

[MUST] 访客下单必须创建服务器端 Guest Principal 和订单记录；浏览器仅通过 Secure、HttpOnly、SameSite Cookie 保存随机短期 Guest 会话凭证；不得把该凭证写入 localStorage 或 URL。不得仅凭订单号或邮箱地址认领订单。

| 场景 | 系统规则 | 验收条件 |
| --- | --- | --- |
| 访客创建订单 | 提交可验证邮箱；系统发送一次性认领链接／验证码；下单不依赖已注册账号。 | 订单状态与访客凭证分开保存；日志不记录验证码。 |
| 访客认领订单 | 邮箱验证成功后，已登录用户确认认领；服务端原子检查订单归属、未被认领、风险状态。 | 认领成功后将订单绑定 user_id，写入 audit event。 |
| 订单已被其他账号认领 | 禁止覆盖归属；向已验证邮箱发送安全提示；提供客服人工争议流程。 | 并发两个账号认领，仅一个事务成功。 |
| 订单号泄露 | 订单号不是授权凭证；详情接口必须要求登录并验证归属或有效 guest token。 | 只知道订单号无法读取地址、附件、付款信息。 |
| 未认领订单清理 | 建议默认 30 天后删除可识别的临时会话凭证；订单与财务记录按适用保留规则留存或去标识化。 | 不得因访客未认领而删除依法需保留的交易记录。 |

[DEFAULT] 访客订单认领有效链接 30 分钟；认领验证码 10 分钟、单码最多尝试 5 次。实际参数可由安全配置调整。

## B2. 邮箱修改、账户合并及租户 Owner 交接（M1）

- [MUST] 邮箱修改须同时验证当前身份（近期重新认证或 MFA）及新邮箱；高风险登录时冻结敏感变更 24 小时并通知旧邮箱。

- [MUST] 账户合并不得由客服直接改 user_id。用户须分别证明两个账户的控制权；系统先生成合并预览，列出订单、租户成员关系、下载权限与重复身份冲突，再由用户二次确认。

- [MUST] 租户 Owner 转移必须由现任 Owner 发起、接收方接受、再次认证并写审计记录；转移时检查是否存在未完成支付争议、未结算事项或法律限制。

- [MUST] 现任 Owner 无法登录／死亡／离职等灾难场景，走人工恢复：企业主体或域名／控制权证据、至少两名平台审核员（maker-checker）、冷静期通知既有 Owner 与管理员、全程审计。

- [MUST] 平台支持不能绕过双人审批直接更换 Owner；没有充分证据不得接管租户。

# C. 店铺、域名与建站器边界

## C1. 子域名保留词与回收策略（M0）

[MUST] slug 规范化后转小写 ASCII；长度 3–40；仅允许 a-z、0-9、单个连字符分隔；禁止首尾连字符、连续连字符、混淆 Unicode、保留词与平台内部命名空间。唯一性比较使用规范化结果。

| 保留词类别 | 示例（非穷尽） | 处理 |
| --- | --- | --- |
| 系统路由 | www、admin、app、api、auth、cms、status、support、help、static、assets | 永久保留 |
| 支付／安全 | payment、checkout、webhook、secure、login、oauth、callback | 永久保留 |
| 品牌与基础设施 | gcos、globalcreator、mail、smtp、cdn、storage、files、download | 永久保留 |
| 法律／高风险 | official、verified、bank、government、police、compliance | 永久保留或人工审批 |
| 商标／冒充风险 | 知名平台、支付机构、政府机构名称及其近似变体 | 阻止注册并进入申诉流程 |

[DEFAULT] 软删除店铺后 slug 进入 90 天冷却期；涉及欠款、欺诈、商标投诉或安全封禁的 slug 不自动释放。恢复店铺时优先恢复原 slug；释放必须由策略任务执行并留审计。

## C2. 自定义域名 DNS／TLS 故障降级（M7）

| 故障 | 买家访问行为 | 后台动作 |
| --- | --- | --- |
| DNS 未验证／解析错误 | 不展示错误店铺内容；可在品牌页提供平台子域名回退链接。 | 标记 domain=DEGRADED，通知 Owner；周期性重新检测。 |
| TLS 证书签发失败／过期 | 不得降级到 HTTP；自定义域名访问显示安全错误页及平台子域名链接。 | 告警；重试证书签发；保留原证书状态。 |
| 域名所有权验证丢失 | 自定义域名停止服务，不影响平台子域名店铺。 | 要求重新 DNS TXT 验证；高风险变更通知 Owner。 |
| 平台子域名服务异常 | 显示平台级故障页／状态页；不得暴露租户文件或内部错误。 | 触发站点可用性告警与事件流程。 |

[MUST] 店铺自定义域名始终不得成为商户登录主域名的信任依据；登录 Cookie、CORS、OAuth redirect URI 必须使用平台受控域名白名单。

## C3. 委托表单 Schema（M0）

[MUST] MVP 表单字段类型限定为 short_text、long_text、single_select、multi_select、number、date、checkbox、email、url、file。不得支持任意 HTML、脚本、iframe 或可执行表达式。

| 约束 | 默认值／规则 |
| --- | --- |
| 字段数量 | 每份表单最多 30 个字段；字段 key 稳定且不可复用。 |
| 文本 | short_text 最多 200 字；long_text 最多 5,000 字；服务端再次校验。 |
| 选项 | 单／多选最多 50 个选项；选项 label 可本地化，value 稳定。 |
| 文件 | 最多 5 个附件；继承平台文件白名单、大小、扫描与配额规则。 |
| 敏感内容 | 不得收集支付卡完整号码、CVV、银行登录密码、身份证影像等非必要敏感信息；需要 KYC 时走专用隔离流程。 |
| 版本 | 提交时保存 form_schema_version 与 answers snapshot；商户改表单不改变历史订单。 |

# D. 商品、购物车、Quote 与委托订单状态

## D1. 商品发布版本及待付款订单（M0）

- [MUST] 商品编辑采用 Draft 与 Published Version 分离。编辑中的草稿不影响已发布商品；发布时创建不可变版本号。

- [MUST] 订单引用 product_version_id 与报价快照，禁止通过当前商品表反算历史订单。

- [MUST] 待付款 Quote 到期后不自动沿用旧价格；用户返回结账时必须重新报价并清楚展示差异，要求再次确认。

- [MUST] 已创建支付 Intent 的订单不能因为商户修改商品价格而改变已确认金额；若支付 Intent 过期或失效，必须重新 Quote。

- [MUST] 商户下架商品阻止新购物车／Quote，但不自动取消已付款订单；未付款 Quote 按其有效期政策结束。

## D2. 购物车规则（M0）

| 项目 | 规则 |
| --- | --- |
| 单商户购物车 | 同一购物车只允许一个 merchant_id。加入其他商户商品时，提示用户清空旧购物车或取消本次加入；不得静默覆盖。 |
| 登录用户 | 购物车保存服务端；每次写入校验商品仍可售、币种一致、数量和套餐限制。 |
| 匿名用户 | MVP 可用浏览器本地存储保存非敏感 cart line；服务端以短期签名 checkout session 承接结账，不能信任客户端金额。 |
| 过期 | 建议匿名购物车 7 天、登录购物车 30 天不活跃过期；恢复时重新校验商品、库存（如适用）、价格及可售状态。 |
| 多标签页 | 以服务端 cart_version 乐观锁；版本冲突返回 CART_VERSION_CONFLICT，前端刷新后合并非冲突项目。 |

## D3. Quote 生命周期与并发（M4 前）

[DEFAULT] 标准数字商品 Quote TTL=15 分钟；定制委托报价 TTL=72 小时；待创始人确认后冻结。服务端保存 quote_id、报价币种、商品版本、费用政策版本、各项金额、汇率快照（如有）、税务规则版本、expires_at 与 hash。

- Quote 创建后不可修改；任何金额、币种、数量、税、折扣或费用规则变化必须创建新 Quote。

- 结账时使用数据库事务锁定 Quote，并以唯一约束保证一个 Quote 只能成功创建一个有效订单。

- 多标签页同时结账时，首个事务成功；其他请求返回 QUOTE_ALREADY_CONSUMED，并给出已有订单的安全链接。

- Quote 过期后禁止创建支付 Intent；用户须重新确认新金额。支付服务商异步回调到达时，按已创建 Intent 的金额核对，不能按当前商品价格核算。

- Quote 不能复用到不同买家、商户、币种或购物车版本。

## D4. 委托服务状态、超时与僵局处理（M4）

| 状态 | 触发条件 | 超时／边界 |
| --- | --- | --- |
| PENDING_CONFIRMATION | 买家下单，等待商户确认范围和排期 | 建议 3 个工作日无回应提醒；5 个工作日可自动取消并按退款政策处理。 |
| READY_TO_START | 商户确认订单并给出开始日期 | 未开始超过约定日期 2 个工作日提醒；再超 5 个工作日生成平台运营待办。 |
| IN_PROGRESS | 商户标记开始制作 | 按里程碑期限提醒；不因买家未发消息自动完成。 |
| WAITING_BUYER_REVIEW | 商户提交阶段成果／最终交付 | 建议 7 天提醒；14 天后仅对符合合同与当地法律的明确规则启用自动验收，不默认静默完成。 |
| REVISION_REQUESTED | 买家按订单快照提交修改要求 | 验证剩余修改次数、截止日期与范围；超出范围须新 Quote。 |
| REVISION_EXHAUSTED | 修改额度为 0 | 继续修改必须由商户提供额外报价并由买家确认，不得自动收费。 |
| DELIVERED_ACCEPTED | 买家主动验收或合规自动验收 | 保留验收证据、时间戳及文件版本。 |

时间默认按 UTC 存储，页面按用户时区显示；工作日历及自动验收是否启用必须由市场政策／合同模板控制。自动状态变更必须提前披露、发送通知，并提供可申诉入口。

# E. 费用、退款、币种与财务规则

## E1. 折扣范围（M0）

| MVP 范围冻结｜MVP 不做优惠券／优惠码、不做积分、不做可叠加促销引擎。允许商户在发布商品时设置单一固定价；折扣字段保留为内部可扩展接口但不向买家开放。 |
| --- |

若未来加入商户折扣，必须明确折扣承担方、计费基础、平台费是否以折后金额计算、税前／税后顺序与退款冲回方式；所有优惠均需 Quote 快照。

## E2. 退款与费用冲回矩阵（M0 定义，M4 单测）

下表是 GCOS MVP 建议默认商业处理，不是任何国家的法定退款结论。国家法律、消费者合同、商品类型、服务商政策或商户合同更严格时，以其为准；系统必须支持按政策版本覆盖。

| 场景 | 商品金额退款 | 买家平台服务费 | 商户订单抽成 | 处理要求 |
| --- | --- | --- | --- | --- |
| 全额退款：商户未开始／商户取消／平台技术错误 | 符合条件的商品金额 100% | 默认退还 100% | 默认冲回 100% | 记录 refund reason、approver、原交易及政策版本。 |
| 全额退款：买家在开始前申请 | 依已披露取消政策 | 默认退还 100%；若当地法律或已审核合同另有合法规则，配置覆盖 | 默认冲回 100% | 必须检查当地取消权与服务类型。 |
| 部分退款：部分项目／里程碑未完成 | 按批准金额 | 按可退款商品金额占比计算，最终不超过实收平台费 | 按可退款计费基础比例冲回 | 逐项保存分摊基数；采用币种舍入规则。 |
| 交付后争议并获准退款 | 按争议裁决或批准金额 | 依适用政策按比例或全额退 | 按实际冲回比例处理 | 需人工审批与证据记录。 |
| 退款被拒绝 | 0 | 0 | 0 | 不得创建退款账务分录；记录拒绝原因及申诉渠道。 |
| 支付拒付／Chargeback | 不等同于退款 | 不自动视为退款 | 不自动冲回 | 单独建立 dispute 状态；等待 Provider 争议结果。 |
| 订阅费或资源超额费 | 与订单退款分离 | 不适用 | 不适用 | 订单退款不自动撤销 SaaS 订阅／资源用量账单。 |

建议计算：buyer_fee_refund = min(original_buyer_fee, round_half_up(original_buyer_fee × refundable_item_basis / original_item_basis))；merchant_commission_reversal = min(original_commission, round_half_up(original_commission × refundable_commission_basis / original_commission_basis))。固定金额、税、运费、服务商手续费必须各自定义是否可退，不能混入商品金额。

[MUST] 每次退款以原币种、原支付渠道发起；不允许把 A 币种付款直接按当前汇率退款为 B 币种。若 Provider 不支持原币种退款，进入人工财务流程并在执行前展示汇兑与费用影响，绝不能静默换汇。

## E3. 金额精度、舍入与跨币种（M4）

- 金额使用整数 minor units 或 Decimal 精确类型；禁止 IEEE-754 浮点数参与金额计算。

- 币种小数位从受维护的 ISO 4217 currency metadata 读取，不在代码中散落硬编码；零位、两位、三位小数币种均需测试。

- [DEFAULT] 百分比费用使用 basis points（整数基点）；每一个可显示费用项独立计算并按 half-up 舍入到币种最小单位，然后汇总，防止前后端结果不同。

- 订单、退款、账本均记录 transaction_currency；跨币种场景另存 source_currency、settlement_currency、fx_rate、fx_provider、fx_timestamp、rounding_delta。

- MVP 一个商品／订单仅允许一个交易币种；买家展示币种可转换为参考价，但结账币种必须明确。未获 Provider 与法律确认前禁止多币种收款及跨币种退款。

- 对同一 Quote，前端、后端、Provider request 和账本分录必须匹配同一金额与币种；误差超过一个 minor unit 即阻断并进入异常处理。

# F. 通知、消息与最小客服范围

## F1. MVP 通知范围与消重（M1 / M7）

[MVP-P0] 仅做订单绑定消息／系统通知，不做复杂客服工单 SLA、队列路由和多层升级系统。

| 事件 | 去重键 | 合并／发送规则 |
| --- | --- | --- |
| 订单状态变更 | tenant_id + order_id + event_type + state_version | 同一 state_version 只发一次；状态更新通知不可被摘要合并吞掉。 |
| 文件交付 | order_id + delivery_version | 每个交付版本只通知一次；重新上传产生新版本。 |
| 付款／退款事件 | provider_event_id 或 internal_event_id | 事件级幂等；不能按时间窗口合并财务通知。 |
| 安全告警 | user_id + security_event + time_bucket | 可合并重复失败提醒，但首次、成功登录和高危变更必须独立通知。 |
| 营销通知 | campaign_id + recipient_id | MVP 不实现营销群发；后续需单独同意与退订机制。 |

[DEFAULT] 普通非财务站内通知保留 180 天后归档；财务、安全、争议通知依审计与法定保留策略保存。已读仅改变 read_at，不删除审计事件。

# G. 安全编码与隐私工程规则

## G1. 文件上传安全矩阵（M1，MVP 必须）

| 类别 | 允许格式（初始白名单） | 默认单文件上限 | 特殊检查 |
| --- | --- | --- | --- |
| 图片预览 | jpg、jpeg、png、webp | 50 MB | 文件签名检测、图片解码重写／元数据剥离、拒绝伪装扩展名。 |
| 文档 | pdf | 100 MB | PDF 恶意脚本／嵌入文件检测、内容扫描。 |
| 创作源文件 | psd、clip、csp、blend 等经审批扩展 | 2 GB | 以独立 allowlist 配置；MIME + 文件签名 + 恶意软件扫描。 |
| 压缩包 | zip（MVP 可按套餐关闭） | 2 GB | 异步扫描、解压深度最多 3 层、文件数上限、压缩炸弹检测。 |
| 禁止 | exe、dll、bat、cmd、ps1、js、jar、scr、msi、apk、dmg 等可执行文件 | 0 | 直接拒绝；不得仅靠改扩展名上传。 |

病毒扫描状态：PENDING_SCAN → CLEAN 才可供买家下载；INFECTED、SCAN_FAILED、TIMEOUT 一律 QUARANTINED，不得公开访问。扫描超时 10 分钟触发重试和告警；连续失败进入隔离队列，由管理员按 runbook 处理。文件上传使用短期预签名 URL；完成上传后服务端核对对象 key、大小、checksum、tenant_id 与资源额度。

## G2. 限流与防暴力破解（M1 默认值）

| 入口 | 初始阈值（可配置） | 超限动作 |
| --- | --- | --- |
| 登录：单账号 | 15 分钟内 5 次失败 | 逐步延迟；要求验证码／MFA；短期冻结认证尝试 15 分钟，不锁死账户。 |
| 登录：单 IP | 15 分钟 30 次失败 | IP 级限流 15 分钟；共享网络需避免永久封禁。 |
| 密码重置：账号 | 1 小时 3 次请求 | 统一响应避免账号枚举；邮件发送限速。 |
| 邮箱验证码 | 单验证码 5 次错误；每账号每小时最多 5 次重发 | 验证码 10 分钟过期；重发作废旧码。 |
| 商户 KYC 提交 | 单成员每天最多 5 次提交／补件 | 超限进入人工审核，不自动判定欺诈。 |
| Guest claim | 同订单每小时 5 次；单 IP 每小时 20 次 | 增加验证码／延迟，并记录风控事件。 |

上述为起始保护值，M7 前应结合真实流量调整；不得仅使用 IP 限流，应叠加账号、设备／会话、租户和风险信号。

## G3. 敏感数据掩码与审计禁记字段（M1）

| 数据 | 默认展示 | 完整访问权限 |
| --- | --- | --- |
| 邮箱 | j***@domain.com | 用户本人；获授权客服仅在处理个案时临时查看并审计。 |
| 手机号 | +65 **** 1234 | 用户本人；必要客服按最小权限临时查看。 |
| 身份证／护照号 | 仅显示末 2–4 位 | KYC 专用审查角色；双人审批、限时访问、导出审批。 |
| 证件影像 | 默认不可直接预览／仅受控查看 | 专用 KYC 角色；访问原因、下载控制与审计。 |
| 银行卡／账户信息 | 默认掩码 | 仅财务授权角色查看 Provider 返回的必要尾号；GCOS 不存网银密码。 |

审计日志绝对禁止写入：密码、密码哈希、OTP／验证码、Session／Refresh Token、Authorization Header、API Secret、Webhook Secret、完整卡号、CVV、银行登录凭证、完整证件号码、证件图片 base64、原始 KYC 文件内容。审计事件仅记录 actor、action、resource type/id、tenant_id、timestamp、request_id、结果、变更字段名称；非敏感字段可记录摘要，敏感字段只记录变更事实，不记录原值或新值。

## G4. IDOR／越权强制测试

- 商户 A 使用商户 B 的 order_id、product_id、file_id、customer_id 读取资源，必须 404 或统一拒绝，不能泄露资源是否存在。

- 修改 URL、JSON body、GraphQL／REST filter 中的 tenant_id 无法切换租户上下文；tenant_id 由服务端身份上下文确定。

- 低权限商户员工不能变更 Owner、修改收款／Provider 配置、查看完整 KYC、执行退款审批或导出敏感数据。

- Buyer 只能访问本人订单及被授权下载的文件；Guest token 不得用于认领其他订单。

- 管理员跨租户访问必须有明确权限、原因、限时授权和审计记录；高风险操作使用 maker-checker。

# H. 工程模型与 API 契约

## H1. 主键、软删除与数据保留（M0）

| 规则 | 规范 |
| --- | --- |
| 主键 | 业务实体统一 ULID（字符编码 Crockford Base32）；数据库可保存 CHAR(26) 或等效定长字段；公开 API 不暴露自增序号；ULID 仅作资源标识，绝不作为授权凭证。 |
| 时间 | UTC timestamptz；API 使用 ISO 8601 UTC；前端按用户时区显示。 |
| 软删除 | 可恢复业务实体统一 deleted_at、deleted_by；默认软删除。 |
| 禁止硬删除 | 订单、支付、退款、账本分录、争议、审计事件及法定留存记录禁止业务硬删除。 |
| 级联规则 | 禁止数据库 ON DELETE CASCADE 删除财务／订单历史；删除商户或用户时使用状态封存及匿名化流程。 |
| 唯一约束 | 对活跃记录使用合适 partial unique index；软删除后是否释放唯一值必须按资源类型定义。 |

## H2. 国际化存储策略（M1）

[DECISION] MVP 商户自定义文案采用 PostgreSQL JSONB：固定结构字段保留独立列；可翻译字段使用 localized_content JSONB，形如 {"en":{"title":"..."},"zh-Hant":{"title":"..."}}。系统 UI 翻译使用版本化资源文件，不存入业务 JSONB。

Fallback 顺序：用户明确语言 → 店铺默认语言 → 商户默认语言 → 系统默认 en。返回 API 时附带 resolved_locale 与 fallback_applied；缺失 key 不得显示空白或内部 key。结构化搜索、排序、权限、金额与状态字段不使用 JSONB 代替关系字段。

## H3. 统一错误响应与错误码（M1）

统一响应结构：{ "error": { "code": "QUOTE_EXPIRED", "message": "报价已过期，请重新确认。", "details": [], "request_id": "..." } }。message 可本地化；code 稳定且供前端逻辑判断；details 不得泄露敏感数据或内部堆栈。

| 错误码 | HTTP | 含义／前端动作 |
| --- | --- | --- |
| AUTH_INVALID_CREDENTIALS | 401 | 凭证错误；不说明邮箱是否存在。 |
| AUTH_RATE_LIMITED | 429 | 认证频率受限；展示可重试时间。 |
| TENANT_ACCESS_DENIED | 404/403 | 无权访问租户资源；优先避免 IDOR 信息泄露。 |
| CART_MERCHANT_MISMATCH | 409 | 购物车已有其他商户商品；提示清空或取消。 |
| CART_VERSION_CONFLICT | 409 | 购物车版本冲突；重新拉取。 |
| QUOTE_EXPIRED | 409 | 重新计算报价并要求买家确认。 |
| QUOTE_ALREADY_CONSUMED | 409 | 返回安全订单查询路径。 |
| PRICE_CHANGED | 409 | 展示新旧差异并重新同意。 |
| PAYMENT_STATE_CONFLICT | 409 | 禁止盲目重试；查询 Provider 状态。 |
| REFUND_NOT_ALLOWED | 422 | 显示原因与申诉／联系入口。 |
| FILE_QUARANTINED | 423 | 文件扫描未通过，禁止下载。 |
| POLICY_NOT_ALLOWED | 403 | 市场／付款方式／费用政策禁止该动作。 |

## H4. OpenAPI 契约管理（M0）

- [MUST] OpenAPI 3.1 YAML 纳入 Git；前后端以契约为准，禁止只依靠聊天口头约定。

- 所有受保护接口定义 auth scheme、tenant context、request/response schema、错误码、分页、幂等键、审计要求。

- CI 校验 OpenAPI YAML 格式、breaking change、客户端生成兼容性及 API contract tests。

- 支付 Provider webhook 使用独立 endpoint 与签名安全要求；禁止把 Provider 原始 Payload 直接返回给买家前端。

- 示例 OpenAPI 文件随本补充包提供，是 M0 骨架；进入开发前由 AI 根据 PRD 补全所有 endpoint、字段、枚举与错误响应，不得视为最终全量 API。

## H5. BullMQ 重试与 DLQ（M1）

| 任务类型 | 重试策略 | 失败后行为 |
| --- | --- | --- |
| 邮件／非关键通知 | 最多 5 次，指数退避 1m、5m、15m、1h、6h | 进入 DLQ；可安全重放；发送失败不回滚订单状态。 |
| 文件扫描 | 最多 3 次，间隔 1m、5m、15m | 持续失败保持 QUARANTINED；人工复核。 |
| Provider webhook 业务处理 | 先持久化 inbox，再异步处理；最多 10 次指数退避 | DLQ + P0/P1 告警；不重复确认外部资金事件；支持幂等重放。 |
| 对账任务 | 按批次重试 3 次 | 差异进入 reconciliation case，不静默丢弃。 |
| 订阅／资源计量 | 可重跑、幂等、带 period key | 同一 period 不得重复开票或扣费。 |

队列必须配置超时、并发上限、退避、保留成功／失败 Job 的策略；重放操作必须检查幂等键并审计操作人、原因和旧任务 ID。

# I. 运维、部署与可观测性

## I1. 环境隔离（M1）

| 环境 | 数据与外部服务规则 |
| --- | --- |
| local | 本地 Docker；Mock 支付；合成数据；开发密钥。 |
| dev | 共享开发环境；独立数据库／对象存储前缀；只允许沙盒邮件和 Mock 支付。 |
| staging | 生产等效配置；独立数据库和存储；禁止连接真实支付 Live；禁止复制未脱敏生产数据。 |
| production | 生产 Secret Manager；经批准的 Provider Live；生产数据最小访问；强制备份、告警与审计。 |

配置分层：代码保存非敏感默认值；环境变量／Secret Manager 保存密码、Token、密钥和证书；数据库保存有版本、有审批、有生效时间的业务政策与费率。禁止 .env、私钥、Webhook Secret、数据库密码、真实客户文件进入 Git。

## I2. 备份与恢复

- 数据库：每日加密全量备份 + 连续 WAL／PITR；备份账户与生产主账户隔离。

- 对象存储：启用版本控制／对象锁（依成本及供应商能力），每日清点元数据与对象数量；制定跨区域副本策略。

- 暂定目标沿用 RPO ≤15 分钟、RTO ≤4 小时；需在正式 SLA 与成本评估后冻结。

- 每季度执行一次完整恢复演练；至少验证用户、订单、账本、文件元数据与下载授权一致性。

- 恢复后必须运行账本借贷平衡、订单／支付事件关联、对象存储 checksum 与租户隔离检查。

## I3. 告警基线（M1/M7）

| 指标／事件 | 初始触发阈值 | 级别与动作 |
| --- | --- | --- |
| API 5xx | 5 分钟窗口 >2% 且请求数 >100 | P1；值班通知并查看发布／依赖。 |
| 登录失败异常 | 单账号／IP 超过限流规则 | P2；触发防护与安全事件。 |
| 队列最老任务年龄 | 支付／Webhook >2 分钟；普通通知 >15 分钟 | P1／P2；检查 Worker 与依赖。 |
| Webhook 处理失败 | 连续 5 次失败或 DLQ 新增任一支付事件 | P1；财务／工程同时通知。 |
| 对账差异 | 任何未解释的资金金额差异 | P0；冻结相关自动化动作，开差异工单。 |
| 支付金额不匹配 | 任一笔金额／币种不符 | P0；不自动确认订单，立即调查。 |
| 备份失败 | 任一日备份失败或 WAL 中断超过 15 分钟 | P1；恢复备份链路。 |
| 文件扫描积压 | 待扫描最老文件 >10 分钟 | P1；保持隔离并扩容／调查。 |
| 自定义域名 TLS/DNS | 证书剩余 <7 天或域名连续 5 分钟不可用 | P2；通知商户并自动回退提示。 |

告警必须包含环境、服务、request_id／event_id、时间、影响范围与 runbook 链接；禁止在告警正文包含完整 PII、Secret 或文件内容。

## I4. CI/CD 合并门禁

- 格式化、Lint、TypeScript strict、单元测试、集成测试、API 契约测试全部通过。

- 关键业务覆盖率：总体行覆盖率目标 ≥80%；财务计算、状态机、租户授权等关键模块分支覆盖率 100%（按已列举分支）。

- 依赖漏洞扫描、Secret 扫描、SAST、容器镜像扫描；Critical/High 未批准不得合并。

- Database migration 必须可审查；生产迁移需备份检查、向后兼容策略与回滚／补偿方案。

- 部署 staging 后运行 smoke test 与 E2E；生产发布需要人工审批，不允许 AI Agent 自行部署 Live 交易。

# J. 测试用例库与验收门槛

随本文件附带《MVP 测试用例大纲》。以下用例为 P0 最低要求；测试必须使用至少两个租户、两个买家、多个角色、零位／两位／三位币种以及失败 Provider mock 场景。

| 测试主题 | 最低用例数 | 通过标准 |
| --- | --- | --- |
| 租户隔离／IDOR | 15 | 跨租户读取、修改、删除、文件下载、筛选注入均被拒绝并有审计。 |
| Guest checkout／claim | 10 | 有效认领、过期 token、重复认领、并发认领、不同邮箱、订单号泄露。 |
| Quote／购物车 | 12 | 过期、价格变化、多商户冲突、多标签页、并发消耗、币种不一致。 |
| 收费与退款 | 20 | 四类费用分离、全额／部分／拒绝退款、舍入边界、重复退款、跨币种拒绝。 |
| 支付状态机 | 15 | 成功、失败、pending、重复／乱序 Webhook、迟到付款、金额不匹配、Provider 超时。 |
| 文件安全 | 12 | 扩展名伪装、MIME 不匹配、病毒、扫描超时、隔离文件下载、配额超限。 |
| Owner／权限 | 10 | Owner 转移、离职恢复、角色提升、双人审批、权限撤销即时生效。 |
| 运维／恢复 | 8 | 队列 DLQ、重放、备份恢复、告警、staging 真实支付阻断。 |

# K. M0–M8 执行任务与硬性 Gate

| 阶段 | 必须交付物 | 禁止进入下一阶段的条件 |
| --- | --- | --- |
| M0 | MVP P0 范围；业务状态机；退款矩阵；访客认领规则；ULID／软删除决策；OpenAPI 3.1 初版；安全编码清单；测试大纲 | 关键资金规则未决；没有 API 契约；没有租户与权限模型；没有测试用例。 |
| M1 | 认证／租户底座；错误码；限流；掩码；审计；i18n；队列重试／DLQ；环境隔离与 CI | IDOR 测试失败；Secret 入库；关键 CI 失败仍可合并。 |
| M4 | Quote／订单／Mock Provider；退款与费用冲回；货币精度；状态机自动化测试 | 退款矩阵无创始人确认；金额测试失败；Webhook 非幂等。 |
| M7 | 完整商户 UAT；通知规则；域名降级；监控、备份恢复、事故演练；安全测试 | P0/P1 缺陷未清零；恢复演练失败；没有业务验收签字。 |
| M8 | 法务与税务意见；支付服务商书面平台模式批准；Provider API 与资金流映射；隐私删除流程；生产试点 Runbook | 任一 External Gate 未通过，禁止启用 Live 支付／真实资金分配。 |

# L. 外部合规与创始人决策登记

| 事项 | 责任方 | 所需证据 | 未完成时系统行为 |
| --- | --- | --- | --- |
| 国家消费者退款／取消权 | 当地法律顾问 + 产品负责人 | 逐国法律意见／官方法规映射 | 对应国家交易关闭或采用已审核的保守规则。 |
| 隐私删除与保留例外 | 隐私顾问／法律顾问 | 数据分类、保存期限、删除／匿名化矩阵 | 不承诺立即物理删除；使用受控工单并依法保留交易记录。 |
| 税务税码与申报责任 | 税务顾问 | 逐国商品／服务税务分类、税率、开票责任 | 税务规则未配置的市场不可进入 Live。 |
| 支付平台模式与资金流 | 支付服务商书面审批 | 平台协议、Connected Account／sub-merchant 能力、费用分配、退款、拒付、负余额、储备与结算文件 | 只用 Mock Provider；禁止代收代付。 |
| 买家服务费价格展示 | 当地法律顾问 + 收单方 | 强制费用／主标价／披露方式审查 | 买家费率默认关闭，或仅开放已批准的披露方式。 |
| Owner 与未成年人签约资格（如适用） | 法律顾问／公司授权代表 | 主体资格、签字授权、受益所有人及控制权文件 | 未完成前不签署支付／商户资金相关正式协议。 |

# M. 创始人待确认的默认值

| 决策 ID | 建议默认值 | 需确认原因 |
| --- | --- | --- |
| DEC-001 | Guest claim 链接 30 分钟；Guest 临时凭证 30 天过期 | 账号安全与买家体验平衡。 |
| DEC-002 | Quote：标准数字商品 15 分钟；委托报价 72 小时 | 价格波动与定制服务议价差异。 |
| DEC-003 | 退款默认矩阵采用 E2 表 | 这是商业政策，不是普遍法律结论。 |
| DEC-004 | 匿名购物车 7 天；登录购物车 30 天 | 隐私与恢复体验。 |
| DEC-005 | 修改商品创建草稿；发布新版本 | 需保持历史订单一致性。 |
| DEC-006 | MVP 不做优惠券／优惠码／复杂工单 | 控制首版范围。 |
| DEC-007 | JSONB 存储商品／店铺多语言自定义文案 | 减少 MVP 翻译数据模型复杂度。 |
| DEC-008 | 所有业务 ID 使用 ULID；统一 deleted_at | 需与 ORM／索引／数据迁移设计一致。 |

# N. v2.1 变更与冲突处理规则

- 所有功能需求必须有稳定 Requirement ID、优先级、负责人、验收标准与测试用例 ID。

- AI Agent 不得自行把 MUST 改成 SHOULD、删除资金规则、变更抽成基础、改变币种或打开真实支付。

- 遇到 PRD 冲突时，登记 Decision Request，列出影响模块、数据迁移、用户影响和安全／合规影响，等待创始人书面确认。

- 每次费率／市场政策更新必须版本化并记录生效时间；旧订单继续引用创建时的快照。

- 本补充文件的示例阈值和默认值在创始人确认前标记 PROPOSED，不得当作已签署商业政策或法律意见。

# v2.2 版本总控修订与优先级覆盖规则
