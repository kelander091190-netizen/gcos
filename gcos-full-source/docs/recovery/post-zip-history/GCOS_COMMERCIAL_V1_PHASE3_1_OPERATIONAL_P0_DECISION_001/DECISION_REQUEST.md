# GCOS Commercial V1 Phase 3.1 — Operational P0 Decision Request

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-OPERATIONAL-P0-DECISION-001`

状态：`PENDING FOUNDER DECISION`

工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`

边界声明：本决策包只进行源码阅读、架构设计、方案比较和文档产出。未修改业务源码，未新增或执行 Migration，未连接数据库，未执行 SQL，未改变 RLS、角色、权限或 DEFINER，未修改冻结语义，未创建正式完整备份包，未接入真实 Provider、真实资金或生产环境。

## 0. 决策摘要

| 编号 | 事项 | 级别 | 推荐方案 | 需创始人裁决的核心问题 |
|---|---|---|---|---|
| DR-P31-01 | KYB 新租户初始化与自助提交/补充/重提闭环 | P0 | 方案 A：保留 0026 枚举，新增 `submission_count` 与受控 DEFINER 提交函数；应用层标签表达 `SUBMITTED` / `RESUBMITTED` | 是否接受“API 标签而非数据库枚举”表达提交/重提 |
| DR-P31-02 | 普通 Mock 订单退款权威证据链 | P0 | 方案 A：将新订单切换到 Quote/Checkout/PaymentIntake/Settlement 权威链路，并建立订单绑定证据；旧订单继续 fail-closed | 是否批准零费率结算 journal 与订单绑定证据 Migration |
| DR-P31-03 | KYB 与退款进入统一平台审计查询 | P0 | 方案 A：新增 `gcos_platform_audit_unified_list(...)` DEFINER 只读投影，不授予底表 SELECT | 是否批准统一审计函数及筛选/分页口径 |
| DR-P31-04 | UNKNOWN 退款恢复权威证据核验 | P1 | 并入 DR-P31-02 的证据绑定，`resolveUnknown` 必须校验 binding digest | 是否把“任意 64hex 可恢复”改为“权威绑定才可恢复” |
| DR-P31-05 | KYB 按 tenant 精确查询 | P1 | 并入 DR-P31-01，新增 `gcos_platform_merchant_review_get` | 是否批准新增只读 DEFINER 函数 |
| DR-P31-06 | 0026 KYB 审计缺 `reasonCode` | P1 | 并入 DR-P31-01/03，新增 `gcos_platform_merchant_review_decide_v2`，不修改 0026 | 是否接受“新审计完整、历史审计不回填” |
| DR-P31-07 | 商户订单处置入口 | P1 | 暂不实施；仅保留查看与退款链路跳转，待 DR-P31-02 落地后再定义动作 | 是否同意本阶段延期 |
| DR-P31-08 | 平台审计筛选与分页不完整 | P1 | 并入 DR-P31-03，统一 keyset cursor、来源/租户/行动/时间过滤 | 是否批准统一替换现有审计页查询口径 |

---

## DR-P31-01 — KYB 新租户初始化与商户自助提交/补充/重提闭环

### 现状证据

- `infrastructure/db/0026_commercial_v1_operations.sql:80-81` 当前枚举为：
  `NOT_SUBMITTED, PENDING, APPROVED, REJECTED, NEEDS_INFO`。
- `0026:109-114` 只为迁移时已存在的非删除租户 seed 一行；`apps/api/src/auth/auth.service.ts:43-67` 新租户注册事务不写 `merchant_review`。
- `0026:117` 对 `gcos_app` 仅授予 `SELECT`；`merchant_review` 为 FORCE RLS，商户无写入通道。
- `0026:217-232` 平台 decide 从 `NOT_SUBMITTED→PENDING` 等迁移合法，但租户无行时报 `COMMERCIAL_V1_REVIEW_TENANT_UNKNOWN`。
- `apps/api/src/merchant/merchant-operations.service.ts:185-215` 仅返回状态，不返回 `reason_code`，无 submit/resubmit。
- `apps/web/src/app/platform/merchants/[id]/page.tsx:28-32` 从最多 100 条列表中 `find`；`apps/api/src/platform/platform-operations.controller.ts:63-67` 固定 `limit=100`。

