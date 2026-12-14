# GCOS Commercial V1 Phase 3.1 — E/F/G 创始人决策闭合包

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-EFG-FOUNDER-DECISION-CLOSURE-PACKAGE-001`

工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`

包状态：

```text
PACKAGE STATUS: DECISIONS REGISTERED / FORMAL SIGNATURE PENDING
D-1 FIN-P31-ZERO-JOURNAL-01: APPROVED — REJECT JOURNAL IN LEDGER V1
D-2 MOCK_ONLY_ORDER_BINDING: APPROVED AS DESIGN DIRECTION
D-3 DR-P31-02: APPROVED — NO-JOURNAL BINDING REFUND CHAIN
DR-P31-03/04/05/06/08: PENDING FOUNDER DECISION
A-D BASELINE: CLOSED_SOURCE_ONLY
E/F/G/H IMPLEMENTATION: NOT_AUTHORIZED_BY_THIS_PACKAGE
COMMERCIAL V1 RELEASE READINESS: NOT READY
COMMERCIAL RELEASE STATUS: NOT READY
```

创始人统一裁决 `GCOS-COMMERCIAL-V1-PHASE3-1-E-FOUNDER-DECISION-001` 已登记于 `FOUNDER_DECISION_REGISTRATION_D1_D2_D3.md`；裁决以创始人实际签署为准，签署栏仍为空。本包只做只读核对与决策材料产出。未修改业务源码，未创建/注册/执行 Migration，未连接数据库或执行 SQL，未修改 RLS/角色/权限/DEFINER，未接入真实 IDV/Payment Provider，未处理真实身份资料或真实资金，未部署生产，未创建新的正式完整备份包，未覆盖历史报告或决策证据。普通文档直接在 PRIMARY WORKSPACE 更新，符合 `GCOS-INFRA-DUAL-AREA-BACKUP-POLICY-004`。

---

## 1. 决策状态核对表

本表区分“已确认、不得重开”和“仍待创始人裁决”。所有状态均来自实际归档或创始人当前任务书；未补造批准日期、批准内容或证据路径。

| 决策项 | 当前状态 | 原始证据 / 依据 | 本包处理 |
|---|---|---|---|
| DR-P31-01 — KYB 自助提交、补充、重提设计方向 | **已确认 / 已归档** | 创始人任务书 `GCOS-COMMERCIAL-V1-PHASE3-1-IDENTITY-AD-SOURCE-IMPLEMENTATION-001` 授权性质 `FOUNDER APPROVED — SOURCE IMPLEMENTATION ONLY`；源码归档 `docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_1_IDENTITY_AD_SOURCE_IMPLEMENTATION_001/`；最终证据审计 `docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_1_AD_FINAL_EVIDENCE_AUDIT_AND_EG_READINESS_001/` | 不重新提问；仅有源码成果，完整 DB 运行态仍需独立实施授权 |
| DR-P31-09 ～ DR-P31-12 — 身份核验设计方向 | **已确认 / 设计方向已获创始人批准** | 创始人当前任务书第一节第 2 条明确：“此前设计方向已获创始人批准，不得重新列为待批准”。既有归档中未见单独签署页，本包不补造日期、签名或文件路径 | 不列入待裁决；法律阈值、保留期限、Provider 字段/能力仍为待确认事实，不是重新征求设计方向批准 |
| DR-P31-07 — 商户订单处置入口 | **DEFERRED（保持暂缓）** | `GCOS_COMMERCIAL_V1_PHASE3_1_OPERATIONAL_P0_DECISION_001/DECISION_REQUEST.md` §DR-P31-07；无新的正式决策 | 保持暂缓；不得新增假按钮或取消/退款快捷动作 |
| DR-M1A2-002 — 费用/佣金/收入确认/结算政策 | **REMAINS OPEN** | `docs/decisions/GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001/FOUNDER_DECISION_MATRIX.md` §3；`REFUND_EVIDENCE_AND_FINANCIAL_POLICY_DECISION.md` §5 | 不重开、不关闭；E/F 不得启用费用或真实结算语义 |
| Phase 2 权限矩阵 | **FROZEN / 不得修改** | `UNIFIED_AUDIT_AND_PERMISSION_DECISION.md` §6；源码 `apps/api/src/platform/commercial-platform.guard.ts`；Phase 2 实施归档 | G 沿用 `platform:audit:read` OWNER/ADMIN；不新增 alias；不扩大角色能力 |
| DR-P31-02、FIN-P31-ZERO-JOURNAL-01、MOCK_ONLY_ORDER_BINDING | **APPROVED（已登记，签署待补）** | 创始人统一裁决 `GCOS-COMMERCIAL-V1-PHASE3-1-E-FOUNDER-DECISION-001`；`FOUNDER_DECISION_REGISTRATION_D1_D2_D3.md` | D-1/D-2/D-3 设计方向已批准；实施未授权 |
| DR-P31-03、04、05、06、08 | **PENDING FOUNDER DECISION** | `GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001/FOUNDER_DECISION_MATRIX.md`，签署栏为空 | 仍待创始人裁决 |

