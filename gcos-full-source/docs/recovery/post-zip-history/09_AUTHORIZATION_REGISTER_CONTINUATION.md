# 09 — 创始人授权登记册接续、只读工作顺序执行结果与下一阶段任务书提案

- 文档性质：DOCUMENTATION ONLY / FOUNDER AUTHORIZATION REGISTER CONTINUATION
- 建立日期：2026-11-28
- 关联授权文件：`GCOS-POST-ZIP-DEVELOPMENT-AUTHORIZATION-AND-IMPLEMENTATION-PLANS-001`
- 证据等级：E1 原始逐字对话 / E2 历史上下文摘要 / E3 WorkBuddy 执行或验收报告 / E4 创始人明确批准 / E5 证据缺失或未确认
- 来源类别：Z=ZIP 快照直接证明 / F=创始人当前上下文确认 / H=历史报告声明 / C=当前工作区实际核验 / U=尚未验证

> **本文件不批准任何实施。** 它是创始人授权登记册的归档接续与第十四节工作顺序的执行记录。
> 交易主链路相关开发仍因 DRQ-001 处于停止状态，等待 WP-3 原件与创始人裁决。
> 全程未修改任何业务源码、SQL、Migration、数据库、`.env` 或冻结文件。

---

## 0. 执行边界

本轮依据创始人提供的授权登记册完成三件事：

1. 归档授权登记册为恢复证据文件（新增，不覆盖）。
2. 执行第十四节工作顺序的第一步至第三步（只读）。
3. 按第四步产出"下一阶段独立实施任务书"**提案**，提交创始人审核——**提案不构成执行，不构成授权**。

第十四节第四步要求任务书必须说明：目标、当前基线、涉及文件、允许修改范围、禁止修改范围、是否涉及数据库、是否涉及 Migration、是否涉及权限、测试要求、回滚策略、验收证据。本文件 §4 按此结构逐项给出。

---

## 1. 第十四节第一步：恢复历史决策和文件（确认结果）

| 确认项 | 要求 | 实测结果 | 标注 |
|---|---|---|---|
| 00–07 历史接续文件 | 存在 | 00–08 共 **9** 份 .md 全部在 `docs/recovery/post-zip-history/`（08 为后续新增的只读基线核验报告） | `[E3·C]` |
| ZIP 恢复源码副本 | 存在 | `GCOS_WORKSPACE_20261127/` 存在，270 个源码文件，逐文件重算与 R3 清单 **270/270 MATCH**，0 缺失/0 不一致/0 额外 | `[E3·C]` |
| 已恢复历史任务书/冻结文档 | 存在 | R0–R4 报告、决策登记、时间线、缺口清单在 `GCOS_RECOVERY_20261127/`；冻结文件在源码副本中齐备（见 §2） | `[E3·C]` |
| 现有 ADR / DR / 测试 | 存在 | DR-001～025 在恢复档案；源码副本含 45 个 `*.spec.ts`/`*.test.ts` | `[E3·C]` |
| 不得重新解压或重建 | 遵守 | 本轮未解压 ZIP、未重建项目、未新建源码工作副本 | `[E3·C]` |

授权登记册本身已归档为：
`GCOS_RECOVERY_20261127/03_RECOVERY_EVIDENCE_20261127/GCOS_POST_ZIP_DEVELOPMENT_AUTHORIZATION_REGISTER_20261127.md`（新增文件）。

---

## 2. 第十四节第二步：当前源码实际状态（只读核验）