### 推荐方案 A（推荐）

1. 不修改 0026 枚举，也不改 `gcos_platform_merchant_review_decide` 的冻结签名。
2. 后继 Migration（建议 0027，编号由账本确认）对 `merchant_review` 做附加列：
   - `submission_count INT NOT NULL DEFAULT 0`
   - `last_submitted_at TIMESTAMPTZ`
   - `last_submission_note TEXT`
3. 新增 DEFINER 函数：
   - `gcos_merchant_review_ensure(p_tenant_id CHAR(26))`：注册事务内为新租户确保 `NOT_SUBMITTED` 行；校验 `gcos_tenant_id()` 与 `p_tenant_id` 一致且当前用户为 `MERCHANT_OWNER`。
   - `gcos_merchant_review_submit(p_tenant_id CHAR(26), p_note TEXT, p_policy_version INT DEFAULT 1)`：仅允许 `NOT_SUBMITTED→PENDING`、`NEEDS_INFO→PENDING`；递增 `submission_count`；清空平台 review 字段；写 KYB 审计。
4. API 层输出业务标签：
   - `PENDING` 且 `submission_count<=1` → `SUBMITTED`
   - `PENDING` 且 `submission_count>1` → `RESUBMITTED`
   - `NEEDS_INFO` → `NEEDS_INFO`
   - `APPROVED` / `REJECTED` / `NOT_SUBMITTED` 原样。
5. 商户端新增：
   - `POST /merchant/review/submit`
   - `GET /merchant/review/status` 返回 `reason_code`、业务标签、提交轮次。
6. 平台端新增精确查询函数，见 DR-P31-05。
7. 平台决策后继函数见 DR-P31-06。
8. `APPROVED` 与 `REJECTED` 保持 0026 的终态不可变；KYB 批准不改变 `tenant.status`，运营可用性仍由原状态控制。

### 替代方案

- **方案 B：新增数据库枚举值 `SUBMITTED` / `RESUBMITTED`。** 通过 0027 `ALTER TYPE ... ADD VALUE`，并以同签名后继函数替换 decide 白名单。优点是数据库状态与用户要求字面一致；缺点是枚举值在 PostgreSQL 中不可安全移除，Down 需重建类型或保留不可逆值，且必须替换已冻结的 0026 决策语义，风险和回滚成本明显更高。
- **方案 C：懒初始化。** 在 `reviewStatus` 或 submit 时按需插入。优点是不改注册事务；缺点是平台列表仍可能缺行，且并发首次访问需要额外竞态处理。

### 商业影响

- 商户可在同一后台完成资料提交、按原因补充、重新提交；平台可形成完整 KYB 工作流。
- 不承诺“KYB 通过即自动开店”，避免误招商或绕过运营暂停。

### 合规与资金风险

- 低资金风险：不产生资金或结算副作用。
- 合规风险集中在“谁提交、谁审核、依据是什么”：必须保留 actor、reason_code、policy_version、审计关联，不能仅改状态。
- `REJECTED` 是否允许申诉需创始人明确；本推荐默认终态不可变。

### 数据库影响

- 仅后继 Migration 附加列、函数、审计写入与 EXECUTE 授权；不改 0001 注册语义。
- 不向 `gcos_app` 授予 `merchant_review` 的 INSERT/UPDATE/DELETE。
- 历史行回填：有 KYB 审计证据的按提交事件计数；无证据一律 `submission_count=1`，不得推断重提次数。

### 是否影响冻结架构

- 不改 0026 文件、枚举、表主键、RLS policy、函数签名或 Phase 2 权限矩阵。
- 通过新函数和新列实现；属于后继扩展，但需创始人明确授权。

---

## DR-P31-02 — 普通 Mock 订单退款权威证据链

### 现状证据