补充说明：A-D 最终证据审计结论为 `PASS_WITH_LIMITATIONS`，P0=0，P1=3。该结论不推翻 A-D 源码完成事实，但说明身份安全、下载/删除入口、平台审核 HTTP 入口尚未形成完整运营闭环。

---

## 2. 待裁决事项及推荐裁决

本包原请求 7 项裁决。其中 D-1/D-2/D-3 已由创始人统一裁决登记为批准；DR-P31-03/04/05/06/08 仍待裁决。每项均区分“设计裁决”和“实施授权”：批准设计不等于自动授权源码、Migration、SQL 或 DB 运行态。

### DR-P31-02 — Mock 退款权威证据链

| 字段 | 内容 |
|---|---|
| 当前状态和原始证据 | `APPROVED（已登记，签署待补）`；证据：创始人统一裁决 `GCOS-COMMERCIAL-V1-PHASE3-1-E-FOUNDER-DECISION-001` D-3、`FOUNDER_DECISION_REGISTRATION_D1_D2_D3.md` |
| 业务问题 | 默认公开购买路径 `createOrder → mockPay` 不产生 Quote、CheckoutAttempt、Trust Anchor、Bridge、FinancialEvent、Journal；退款服务因缺 `quoteSnapshot` / `originalJournalId` 稳定返回 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING / 422`。这是合规 fail-closed，不是普通 bug。 |
| 创始人裁决 | **批准基于 `MOCK_ONLY_ORDER_BINDING` 的新订单退款权威证据链**：新订单必须走完整 `Cart → Quote → Checkout → PaymentIntake` 链路；退款上下文只读订单自身 binding；旧订单不回填；Ledger v1 不生成 Journal。 |
| 可选替代方案 | 方案 B：维持 fail-closed，不生成 journal，前端明示不可退款；方案 C：旧订单批量回填证据（不推荐，等同伪造）；方案 D：只把 0025 的“最新 journal”改成按 order 关联（不推荐，触碰冻结语义且根因未解）。 |
| 选择后影响 | 商户：新订单具备可解释退款能力，旧订单明确不可退款；买家：退款结果可追溯，避免假承诺；平台运营：可基于 binding 处理退款与争议，但规则更严格。 |
| 源码实施范围 | 公开购买页下单链路、Cart/Quote/Checkout 调用、`OrderSettlementLedgerAdapter.markPaidOnce`、退款 repository context 调用、binding 写入逻辑、legacy 不可退款提示。不得复制 R2 测试夹具的手工 financial_event/journal 插入。 |
| Migration / SQL / RLS / ACL 影响 | 新增 binding 表、后继只读/核验函数、精确 GRANT；不改 0024/0025 文本、不改 finalize 签名/intent 白名单、不改 PAY-SM/PAY-EI/DR-REF。Migration 编号由 Registry 确认，本包不预设。 |
| 运行态验收标准 | 隔离 PG16：binding 唯一性 `(tenant_id, order_id)`；同事务写入 binding/audit/幂等状态；跨订单、跨租户、金额/币种不一致、摘要不匹配全部 fail-closed；Ledger v1 下 `journal_id=NULL` 且不得写 journal；重复退款、累计超额沿用 R2 控制；Down/fail-closed；SKIPPED 不计 PASS。 |
| 不批准时 fail-closed | 不生成 journal；不回填旧订单；不把 financial_event 包装成 journal；退款保持 422；不得使用 `"0"*64` 或随机 digest。 |
| 是否需独立实施授权 | 是。源码、Migration、隔离 PG16 分别授权，不能自动扩展。 |

### DR-P31-03 — 平台统一审计

| 字段 | 内容 |
|---|---|
| 当前状态和原始证据 | `PENDING FOUNDER DECISION`；证据：`UNIFIED_AUDIT_AND_PERMISSION_DECISION.md` §1–8、`DECISION_REQUEST.md` §DR-P31-03 |
| 业务问题 | 现有 `GET /platform/audit` 仅调用 `gcos_platform_audit_list`，投影 `platform_audit_log`；`financial_audit_log`、`refund_audit_log`、KYB 逻辑来源无法在单一页面统一检索与分页。 |
| 推荐裁决 | 批准方案 A：新增 `gcos_platform_audit_unified_list(...)` DEFINER STABLE 只读函数，覆盖 `PLATFORM / FINANCIAL / REFUND / KYB`；`IDENTITY` 暂不启用；服务端筛选与 keyset cursor；不开放底表 SELECT。 |
| 可选替代方案 | B：直接给 app 角色底表 SELECT（不推荐）；C：物化视图（不推荐，刷新延迟与审计一致性冲突）；D：改现有 `gcos_platform_audit_list` 签名（不推荐，触碰冻结函数）。 |
| 选择后影响 | 商户：无直接影响；买家：无直接影响；平台运营：可按 source/tenant/actor/action/time 统一追责，减少跨页人工对账。 |
| 源码实施范围 | 平台 audit service/controller、前端筛选与 cursor UI、统一字段投影；旧 `gcos_platform_audit_list` 保留兼容但不作为主路径。 |
| Migration / SQL / RLS / ACL 影响 | 新增 DEFINER 函数、精确 GRANT/REVOKE；definer 角色仅获得必要审计底表只读权限；`gcos_app` 不获得任何审计底表 SELECT；不改 0007/0024/0025/0026 签名，不改 RLS/trigger/immutability guard。 |
| 运行态验收标准 | 跨来源查询、字段映射、`p_limit` 收敛 1..500、未知 source fail-closed、非法 cursor 报错、OWNER/ADMIN 可读且 SUPPORT/VIEWER 拒绝、数据最小化无 token/密钥/证件号/原始 URL、SKIPPED 来源显示空态。 |
| 不批准时 fail-closed | 保留现有 `platform_audit_log` 单表查询；不得给 app 角色审计底表 SELECT；不得把 FINANCIAL/REFUND/KYB 伪装为已覆盖。 |
| 是否需独立实施授权 | 是。源码与 Migration/PG16 分别授权。 |

### DR-P31-04 — UNKNOWN 退款恢复

| 字段 | 内容 |
|---|---|
| 当前状态和原始证据 | `PENDING FOUNDER DECISION`；证据：`DECISION_REQUEST.md` §DR-P31-04、`REFUND_EVIDENCE_AND_FINANCIAL_POLICY_DECISION.md` §6、A-D 最终证据审计 §8 |
| 业务问题 | 现有 `resolveUnknown` 只验证状态为 UNKNOWN、generation、64-hex digest 格式；任意格式正确的 digest 可能触发成功或资金副作用。 |
| 推荐裁决 | 批准权威证据核验：必须调用 E 阶段 binding 核验，验证 `platform:refund:resolve`、generation、order binding digest、quote/journal 有效性、金额币种一致性、journal 未冲正；审计写 reasonCode 与 evidence digest。 |
| 可选替代方案 | 维持格式校验（不推荐）；只校验 digest 存在于 `financial_event.payload_sha256`（不推荐，仍可跨订单误绑定）。 |
| 选择后影响 | 商户/买家：UNKNOWN 恢复更严格，可能延长处理时间；平台运营：操作留痕与可追责性提升，需配套 UI 文案。 |
| 源码实施范围 | `resolveUnknown` 服务逻辑、平台恢复 controller/DTO、证据核验函数调用、失败审计字段；不改 DR-REF 状态机白名单，除非创始人另行批准。 |
| Migration / SQL / RLS / ACL 影响 | 依赖 E 阶段 binding；可能新增 `gcos_refund_verify_evidence` 与 GRANT；若与 E 同 Migration 必须在实施授权中显式写明；不改 PAY-SM/PAY-EI/0024/0025 文本。 |
| 运行态验收标准 | 正确 digest 恢复；错误 digest、错误 generation、跨租户、SUPPORT 角色拒绝；失败时不过账、不撤 entitlement、不伪造成功；状态处理规则按创始人裁决执行。 |
| 不批准时 fail-closed | 保持当前 `resolveUnknown` 严格程度不足的现状不可宣称合规；实际运营应禁用 UNKNOWN 恢复入口，保持 UNKNOWN，不得过账或撤权。 |
| 是否需独立实施授权 | 是；建议与 E 同批裁决但必须单独验收。 |

### DR-P31-05 — KYB 按 tenant 精确查询

| 字段 | 内容 |
|---|---|
| 当前状态和原始证据 | `PENDING FOUNDER DECISION`；证据：`DECISION_REQUEST.md` §DR-P31-05、`KYB_STATE_MACHINE_AND_PERMISSION_MATRIX.md` §4.4 |
| 业务问题 | 平台商户详情页从最多 100 条列表中 `find`，超过 100 商户时可能误报“未提交”。 |
| 推荐裁决 | 批准新增 `gcos_platform_merchant_review_get(p_token_hash TEXT, p_tenant_id CHAR(26)) RETURNS JSONB`，权限 `platform:merchant:read`，未找到返回明确空对象/错误。 |
| 可选替代方案 | 增大 list limit（仍受 cap 限制）；前端分页遍历（权限与网络成本高，且无法保证命中）。 |
| 选择后影响 | 商户：状态展示更准确；平台运营：审核准确性提升；买家：无直接影响。 |
| 源码实施范围 | 平台商户详情 controller/service/page 改为调用精确查询函数。 |
| Migration / SQL / RLS / ACL 影响 | 新增 1 个 DEFINER 只读函数与 EXECUTE 授权；不改 0026 原函数；不授予底表写权限。 |
| 运行态验收标准 | 命中返回正确 KYB 摘要；未命中与无权限明确区分；跨租户 fail-closed；无权限角色拒绝。 |
| 不批准时 fail-closed | 保持 100 条列表 `find`；页面必须明示“列表上限内未找到不等于未提交”，不得伪造状态。 |
| 是否需独立实施授权 | 是。 |

### DR-P31-06 — KYB 决策 reasonCode 审计

| 字段 | 内容 |
|---|---|
| 当前状态和原始证据 | `PENDING FOUNDER DECISION`；证据：`DECISION_REQUEST.md` §DR-P31-06、`KYB_STATE_MACHINE_AND_PERMISSION_MATRIX.md` |
| 业务问题 | 0026 decide 写 `financial_audit_log` 时 payload 未包含 `reasonCode`，平台无法解释 KYB 决策依据。 |
| 推荐裁决 | 批准新增 `gcos_platform_merchant_review_decide_v2`，签名沿用 0026 decide 参数，审计加入 reasonCode；API 改调用 v2；历史审计不回填，统一审计页显示“原因码未记录”。 |
| 可选替代方案 | 直接修改 0026 decide 函数体（违反冻结边界，不推荐）；新增补偿审计行（双审计歧义，不推荐）。 |
| 选择后影响 | 商户：可看到新决策原因码；平台运营：可追责；买家：无直接影响。 |
| 源码实施范围 | 平台 KYB 决策 controller/service 改调用 v2；API 返回 reasonCode；前端展示。 |
| Migration / SQL / RLS / ACL 影响 | 新增同参数不同名函数；不改 0026 文本和原函数签名；精确 ACL，避免 PUBLIC EXECUTE。 |
| 运行态验收标准 | 新审计含 reasonCode；历史行保持不变且显示“原因码未记录”；终态不可绕过；无权限角色拒绝。 |
| 不批准时 fail-closed | 保持 0026 原审计；不得修改历史审计；不得声称 reasonCode 完整。 |
| 是否需独立实施授权 | 是。 |

### DR-P31-08 — 平台审计筛选与分页

| 字段 | 内容 |
|---|---|
| 当前状态和原始证据 | `PENDING FOUNDER DECISION`；证据：`DECISION_REQUEST.md` §DR-P31-08、`UNIFIED_AUDIT_AND_PERMISSION_DECISION.md` §5 |
| 业务问题 | 现有审计只有 limit，无 source/tenant/actor/action/time 服务端过滤，无稳定游标。 |
| 推荐裁决 | 并入 DR-P31-03：统一函数支持服务端筛选与 keyset cursor `(created_at, audit_id, source)`，禁止 OFFSET 正式分页。 |
| 可选替代方案 | 前端本地过滤已加载 100 条（不推荐，误导运营）。 |
| 选择后影响 | 商户/买家：无直接影响；平台运营：查询准确性与可追责性提升。 |
| 源码实施范围 | 平台审计页 filter UI、“加载更多”、cursor 状态管理。 |
| Migration / SQL / RLS / ACL 影响 | 依赖 DR-P31-03 函数；不新增底表 SELECT；不改权限矩阵。 |
| 运行态验收标准 | 筛选条件可见；空结果显示“无匹配记录”；cursor 稳定不重复不漏；非法 cursor 返回明确错误；SKIPPED 来源不混入 PASS。 |
| 不批准时 fail-closed | 保留 limit-only 查询；不得前端假过滤；不得声称已支持服务端筛选。 |
| 是否需独立实施授权 | 是，通常随 DR-P31-03 同批实施但单独验收。 |

### FIN-P31-ZERO-JOURNAL-01

独立决策页见 `FIN_P31_ZERO_JOURNAL_01_INDEPENDENT_DECISION.md`。创始人已通过统一裁决 D-1 批准 `REJECT JOURNAL IN LEDGER V1`（以实际签署为准）。当前源码核查结论 `LEDGER_V1_MOCK_ONLY_JOURNAL_FEASIBILITY: BLOCKED` 保持不变；获批准的替代证据模型为 `MOCK_ONLY_ORDER_BINDING + FinancialEvent + FinancialObservation`。这是独立财务政策裁决，不关闭 `DR-M1A2-002`，不授权 Journal、费用、钱包、余额、payout、真实 Provider 或真实资金。完整技术核查、E 实施设计、Migration/PG16 验收设计与授权矩阵见 `docs/decisions/GCOS-COMMERCIAL-V1-PHASE3-1-E-FINANCIAL-POLICY-AND-IMPLEMENTATION-AUTHORIZATION-PACKAGE-001/`。

---

## 3. E 阶段最小可实施范围与验收标准

E 阶段优先级最高。最小范围不得扩张到钱包、余额、payout、真实 Provider、真实资金或真实结算。

### 3.1 必须执行的权威链路

```text
Cart
  → Quote
  → POST /buyer/checkout
      → gcos_quote_order_finalize（签名与 intent 白名单不变）
      → checkout_attempt
      → customer_order / order_item / order_access
      → guest_order_trust_anchor
      → order_fulfillment_bridge
  → PaymentIntakeService.ingest
  → OrderSettlementLedgerAdapter.markPaidOnce
      → order CAS paid
      → entitlement
      → bridge fulfilled
      → financial_event + POSTED
      → audit
      → binding
