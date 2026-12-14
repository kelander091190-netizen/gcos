# 13 — MVP-05 S1-B Quote 消费重放语义修正实施报告

- 任务编号：GCOS-MVP05-S1B-QUOTE-REPLAY-CORRECTION-001
- 性质：FOUNDER DIRECTED DEVELOPMENT / EXISTING DECISION IMPLEMENTATION
- 执行时间：2026-11-28（GMT+8）
- 工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\`
- 恢复档案：`E:\AI智能\2026-11-27-22-41-29\GCOS_RECOVERY_20261127\`

---

## 0. 结论摘要

| 项目 | 结论 |
|---|---|
| 修正目标 | 消费重放不再依赖 requestId Hash；$9=Token Hash、$10=q.request_hash；consumed 重放统一经数据库门面 |
| 代码实施 | **CODE IMPLEMENTATION PASS**（静态验收标准逐项满足，见 §5） |
| 测试运行 | **BLOCKED — 依赖不可用**（node_modules 空、vitest/tsc 无可执行文件；网络安装 150s 仅取 11/578 包后按规则停止） |
| 数据库运行态 | **NOT RUN / 未授权**（未连库、未执行 SQL/Migration、未启服务） |
| 声明 | 代码测试 PASS 不等于数据库运行态 PASS；本报告不声称任何 PostgreSQL 集成验证通过 |

---

## 1. 实施前核验

### 1.1 目标文件 SHA（实施前 = R3 基线，全部匹配）

| 文件 | 实施前 SHA-256 | 与 R3 基线 |
|---|---|---|
| `apps/api/src/quote/quote.service.ts` | `362d6ea0f2e927ab2b61446326d4c94a74c1d9d050943dfe851a1ccdacc66bfb` | MATCH |
| `apps/api/src/quote/quote.service.test.ts` | `fa4a43ad0b369a4f00189ab8fa4aa2abe7cb1e5c05ad640861834169e230b900` | MATCH |
| `apps/api/src/quote/quote.dto.ts` | `93227215a8c2e8fbbb89900c678be061a5caab4097d5129003cb3969cbb173a6` | MATCH |

### 1.2 工作区状态
- 270 个源码文件逐文件 SHA 对 R3 清单：**270/270 MATCH**（实施前）。
- 相对 R3 清单：0 额外文件、0 变更（doc 区除外）。
- 无 `.git`、无真实 `.env`。**未初始化或伪造 Git 历史**。
- 实施前文件副本保存在 `docs/recovery/post-zip-history/PRE_EDIT_BACKUP_20261128/`（`*.pre_edit`）。

### 1.3 实施的决策依据（未重新设计业务规则）
- ZIP 原生 D1-04：创建内容敏感幂等；消费用事务内 CAS + 唯一 consumed_order_id + 首次订单关联；创建幂等与消费幂等分离。
- 创始人 DRQ-001 §5.2：同一 Quote + 同一有效 Token，不同 requestId 重放返回首次订单 HTTP 200；requestId 仅追踪；$9=tokenHash、$10=q.request_hash；不得用 hashToken(requestId) 作消费身份；active+expired 拒绝，consumed+expired 进门面。
- 冻结 SQL `gcos_quote_order_finalize`（0013，未修改）：入口即 `gcos_quote_access_lookup(p_token_hash,p_quote_id,'CONSUME')` 验证 Token/撤销/凭证期/租户（`:634-644`）；status='consumed' 分支按 `v_q.request_hash IS DISTINCT FROM p_request_hash` 判定（`:653-656`），相同则返回 `v_q.consumed_order_id`（`:663`）不建第二单；CONSUME intent 允许 active+consumed 状态（`:390-393`）。**门面已具备完整语义，缺陷只在 Service 层。**

---

## 2. 已修复的实际缺陷

| # | 缺陷位置（实施前） | 实际行为 | 修正 |
|---|---|---|---|
| D-1 | `quote.service.ts:320` | `const requestHash = hashToken(dto.requestId)` 作为 $10 | 删除；$10 改为从 DB 可信快照读取的 `q.request_hash` |
| D-2 | `:342-351` | consumed 分支在 Service 层比较 `q.request_hash !== requestHash` 后**提前返回**，绕过门面的 Token/撤销/过期验证 | 移除该提前返回分支；所有 consume 统一调用门面 |
| D-3 | `:353` | 过期检查对所有状态生效（含 consumed），会把 consumed+expired 在应用层拒绝 | 过期检查限定为 `q.status === 'active'`；consumed 进门面由其验证凭证期 |
| D-4 | 测试 `:229/:360` | 手工把 `request_hash` 设为 `hashToken('order-req-1')` 构造"合法重放"，掩盖生产写入路径 | 改为有状态 Fake Pool：真实 create 写入内容哈希、consume 读回；不手工构造 request_hash |

---

## 3. 文件变更清单与实施前后 SHA

| 文件 | 操作 | 实施前 SHA | 实施后 SHA |
|---|---|---|---|
| `apps/api/src/quote/quote.service.ts` | 修改 | `362d6ea0…dacc66bfb` | `4e18e3de5a7ec08e2496987e732236e627f1a6a362b2ee443ea226b5140ff5cc` |
| `apps/api/src/quote/quote.service.test.ts` | 修改 | `fa4a43ad…e230b900` | `110d3a3b921b105f5610a0f1f6d9760c5c17bd0179f17c59c4d0661e3babd414` |
| `apps/api/src/quote/quote.dto.ts` | 修改（仅注释语义） | `93227215…cb173a6` | `593ce37200a37f9ae3868cf9318557352de9a90d8f9a46d4bd15133af803598b` |
| `docs/recovery/post-zip-history/13_MVP05_S1B_QUOTE_REPLAY_CORRECTION_REPORT.md` | 新增 | — | 见外部记录（自引用不可写入） |
| `docs/recovery/post-zip-history/PRE_EDIT_BACKUP_20261128/*` | 新增（实施前副本 + diff） | — | 见 §6 清单 |

**完整 diff** 位于 `docs/recovery/post-zip-history/PRE_EDIT_BACKUP_20261128/`：
- `quote.service.ts.diff`（67 行）
- `quote.dto.ts.diff`（26 行）
- `quote.service.test.ts.diff`（360 行）

### 3.1 创建幂等保持未变（强制不回归）
`CreateQuoteDto.idempotencyKey`、`computeRequestHash(productId, regionCode)` 写入 `quote.request_hash`、同 Key 同内容 replay / 同 Key 不同内容 409 —— 三段逻辑一字未改（diff 中 createQuote 段落 0 改动）。

### 3.2 禁止修改文件核验（对 R3 基线逐文件 SHA）
`0013_quote_fee.sql`、`0013_quote_fee.down.sql`、`0013_quote_access_write.patch.sql`、`payment.ts`、`payment-state-machine.ts`、`fee-calculator.ts` 全部 **OK（未改）**。全工作区相对 R3 仅 3 个允许文件变化，**0 意外变更**。

---

## 4. 测试

### 4.1 依赖检查与实际执行结果

| 命令 | 结果 | 退出码 / 说明 |
|---|---|---|
| `pnpm install --frozen-lockfile --offline` | 失败 | 1；`Failed to resolve pnpm@10.28.2`（镜像元数据缺失） |
| `pnpm install --frozen-lockfile`（带网络，单次） | 超时未完成 | 124；150s 仅下载 11/578 包（1–30 KiB/s）；按任务规则停止，不反复重建 |
| `pnpm --filter @gcos/api test`（vitest） | **NOT RUN — BLOCKED** | 无 vitest 可执行文件（node_modules 空） |
| API typecheck（tsc --noEmit） | **NOT RUN — BLOCKED** | 无 tsc/typecheck 依赖 |
| API lint（eslint） | **NOT RUN — BLOCKED** | 无 eslint 依赖 |
| 静态源码核对（grep/词法括号平衡） | 已执行 | 0；三个编辑文件括号 BALANCED，`hashToken(dto.requestId)` 0 处实际调用 |

- `pnpm-lock.yaml`、`package.json`、`apps/api/package.json` SHA 安装前后一致，**未被修改**。
- 测试分类：**Fake Pool / Mock Service 测试**（见 §4.3），**无 PostgreSQL 集成测试**；不得把 Fake Pool 测试报告为 PostgreSQL 验证 PASS。

### 4.2 新增/修复测试用例（真实 Service 生产路径，共 26 个 it）

原 15 个用例保留（其中 2 个手工构造 request_hash 的用例已改为真实路径断言）；新增 §5.2 套件 11 个用例（有状态 Fake Pool，模拟门禁语义）：

| 用例 | 覆盖任务书要求 | 类别 |
|---|---|---|
| T1 首次创建写入内容 Hash（非 token/id hash） | "$4=request_hash=内容 hash" | Fake Pool |
| T2 首次消费 $9=accessToken hash、$10=DB q.request_hash | "$9/$10 语义" | Fake Pool |
| T3 同 Quote+同 Token+不同 requestId→首订单 | "重放返回首单" | Fake Pool |
| T4 consumed 重放必须调用门面（无提前返回） | "不得提前返回" | Fake Pool |
| T5 一 Quote N 次重放只产生 1 个订单 | "不产生第二单" | Fake Pool |
| T6 无效 Token 不得获原订单 | "无效 Token" | Fake Pool |
| T7 已撤销 Token 不得获原订单 | "撤销 Token" | Fake Pool |
| T8 凭证过期由门面处理 | "凭证过期" | Fake Pool |
| T9 创建幂等 同 Key 同内容 replay | "创建幂等保持" | Fake Pool |
| T10 创建幂等 同 Key 不同内容 409 | "创建冲突保持" | Fake Pool |
| T11 active Quote TTL 过期仍拒绝 | "active 过期规则" | Fake Pool |

另修复 2 个旧用例：`consume 用 q.request_hash 作 $10 而非 hashToken(requestId)`、`consumed 重放经门面且不产生第二单`。

### 4.3 测试层次声明
- **Fake Pool / Mock Service**：上述全部 26 个 it；验证应用层编排与 §5.2 分支逻辑。
- **实际 PostgreSQL 集成测试**：无（本任务未授权连接数据库）。
- **当前尚未执行的数据库验证**：门面真实 SECURITY DEFINER 执行、RLS/FOR UPDATE、并发 CAS、consumed_order_id 唯一约束、凭证过期真实时长 —— 全部 NOT RUN。

---

## 5. 验收标准逐项核对（CODE IMPLEMENTATION）

| # | 标准 | 状态 | 证据 |
|---|---|---|---|
| 1 | 消费重放不再依赖 requestId Hash | PASS | service 全文无 `hashToken(dto.requestId)` 实际调用（仅注释说明） |
| 2 | $9 = Token Hash | PASS | `tokenHash = hashToken(dto.accessToken)` 作为 `$9` |
| 3 | $10 = q.request_hash | PASS | finalize 参数数组第 10 项为 `q.request_hash` |
| 4 | consumed 重放经门面 | PASS | 无 Service 层 consumed 提前返回；所有状态走 `gcos_quote_order_finalize` |
| 5 | Token/撤销/过期检查不绕过 | PASS | 由门面 access_lookup('CONSUME') 承担（SQL 未改，语义确认） |
| 6 | 不产生第二订单 | PASS（代码层） | 门面 consumed 分支返回首 `consumed_order_id`；fake 用例 T5 断言 1 单 |
| 7 | 创建幂等规则不变 | PASS | createQuote 段 diff 0 改动；T9/T10 覆盖 |
| 8 | 新增测试覆盖真实 Service 生产路径 | PASS（结构） | stateful fake 走真实 create→consume；不手工构造 request_hash |
| 9 | 定向测试/typecheck/lint 有命令与退出码 | **BLOCKED** | 依赖缺失；命令与退出码见 §4.1，未声称 PASS |
| 10 | 无 SQL/Migration/DB/权限/支付越权 | PASS | 禁止文件 SHA 未变；未连库、未启服务、未初始化币种 |

**综合**：LOCKED 项 9（测试运行）不阻塞代码层验收；§9 的 10 项中代码相关 9 项满足，故标记 **CODE IMPLEMENTATION PASS（静态）**，但**整体不得视为运行时验收通过**。

---

## 6. 实施前后保护与 SHA 清单

- 实施前副本：`PRE_EDIT_BACKUP_20261128/{quote.service.ts,quote.service.test.ts,quote.dto.ts}.pre_edit`
- 完整 diff：`PRE_EDIT_BACKUP_20261128/*.diff`
- 未清理任何原有文件；未覆盖 00–12 号任何历史报告；未初始化 Git、未伪造提交历史。

## 7. 未解决事项

1. **测试未运行**：依赖安装受网络限制失败；Vitest/typecheck/lint 全部 BLOCKED。需在依赖可用环境重跑。
2. **数据库运行态未验证**：门面真实执行、并发 CAS、RLS/FOR UPDATE、唯一约束需在单独授权的隔离 PG 环境验证。
3. **`gcos_quote_access_create/revoke` pending patch**：既有历史声明该 patch 未部署；本修正不改此状态，仍需单独授权。
4. **DRQ-001 归档状态**：本报告是创始人直接下达的 §5.2 实施指令；决策编号冲突记录（报告 10/08）保留不改，由创始人最终裁决是否据此关闭 DRQ-001。

## 8. 下一阶段建议（不自动执行）

- 在依赖可用环境执行 `pnpm --filter @gcos/api test -- quote.service.test.ts`、`pnpm --filter @gcos/api typecheck`、`pnpm --filter @gcos/api lint`，记录真实退出码。
- 如创始人授权，在隔离本地 PG 测试环境单独验证门面 consumed 重放、Token 撤销/过期与并发 CAS（不得初始化币种、不得碰 C1–F6）。
- 确认无回归后，由创始人决定是否将本报告作为 DRQ-001 的 §5.2 落地证据。

---

## 9. 停止声明

按任务第十节，完成本报告后立即停止。**未自动执行** Migration、数据库补丁、币种初始化、C1–F6 或 Cart/Checkout 建单路径；未修改任何 SQL/冻结文件/`.env`/`package.json`/lockfile/决策归档 00–12。提交创始人验收。