- `apps/web/src/app/checkout/[slug]/[productId]/page.tsx:35` 调用 `createOrder`；`apps/web/src/app/pay/[orderNo]/page.tsx:47` 调用 `mockPay`。
- `apps/api/src/order/order.service.ts:325-349` 仅写 `customer_order`、`order_item`、`order_access`。
- `order.service.ts:390-438` 的 `mockPay` 只 CAS 订单为 paid 并确保 entitlement，不调用 Quote、PaymentIntake、OrderSettlementLedgerAdapter。
- `apps/api/src/refund/refund.service.ts:105-115` 对缺 `quoteSnapshot` 或 `originalJournalId` 的订单稳定返回 422 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING`。
- `infrastructure/db/0025_refund_lifecycle.sql:509-549` 的 quote 来自 trust anchor/bridge，但 journal 取当前租户最新非冲正 journal，不按订单精确绑定。
- `apps/api/src/financial-ledger/adapters/order-settlement-ledger.adapter.ts:100-132` 在当前 v1 零费率策略下写 `financial_event` 与 POSTED 转换，不产生 journal。
- `apps/api/src/refund/refund.service.ts:367-396` 的 `resolveUnknown` 只通过 `assertEvidenceDigestSafe` 验证 64 位小写 hex，未验证与权威凭证绑定。

### 推荐方案 A（推荐，需财务政策裁决）

1. 新订单切换到既有权威链路：Cart → Quote → `POST /buyer/checkout` → PaymentIntake → OrderSettlementLedgerAdapter。
2. 不复制 R2 测试夹具中的手工 `financial_event` / `journal` 插入，不伪造 `"0"*64` digest 或随机 journal。
3. 创始人/财务批准后，为 Mock 零费率订单定义**真实但最小**的结算 journal 策略：
   - 金额来自 consumed Quote 的已验证快照；
   - 费用为 0，策略版本固定；
   - journal 与 `financial_event`、`checkout_attempt`、`quote`、`order_id` 同事务绑定；
   - 不新增钱包、余额、payout、真实 Provider 或真实资金。
4. 新增订单绑定证据表（建议 0028）：
   - `tenant_id`、`order_id`、`order_item_id`、`quote_id`、`checkout_attempt_id`、`financial_event_id`、`journal_id`、`evidence_sha256`、`policy_version`、`created_at`
   - 唯一约束 `(tenant_id, order_id)`，并校验 journal 未冲正。
5. 新增 `gcos_refund_load_order_context_v2(...)`：优先按 `(tenant_id, order_id)` 读取 binding；quote 金额/币种/摘要不一致、journal 缺失或已冲正则 fail-closed。Refund repository 改用 v2。
6. 旧的标准 `createOrder→mockPay` 订单继续稳定 422，并在商户/买家页面明确显示“该订单无可验证结算证据，不支持退款”。
7. UNKNOWN 恢复必须绑定同一证据，见 DR-P31-04。

### 替代方案

- **方案 B：维持 fail-closed，不生成 journal。** 保留当前 422，前端明确不可退款。合规最稳，但普通 Mock 订单无法退款，运营闭环不完整。
- **方案 C：为旧订单批量回填证据。** 不推荐。历史订单缺少可信 quote/journal，回填等同伪造凭证，可能形成错误财务与退款记录。
- **方案 D：只改 0025 的“最新 journal”查询为按 order 关联。** 不足以解决根因，因为标准订单根本没有 journal；且会触碰冻结退款语义。

### 商业影响

- 方案 A 让新 Mock 订单具备可解释、可审计的退款能力；方案 B 会把退款限定在已有权威链路订单。
- 需要同步调整公开购买页，否则用户仍从不可退款链路下单。

### 合规与资金风险

- 高风险：任何伪造 journal/digest 都可能造成错误过账、错误退款或权益撤销。
- 必须通过订单绑定、金额/币种一致性、quote hash、generation、幂等键和 immutable audit 控制。
- 零费率 journal 必须有明确财务政策依据；不能把 observation-only 记录包装成资金结算。
- 不接真实资金，不改变 PAY-SM / PAY-EI / 0024 / 0025 冻结语义；通过后继函数和绑定表实现。

### 数据库影响

- 预计新增 1 张证据绑定表、1–2 个 DEFINER 只读/核验函数、必要 GRANT。
- 不改 0024/0025 文件；不删除或重写历史 journal/audit。
- 需要 PG16 隔离库验证：订单绑定唯一性、重复退款、累计退款、跨租户、journal 冲正、UNKNOWN 恢复。

### 是否影响冻结架构

- 不改 `gcos_quote_order_finalize` 签名、PAY-SM、PAY-EI、DR-REF、0024/0025 文本。
- 改的是调用链与后继只读/绑定对象；属于重大业务语义扩展，必须有独立创始人批准。

---

## DR-P31-03 — KYB 与退款进入统一平台审计查询体系

### 现状证据

- `apps/api/src/platform/platform.service.ts:132-133` 调用 `gcos_platform_audit_list`。
- `infrastructure/db/0007_platform_admin.sql:384-398` 仅投影 `platform_audit_log`，且无 tenant/action/actor/time 过滤与 cursor。
- `0024_financial_ledger.sql:481-498` 定义 `financial_audit_log`；`0025_refund_lifecycle.sql:338-356` 定义 `refund_audit_log`。
- 两表均受 FORCE RLS 与应用角色权限约束，运营侧不能直接 SELECT 底表。
- `0026:242-250` 的 KYB decide 写 `financial_audit_log`，但 payload 未包含 `reasonCode`。

### 推荐方案 A（推荐）

新增 DEFINER 只读函数（建议 0027）：

```sql
public.gcos_platform_audit_unified_list(
  p_token_hash   TEXT,
  p_source       TEXT    DEFAULT NULL,
  p_tenant_id    CHAR(26) DEFAULT NULL,
  p_actor        TEXT    DEFAULT NULL,
  p_action       TEXT    DEFAULT NULL,
  p_from         TIMESTAMPTZ DEFAULT NULL,
  p_to           TIMESTAMPTZ DEFAULT NULL,
  p_limit        INT     DEFAULT 100,
  p_after        TEXT    DEFAULT NULL
) RETURNS JSONB
```

- 权限门：`gcos_platform_require(p_token_hash, 'platform:audit:read')`，沿用 OWNER/ADMIN，不改矩阵。
- 来源投影：`PLATFORM` / `FINANCIAL` / `REFUND` / `KYB`。
  - `KYB` 为 `financial_audit_log` 中 `target_table='merchant_review'` 或 `action LIKE 'MERCHANT_REVIEW%'` 的视图。
- 统一字段：`source, auditId, tenantId, actorId, actorRole, action, targetTable, targetId, reasonCode, beforeDigest, afterDigest, evidenceSha256, requestId, createdAt, cursor`。
- 分页：按 `(created_at, audit_id, source)` keyset cursor，禁止 OFFSET 作为正式分页。
- 只向 `gcos_app` 授予函数 EXECUTE，不授予三张审计底表 SELECT。
- 前端新增筛选与“加载更多”，SKIPPED 的审计来源必须显示为空态而非混入 PASS。

### 替代方案

- **方案 B：直接给平台应用角色授予底表 SELECT，前端分表查询。** 简单但破坏最小权限、RLS 和审计边界，不推荐。
- **方案 C：创建物化视图。** 查询快，但审计追加后刷新延迟与一致性与合规查询冲突，不推荐。
- **方案 D：只扩展现有 `gcos_platform_audit_list`。** 会因参数签名变化影响冻结函数，且无法干净映射三套字段，不推荐。

### 商业影响

- 平台运营可在单一页面按商户、行动者、动作、时间和来源追踪 KYB、退款与财务操作。
- 减少跨页人工对账，提高争议处理效率。

### 合规与资金风险

- 审计为只读投影，不修改历史记录。
- 必须保留 actor、reason_code、request_id、digest、evidence 关联；不得输出 token、密码、密钥或原始凭证。
- 不同来源的时间字段语义需在 UI 明示（`created_at` / `recorded_at` 统一映射为 `createdAt`）。

### 数据库影响

- 新增 1 个 DEFINER 函数和精确 GRANT；不新增审计底表。
- `gcos_commercial_v1_definer` 需对 `refund_audit_log`、`platform_audit_log` 增加只读权限；`financial_audit_log` 已有 SELECT/INSERT。
- 不改任何表 RLS、trigger 或 immutability guard。

### 是否影响冻结架构

- 不修改 0007、0024、0025、0026 文本；不更改 `gcos_platform_audit_list` 签名。
- 新函数与 API 属于后继扩展；权限仍使用 Phase 2 已批准的 `platform:audit:read`。

---

## DR-P31-04 — UNKNOWN 退款恢复的权威证据核验（P1，并入 DR-P31-02）

### 推荐方案

- `resolveUnknown` 不再只验证 64 位 hex；必须调用证据核验函数，确认：
  1. 当前操作者具有 `platform:refund:resolve`；
  2. `expectedGeneration` 匹配；
  3. 输入的 `evidenceSha256` 等于该 refund 的 order binding digest；
  4. binding 的 quote/journal 仍有效且未冲正。
- 不匹配时保持 `UNKNOWN` 或进入 `NEEDS_REVIEW`（需选择），不得过账、不得撤销权益。
- 审计写入 `refund_audit_log`，包含 reasonCode 与 evidence digest。

### 替代方案

- 维持当前格式校验：最低改动，但任意 64hex 可触发成功与资金副作用，不推荐。
- 仅校验 `evidenceSha256` 是否存在于 `financial_event.payload_sha256`：仍可能跨订单误绑定，不推荐。

### 商业/合规/资金影响

- 直接阻断伪造证据恢复，降低错误过账与错误撤权风险。
- 平台处理 UNKNOWN 的操作会更严格，需要配套 UI 说明。

### 数据库影响 / 冻结架构

- 依赖 DR-P31-02 的 binding 与核验函数；不改 PAY-SM，不改退款主状态机文本。
- 若选择 `NEEDS_REVIEW` 作为失败状态，需确认 DR-REF 状态白名单是否已支持；未支持则默认保持 `UNKNOWN`。

---

## DR-P31-05 — KYB 按 tenant 精确查询（P1，并入 DR-P31-01）

### 推荐方案

新增 `gcos_platform_merchant_review_get(p_token_hash TEXT, p_tenant_id CHAR(26)) RETURNS JSONB`，权限 `platform:merchant:read`，未找到返回明确空对象/错误，不依赖 100 条截断列表。平台商户详情页改为调用该函数。

### 替代方案

- 增大 list limit：只是推迟问题，仍受 cap 限制。
- 前端分页遍历：网络与权限成本高，且无法保证目标租户出现在已遍历页。

### 商业/合规/资金影响

- 避免 >100 商户时误报“未提交”，提升审核准确性；无资金副作用。

### 数据库影响 / 冻结架构

- 新增 1 个 DEFINER 只读函数与 EXECUTE 授权；不改 0026 原函数。

---

## DR-P31-06 — 0026 KYB 审计原因码缺失（P1，并入 DR-P31-01/03）

### 推荐方案

- 新增 `gcos_platform_merchant_review_decide_v2`，签名沿用 0026 decide 参数，内部调用已有 `gcos_commercial_v1_write_audit` 时加入 `'reasonCode', p_reason_code`。
- API controller 改调用 v2；旧函数保留但不作为主路径。
- 历史审计行不回填、不修改；统一审计页对历史行显示“原因码未记录”。

### 替代方案

- 直接修改 0026 decide 函数体：违反冻结边界，不推荐。
- 新增补偿审计行：会造成同一决策双审计，增加对账歧义，不推荐。

### 商业/合规/资金影响

- 新决策具备完整原因码；历史完整性缺口透明披露。
- 无资金副作用。

### 数据库影响 / 冻结架构

- 新增同参数不同名函数；不改 0026 文本和原函数签名。
- 需注意函数重载与 ACL 精确授予，避免 PUBLIC 执行。

---

## DR-P31-07 — 商户订单处置入口（P1）

### 推荐方案

- 本阶段暂不开放取消/退款快捷动作；保留“查看详情”和已有退款申请入口。
- 待 DR-P31-02 通过后，单独定义 `REFUND_REQUEST` 入口的状态前置、幂等、审计和证据提示。

### 替代方案

- 立即开放商户取消订单：需定义订单状态机、买家通知、退款联动与权限，风险超出本决策包。
- 仅前端加按钮但后端不实现：会造成假功能，不允许。

### 商业/合规/资金影响

- 短期商户处置能力仍有限；但避免无资金依据的操作进入系统。
- 取消若涉及已支付订单即具资金风险，必须独立审批。

### 数据库影响 / 冻结架构

- 本决策推荐项无数据库影响；未来实现不得改 0006 订单状态语义。

---

## DR-P31-08 — 平台审计筛选与分页不完整（P1，并入 DR-P31-03）

### 推荐方案

- 平台审计页改用 DR-P31-03 的统一函数，支持 source/tenant/actor/action/time 筛选与 keyset cursor。
- 现有 `gcos_platform_audit_list` 保留兼容，不作为运营主路径。

### 替代方案

- 仅在前端本地过滤已加载的 100 条：会误导运营人员，不推荐。

### 商业/合规/资金影响

- 提升可追责性；无直接资金副作用。
- 筛选条件与结果集必须可见，避免“看起来无记录”的误判。

### 数据库影响 / 冻结架构

- 由 DR-P31-03 函数承载；不修改 0007 原函数。

---

## 创始人待签署选择

请在每一项后填写 `APPROVED_A` / `APPROVED_B` / `DEFERRED` / `REJECTED`：

1. DR-P31-01：__________
2. DR-P31-02：__________（若 A，需同时确认零费率 journal 财务政策：__________）
3. DR-P31-03：__________
4. DR-P31-04：__________
5. DR-P31-05：__________
6. DR-P31-06：__________
7. DR-P31-07：__________
8. DR-P31-08：__________

未签署前，所有事项保持 `PENDING FOUNDER DECISION`，不得实施源码或数据库变更。

---

# 修订 R2 — Identity Verification Extension（2026-12-04）

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-IDENTITY-VERIFICATION-EXTENSION-001`