```

### 3.2 退款订单绑定

binding 至少包含：

```text
binding_id
tenant_id
order_id
order_item_id
quote_id
checkout_attempt_id
payment_event_id
payment_event_ref
financial_event_id
journal_id            — Ledger v1 下必须为 NULL
fact_mode             — 固定 MOCK_ONLY
evidence_sha256
policy_version
amount_minor
currency
status                — ACTIVE
created_at
```

硬性约束：

- 唯一约束 `(tenant_id, order_id)`。
- 同一 tenant、quote、checkout attempt、payment event、financial event 必须一致。
- Ledger v1 下 `journal_id=NULL`；不得写 `journal` / `journal_line`，不得使用 `tenant_latest_journal`。
- `evidence_sha256` 由 canonical JSON 计算，不得随机生成。
- binding 写入后不可更新；证据作废必须新建后继记录并走明确状态机。
- 旧订单不回填，继续保持不可退款。
- 同事务写入 binding、audit 与幂等状态；任一步失败整体回滚。
- 不允许伪造 digest、结算事实或历史证据。
- 金额、币种、租户、摘要任一不一致必须 fail-closed。

### 3.3 验收标准

```text
E_SOURCE_CLOSURE: PASS
E_MIGRATION_UP_DOWN: PASS
E_PG16_RUNTIME_ACCEPTANCE: PASS
NEW_ORDER_AUTHORITATIVE_CHAIN: 100% 可追踪到 quote/checkout/payment event/financial event/binding
LEGACY_ORDER_REFUND: 422 REFUND_AUTHORITATIVE_EVIDENCE_MISSING
NO_HISTORICAL_BACKFILL: VERIFIED
NO_TENANT_LATEST_JOURNAL_FALLBACK: VERIFIED
NO_FAKE_JOURNAL_OR_DIGEST: VERIFIED
NO_JOURNAL_WRITTEN_IN_V1: VERIFIED
SAME_TRANSACTION_BINDING_AUDIT_IDEMPOTENCY: VERIFIED
FROZEN_SHA: PASS
```

---

## 4. F 阶段最小可实施范围与验收标准

F 必须依赖 E 阶段 binding，不得独立恢复 UNKNOWN。

```text
DR-P31-04 REQUIRED CHECKS:
1. 操作者具备 platform:refund:resolve，且仅 OWNER/ADMIN，专用位无 alias。
2. refund.status === UNKNOWN。
3. expectedGeneration 匹配。
4. 输入 evidenceSha256 === order binding digest。
5. binding 的 quote 存在、同 tenant、consumed，金额/币种一致。
6. binding fact_mode === MOCK_ONLY；payment event 与 checkout/order 一致；Ledger v1 下 journal 状态为 NOT_APPLICABLE_NO_JOURNAL。
7. 失败时不得过账、不得撤销 entitlement、不得伪造成功。
8. 审计写 reasonCode 与 evidence digest。
```

状态处理规则需创始人裁决：

- 推荐：失败时保持 `UNKNOWN`，不自动转 `NEEDS_REVIEW`。
- 若选择 `NEEDS_REVIEW`，必须先确认 DR-REF 状态白名单支持，不得擅自扩展。

冻结边界：

```text
PAY-SM / PAY-EI / DR-REF: FROZEN
0024 / 0025 文件文本与函数签名: FROZEN
fact.to 唯一权威出口、DUPLICATE/CONFLICT/UNKNOWN 语义: FROZEN
```

---

## 5. G 阶段最小可实施范围与验收标准

来源：

| 来源 | 当前状态 | 数据来源 |
|---|---|---|
| PLATFORM | 当前已有 | `platform_audit_log` |
| FINANCIAL | 当前已有底表 | `financial_audit_log` |
| REFUND | 当前已有底表 | `refund_audit_log` |
| KYB | 逻辑来源 | `financial_audit_log` 中 `MERCHANT_REVIEW*` / 目标表 `merchant_review` |
| IDENTITY | **暂不启用** | 身份案件/决策/资料访问审计，仅元数据与摘要；需完整 D 阶段、安全审查与法律意见 |

要求：

- DEFINER STABLE 只读函数 `gcos_platform_audit_unified_list(...)`。
- 固定 `search_path`；不使用动态 SQL 拼接用户输入。
- 沿用 Phase 2 `platform:audit:read` OWNER/ADMIN；不新增 alias。
- 服务端 source/tenant/actor/action/time 过滤。
- keyset cursor `(created_at, audit_id, source)`，禁止 OFFSET 正式分页。
- `p_limit` 收敛 1..500，超限 fail-closed。
- 统一字段缺失返回 null，不编造；历史 KYB 缺 reasonCode 显示“原因码未记录”。
- append-only；不改底表 RLS/trigger/immutability guard。
- 不向 `gcos_app` 或平台前端授予审计底表 SELECT。
- 不输出证件号明文、出生日期明文、地址明文、身份文件内容、原始对象 URL、token、密码、密钥或支付凭证原文。

---

## 6. A-D P1 后续闭合清单

不借此重新打开 A-D 基础源码，不改变已完成源码的 PASS 结论。

| 编号 | 事项 | 是否真实身份资料接入前必要条件 | 可否与 E/F/G 并行 | 边界 |
|---|---|---|---|---|
| P1-01 | 明确 `VIEW` 与 `VERIFY` 语义，补齐或文档化审计覆盖 | 是 | 可以并行，但不得处理真实身份资料 | 仅身份域补充；不得复写 A-D 已完成领域模型 |
| P1-02 | 受控下载/删除请求的服务层/API 入口 | 是 | 可以并行，但不得处理真实身份资料或真实文件 | 必须保持不返回证件字节、真实 URL、批量导出默认拒绝 |
| P1-03 | 平台 KYB 决策 HTTP 入口 | 否（不属于真实身份资料存储前置） | 可以并行；依赖 DR-P31-05/06 与 DB 授权 | 属于平台审核闭环，不属于 E/F/G；需独立实施授权 |

说明：P1-01/P1-02 在真实身份资料接入前必须闭合；当前 Mock 阶段可继续作为非持久化源码能力存在，不得宣称身份安全验收通过。

---

## 7. E/F/G/H 实施授权矩阵

本包不授权任何实施。每项均需创始人明确书面批准；Migration 编号必须由授权实施阶段重新核对 Registry 后确定。

| 授权项 | 本包是否授权 | 需创始人批准的具体内容 | 前置条件 | 禁止自动扩展 |
|---|---|---|---|---|
| E 源码授权 | 否 | 公开购买页/下单链路、binding 写入、退款 context 调用、legacy 提示 | D-1/D-2/D-3 设计裁决已登记；仍需独立实施授权和 POLICY-004 前置备份 | 不自动授权 DB、F、G、真实 Provider、真实资金 |
| E Migration / 隔离 PG16 授权 | 否 | binding 表、后继 context 函数、GRANT、Up/Down 与 PG16 验证 | Registry 确认编号；隔离目标库批准；独立授权 | 不连生产；不改 0001–0026 与 V2 控制 SQL |
| F 源码授权 | 否 | `resolveUnknown` 权威证据核验、失败审计、状态规则 | E binding 完成；DR-P31-04 批准；DR-REF 白名单确认 | 不自动授权 E/G；不扩 DR-REF 状态机 |
| F Migration / 隔离 PG16 授权 | 否 | verify 函数与 GRANT；若与 E 同 Migration 必须显式写明 | E DB 对象可用 | 不改 PAY-SM/PAY-EI；不伪造成功 |
| G 源码授权 | 否 | audit service/controller、筛选与 cursor UI | DR-P31-03/06/08 批准；权限矩阵冻结确认 | 不自动授权 IDENTITY 来源；不授予底表 SELECT |
| G Migration / 隔离 PG16 授权 | 否 | unified DEFINER 函数、精确 GRANT/REVOKE、跨来源测试 | Registry 确认编号；隔离库批准 | 不改 0007/0024/0025/0026 签名；不改 RLS |
| H Runtime Acceptance 授权 | 否 | 对应阶段的 Up/Down、RLS、ACL、跨租户、幂等、失败回滚、SKIPPED 分项 | 各阶段源码与 DB 授权完成 | 不连生产；不手工改账本伪造 PASS |

Registry 核对事实：

- 权威控制 SQL：`infrastructure/db/postgres_migration_ledger_control_v2.sql`，seed 覆盖 0001–0022（48 行）。
- 后继扩展：0023 step_order 25、0024 step_order 26、0025 step_order 27、0026 step_order 28；见 `docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE2_IMPLEMENTATION_001/0026_REGISTRY_EXTENSION_V2.sql`。
- 文件系统最高 Migration 为 `0026_commercial_v1_operations.sql` / `.down.sql`；`0027*` 与 `0028*` 不存在。
- 本包不预设下一编号。授权实施阶段必须重新核对 Registry 后确定。

---

## 8. 依赖关系图

```mermaid
flowchart TD
    A01[DR-P31-01 / A-D 源码 已确认] --> P1X[P1-03 平台 KYB 决策 HTTP 入口]
    D0912[DR-P31-09~12 设计方向 已批准] --> LEGAL[法律 / Provider 事实确认]
    LEGAL --> P101[P1-01 VIEW/VERIFY 语义]
    LEGAL --> P102[P1-02 下载/删除请求 API]

    DR02[DR-P31-02 已批准 / 签署待补] --> FIN[FIN-P31-ZERO-JOURNAL-01 已批准拒绝 Journal]
    DR02 --> E_SRC[E 源码授权 — 仍未授权]
    FIN --> E_SRC
    E_SRC --> E_DB[E Migration / PG16 授权 — 仍未授权]
    E_DB --> H_E[H Runtime Acceptance E — 仍未授权]

    DR04[DR-P31-04 待裁决] --> F_SRC[F 源码授权]
    E_DB --> F_SRC
    F_SRC --> F_DB[F Migration / PG16 授权]
    F_DB --> H_F[H Runtime Acceptance F]

    DR03[DR-P31-03 待裁决] --> G_SRC[G 源码授权]
    DR06[DR-P31-06 待裁决] --> G_SRC
    DR08[DR-P31-08 待裁决] --> G_SRC
    G_SRC --> G_DB[G Migration / PG16 授权]
    G_DB --> H_G[H Runtime Acceptance G]

    P1X -.独立并行.-> E_SRC
    P101 -.真实身份资料前必须闭合.-> LEGAL
    P102 -.真实身份资料前必须闭合.-> LEGAL
