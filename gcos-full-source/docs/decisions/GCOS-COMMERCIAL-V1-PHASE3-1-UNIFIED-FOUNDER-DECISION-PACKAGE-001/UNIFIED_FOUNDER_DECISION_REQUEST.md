# GCOS Commercial V1 Phase 3.1 — Unified Founder Decision Request

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001`

阶段：`DESIGN / FOUNDER DECISION PREPARATION`

统一状态：`DECISION PACKAGE COMPLETE / PENDING FOUNDER DECISION`

工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`

## 0. 文件性质与整合声明

本文件将 Phase 3.1 原始 `DR-P31-01` 至 `DR-P31-08` 与 REV-R2 身份核验扩展 `DR-P31-09` 至 `DR-P31-12` 整合为统一创始人审批文本。

本文件不重新设计 GCOS，不重新审查已完成的 PAY-SM、PAY-EI、Financial Ledger、MVP-05 或 Refund R2，不修改任何业务源码、冻结语义、Migration、数据库、权限、RLS、DEFINER 或 Provider 配置，不创建正式完整备份包。

所有推荐方案均为建议，未签署前全部保持：

```text
PENDING FOUNDER DECISION
```

原文档中的建议编号 `0027` / `0028` 只作为历史建议引用，不视为合法可用编号。当前本地只读盘点显示 `infrastructure/db` 最高文件编号为 `0026`，未发现 `0027` / `0028` 文件；本任务未连接数据库、未读取实际 Migration Registry，因此后续 Migration 编号必须由授权实施阶段重新核对 Migration Ledger / Registry 后确定，不得直接假设可用。

## 1. 统一决策摘要

| 编号 | 决策标题 | 推荐方案摘要 | 当前状态 |
|---|---|---|---|
| DR-P31-01 | KYB 新租户初始化与自助提交/补充/重提闭环 | 保留 0026 五值枚举，用提交轮次与 API 标签表达 `SUBMITTED` / `RESUBMITTED` | PENDING FOUNDER DECISION |
| DR-P31-02 | 普通 Mock 订单退款权威证据链 | 新订单进入 Cart→Quote→Checkout→PaymentIntake→Settlement 权威链路并建立订单绑定；旧订单继续 fail-closed | PENDING FOUNDER DECISION |
| DR-P31-03 | KYB 与退款进入统一平台审计查询体系 | 新增 DEFINER 只读统一审计投影，不授予审计底表 SELECT | PENDING FOUNDER DECISION |
| DR-P31-04 | UNKNOWN 退款恢复权威证据核验 | 恢复必须验证 binding digest、generation、journal 和权限 | PENDING FOUNDER DECISION |
| DR-P31-05 | KYB 按 tenant 精确查询 | 新增 DEFINER 精确查询函数，替代 100 条列表 `find` | PENDING FOUNDER DECISION |
| DR-P31-06 | KYB 审计 reasonCode 方案 | 新增 `decide_v2`，新审计写 reasonCode，历史不回填 | PENDING FOUNDER DECISION |
| DR-P31-07 | 商户订单处置入口 | 本阶段 DEFER，仅保留查看与既有退款入口 | PENDING FOUNDER DECISION |
| DR-P31-08 | 平台审计筛选与分页 | 并入统一审计，使用 source/tenant/actor/action/time 筛选和 keyset cursor | PENDING FOUNDER DECISION |
| DR-P31-09 | KYC 核验对象与适用范围 | 分层触发 KYC，买家默认不 KYC | PENDING FOUNDER DECISION |
| DR-P31-10 | KYB/KYC 关联数据模型 | 独立主体、关系、案件、证据、决策、历史模型；不塞入 `merchant_review` | PENDING FOUNDER DECISION |
| DR-P31-11 | 身份资料安全与隐私控制 | 独立身份资料域、加密、脱敏、case/purpose 授权、访问审计 | PENDING FOUNDER DECISION |
| DR-P31-12 | KYB/KYC 与 Provider、运营及资金权限边界 | 身份核验通过不自动授予运营、支付、结算或提现权限 | PENDING FOUNDER DECISION |

另有一项必须独立的财务政策决策，不属于 DR-P31-01～12 的自动附带结论：