修订性质：追加 KYB/KYC/UBO 身份核验体系决策，不覆盖、不改变 DR-P31-01 至 DR-P31-08 的原文、推荐方案、状态或签署栏。

R2 摘要：

| 编号 | 事项 | 级别 | 推荐方案 | 核心裁决问题 |
|---|---|---|---|---|
| DR-P31-09 | KYC 核验对象与适用范围 | P0 | 按地区/业务/风险/Provider 条件触发；买家默认不 KYC | 是否接受分层适用范围而非全员 KYC |
| DR-P31-10 | KYB/KYC 关联数据模型 | P0 | 独立主体、关系、案件、证据、决策、历史模型；不塞入 merchant_review | 是否批准多主体多关系建模 |
| DR-P31-11 | 身份资料安全与隐私控制 | P0 | 独立隔离存储、加密、最小权限、访问审计、法务化保留策略 | 是否批准独立身份资料域，不复用商品文件系统 |
| DR-P31-12 | KYB/KYC 与 Provider、运营及资金权限边界 | P0 | 身份核验通过不自动授予运营、支付、结算或提现权限；Provider 合同独立门槛 | 是否接受所有身份通过结果只产生平台内部事实 |

## DR-P31-09 — KYC 核验对象与适用范围

### 推荐方案 A（推荐）