### 2.1 目录与基线
- 路径：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\`（实际存在）。`[E3·C]`
- 文件数：源码 270（与恢复源逐文件一致）；`docs/recovery/` 新增文档 9；合计 279。`.git` 0 个、真实 `.env` 0 个。历史 HEAD `41f7abec…cfa62` 仅见于 ZIP 内文档声明，**不代表当前副本 Git 状态**。〔§1.2 边界：不把历史 HEAD 当当前 HEAD〕`[E3·C]+[E2·H]`
- 架构：Monorepo（apps/api NestJS 10.4、apps/web Next.js 15.1.3/React 19、apps/worker、packages/shared/contracts/scan-core）、PostgreSQL 16 / Redis 7.4 / MinIO / ClamAV / BullMQ，与历史架构一致。`[E3·C]+[E2·F]`

### 2.2 模块存在/缺失/冲突/未验证

| 模块 | 只读核验结果 | 标注 |
|---|---|---|
| Quote 模块 | `apps/api/src/quote/` 存在（quote.service / dto / error / controller + 5 个测试文件） | `[E3·Z]` |
| WP-3 实现 | `gcos_quote_order_finalize` 在 `0013_quote_fee.sql` 中存在并 GRANT 给 gcos_app；`quote.service.ts` 调用它 | `[E3·Z]` |
| S1-A | `fee-calculator.ts`、`quote-types.ts` 存在，1 个测试文件 | `[E3·Z]` |
| S1-B | D1/D3/D4/OPEN-2/3/4/5 为已恢复决策；源码语义见 §3，未重新验收 | `[E4·F]+[E3·Z]` |
| PAY-SM | `payment-state-machine.ts` 存在，1 个测试文件；DEC-003-1 方案 A 为创始人决策 | `[E3·Z]+[E4·F]` |
| PAY-EI | 实现文件 0 个（`*payment-event*` / `*pay-ei*` / `*event-ingest*` 均 0）；保持 DESIGN ONLY | `[E3·C]+[E4·F]` |
| Migration 文件 | `infrastructure/db/` 下 0001–0013 及 patch SQL 存在；11 个唯一 `public.*` 函数定义 | `[E3·Z]` |
| 数据库函数 | 含 `gcos_quote_order_finalize`、`gcos_quote_consume`、`gcos_quote_access_create/lookup/revoke`、`gcos_fee_line_build` 等 | `[E3·Z]` |
| 测试文件 | 全仓 45 个；Quote 5、FeeCalculator 1、PAY-SM 1、Payment-EI 0 | `[E3·C]` |
| 冻结文件 | payment / amount / webhook / payment-state-machine / fee-calculator / quote-types / quote.service / 0013 SQL / patch 均在；`MIGRATION_EXECUTION_LEDGER.md` 在文档备份侧而非源码 `db/` | `[E3·C]` |

### 2.3 历史运行环境（第十四节第二步 / 第九、十节）
- 只读端口检查：5433 / 3001 / 5432 / 6379 **均未监听**；无 GCOS API 进程（node 进程为 WorkBuddy/Adobe）。`[E3·C]`
- 结论：授权登记册第八、十节的历史环境声明（PG16.6 `gcos_test`、API PID 18855/端口 3001/PASS）为历史报告声明，**当前工作区不存在相同运行环境，未重新验证**。不重跑 Migration、不连库、不清数据。`[E2·H]+[E3·C]`

### 2.4 未验证/冲突项目（第十四节第二步要求输出）
- **DRQ-001 重放语义冲突**：见 §3，**仍开放**。`[E3·C]+[E4·F]`
- Migration 0013 执行状态：2026-11-24 台账 `NOT EXECUTED` vs 后续补录"隔离测试环境已执行" → `NEEDS RECONCILIATION`，不改历史台账。`[E2·H]+[E5·U]`
- Phase 0 四 SHA、ADR-016 权威文件与批准真实性、WP-3 原件：均 NOT PROVIDED / NOT VERIFIED。`[E5·U]`
- DR-001 / DR-004 编号冲突：按完整决策内容区分，不按编号裁决，不合并且合并事件。`[E2·H]+[E5·U]`

---

## 3. DRQ-001 状态更新（仍开放，且发现更精确的冲突）

### 3.1 创始人裁决记录（沿用）
- DRQ-001 已由创始人裁决为"**核对 WP-3 原件再定**"（见 `08_READ_ONLY_BASELINE_VERIFICATION_REPORT.md` §0.1）。
- 本轮授权登记册**未提供 WP-3 报告原件或可核验 SHA**（WP-3 历史测试结果 38 passed / 130 passed / 143 skipped 仅为摘要声明），因此解除条件**未满足**，交易主链路继续停止。`[E4·F]+[E5·U]`

### 3.2 本轮只读核验发现的三层不一致（记录真实行为，不裁决、不改码）

**(a) 决策层（§5.2）**：同一 Quote + 同一有效 Token，即使 `requestId` 不同，重复消费返回首次订单 HTTP 200；`requestId` 仅作追踪，不参与消费身份判定。〔创始人当前上下文〕`[E4·F]`

**(b) 授权登记册 §3.5 的 WP-3 历史实施声明**：`$9 = tokenHash`、`$10 = q.request_hash`，`hashToken(dto.requestId)` **不再**作为 Token 身份匹配依据。〔历史摘要〕`[E2·H]`

**(c) 当前源码实际行为（本次只读核验）**：

| 位置 | 代码事实 | 含义 |
|---|---|---|
| `quote.service.ts:140`（建 Quote） | `requestHash = computeRequestHash(dto.productId, dto.regionCode)` | 建单时 `request_hash` 是**内容哈希**（productId+regionCode 的规范化 JSON 的 SHA-256） |
| `quote.service.ts:186-193`（INSERT） | 该值写入 `quote.request_hash` 列 | 落库的是内容哈希 |
| `quote.service.ts:320`（消费） | `requestHash = hashToken(dto.requestId)` | 消费时改用 **`requestId` 的哈希** |
| `quote.service.ts:343`（重放判定） | `if (q.request_hash !== requestHash) throw this.conflict(requestId)` | 落库内容哈希 vs 消费 requestId 哈希做相等判定，不同 → 409 |
| `quote.service.ts:379` → `$10` | 传入 `hashToken(dto.requestId)` | 与 §3.5 声明的 `$10 = q.request_hash` 不一致 |
| `0013_quote_fee.sql:618` 门面 | 形参 `p_token_hash`(=$9)、`p_request_hash`(=$10) | 与 §3.5 `$9/$10` 命名对应 |
| `0013_quote_fee.sql:653`（门面内） | `IF v_q.request_hash IS DISTINCT FROM p_request_hash THEN RAISE EXCEPTION 'QUOTE_IDEMPOTENCY_CONFLICT'` | 数据库门面同样对不同 request_hash 拒绝 |

**观察（不裁决）**：建 Quote 与消费两处 `request_hash` 的**派生函数不同**（`computeRequestHash(productId, regionCode)` vs `hashToken(dto.requestId)`），且消费把 `requestId` 哈希作为 `$10` 传入，与授权登记册 §3.5 的 `$10 = q.request_hash`、`hashToken(dto.requestId) 不参与身份` 直接相反；与 §5.2"不同 requestId 仍返回 HTTP 200"亦相反。这三份材料（决策 / 历史实施摘要 / 当前源码）互不吻合，标记为 `NEEDS RECONCILIATION`。

**本轮动作**：仅记录，不修改 `quote.service.ts`、不改 `0013_quote_fee.sql`、不改重放语义、不声称已重新测试、不仅凭 DR 编号裁决。按授权登记册 §3.7，等待证据与创始人裁决。〔§1.2 边界：修改冻结文件必须停止并提交单独决策请求〕`[E3·C]+[E5·U]`

---

## 4. 第十四节第四步：下一阶段独立实施任务书（提案，待创始人审核）

> **状态：PROPOSAL — NOT AUTHORIZED / NOT STARTED。** 本节是任务书草案，提交创始人审核；不构成实施授权。任何涉及冻结文件、币种、资金、真实支付、数据库写/Migration/权限的条目均需单独授权。

### 提案 A：WP-3 重放语义证据核对与裁决支持（P0 前置）
- **目标**：取得 WP-3 实施/验收报告原件（含文件名、可核验 SHA、与 §3.5 `$9/$10` 语义一致的内容），对 §3 三层不一致给出裁决依据。
- **当前基线**：DRQ-001 停止中；270 源码文件 270/270 MATCH；无 `.git`。〔见 §2〕
- **涉及文件（只读）**：`quote.service.ts`、`0013_quote_fee.sql`、WP-3 报告原件（待创始人提供）。
- **允许修改范围**：**无**（本提案为只读核对）。
- **禁止修改范围**：所有冻结文件、SQL/Migration、`.env`、数据库。
- **是否涉及数据库**：否（不连库）。
- **是否涉及 Migration**：否。
- **是否涉及权限**：否。
- **测试要求**：无实施测试；仅代码与报告对照。
- **回滚策略**：不适用（无写入）。
- **验收证据**：原件文件名 + SHA + 与 `$9/$10` 语义对照表 + 裁决建议。
- **单独授权触发**：需要创始人提供 WP-3 原件；如需改冻结文件则另案授权。

### 提案 B：S1-A / S1-B / PAY-SM 只读实现核验（P1，可并行，不依赖 DRQ-001）
- **目标**：在不改码前提下，逐条核验 D1/D3/D4、OPEN-2/3/4/5、DEC-003-1 方案 A 与源码/测试的一致性，输出通过/偏差清单。
- **当前基线**：模块与测试文件存在（§2.2）；历史完成为声明，当前未重测。
- **涉及文件（只读）**：`fee-calculator.ts`、`quote-types.ts`、`quote.service.ts`、`quote.dto.ts`、`payment-state-machine.ts` 及对应 spec。
- **允许修改范围**：**无**（只读核验）。
- **禁止修改范围**：冻结文件、业务规则（不得为通过测试改冻结规则）。
- **是否涉及数据库**：否。
- **是否涉及 Migration**：否。
- **是否涉及权限**：否。
- **测试要求**：不执行真实支付；可运行本地只读静态核验，不把静态检查冒充数据库真实验证。
- **回滚策略**：不适用（无写入）。
- **验收证据**：逐条决策—源码对照表 + 偏差清单。
- **备注**：登记册 §14 第三步要求"不得因 PAY-EI 未授权阻塞无关业务开发"，本提案即属无额外商业/资金/合规风险的只读工作。

### 提案 C：ADR-016 权威文件与批准真实性核验（P1 前置）
- **目标**：取得 ADR-016 权威文件，核验方案 C 批准人/审核人/执行人、数据库实例绑定与 SHA；区分"架构批准"与"执行授权"。
- **当前基线**：ADR-016 字面 0 命中，权威文件 NOT PROVIDED。
- **允许修改范围**：**无**（只读核验）。
- **禁止修改范围**：币种初始化、SQL/Migration、权限变更、冻结文件。
- **是否涉及数据库 / Migration / 权限**：否 / 否 / 否。
- **测试要求**：无；核验 SHA 不能单独证明批准真实性。
- **回滚策略**：不适用。
- **验收证据**：权威文件路径 + SHA + 批准链核验结论。

### 明确不在本提案内（需单独授权，§11/12/15）
- PAY-EI 实施（DESIGN ONLY）、任何真实支付或 Live Provider、Subaccount/Split、真实密钥。
- 币种清单批准、测试/生产币种初始化、`approved_currency` 写入、C1–F6 恢复。
- Migration 重跑、SQL/权限变更、冻结文件修改、管理员身份业务写入。
- 生产环境操作、gcos_app 写权限扩大、历史污染数据恢复。
- 旧 `/public/orders` 启用为生产建单路径（禁止双路建单）。

---

## 5. 授权边界摘要（已授权 / 未授权）

| 事项 | 状态 | 标注 |
|---|---|---|
| 继承 ZIP 恢复的既有成果、不推倒重建 | 已确定方向 | `[E4·F]` |
| MVP-05 交易主链路 Quote→Cart→Checkout→Order→Payment→Delivery | 已确定方向，但受 DRQ-001 门控 | `[E4·F]+[E5·U]` |
| FeeLines 默认 DISABLED（买家服务费+商户佣金） | 已确定，不得擅自启用收费 | `[E4·F]` |
| S1-A / S1-B / PAY-SM 对照源码只读核验 | 本提案 B，待审核 | `[E3·C]` |
| ADR-016 方案 C 治理架构 | 架构已批准，真实性待核验；**不含执行授权** | `[E4·F]+[E5·U]` |
| PAY-EI 实施、真实支付、Live、资金托管/分账 | 未授权，禁止 | `[E4·F]` |
| 币种初始化、C1–F6 恢复、DB 写/Migration/权限变更 | 未授权，禁止 | `[E4·F]` |
| 修改冻结文件、历史决策、HEAD 声明 | 未授权，禁止 | `[E4·F]` |

---

## 6. 与 ZIP / R0–R4 / 授权登记册之间的矛盾（保留不裁决）

| 编号 | 矛盾 | 来源 |
|---|---|---|
| C-1 | §5.2 不同 requestId 重放返回 200 vs 源码 409（且派生函数不同） | §3.2 |
| C-2 | §3.5 `$10 = q.request_hash`、requestId 不参与身份 vs 源码 `$10 = hashToken(dto.requestId)` | §3.2 |
| C-3 | DR-001 / DR-004 编号与内容双重冲突 | 恢复档案 R1 |
| C-4 | Migration 0013 台账 `NOT EXECUTED` vs 补录"已执行" | §9.3 |
| C-5 | ZIP 源身份 `UNCONFIRMED`（指定 `(1)` ZIP 未找到，采用不带 `(1)` 的 ZIP） | R0 |
| C-6 | ADR-016 字面 0 命中；批准真实性待核验 | §12 |
| C-7 | Phase 0 四 SHA 无法对应 ZIP 内文件 | §2.3 |

---

## 7. 未恢复事项

- WP-3 实施/验收报告原件（DRQ-001 解除条件）——未提供。
- ADR-016 权威文件与批准链——未提供。
- Phase 0 独立验收报告 / 实施报告 / Evidence Restore / 13 冻结文件聚合四个原件——未提供。
- ZIP 检查之后的逐字对话——0 条（桌面端无旧网页端聊天访问权）。
- PG16 隔离测试环境的当前实例与运行状态——不存在/未验证。
- OPEN-2 精确金额算法、OPEN-3 完整错误矩阵——摘要不完整，不得补写。

---

## 8. 当前源码工作副本实际状态与本轮无变更声明

- 路径存在；源码 270 文件逐文件 SHA 与 R3 清单 **270/270 MATCH**；`.git` 0、真实 `.env` 0；未初始化 Git。
- 本轮**新增**文件：恢复证据区 1 份（授权登记册归档）、`docs/recovery/post-zip-history/` 1 份（本文件，09）。
- 本轮**未实施任何业务源码或数据库变更**：未改业务源码 / SQL / Migration / `.env` / 冻结文件；未执行数据库操作；未启停服务；未初始化币种；未恢复 C1–F6；未初始化或伪造 Git 历史；未删除、覆盖或移动任何 ZIP 恢复资产。

**本文件提交不等于批准进入下一阶段开发。等待创始人审核历史接续与任务书提案，并就 DRQ-001 提供 WP-3 原件与裁决。**
