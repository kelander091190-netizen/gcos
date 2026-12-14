# 08 · 只读基线核验报告（GCOS-POST-ZIP-FOUNDER-FINAL-DECISIONS-001 第十五节）

| 字段 | 内容 |
|---|---|
| 报告任务编号 | GCOS-POST-ZIP-FOUNDER-FINAL-DECISIONS-001（第十五节「新任务接手要求」） |
| 任务性质 | READ-ONLY BASELINE VERIFICATION / NO IMPLEMENTATION |
| 优先级 | P0 |
| 核验时间 | 2026-11-27（GMT+8） |
| 实际源码工作目录 | `E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\`（存在，已确认） |
| 恢复工作区 | `E:\AI智能\2026-11-27-22-41-29\GCOS_RECOVERY_20261127\`（存在，已确认） |
| 核验方式 | 只读磁盘检查 + 哈希重算，未连接数据库、未启动服务、未修改任何文件 |
| 报告结论 | **基线核验通过（文件级）——但发现 1 项需创始人书面裁决的决策/源码冲突，已停止，未进入实施** |
| 创始人裁决（DRQ-001） | **核对 WP-3 原件再定**——暂停交易主链路相关开发，待提供 WP-3 历史实施/验收报告原件后再裁决重放语义 |

---

## 0.1 创始人裁决记录（DRQ-001）

- 本轮向创始人提交 DRQ-001 单独决策请求（三选一：以决策为准改冻结文件 / 维持源码 409 / 核对 WP-3 原件再定）。
- **创始人裁决：核对 WP-3 原件再定。**
- 由此产生的当前约束：
  1. **暂停**交易主链路（Quote → Consume → Finalize）及相关 Cart/Checkout 开发，直到取得 WP-3 历史实施/验收报告原件。
  2. **不修改** `0013_quote_fee.sql`、`quote.service.ts` 或任何冻结文件；重放语义保持源码现状（409），不声称已按 §5.2 实现。
  3. 解除条件：创始人提供 WP-3 历史实施/验收报告原件（含文件名/内容/可核验依据）后，重新裁决 §5.2 与源码冲突，再决定是否进入开发。
  4. 本轮到此停止，未进入任何实施。

### 0.1.1 后续补记（2026-11-28，授权登记册接续）

- 创始人提供 `GCOS-POST-ZIP-DEVELOPMENT-AUTHORIZATION-AND-IMPLEMENTATION-PLANS-001`（POST-ZIP 开发授权登记册），已只读归档至恢复证据区。该登记册**未包含 WP-3 报告原件或可核验 SHA**（38 passed / 130 passed / 143 skipped 仅为摘要声明），故 DRQ-001 解除条件**未满足**，交易主链路继续停止。
- 本轮只读核验发现更精确的冲突（记录真实行为，不裁决、不改码）：建 Quote 时 `request_hash = computeRequestHash(productId, regionCode)`（内容哈希，`quote.service.ts:140/186-193`），而消费时以 `hashToken(dto.requestId)` 作重放相等判定并作为 `$10` 传入（`:320/343/379`）；与登记册 §3.5「`$10 = q.request_hash`、`hashToken(dto.requestId)` 不参与身份」及 §5.2「不同 requestId 仍返回 HTTP 200」三方不一致。详见 `09_AUTHORIZATION_REGISTER_CONTINUATION.md` §3。
- 按登记册 §3.7：保留冲突，等待 WP-3 原件与创始人裁决；本轮未修改任何冻结文件。

---

## 0. 核验边界声明

本报告严格按第十五节要求执行：先确认七项、生成只读基线核验报告；核验过程中**未修改**源码、SQL、Migration、数据库或 `.env`。核验完成后，因发现属于"必须停止并提交单独决策请求"类别的事项（见 §5），本轮**未进入接续开发**，等待创始人裁决。

---

## 1. 第十五节七项确认结果

| # | 要求确认项 | 实测结果 | 判定 |
|---|---|---|---|
| 1 | 实际源码工作目录 | `E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\`，存在 | ✅ 确认 |
| 2 | 当前文件数量和 SHA 基线 | 270 个非文档源码文件；逐文件重算对照 `GCOS_R3_WORKSPACE_MANIFEST.csv`：270/270 MATCH、0 缺失、0 不一致、0 额外；聚合 SHA `35e5cd14…69de52` | ✅ 确认 |
| 3 | 是否存在 `.git` | `.git` 计数 0；历史 HEAD `41f7abec…cfa62` 仅见于 ZIP 内文档的历史声明 | ✅ 确认（无 Git） |
| 4 | 代码结构与历史架构是否一致 | Monorepo；`apps/api`(NestJS 10.4.15)、`apps/web`(Next 15.1.3/React 19)、`apps/worker`、`packages/{shared,contracts,scan-core}`、PG16.6/Redis7.4/MinIO/ClamAV/BullMQ compose 均在 | ✅ 一致 |
| 5 | 历史冻结文件是否存在 | `payment.ts`/`amount.ts`/`webhook.ts`/`payment-state-machine.ts`/`fee-calculator.ts`/`quote-types.ts`/`quote.service.ts`/`0013_quote_fee.sql`/`0013_quote_access_write.patch.sql` 均存在；`MIGRATION_EXECUTION_LEDGER.md` 在文档备份侧，不在源码 `infrastructure/db/` | ✅ 存在（ Ledger 位置说明见 §2.5） |
| 6 | Phase 0/WP-3/S1-A/S1-B/PAY-SM 实现能否找到 | 全部可在源码定位（见 §3） | ✅ 找到 |
| 7 | PG16/Migration/API 历史运行环境是否仍存在 | 端口 5433/3001/5432/6379 均 NOT LISTENING；无 GCOS 相关 node 进程；仅有 compose 配置与 SQL 文件；无运行中数据库/API | ⚠️ 历史环境**不存在**（仅配置与文件） |

---

## 2. 逐项核验明细

### 2.1 目录与文件基线

- 工作副本总文件 278：270 个源码/工程文件 + 8 份历史接续文档（`docs/recovery/post-zip-history/`，本会话先前任务新建）。
- 270 个源码文件与 R3 工作副本清单逐文件哈希一致；无任何源码文件被本轮修改。
- 聚合基线 SHA-256（按 `rel + sha256` 排序）`35e5cd14dcfbec969db396b4cb471e71ce416ce354848d5569f86909e965de52`。

### 2.2 Git 状态

- 无 `.git`；未初始化、未提交、未打 Tag。
- 任务书给出的历史 HEAD `41f7abec9e18462cae2c5a996e51a8309bbcfa62` 在 ZIP 内多份报告（如 `GCOS_EVIDENCE_RECOVERY_002_REPORT.md`、`GCOS_MVP05_S1_MIGRATION_0013_FOUNDER_DECISIONS.md`）中作为历史基线声明出现，**仅作历史声明，不代表工作副本当前具有该 HEAD**。

### 2.3 架构一致性

| 历史架构 | 当前核验 | 状态 |
|---|---|---|
| Monorepo（pnpm workspace） | `pnpm-workspace.yaml`、`package.json` name `gcos-monorepo` | ✅ |
| apps/api NestJS 10.4 | `@nestjs/common/core ^10.4.15` | ✅ |
| apps/web Next.js 15.1.3 / React 19 | `next ^15.1.3`、`react ^19.0.0` | ✅ |
| apps/worker 后台任务 | `apps/worker/src/{main,worker,connections}.ts`，BullMQ `^5.21.0` | ✅ |
| packages/shared / contracts / scan-core | 三个包目录均在 | ✅ |
| PostgreSQL 16 | `postgres:16.6-alpine` compose | ✅ |
| Redis 7.4 | `redis:7.4-alpine` compose | ✅ |
| MinIO / ClamAV | `file.service.ts`、`scan-core/src/clamd.ts`、`docker-compose.security.yml` | ✅ |
| BullMQ | `bullmq ^5.21.0`、`ioredis ^5.4.1`、worker 源码 | ✅ |

### 2.4 冻结文件存在性

存在：`packages/contracts/src/payment.ts`、`amount.ts`、`webhook.ts`、`payment-state-machine.ts`；`packages/shared/src/fee-calculator.ts`、`quote-types.ts`；`apps/api/src/quote/{quote.service,quote.dto,quote-error}.ts`；`infrastructure/db/0013_quote_fee.sql`、`0013_quote_access_write.patch.sql`、`0001_auth_tenant.sql`；`.env.example`、`AGENTS.md`、`RELEASE_ACCEPTANCE_POLICY.md`、`MANIFEST.txt`。

### 2.5 说明项

- `MIGRATION_EXECUTION_LEDGER.md` 实际位于恢复工作区文档备份 `02_DOCUMENTATION_BACKUP_20261126/02_设计文档及其他产出/docs/`，**不在**源码工作副本 `infrastructure/db/`。此为 ZIP 打包时的目录归属，不是缺失。

### 2.6 实现定位（第十五节第 6 项）

| 阶段 | 定位结果 | 证据锚点 |
|---|---|---|
| S1-A | ✅ 找到 | `fee-calculator.ts`(S1-A skeleton)、`quote-types.ts`(S1-A skeleton)、对应 `.test.ts` |
| S1-B | ✅ 找到 | `quote.service.ts`(S1-B, founder-authorized 2026-11-25)、`quote-error.ts`(D3 422)、`quote-bearer.ts`(A3)、`api-error.ts`(D3) |
| WP-3 | ✅ 找到 | `quote.service.ts` 调用 `gcos_quote_order_finalize`；`0013_quote_fee.sql` 定义门面；`quote.service.test.ts` 覆盖 |
| PAY-SM | ✅ 找到 | `payment-state-machine.ts`(GCOS-PAY-SM-IMPLEMENTATION-001)、`payment-state-machine.test.ts`(T15 DEC-003-1 方案 A) |
| Phase 0 | ⚠️ 部分 | 代码级能力（注册/身份/租户/店铺/商品/订单/平台管理/W1）以 MVP-xx 标记散见各模块；**Phase 0 独立验收报告原件与四 SHA 仍 `NOT PROVIDED / NOT VERIFIED`**（历史结论，非源码可证） |

### 2.7 运行环境（第十五节第 7 项）

- TCP 5433 / 3001 / 5432 / 6379 全部 NOT LISTENING。
- 系统中 node 进程为 WorkBuddy / Adobe / 插件进程，非 GCOS API。
- 结论：**历史 PG16/API 运行环境在当前机器不存在**；仅有 `docker-compose.*.yml` 配置与 `infrastructure/db/*.sql` 文件。这符合"尚未本地真实部署测试"的阶段定位。

---

## 3. 与最终决策符合性核验（关键）

### 3.1 ✅ 与决策一致的部分

- 产品定位、原项目保留、Monorepo 架构、MVP-05 路线、S1-A/S1-B 决策、DEC-003-1 方案 A、PAY-EI DESIGN ONLY、支付/资金边界、ADR-016 方案 C 治理架构与未批准清单、C1–F6 BLOCKED 结论 —— 均已在 `00`～`07` 接续文档中按 E1–E5 + Z/F/H/C/U 标注登记，与最终决策一致。
- 第八节 B 路径 DISABLED / `live_enabled=false`、禁止真实密钥与 Live Provider：与源码/历史声明一致。

### 3.2 ⚠️ 需裁决的决策/源码冲突（停止项）

第十五节 §5.2「Quote 重放语义」决策要求：

> 同一个 Quote、同一个有效 Token，即使 requestId 不同，重复消费也返回首次消费生成的原订单 HTTP 200；requestId 仅作追踪标识，不参与消费身份判定；`hashToken(dto.requestId)` 不应参与 Token 身份验证。

当前源码实际行为（只读对照结果）：

| 位置 | 实际代码/SQL | 语义 |
|---|---|---|
| `apps/api/src/quote/quote.service.ts:320` | `const requestHash = hashToken(dto.requestId);` | requestId **参与**了哈希计算 |
| `quote.service.ts:341-343` | `if (q.status === 'consumed') { if (q.request_hash !== requestHash) throw this.conflict(requestId); ... }` | 不同 requestId → 不同 requestHash → 抛 conflict，非 HTTP 200 |
| `quote.service.ts:379` | `$10 = requestHash`（即 `hashToken(dto.requestId)`） | 传给门面作为 `$10` |
| `infrastructure/db/0013_quote_fee.sql` 门面内 | `IF v_q.status='consumed' THEN IF v_q.request_hash IS DISTINCT FROM p_request_hash THEN RAISE 'QUOTE_IDEMPOTENCY_CONFLICT' ...` | 不同 request_hash → 409 冲突 |

**判定**：最终决策要求"requestId 不参与身份判定 / 不同 requestId 仍返回 200"，而当前源码把 `hashToken(dto.requestId)` 作为幂等/身份判定依据，导致不同 requestId 返回 409。两者**直接冲突**。

**为何停止而不自行修改**：
1. 第十五节明确列出「修改冻结文件」为必须停止并提交单独决策请求的事项；修正此语义需改 `0013_quote_fee.sql`（冻结 Migration）与 `quote.service.ts`（WP-3 冻结实现）。
2. 此冲突属于交易身份判定与资金链路核心语义，命中「重大商业模式变化 / 修改冻结文件」停止条件。
3. §5.2 自身声明"以上 WP-3 实施和测试结论来自历史摘要，继续开发前应只读对照当前源码确认"——本报告即该确认，结果为**不一致**，不能声称已在恢复副本重新验证通过。

---

## 4. MVP-05 就绪度只读盘点（供后续开发参考）

| 能力 | 源码现状 | 说明 |
|---|---|---|
| Quote 报价 | ✅ 已实现（`apps/api/src/quote/`） | S1-A/S1-B/WP-3 骨架齐备 |
| 单商户 Cart | ⚠️ 无独立 cart 模块；`cart` 关键词仅 5 处测试/文档命中 | 需开发 |
| Checkout | ⚠️ 无独立 checkout 模块；3 处关键词命中 | 需开发 |
| 买家服务费 / 商户佣金 FeeLine | ⚠️ 类型/计算骨架存在（fee-calculator、quote-types）；DB FeeLine 落地在冻结 0013，默认 DISABLED | 需按决策保持默认关闭 |
| 多币种金额快照 | ✅ Quote 快照字段存在（product/pricing currency snapshot） | 已实现 |
| Immutable Ledger | ⚠️ `ledger` 关键词命中少，无独立 ledger 模块 | 需开发 |
| Mock Refunds | ⚠️ `refund` 命中多在 contracts 枚举/测试；无独立退款流程 | 需开发 |

> 以上为只读关键词/模块盘点，非功能验收结论。

---

## 5. 必须停止并提交单独决策请求的事项

| # | 事项 | 触发原因 | 建议 |
|---|---|---|---|
| DRQ-001 | Quote 重放语义冲突（§3.2） | 最终决策要求"不同 requestId 仍 200、requestId 不参与身份判定"，与当前源码 `hashToken(dto.requestId)` 幂等判定冲突 | 请创始人书面裁决：以决策为准修改冻结文件，还是维持源码语义；需明确是否授权改 `0013_quote_fee.sql` 与 `quote.service.ts` |
| DRQ-002 | Migration 0013 执行状态 | 历史台账 `NOT EXECUTED` vs 补录称已执行；当前无运行库 | 请指定目标实例与授权，禁止在新工作区重复执行 |
| DRQ-003 | ADR-016 权威文件与批准真实性 | 快照字面 0 命中；SHA 不等于批准证明 | 请提供权威文件或独立验证途径 |
| DRQ-004 | Phase 0 四 SHA 对应文件 | 四 SHA 不匹配快照任何文件 | 请提供原件文件名 |

> 以下事项本轮**未触碰**：币种清单批准与初始化、数据库写入、C1–F6 恢复、PAY-EI 实施、生产环境操作、权限变更、冻结文件修改、Git 写操作。

---

## 6. 核验后结论

1. **第十五节七项确认已完成**：目录、文件/SHA 基线、无 Git、架构一致、冻结文件存在、实现可寻、历史运行环境不存在。
2. **基线文件级通过**：270/270 源码文件哈希一致，无擅自修改。
3. **发现 1 项核心决策/源码冲突（DRQ-001）**，属于必须停止并提交单独决策请求类别。
4. **本轮未进入接续开发**：按第十五节"遇到必须停止事项需提交单独决策请求"执行；等待创始人就 DRQ-001～004 书面裁决后，再按决策推进。
5. 对不涉及 DRQ-001～004、且无商业/资金/合规/不可逆风险的工作（如 Cart/Checkout 骨架），可在创始人确认后按既定路线快速推进，无需反复确认。

---

## 7. 停止声明

本报告为只读核验产物。核验过程中未修改源码、SQL、Migration、数据库或 `.env`；未初始化币种；未执行数据库操作；未启停服务；未修改冻结文件；未进行任何 Git 写操作；未删除、覆盖或移动任何恢复资产。本轮到此停止，等待创始人裁决。