1. 区分商户自然人负责人、董事、法定代表人、UBO、授权代表、其他法定/Provider 要求人员和买家。
2. 按地区、业务类型、风险等级、Provider 要求确定核验范围；未知或冲突时 fail-closed 进入人工复核。
3. 买家默认不进行 KYC；仅在法律、Provider 合同、已批准风控规则或创始人明确批准场景下触发独立买家 KYC 案件。
4. 所有具体阈值、地区清单、UBO 穿透规则、高风险行业定义均标记 `LEGAL_OPINION_REQUIRED` / `PROVIDER_CONTRACT_REQUIRED`，不在本阶段断言。
5. 自然人 KYC 案件独立于企业 KYB 摘要，不写入 `merchant_review` 单字段。

### 替代方案

- **方案 B：所有商户相关人员与所有买家强制 KYC。** 覆盖广但成本、隐私和法律风险最高，且无法律/合同依据，不推荐。
- **方案 C：仅核验商户自然人负责人。** 简单但无法覆盖 UBO、董事、法定代表人和授权代表风险，不推荐作为最终形态。

### 商业影响

- 分层触发减少对正常买家和低风险商户的摩擦。
- 高风险场景可追加核验，但需要清晰 UI 告知与客服口径。

### 合规与资金风险

- 不默认要求买家 KYC，避免无依据收集敏感资料。
- 具体法律义务尚未确认，存在 `LEGAL_OPINION_REQUIRED` 残余风险。
- 身份核验本身不产生资金权限。