| 编号 | 财务政策事项 | 当前状态 |
|---|---|---|
| FIN-P31-ZERO-JOURNAL-01 | Mock 零费率订单是否允许生成仅表达已验证结算事实的 journal | PENDING FOUNDER DECISION / SEPARATE FINANCIAL POLICY REQUIRED |

`DR-M1A2-002` 仍为 `OPEN`。批准 DR-P31-02 不等于关闭 `DR-M1A2-002`，也不等于自动批准零费率 Journal 政策。

---

## DR-P31-01 — KYB 新租户初始化与商户自助提交/补充/重提闭环

- **当前问题**：0026 仅为迁移时已存在的租户 seed `merchant_review` 行；新租户注册事务不创建该行。商户没有受控写入通道，平台决策在缺行时报 `COMMERCIAL_V1_REVIEW_TENANT_UNKNOWN`。商户端只能读状态，不能提交、补充或重新提交。
- **推荐方案**：
  1. 不修改 0026 五值枚举和冻结函数签名。
  2. 后继 Migration 增加 `submission_count`、`last_submitted_at`、`last_submission_note`。
  3. 新增 DEFINER `ensure`、`submit` 函数；注册事务内确保 `NOT_SUBMITTED` 行。
  4. 用 API 标签表达 `SUBMITTED` / `RESUBMITTED`，数据库仍保存 `PENDING`。
  5. 商户端新增 `POST /merchant/review/submit` 与 `GET /merchant/review/status`。
  6. 平台端使用精确 get 与 `decide_v2`，见 DR-P31-05 / DR-P31-06。
- **替代方案**：
  - 方案 B：新增数据库枚举值 `SUBMITTED` / `RESUBMITTED`，需替换冻结 decide 白名单，Down 风险更高。
  - 方案 C：懒初始化，仅在状态查询或提交时建行，平台列表仍可能缺行且并发复杂。
- **推荐理由**：在既有 0026 白名单内实现业务闭环，避免修改冻结枚举、权限矩阵和平台已有函数语义。
- **业务影响**：商户可在同一后台提交、按原因补充并重新提交；平台审核形成完整工作流。KYB 通过不自动激活店铺。
- **技术和数据影响**：新增后继列、DEFINER 函数、审计写入、API 与页面字段；注册事务增加一个受控函数调用；商户仍无底表写权限。
- **安全及合规风险**：风险集中在“谁提交、谁审核、依据是什么”。必须保留 actor、reason code、policy version 和审计关联；`REJECTED` 默认终态不可变，申诉需另批。
- **Migration 影响**：需要后继 Migration；原建议编号 0027 不可直接采用，实际编号由 Migration Ledger / Registry 确认。
- **回滚和 fail-closed 策略**：应用先回退到旧 API；新函数和新列移除前确认无依赖；终态、历史审计和 `merchant_review` 表不得删除；存在依赖时 Down fail-closed。
- **创始人需要批准的准确事项**：是否批准 DR-P31-01 方案 A，允许保留 0026 枚举并以提交轮次和 API 标签实现 KYB 自助提交、补充和重提闭环。
- **未批准时的系统行为**：保持当前状态；新租户仍不自动创建 KYB 行；商户仍无法自助提交或重提；平台审核仍可能遇到缺行错误。
- **法律或 Provider 前置条件**：本决策本身无 Provider 前置；具体 KYB 法律义务和资料要求在 DR-P31-09～12 另行处理。
- **当前状态**：`PENDING FOUNDER DECISION`

---

## DR-P31-02 — 普通 Mock 订单退款权威证据链

- **当前问题**：公开购买页默认走 `createOrder → mockPay`，只创建订单、订单项和权益，不产生 Quote、CheckoutAttempt、Trust Anchor、Bridge、FinancialEvent 或 Journal。退款服务因此对缺权威凭证的订单稳定返回 422。
- **推荐方案**：
  1. 新订单切换到 Cart → Quote → `POST /buyer/checkout` → PaymentIntake → OrderSettlementLedgerAdapter 权威链路。
  2. 建立订单绑定证据表，绑定 `tenant_id`、`order_id`、`quote_id`、`checkout_attempt_id`、`financial_event_id`、`journal_id`、`evidence_sha256`、`policy_version`。
  3. 新增 `gcos_refund_load_order_context_v2(...)`，按订单绑定读取，不得退化到“租户最新 journal”。
  4. 旧普通 Mock 订单继续 fail-closed，不回填、不伪造历史证据。
  5. UNKNOWN 恢复核验并入 DR-P31-04。
