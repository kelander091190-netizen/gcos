# 10 — WP-3 原件核对与 DRQ-001 四层对照报告

- 任务编号：GCOS-POST-RECOVERY-READONLY-VERIFICATION-001 / 提案 A
- 性质：FOUNDER AUTHORIZED / READ ONLY（不得修改源码、SQL、Migration、数据库、权限）
- 执行时间：2026-11-28（GMT+8）
- 工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\`
- 恢复档案：`E:\AI智能\2026-11-27-22-41-29\GCOS_RECOVERY_20261127\`
- 证据等级：E1 逐字对话 / E2 摘要 / E3 WorkBuddy 报告 / E4 创始人批准 / E5 缺失未确认
- 来源类别：Z=ZIP 直接证明 / F=创始人当前上下文 / H=历史报告声明 / C=当前工作区核验 / U=未验证

> **停止状态：DRQ-001 仍开放，交易主链路未恢复。** 本报告只核对证据、记录真实行为、给出裁决建议，不修改任何冻结文件或业务源码，不执行 SQL。

---

## 1. 检索范围

| 检索位置 | 范围 | 结果摘要 |
|---|---|---|
| 两工作区文件名 | `*WP-3*` / `*WP3*` / `*DRQ*` / `*DECISION_REQUEST*` | **0 命中**（无 WP-3 命名文件、无 DRQ-001 命名文件） |
| `03_RECOVERY_EVIDENCE_20261127/` | WP-3 相关 10 份证据文档内容 | 命中 10 份，均为**摘要/引用**，非原件 |
| `02_DOCUMENTATION_BACKUP_20261126/02_设计文档及其他产出/`（ZIP 文档） | 设计决策、实现报告、验收报告、Decision Request、Migration 0013 报告 | 命中多份**ZIP 原生文档**（见 §2、§3） |
| `GCOS_WORKSPACE_20261127/apps/api/src/quote/`、`infrastructure/db/0013_quote_fee.sql` | 当前实际源码与 SQL | 全部命中（见 §4、§5） |
| 全局 | `38 passed` / `130 passed` / `143 skipped` | ZIP 文档中为 44/65/90 passed、143 skipped；`38 passed` 仅见于创始人授权登记册摘要 |

---

## 2. 原件清单（含 SHA-256、大小、是否原件）

### 2.1 WP-3 专属原件：NOT FOUND / NOT PROVIDED

| 要求原件 | 状态 | 依据 |
|---|---|---|
| WP-3 原始实施任务书 | **NOT FOUND** | 文件名与内容检索 0 命中 |
| WP-3 原始实施报告 | **NOT FOUND** | 同上；38 passed 无 ZIP 对应文件 |
| WP-3 独立验收报告 | **NOT PROVIDED / NOT VERIFIED** | `GCOS_POST_ZIP_HISTORY_MISSING_ITEMS.md` MIS-014 明确记录 |
| DRQ-001 权威原件（§5.2） | **NOT FOUND（未归档为文件）** | §5.2 原文仅存在于创始人本轮任务书/此前决策文本，工作区无该文件 |
| WP-3 对应 Decision Request / ADR / 变更记录 | **NOT FOUND** | 文件名与内容检索无专属命中 |

### 2.2 ZIP 原生相关原件（真实文件，可核验）

以下文件由 ZIP 快照直接恢复，`02_DOCUMENTATION_BACKUP_20261126/02_设计文档及其他产出/` 为根：

| 文件 | 字节 | SHA-256 | 是否原件 | 证据等级 | 支持的具体结论 |
|---|---|---|---|---|---|
| `docs/MVP05_S1_DESIGN_DECISIONS.md` | 31,994 | `b9c2d0c692b8026e8d46307801ef1868ac10397ab3522929cdf30f8979ef7c94` | ZIP 原生文件（归档决策，**非 WP-3 报告**） | E2·Z | D1-04 归档决策：同 Key 同内容 Hash → 首次订单；同 Key 不同内容 → 幂等冲突；**不允许仅凭 Key 相同返回原订单**（`:242-244/266/277`） |
| `根目录报告与归档/GCOS_MVP05_S1_B_CODING_IMPLEMENTATION_REPORT.md` | 12,781 | `1ec70c253c62c393f92d03c8f5ee827eed947a83350b54b8ea47d8d03801d292` | ZIP 原生实施报告 | E2·Z | A2 契约：已消费合法回放→返回原订单；**同 quote 不同 requestHash→409**（`:60`） |
| `根目录报告与归档/GCOS-MVP05-OPEN-2-3-DECISION-REQUEST-001-REPORT.md` | 28,296 | `e3ce5d216f853d8df0f530e77fbcf78a2a84d58746101ea3f18d9df798280b52` | ZIP 原生 Decision Request 报告 | E2·Z | `QUOTE_ALREADY_CONSUMED`（成功回放）与 `QUOTE_IDEMPOTENCY_CONFLICT`（冲突）语义相反，**明确禁止复用**（`:98/118`）；设计稿 §12 #16 要求独立映射 |
| `docs/GCOS_MVP05_OPEN_2_AMOUNT_CONSISTENCY_DESIGN_REPORT.md` | 23,841 | `54d12a07f2418f52e54dff8f54887f98ad53ee87da73f3650a64871c750dc7a0` | ZIP 原生设计报告 | E2·Z | 已消费为幂等回放返回原订单，**同键不同内容走 409**（`:213`）；T11/T13 回放测试声明（`:238-240`） |
| `根目录报告与归档/GCOS_MVP05-S1-A-IMPLEMENTATION-001-REPORT.md` | 10,354 | `e0888683e4d1ff6ae2d207ef9edb4f656d0ddfe64d420e0eac66961e463430b4` | ZIP 原生实施报告 | E2·Z | S1-A 实现历史声明 |
| `根目录报告与归档/GCOS_MVP05_S1_MIGRATION_0013_CORRECTION05_FINAL_ACCEPTANCE.md` | 14,194 | `d69c6cc5e93acdff948a63eaf36d34ccb82a64e2035d8189d4ff796a819d12b3` | ZIP 原生验收报告 | E2·Z | 重放必须返回首次成功 `consumed_order_id`；**两个不同请求竞争同一 Quote，只允许一个成功，另一个得到明确冲突**（`:60/74`） |
| `根目录报告与归档/GCOS_OPEN_4_5_FOUNDER_DECISION_ARCHIVE_REPORT.md` | 9,040 | `f96b4b025409b03390aa71116f19ec04745f8a5c00e1d34c9bf33f73682c3d88` | ZIP 原生决策归档 | E2·Z | OPEN-4/5 决策历史 |
| `根目录报告与归档/GCOS_OPEN_5_IDEMPOTENCY_DESIGN_REPORT.md` | 10,683 | `839ce4eeb00434420a0f7ae92e70c57460d4523e0e597b498db57b5dfdd7420a` | ZIP 原生设计报告 | E2·Z | OPEN-5 幂等设计历史 |

**关键区分**：上述 ZIP 原生文档**没有一份名为 WP-3**，它们的 SHA 与创始人授权登记册中 WP-3「38 passed / 130 passed」声明也不对应；它们是 S1/Migration/OPEN 阶段文档，只能作为**旁证**，不能冒充 WP-3 实施/验收原件。

### 2.3 当前源码原件（真实文件，可核验）

| 文件 | SHA-256 | 来源 |
|---|---|---|
| `apps/api/src/quote/quote.service.ts` | `362d6ea0f2e927ab2b61446326d4c94a74c1d9d050943dfe851a1ccdacc66bfb` | C·Z |
| `apps/api/src/quote/quote-error.ts` | `3cb2c811ade3b9054fe420d882840dec160d1992d193e8e6bdd0441c34266a01` | C·Z |
| `apps/api/src/quote/quote.dto.ts` | `93227215a8c2e8fbbb89900c678be061a5caab4097d5129003cb3969cbb173a6` | C·Z |
| `apps/api/src/quote/quote.controller.ts` | `2a0413b03bc6a44b7c6ce10ba311f4efa62d695ec1fac4a82db93c5f38b9e0aa` | C·Z |
| `apps/api/src/quote/quote.service.test.ts` | `fa4a43ad0b369a4f00189ab8fa4aa2abe7cb1e5c05ad640861834169e230b900` | C·Z |
| `apps/api/src/quote/quote-error.test.ts` | `860ab07c2d63b9630536081287b62b783fc7fa64b813fa373c79ba7947c08089` | C·Z |
| `infrastructure/db/0013_quote_fee.sql` | `a7ef1228d135921c3e29a0c80943c4cccb227e9e21471b978cef46f87adcc0bb` | C·Z（**与创始人授权登记册记录的 0013 up SHA 完全一致**） |

---

## 3. DRQ-001 §5.2 原文核对（E4·F，未归档为文件）

任务书 §5.2 的核心要求（逐条摘录语义）：

1. 同一 Quote + 同一有效 Token，即使 `requestId` 不同，重复消费返回首次消费生成的原订单 **HTTP 200**。
2. `requestId` **仅作追踪标识，不参与消费身份判定**。
3. Token 有效性/撤销/过期由数据库门面验证。
4. 历史 WP-3 实施记录声明：`$9 = tokenHash`、`$10 = q.request_hash`、`hashToken(dto.requestId)` **不应参与 Token 身份验证**。
5. active + expired 应用层拒绝；consumed + expired 进入数据库门面。
6. 注意：WP-3 实施与测试结论来自历史摘要，继续开发前应只读对照当前源码，**不得声称已在恢复副本重新验证**。

**核对结论**：本报告 §4–§6 即为该条要求的只读对照。§5.2 原文无工作区文件、无 SHA，只有任务书文本，因此证据等级为 E4·F，**不能作为已归档权威原件**。

---

## 4. `$9` / `$10` 与 request_hash 实际语义（Service 层）

`quote.service.ts`：

| 环节 | 位置 | 代码事实 | 派生输入 |
|---|---|---|---|
| 建 Quote | `:140` | `requestHash = computeRequestHash(dto.productId, dto.regionCode)` | **商品 ID + 地区**（`createHash('sha256').update(JSON.stringify({productId, regionCode}))`，`:64-67`） |
| 落库 | `:186-193` | 该值写入 `quote.request_hash` 列（`INSERT … ON CONFLICT (tenant_id, idempotency_key) DO NOTHING`） | 同上 |
| 同键重试比对 | `:222` | `row.request_hash !== requestHash` → 409 | 内容哈希（同键同内容） |
| 消费 | `:319-320` | `tokenHash = hashToken(dto.accessToken)`；`requestHash = hashToken(dto.requestId)` | **请求 ID 的 SHA-256**（`hashToken = sha256(token)`，`crypto.ts:44-46`） |
| 消费重放判定 | `:342-343` | consumed 态：`q.request_hash !== requestHash` → `this.conflict()` → 409，**不调用门面** | 见下方「结构性发现」 |
| 传门面 | `:366-380` | 第 9 参 `$9 = tokenHash`；第 10 参 `$10 = requestHash = hashToken(dto.requestId)` | — |

**结构性发现（本次新确认，不裁决）**：建 Quote 时 `request_hash` 由 `computeRequestHash(productId, regionCode)` 生成，消费重放时却用 `hashToken(dto.requestId)` 与之比对——**两个派生函数、两组输入完全不同**。在真实运行链路中，除非客户端刻意让 `dto.requestId` 等于 `{"productId":…,"regionCode":…}` 的序列化文本，否则两者不可能相等。因此「同 Quote + 同 requestId → 返回原订单」的合法重放分支在真实数据下**结构性不可达**。

对照证据：`quote.service.test.ts:229-250` 的「legal replay」测试通过，是因为测试夹具**手工把 `request_hash` 设为 `hashTokenForTest('order-req-1')`**（`:233`），这与生产 `createQuote` 写入的 `computeRequestHash(productId, regionCode)` 不是同一算法；该测试覆盖的是合成夹具，不是生产写入路径。`quote.service.test.ts:360-372` 明确断言「不同 requestHash → 409」。

---

## 5. 数据库门面实际行为（SQL 层）

`0013_quote_fee.sql`（SHA `a7ef1228…887adcc0bb`）：

- 门面签名 `:618-620`：`gcos_quote_order_finalize(..., p_token_hash CHAR(64), p_request_hash CHAR(64))`；`$9=p_token_hash`、`$10=p_request_hash`（参数顺序与 `quote-types.ts` 的 `QuoteFinalizeParams` 一致）。
- 消费分支 `:652-667`：`IF v_q.status = 'consumed' THEN IF v_q.request_hash IS DISTINCT FROM p_request_hash THEN RAISE EXCEPTION 'QUOTE_IDEMPOTENCY_CONFLICT' USING ERRCODE = '22023'; END IF; ... RETURN;` —— 合法回放返回 `v_q.consumed_order_id`，**同 request_hash 才回放，不同则 409**。
- 门面**不**重新派生 request_hash；它比较的是落库值与传入值。
- 与 §4 的「结构性发现」叠加：Service 传入的 `$10 = hashToken(dto.requestId)`，而落库值是 `computeRequestHash(productId, regionCode)`，因此即便请求走到门面，consumed 态也会因 request_hash 不同而抛 409（若先经 Service 层 `:342-343`，则已在应用层抛 409，根本不进门面）。
- 错误映射：`quote-error.ts` 将 `22023 + QUOTE_IDEMPOTENCY_CONFLICT` 精确映射 409；`22023 + QUOTE_AMOUNT_MISMATCH` 精确映射 422；`P0002 → 404`；`42501 → 403`。

---

## 6. 测试覆盖核对

| 测试文件 | 覆盖点 | 结论 |
|---|---|---|
| `quote.service.test.ts` | D1 首次明文 Token（`:127`）、同键重试 `credentialDelivered:false`（`:149`）、D4 同事务（`:144-145`）、金额源自 Quote 快照（`:213`）、合法回放不调门面（`:229`）、0 行 revoke 幂等（`:253/376`）、同键不同内容 409（`:291`）、金额不符 422（`:349`）、**不同 requestHash→409（`:360`）** | 覆盖 409 语义；但「合法回放」用合成夹具（见 §4），未覆盖生产写入的真实重放 |
| `quote-error.test.ts` | 409/422 双条件、P0002→404、42501→403、未知错误→500 不外泄 DB 细节 | 覆盖映射契约 |
| `quote.service.test.ts` | 「同一 Quote + 同一有效 Token、**不同 requestId → 200 原订单**」 | **无此测试**（0 命中），与 §5.2 相反方向未被覆盖 |

**测试运行**：未运行。原因见 `12_POST_RECOVERY_READONLY_VERIFICATION_MANIFEST.md` §测试边界（无 `node_modules`、无 `dist`，安装依赖超出授权）。本节为静态源码/测试文本核对，**不声称测试通过**。

---

## 7. 四层冲突矩阵（不裁决）

| 层 | 来源 | 重放语义 | 证据等级 |
|---|---|---|---|
| L1 | DRQ-001 §5.2（创始人当前决策，任务书文本） | 同一 Quote + 同一有效 Token，**不同 requestId → 原订单 HTTP 200**；requestId 不参与身份；`$10 = q.request_hash`；`hashToken(dto.requestId)` 不参与身份 | E4·F（无归档文件） |
| L2 | 授权登记册 §3.5 转述的 WP-3 历史实施声明 | `$9=tokenHash`、`$10=q.request_hash`、`hashToken(dto.requestId)` 不再作为身份依据 | E2·F（摘要，无原件） |
| L3 | ZIP 原生归档决策/报告（`MVP05_S1_DESIGN_DECISIONS.md` D1-04、S1-B Coding Report、OPEN-2/3 Decision Request、Migration 0013 CORRECTION05） | **同 Key + 不同内容 → 幂等冲突 409**；仅同内容回放返回首次订单；明确禁止仅凭 Key 相同返回原订单；禁止用 `QUOTE_ALREADY_CONSUMED` 代替冲突 | E2·Z（有 SHA 的真实文件） |
| L4 | 当前源码 `quote.service.ts` + `0013_quote_fee.sql` | `request_hash` 建时=内容哈希、消费时=`hashToken(dto.requestId)`；consumed 态不同 → 409；`$10 = hashToken(dto.requestId)`；合法重放分支在真实写入下结构性不可达 | E3·C（有 SHA 的真实文件） |

**矩阵结论**：L1 与 L2 一致（requestId 不参与身份）；L3 与 L4 一致（同内容才回放、不同内容 409）；**L1/L2 与 L3/L4 直接冲突**。此外 L2 声称 `$10=q.request_hash`，而 L4 实际 `$10=hashToken(dto.requestId)`——即使按 L2 自身语义，当前实现也偏离。

---

## 8. 裁决建议（按任务 §2.5 四选一）

**选定结论：INSUFFICIENT EVIDENCE — FOUNDER DECISION REQUIRED**

理由：
1. **WP-3 实施任务书 / 实施报告 / 独立验收报告均 NOT FOUND**（MIS-014 明确），无法确认 L2 的 WP-3 声明是否曾真实实施并通过验收。
2. **DRQ-001 §5.2 权威原件未归档为工作区文件**，只有创始人任务书文本（E4·F），无 SHA 可核验。
3. 存在**同等级 ZIP 原生归档决策 L3（D1-04 等）与 L1 直接冲突**，且 L3 有真实文件与 SHA；按任务要求「不得认定编号较大的 DR 自动优先」「不得合并不同历史事件」，无法仅凭编号或来源裁决。
4. 创始人已就 DRQ-001 裁决「核对 WP-3 原件再定」，而 WP-3 原件仍未提供——解除条件未满足。

**建议修正方向（仅建议，不实施）**：若创始人裁定以 L1 为准，需同时修正 `quote.service.ts`（`:140/320/343/379` 的 request_hash 派生与比对）与 `infrastructure/db/0013_quote_fee.sql`（consumed 分支 `:653` 的 request_hash 比较），并处理与 L3 归档决策 D1-04 的冲突；涉及**冻结 Migration 0013**，必须另案单独授权，不得原地修改、不得新增前向 Migration、不得执行 SQL。**若裁定以 L3 为准，则当前源码语义与归档决策一致，但需修正 §5.2 表述并补充说明为何「合法回放」在真实写入路径不可达。**

---

## 9. 尚缺证据（逐项）

| 缺口 | 状态 | 对裁决的影响 |
|---|---|---|
| WP-3 实施任务书 / 实施报告 / 独立验收报告原件 | NOT FOUND | 无法确认 WP-3 实际实现语义 |
| WP-3 测试报告（38 passed / 130 passed / 143 skipped）原件 | NOT FOUND | 无法确认测试结论真实性 |
| DRQ-001 §5.2 权威原件（含 SHA） | 未归档 | L1 仅 E4·F |
| `$9/$10` 语义的 WP-3 作者原始说明 | NOT FOUND | L2 仅转述 |
| 「不同 requestId → 200」的测试用例或运行证据 | 0 命中 | 无法证明该语义曾实现 |
| ADR-016 权威文件与批准真实性 | NOT PROVIDED | 与本裁决无直接关系，仍开放 |

---

## 10. 明确停止状态与无变更声明

- **DRQ-001 仍开放**；交易主链路（Quote → Consume → Finalize）及 Cart/Checkout 继续停止，等待创始人基于本报告与新原件裁决。
- 本轮**未修改** `quote.service.ts`、`0013_quote_fee.sql` 或任何冻结文件；未改重放语义；未执行 SQL；未连接数据库；未新增前向 Migration；未启动服务。
- 270 个源码文件核验前后 0 变更（详见 `12_…MANIFEST.md`）。
- 本报告为新增文件，未覆盖 00–09 任何报告或决策文件。

**不自动进入交易主链路修正。DRQ-001 是否解除，由创始人根据 WP-3 原件和本报告另行裁决。**