### 数据库影响

- 未来可能需要主体、关系、案件、证据元数据和策略结果记录。
- 本决策包阶段不新增任何表或字段。

### 是否影响冻结架构

- 不改 0001–0026、PAY-SM、PAY-EI、Financial Ledger、Refund Lifecycle。
- 仅新增设计边界。

## DR-P31-10 — KYB/KYC 关联数据模型

### 推荐方案 A（推荐）

1. 建立独立对象：
   - `MerchantEntity`
   - `NaturalPerson`
   - `PersonRelationship`（UBO / Director / Legal Representative / Authorized Representative）
   - `VerificationCase`
   - `VerificationEvidence`
   - `VerificationDecision`
   - `ReviewHistory`
2. `merchant_review` 仅保留企业层 KYB 摘要，不承载多个自然人的 KYC 状态。
3. 一个自然人可关联多个企业；一个企业可有多个 UBO/董事/授权代表；每个角色是独立关系记录。
4. 关系带角色、范围、生效/失效时间和状态。
5. 每次核验独立成 case；重新提交、过期复核、风险暂停均新建或追加历史，不覆盖历史。
6. 企业主体与自然人主体必须分离；`merchant_profile` 不作为身份事实来源。

### 替代方案

- **方案 B：扩展 `merchant_review` 增加多个自然人字段。** 简单但无法表达多对多、角色有效期、多次核验和历史，不推荐。
- **方案 C：只建 VerificationCase，不建主体/关系表。** 可记录核验但无法回答“谁以什么身份代表哪个企业”，不推荐。