- **替代方案**：
  - 方案 B：维持 fail-closed，不生成 journal；合规最稳，但普通 Mock 订单不可退款。
  - 方案 C：旧订单批量回填证据；等同伪造凭证，不推荐。
  - 方案 D：只改 0025 最新 journal 查询；根因未解决，且触碰冻结语义。
- **推荐理由**：用既有权威链路和订单绑定解决根因，避免伪造凭证和跨订单误归属。
- **业务影响**：新订单具备可解释、可审计的退款能力；旧订单明确不可退款；公开购买页需要切换链路并更新文案。
- **技术和数据影响**：涉及购买页、订单服务、结算适配器、退款 repository、后继绑定表与只读函数；需隔离 PG16 全链路验证。
- **安全及合规风险**：高风险资金域。必须防止伪造 journal/digest、跨订单 journal、observation-only 冒充 journal、累计退款超限和错误撤权。
- **Migration 影响**：需要后继 Migration；原建议编号 0028 不可直接采用，实际编号由 Migration Ledger / Registry 确认。
- **回滚和 fail-closed 策略**：应用先关闭新购买/退款入口；存在由 binding 支持的退款记录时 Down fail-closed；已写 journal/financial_event 不得自动撤销或冲正。
- **创始人需要批准的准确事项**：是否批准 DR-P31-02 方案 A 的权威证据链设计，并确认是否另行批准 `FIN-P31-ZERO-JOURNAL-01`。两项必须分开签署。
- **未批准时的系统行为**：保持当前方案 B 语义；缺 quote/journal 的订单继续 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING` / HTTP 422。
- **法律或 Provider 前置条件**：不得接真实 Provider 或真实资金；零费率 Journal 政策必须独立批准；`DR-M1A2-002` 继续 OPEN。
- **当前状态**：`PENDING FOUNDER DECISION`

---

## DR-P31-03 — KYB 与退款进入统一平台审计查询体系

- **当前问题**：平台审计仅投影 `platform_audit_log`；财务、退款、KYB 审计无法在统一页面按来源、租户、行动者、动作、时间查询；app 角色不可直读审计底表。
- **推荐方案**：新增 `gcos_platform_audit_unified_list(...)` DEFINER STABLE 只读函数，投影 `PLATFORM` / `FINANCIAL` / `REFUND` / `KYB`；身份扩展通过后未来新增 `IDENTITY` 逻辑来源。只授予函数 EXECUTE，不授予底表 SELECT。
- **替代方案**：
  - 方案 B：给平台应用角色直接 SELECT 审计底表，破坏最小权限和 RLS。
  - 方案 C：物化视图，存在刷新延迟和合规查询一致性问题。
  - 方案 D：扩展冻结的 `gcos_platform_audit_list` 签名，不推荐。
- **推荐理由**：用只读 DEFINER 投影统一字段和分页，既不改冻结函数，也不扩大底表权限。
- **业务影响**：平台运营可在单一页面追踪 KYB、退款、财务和平台操作，提高争议处理效率。
- **技术和数据影响**：新增 DEFINER 函数、精确 ACL、平台 API 和前端筛选；统一字段缺失时返回 null，不编造。
- **安全及合规风险**：必须保留 actor、reasonCode、requestId、digest、evidence 关联；不得输出 token、密码、密钥、证件号明文或身份文件内容。
- **Migration 影响**：需要后继 Migration 或随 KYB 后继 Migration 实现；编号待 Registry 确认。
- **回滚和 fail-closed 策略**：应用先回退旧审计页；移除函数前确认无页面/API 依赖；历史审计不修改、不删除；非法 cursor 与超限 limit fail-closed。
- **创始人需要批准的准确事项**：是否批准 DR-P31-03 统一审计只读投影设计及 `platform:audit:read` 权限边界。
- **未批准时的系统行为**：平台审计仍只用现有 `gcos_platform_audit_list`；KYB、退款、财务审计仍需跨页或无法查询。
- **法律或 Provider 前置条件**：无 Provider 前置；身份审计来源 `IDENTITY` 须待 DR-P31-09～12 及独立实施授权后才可启用。
- **当前状态**：`PENDING FOUNDER DECISION`

---

## DR-P31-04 — UNKNOWN 退款恢复权威证据核验

- **当前问题**：`resolveUnknown` 当前主要验证 64 位 hex 与 generation；任意格式正确的 digest 可能触发恢复过账或撤权。
- **推荐方案**：恢复时必须验证平台权限 `platform:refund:resolve`、expectedGeneration、refund 对应订单的 binding digest、quote/journal 有效性和未冲正状态；失败保持 `UNKNOWN` 并写失败审计。若选择 `NEEDS_REVIEW`，需先确认 DR-REF 白名单支持。
- **替代方案**：维持格式校验，风险不可接受；仅检查 digest 是否存在于 `financial_event.payload_sha256`，仍可能跨订单误绑定。
- **推荐理由**：UNKNOWN 恢复必须依赖 DR-P31-02 的权威 binding，不能独立凭字符串恢复。
- **业务影响**：平台处理 UNKNOWN 更严格，需要明确 UI 文案和操作说明。
- **技术和数据影响**：退款服务、平台 API、核验函数、审计写入和页面提示均受影响。
- **安全及合规风险**：直接降低伪造证据恢复、错误过账与错误撤权风险。
- **Migration 影响**：依赖 DR-P31-02 binding 与核验函数；不得改 0025 原函数或 PAY-SM。
- **回滚和 fail-closed 策略**：应用回退后恢复路径必须回到 fail-closed；binding 缺失或 digest 不匹配时不得改状态、不得过账、不得撤权。
- **创始人需要批准的准确事项**：是否批准把 UNKNOWN 恢复从“格式校验”改为“权威 binding 证据核验”。
- **未批准时的系统行为**：保持当前格式校验逻辑，风险继续存在；不得借 DR-P31-02 批准自动改变此行为。
- **法律或 Provider 前置条件**：无 Provider 前置；必须遵守 `platform:refund:resolve` 仅 OWNER/ADMIN。
- **当前状态**：`PENDING FOUNDER DECISION`

---

## DR-P31-05 — KYB 按 tenant 精确查询

- **当前问题**：平台商户详情从最多 100 条 KYB 列表中 `find` 目标租户；超过 100 商户时可能误报“未提交”。
- **推荐方案**：新增 `gcos_platform_merchant_review_get(p_token_hash, p_tenant_id)` DEFINER 只读函数，使用 `platform:merchant:read`，页面改为精确加载。
- **替代方案**：增大 list limit 只是推迟问题；前端遍历分页无法保证目标租户出现。
- **推荐理由**：精确查询避免截断误判，不改变平台权限矩阵。
- **业务影响**：平台审核准确性提升，无资金副作用。
- **技术和数据影响**：新增函数、API 和前端调用方式；旧 list 保留兼容。
- **安全及合规风险**：必须区分“无权限”和“无 KYB 行”，防止信息泄漏或误导。
- **Migration 影响**：随 KYB 后继 Migration 实现；编号待 Registry 确认。
- **回滚和 fail-closed 策略**：应用回退到旧列表路径；函数移除前确认无调用方；无权限时 fail-closed。
- **创始人需要批准的准确事项**：是否批准新增 KYB tenant 精确只读 DEFINER 函数。
- **未批准时的系统行为**：平台详情继续使用 100 条列表 `find`，截断误判风险保持。
- **法律或 Provider 前置条件**：无。
- **当前状态**：`PENDING FOUNDER DECISION`

---

## DR-P31-06 — KYB 审计 reasonCode 方案

- **当前问题**：0026 KYB decide 写入 `financial_audit_log` 的 payload 缺 `reasonCode`。
- **推荐方案**：新增 `gcos_platform_merchant_review_decide_v2`，参数与 0026 decide 一致，审计写入 reasonCode、submissionCount、policyVersion；API 主路径改用 v2；历史审计不回填，不修改。
- **替代方案**：直接修改 0026 decide 函数体违反冻结边界；新增补偿审计行会造成同一决策双审计。
- **推荐理由**：在不改冻结函数的前提下补齐新审计完整性。
- **业务影响**：新决策原因码可追溯；历史缺口透明显示。
- **技术和数据影响**：新增函数、ACL、controller 调用变更和统一审计映射。
- **安全及合规风险**：历史原因码缺口不得编造；前端显示“原因码未记录”。
- **Migration 影响**：随 KYB / 审计后继 Migration 实现；编号待 Registry 确认。
- **回滚和 fail-closed 策略**：应用先回退旧 decide；旧函数保留兼容；重复审计或权限异常时 fail-closed。
- **创始人需要批准的准确事项**：是否批准新增 `decide_v2` 并采用“新审计完整、历史不回填”方案。
- **未批准时的系统行为**：KYB 决策审计继续缺 reasonCode；统一审计页只能显示缺口。
- **法律或 Provider 前置条件**：无。
- **当前状态**：`PENDING FOUNDER DECISION`

---

## DR-P31-07 — 商户订单处置入口

- **当前问题**：Phase 3 商户订单处置入口未开放，商户缺少取消/退款快捷动作。
- **推荐方案**：本阶段 DEFER；仅保留查看与既有退款申请入口。待 DR-P31-02 落地后单独定义 `REFUND_REQUEST` 入口的状态前置、幂等、审计和证据提示。
- **替代方案**：立即开放商户取消订单需定义订单状态机、买家通知、退款联动与权限，超出本决策包；仅加前端按钮属于假功能，不允许。
- **推荐理由**：避免在无权威证据和资金边界定义前开放高风险操作。
- **业务影响**：短期商户处置能力仍有限，但防止错误取消或错误退款。
- **技术和数据影响**：推荐项无源码和数据库变更。
- **安全及合规风险**：已支付订单取消具有资金风险，必须独立审批。
- **Migration 影响**：推荐项无；未来不得以新增字段绕过 0006 订单状态语义。
- **回滚和 fail-closed 策略**：本阶段无实施，无需回滚；未来实现失败时必须保持订单状态不变。
- **创始人需要批准的准确事项**：是否同意本阶段 DEFER 商户订单处置入口。
- **未批准时的系统行为**：若创始人要求立即开放，必须先退回补充设计，不得直接实施。
- **法律或 Provider 前置条件**：无 Provider 前置；但未来涉及退款和取消必须重新评估资金与法律边界。
- **当前状态**：`PENDING FOUNDER DECISION`

---

## DR-P31-08 — 平台审计筛选与分页不完整

- **当前问题**：平台审计页缺少 source、tenant、actor、action、time 筛选和稳定分页。
- **推荐方案**：并入 DR-P31-03，统一使用 `gcos_platform_audit_unified_list`，支持筛选与 keyset cursor；现有 `gcos_platform_audit_list` 保留兼容但不作为运营主路径。
- **替代方案**：仅前端本地过滤已加载的 100 条，会误导运营人员。
- **推荐理由**：筛选和分页必须由服务端统一函数承载，避免客户端假过滤。
- **业务影响**：运营可追责性和查询效率提升；筛选条件必须可见。
- **技术和数据影响**：平台 API、前端筛选组件、cursor 状态管理。
- **安全及合规风险**：空结果必须显示“无匹配记录”，不得写“审计通过”；不得泄漏无权限租户信息。
- **Migration 影响**：由 DR-P31-03 的统一函数承载；编号待 Registry 确认。
- **回滚和 fail-closed 策略**：非法 cursor、超限 limit、未知 source 均 fail-closed。
- **创始人需要批准的准确事项**：是否批准平台审计筛选与分页统一替换现有运营页查询口径。
- **未批准时的系统行为**：审计页保持现状，筛选与分页缺口继续存在。
- **法律或 Provider 前置条件**：无。
- **当前状态**：`PENDING FOUNDER DECISION`

---

## DR-P31-09 — KYC 核验对象与适用范围

- **当前问题**：现有 KYB 设计不能表达自然人 KYC、UBO、董事、法定代表人、授权代表或买家 KYC 的适用边界。
- **推荐方案**：按地区、业务类型、风险等级和 Provider 要求分层触发 KYC。对象包括商户自然人负责人、董事、法定代表人、UBO、授权代表和其他法定/Provider 要求人员；买家默认不进行 KYC，仅在法律、Provider 合同、已批准风控规则或创始人明确批准时触发独立买家 KYC 案件。
- **替代方案**：全员强制 KYC 过度收集；仅核验负责人覆盖不足。
- **推荐理由**：在最小必要原则下覆盖高风险场景，避免无依据收集买家敏感资料。
- **业务影响**：低风险用户摩擦降低；高风险场景需清晰 UI 和客服口径。
- **技术和数据影响**：未来需要主体、关系、案件、证据元数据和策略结果记录；本决策包不新增任何表或字段。
- **安全及合规风险**：具体辖区、阈值、UBO 穿透规则和高风险类别均为 `LEGAL_OPINION_REQUIRED`；身份核验不产生资金权限。
- **Migration 影响**：未来身份域 Migration 编号待 Registry 确认；本阶段不创建、不注册、不执行。
- **回滚和 fail-closed 策略**：规则未知或冲突时标记 `needs_review` 并人工复核，不自动放行；不得默认全员 KYC。
- **创始人需要批准的准确事项**：是否接受分层 KYC、买家默认不 KYC，以及“无明确法律依据不触发买家 KYC”的原则。
- **未批准时的系统行为**：保持现状，不建立 KYC 范围规则；不得因未批准而默认全员 KYC 或默认买家 KYC。
- **法律或 Provider 前置条件**：法域、UBO 阈值、买家 KYC 义务、Provider 覆盖范围均待法律意见和 Provider 合同确认。
- **当前状态**：`PENDING FOUNDER DECISION`

---

## DR-P31-10 — KYB/KYC 关联数据模型

- **当前问题**：`merchant_review` 仅能表达企业 KYB 摘要，不能表达自然人与企业之间的多对多角色关系、多次核验和独立证据链。
- **推荐方案**：独立建模 `MerchantEntity`、`NaturalPerson`、`PersonRelationship`、`VerificationCase`、`VerificationEvidence`、`VerificationDecision`、`ReviewHistory`。一个自然人可关联多个企业，一个企业可有多个 UBO/董事/法定代表人/授权代表；同一自然人多角色时每角色独立关系记录。`merchant_review` 仅保留企业层 KYB 摘要。
- **替代方案**：扩展 `merchant_review` 增加多个自然人字段，无法表达多对多、有效期和历史；只建 Case 不建主体/关系表，无法回答“谁以什么身份代表哪个企业”。
- **推荐理由**：身份事实、企业事实和核验历史必须分离，才能支持审核、复核和 Provider 合同要求。
- **业务影响**：支持复杂控制结构，但审核界面和数据模型复杂度提高。
- **技术和数据影响**：新增身份主体模块、关系模块、案件模块、证据元数据模块和只读/受控写入函数；不改 `merchant_profile` 身份事实语义。
- **安全及合规风险**：每个自然人和角色必须有独立证据链；不得把自然人 KYC 通过传播为所有关系通过。
- **Migration 影响**：不得合并为一个身份 Migration；建议按主体、关系、案件、证据元数据和审计分批，编号待 Registry 确认。
- **回滚和 fail-closed 策略**：有未完成或已决策案件时 Down fail-closed；不删除审计和复核历史；文件内容删除受保留策略约束。
- **创始人需要批准的准确事项**：是否批准企业主体、自然人主体、关系、案件、证据、决策和历史的独立建模，以及 `merchant_review` 仅作企业 KYB 摘要。
- **未批准时的系统行为**：保持现有 KYB 摘要设计；不得把自然人状态塞入 `merchant_review`；身份体系不得实施。
- **法律或 Provider 前置条件**：UBO 定义、穿透阈值和必要关系类型需法律意见；Provider 要求需合同确认。
- **当前状态**：`PENDING FOUNDER DECISION`

---

## DR-P31-11 — 身份资料安全与隐私控制

- **当前问题**：现有 `file_object.purpose` 仅允许 `product_cover` / `digital_delivery`，商品文件服务面向上传、扫描、版本化和 presigned download；身份文件不得复用该体系。
- **推荐方案**：建立独立 bucket/prefix、独立密钥、独立元数据表、独立访问控制和访问审计。静态与传输中加密，记录 SHA-256、object version、size、content type、key ref、policy version；默认脱敏，完整查看按 case/purpose 授权；VIEW/DOWNLOAD/EXPORT/VERIFY/DELETE_REQUEST 全量审计；批量导出默认禁用。
- **替代方案**：复用商品 MinIO 文件系统成本低但混淆数字交付和身份资料；只存 Provider 结果无法形成可追责证据链。
- **推荐理由**：身份资料泄露风险高于普通商品文件，必须默认拒绝、最小权限和独立保留策略。
- **业务影响**：实现成本增加，审核效率需通过专用工作台保障，而不是通用文件下载。
- **技术和数据影响**：需要独立身份存储配置、证据元数据、访问审计、脱敏展示和受控接口；不修改商品文件链路。
- **安全及合规风险**：保留期限、删除例外、数据主体权利、跨境传输均为 `LEGAL_OPINION_REQUIRED`；测试环境禁止真实身份证明资料。
- **Migration 影响**：未来需要证据元数据表和身份访问审计表；编号待 Registry 确认；本阶段不新增表、不上传真实资料。
- **回滚和 fail-closed 策略**：无明确 purpose 的访问拒绝并审计；摘要或版本缺失时 case 不得通过；Down 不自动硬删文件，受保留策略约束。
- **创始人需要批准的准确事项**：是否批准独立身份资料安全域，以及身份文件不进入商品文件系统、不进入公开 presigned 下载链路。
- **未批准时的系统行为**：身份体系不得实施；不得上传真实身份文件；不得复用商品文件链路处理身份资料。
- **法律或 Provider 前置条件**：保留期、删除例外、跨境传输、Provider 传输字段与合法性均待法律意见和合同确认。
- **当前状态**：`PENDING FOUNDER DECISION`

---

## DR-P31-12 — KYB/KYC 与 Provider、运营及资金权限边界

- **当前问题**：身份核验结果可能被误解为商户激活、支付准入、结算或提现授权；Provider 合同和能力尚未确认。
- **推荐方案**：GCOS 负责平台内资料管理、审核、风险处置、访问控制和审计；商户和自然人承担资料真实性责任；身份核验 Provider 与支付 Provider 分别由合同、法律意见和安全评估确认。KYB APPROVED 不自动激活商户；KYC VERIFIED 不自动授权支付；KYB/KYC 通过不自动授权资金处理、结算或提现。
- **替代方案**：把 KYC VERIFIED 直接映射为支付/结算/提现资格，绕过 Provider 和资金门槛，风险不可接受；完全由 Provider 决定则无法形成平台内部可追责审计。
- **推荐理由**：身份核验只产生平台内部身份事实，不产生资金能力。
- **业务影响**：身份结果可用于平台准入和风险处置，但商户仍可能需完成 Provider 独立审批，产品文案必须明确。
- **技术和数据影响**：未来策略表/决策表可记录“身份要求满足”，但不得作为资金权限表；不改变 Phase 2 权限矩阵。
- **安全及合规风险**：Provider 字段、endpoint、能力、国家覆盖范围和责任边界均为 `PROVIDER_CONTRACT_REQUIRED`；当前没有提现/Payout 能力。
- **Migration 影响**：本决策本身无数据库变更；未来 Provider 配置元数据只能在合同后独立阶段实现。
- **回滚和 fail-closed 策略**：Provider 结果不可信时不得写 VERIFIED；身份结果不得触发资金处置；未来 Provider Down 只移除本地映射，不删除 Provider 侧事实。
- **创始人需要批准的准确事项**：是否批准身份核验与运营、支付、结算、提现授权彻底分离。
- **未批准时的系统行为**：保持现有权限边界；不得因 KYB/KYC 通过自动改变 `tenant.status` 或任何资金权限。
- **法律或 Provider 前置条件**：法律义务范围、身份 Provider 与支付 Provider 的合同、技术能力和责任边界。
- **当前状态**：`PENDING FOUNDER DECISION`

---

## 2. 创始人签署栏

请在每项后填写 `APPROVED_A` / `APPROVED_B` / `DEFERRED` / `REJECTED`，并注明签署日期。空白或未填写均表示 `PENDING FOUNDER DECISION`。

```text
DR-P31-01：____________________
DR-P31-02：____________________
FIN-P31-ZERO-JOURNAL-01（独立财务政策）：____________________
DR-P31-03：____________________
DR-P31-04：____________________
DR-P31-05：____________________
DR-P31-06：____________________
DR-P31-07：____________________
DR-P31-08：____________________
DR-P31-09：____________________
DR-P31-10：____________________
DR-P31-11：____________________
DR-P31-12：____________________

签署人：____________________
签署日期：____________________
```

未签署或仅部分签署时，已签署项仍不得自动进入源码、Migration、数据库、Provider、真实身份资料或真实资金实施；必须另外取得对应实施授权。