```

文字依赖：

```text
E 的设计裁决已满足：D-3 DR-P31-02 + D-1 FIN-P31-ZERO-JOURNAL-01 + D-2 MOCK_ONLY_ORDER_BINDING；但 E 仍依赖独立实施授权和 POLICY-004 前置备份。
F 依赖 E binding + DR-P31-04。
G 依赖 DR-P31-03 + DR-P31-06 + DR-P31-08。
H 必须按阶段分别验收，不得用一个阶段 PASS 覆盖另一阶段。
P1-01/P1-02 必须在真实身份资料接入前闭合。
P1-03 可与 E/F/G 并行，但不属于 E/F/G。
```

---

## 9. 各项决策对应的实施和验收边界总结

| 决策 | 可实施范围 | 禁止范围 | 验收门槛 |
|---|---|---|---|
| DR-P31-02 | 新订单权威链路、binding、legacy 提示 | 旧订单回填、伪造 journal/digest、真实资金、tenant_latest_journal fallback | E 源码 + PG16 + 冻结 SHA + 负向测试 |
| DR-P31-03 | unified DEFINER 只读函数、投影、API/UI | app 底表 SELECT、改旧函数签名、IDENTITY 来源提前启用 | 跨来源、ACL、cursor、数据最小化 |
| DR-P31-04 | resolveUnknown 权威核验、失败审计 | 任意 64hex 恢复、过账、撤权、扩 DR-REF 白名单 | 正确/错误 digest、generation、跨租户、角色拒绝 |
| DR-P31-05 | 精确查询 DEFINER 函数与详情页调用 | 改 0026、底表写权限 | 命中/未命中/无权限三态清晰 |
| DR-P31-06 | decide_v2 与 reasonCode 展示 | 改 0026 原函数、补偿双审计、历史回填 | 新审计完整、历史透明、终态保护 |
| DR-P31-08 | 服务端筛选与 keyset cursor | 前端假过滤、OFFSET 正式分页、SKIPPED 混入 PASS | 筛选可见、空态明确、cursor 稳定 |
| FIN-P31-ZERO-JOURNAL-01 | Ledger v1 不生成 Journal；以 `MOCK_ONLY_ORDER_BINDING + FinancialEvent + FinancialObservation` 表达 Mock 证据 | 钱包、余额、payout、真实资金、费用政策、关闭 DR-M1A2-002、Ledger v1 Journal | binding 与 financial_event/checkout/quote/order 同事务绑定，且 `journal_id=NULL` |

---

## 10. 原始批准证据索引

| 证据 | 路径 | 用途 |
|---|---|---|
| A-D 源码实施授权 | 创始人任务书 `GCOS-COMMERCIAL-V1-PHASE3-1-IDENTITY-AD-SOURCE-IMPLEMENTATION-001`（当前对话历史，授权性质 `FOUNDER APPROVED — SOURCE IMPLEMENTATION ONLY`） | 证明 DR-P31-01 设计方向已确认；不补造文件日期 |
| A-D 源码实施报告 | `docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_1_IDENTITY_AD_SOURCE_IMPLEMENTATION_001/SOURCE_IMPLEMENTATION_REPORT.md` | A-D 源码范围与限制 |
| A-D 最终证据审计 | `docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_1_AD_FINAL_EVIDENCE_AUDIT_AND_EG_READINESS_001/FINAL_EVIDENCE_AUDIT_AND_EG_READINESS.md` | P0/P1、E/F/G 就绪矩阵、备份证据 |
| Phase 3.1 P0 决策请求 | `docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_1_OPERATIONAL_P0_DECISION_001/DECISION_REQUEST.md` | DR-P31-01～08 原始方案与替代方案 |
| 身份架构扩展报告 | `docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_1_OPERATIONAL_P0_DECISION_001/FINAL_DELIVERY_REPORT_IDENTITY_EXTENSION.md` | DR-P31-09～12 设计内容与边界 |
| 统一创始人决策包 | `docs/decisions/GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001/` | DR-P31-01～12、FIN 政策、A–H 授权矩阵 |
| 统一审计与权限决策 | `docs/decisions/GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001/UNIFIED_AUDIT_AND_PERMISSION_DECISION.md` | G 阶段来源、权限、数据最小化 |
| 退款证据与财务政策决策 | `docs/decisions/GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001/REFUND_EVIDENCE_AND_FINANCIAL_POLICY_DECISION.md` | E/F 权威证据链与 FIN 独立裁决 |
| Phase 2 权限矩阵源码 | `apps/api/src/platform/commercial-platform.guard.ts` | `platform:refund:resolve` 无 alias、权限冻结 |
| Migration Registry | `infrastructure/db/postgres_migration_ledger_control_v2.sql`、`docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE2_IMPLEMENTATION_001/0026_REGISTRY_EXTENSION_V2.sql` | 当前最高 0026 / step_order 28；本包不预设编号 |

---

## 11. 创始人签署栏

空白签署栏表示正式签署待补；D-1/D-2/D-3 的裁决语义已由当前对话中的创始人统一裁决登记，但不得进入实施。

```text
DR-P31-02（Mock 退款权威证据链）：已登记，签署待补
  裁决：APPROVED — 基于 MOCK_ONLY_ORDER_BINDING，无 Journal