### 商业影响

- 支持复杂股权与控制结构，便于后续 Provider 与平台审核。
- 建模复杂度高于单表方案，需要清晰审核界面。

### 合规与资金风险

- 能保留每个自然人与每个角色的独立证据链，降低误把个人通过视为企业通过的风险。
- 资料最小化与生命周期都必须由后续设计落实。

### 数据库影响

- 后继 Migration 可能需要独立主体表、关系表、案件表、证据元数据表、决策表和复核历史表。
- 不修改 0026 原表语义；不把自然人状态合并到 `merchant_review`。
- 本阶段不创建、不注册、不执行 Migration。

### 是否影响冻结架构

- 不改 0001–0026 文本；不改 PAY-SM/PAY-EI/DR-REF。
- 属于新增身份域，需独立创始人批准。

## DR-P31-11 — 身份资料安全与隐私控制

### 推荐方案 A（推荐）

1. 身份文件使用独立 bucket/前缀、独立密钥、独立元数据表和独立访问控制。
2. 禁止复用 `file_object` 与 `apps/api/src/files/file.service.ts` 的商品上传/扫描/下载交付体系。
3. 静态与传输中均加密；记录 SHA-256、object version、size、content type、key ref、policy version。
4. 默认脱敏展示证件号、出生日期、地址与文件内容；完整查看必须基于 case/purpose 授权。
5. 所有预览、下载、导出、核验、删除请求写入 `identity_access_audit`，并进入统一审计 `IDENTITY` 来源。
6. 批量导出默认禁用；跨境传输与具体保留期限待法律意见确认。
7. 资料更新走新 case，不覆盖历史证据；到期、撤销、风险暂停有独立状态。
8. 测试环境禁止使用真实身份证明资料。

### 替代方案

- **方案 B：复用现有 MinIO 商品文件系统。** 成本低，但会混入数字交付、presigned download、附件与商品扫描链路，且 `purpose` 仅允许商品封面/数字交付，不推荐。
- **方案 C：只存外部 Provider 结果，不存任何证据元数据。** 无法审计与复核，也无法证明决策依据，不推荐。

### 商业影响

- 安全设计会增加实现成本，但避免身份资料被误交付或越权访问。
- 审核效率需要通过专用工作台保障，而不是开放通用文件下载。

### 合规与资金风险

- 高风险隐私领域；具体保留期限、删除例外和跨境传输均为 `LEGAL_OPINION_REQUIRED`。
- 身份资料泄露风险高于普通商品文件，必须默认拒绝与最小权限。

### 数据库影响

- 未来可能需要证据元数据表、访问审计表和独立存储配置。
- 不向 `gcos_app` 或平台前端授予底表直接读权限。
- 本阶段不新增表、不上传真实资料。

### 是否影响冻结架构

- 不改商品文件系统、支付、结算、退款、RLS、角色或 DEFINER。
- 属于新增身份资料域，需独立批准。

## DR-P31-12 — KYB/KYC 与 Provider、运营及资金权限边界

### 推荐方案 A（推荐）

1. GCOS 自身职责限定为商户身份资料管理、平台审核、风险处置、访问控制和审计。
2. 商户与自然人承担资料真实性责任；GCOS 审核不替代 Provider 或监管结论。
3. 身份核验 Provider 与支付 Provider 的职责必须由正式合同、法律意见和技术安全评估确认，当前均为 `PROVIDER_CONTRACT_REQUIRED`。
4. 明确以下不得自动发生：
   - KYB 通过不自动激活商户；
   - KYC 通过不自动授权支付；
   - KYB/KYC 通过不自动授权资金处理、结算或提现；
   - Provider 批准与正式合同权限仍是独立门槛。
5. 平台可基于身份结果执行暂停、补充、拒绝、复核等内部风险处置，但不产生资金副作用。
6. 当前系统没有提现/Payout 能力；任何未来能力必须独立授权，不得借身份核验扩展引入。

### 替代方案

- **方案 B：把 KYC VERIFIED 直接映射为支付/结算/提现资格。** 会绕过 Provider 与资金门槛，风险不可接受，不推荐。
- **方案 C：完全由 Provider 决定，GCOS 不保存平台决策。** 无法形成平台内部可追责审计，不推荐。

### 商业影响

- 身份核验结果可用于平台准入与风险处置，但不会直接带来资金能力。
- 商户可能仍需完成 Provider 独立审批，需在产品文案中明确说明。

### 合规与资金风险

- 核心资金隔离原则已明确，剩余风险在法律义务和 Provider 合同未确认。
- 不得接入真实 Provider、真实资金或生产环境，除非另行批准。

### 数据库影响

- 本决策本身无数据库变更。
- 未来可以通过策略表/决策表记录“身份要求满足”事实，但不得把它作为资金权限表。

### 是否影响冻结架构

- 不改 Phase 2 权限矩阵；不改 PAY-SM、PAY-EI、Financial Ledger、Refund Lifecycle。
- 不引入钱包、提现或真实 Provider。

---

## 创始人待签署选择（修订 R2）

请在每一项后填写 `APPROVED_A` / `APPROVED_B` / `DEFERRED` / `REJECTED`：

9. DR-P31-09：__________
10. DR-P31-10：__________
11. DR-P31-11：__________
12. DR-P31-12：__________

DR-P31-01 至 DR-P31-08 的签署栏保持原文不变。未签署前，DR-P31-09 至 DR-P31-12 保持 `PENDING FOUNDER DECISION`，不得实施源码、数据库、Provider 或身份资料处理变更。