DR-P31-03（平台统一审计）：____________________
  裁决：APPROVED / REJECTED / DEFERRED / 修改后批准：____________________

DR-P31-04（UNKNOWN 退款恢复）：____________________
  裁决：APPROVED / REJECTED / DEFERRED / 修改后批准：____________________
  失败状态：保持 UNKNOWN / 进入 NEEDS_REVIEW（需确认白名单）：__________

DR-P31-05（KYB 精确商户查询）：____________________
  裁决：APPROVED / REJECTED / DEFERRED：____________________

DR-P31-06（KYB 决策 reasonCode）：____________________
  裁决：APPROVED / REJECTED / DEFERRED：____________________

DR-P31-08（审计筛选与分页）：____________________
  裁决：APPROVED / REJECTED / DEFERRED：____________________

FIN-P31-ZERO-JOURNAL-01（独立财务政策）：已登记 APPROVED — REJECT JOURNAL IN LEDGER V1，见独立决策页签署栏。

MOCK_ONLY_ORDER_BINDING：已登记 APPROVED，签署待补。

实施授权（逐项单独勾选，未勾选即未授权）：
E 源码授权：________  E Migration/PG16 授权：________
F 源码授权：________  F Migration/PG16 授权：________
G 源码授权：________  G Migration/PG16 授权：________
H Runtime Acceptance 授权：________

签署人：____________________
签署日期：____________________
```

---

## 12. 最终状态

```text
FOUNDER_DECISION_CLOSURE_PACKAGE: DECISIONS REGISTERED / FORMAL SIGNATURE PENDING
D1_FIN_REJECT_JOURNAL: APPROVED
D2_MOCK_ONLY_ORDER_BINDING: APPROVED
D3_DR_P31_02_BINDING_CHAIN: APPROVED
DR_P31_03/04/05/06/08: PENDING FOUNDER DECISION
E_SOURCE: NOT_AUTHORIZED
E_MIGRATION_PG16: NOT_AUTHORIZED
F_SOURCE: NOT_AUTHORIZED
F_MIGRATION_PG16: NOT_AUTHORIZED
G_SOURCE: NOT_AUTHORIZED
G_MIGRATION_PG16: NOT_AUTHORIZED
H_RUNTIME_ACCEPTANCE: NOT_AUTHORIZED
DR-M1A2-002: REMAINS OPEN
PHASE2_PERMISSION_MATRIX: FROZEN
COMMERCIAL V1 RELEASE READINESS: NOT READY
COMMERCIAL RELEASE STATUS: NOT READY
```
