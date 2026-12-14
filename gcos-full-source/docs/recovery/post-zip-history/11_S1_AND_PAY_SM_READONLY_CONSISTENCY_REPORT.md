# 11 — S1-A / S1-B / PAY-SM 只读一致性核验报告

- 任务编号：GCOS-POST-RECOVERY-READONLY-VERIFICATION-001 / 提案 B
- 性质：FOUNDER AUTHORIZED / READ ONLY（不依赖 DRQ-001 裁决，独立完成）
- 执行时间：2026-11-28（GMT+8）
- 工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\`
- 证据等级：E2 摘要 / E3 WorkBuddy 报告 / E4 创始人批准 / E5 缺失未确认
- 来源类别：Z=ZIP 直接证明 / F=创始人当前上下文 / H=历史报告声明 / C=当前工作区核验 / U=未验证
- 结果口径：PASS / FAIL / PARTIAL / NOT VERIFIED（**本报告为源码静态核验，不是测试运行通过声明**）
- 本轮复核：2026-11-28（Proposal B + Manifest 阶段）对下列标 `§R` 的检查点重新实测；结论与首轮一致。

> **测试运行声明**：本工作区无 `node_modules`、无 `dist`，运行 vitest 需安装依赖，超出本授权（READ ONLY / 不修改配置/依赖）。`node`/`pnpm`/`npm` 可执行文件存在，但依赖目录缺失；不安装依赖、不改 `package.json`/lockfile。所有测试均标记 `NOT RUN — SAFETY BOUNDARY`，以下测试覆盖为静态源码文本核对。

---

## 1. S1-A：FeeCalculator 与 Quote 类型

### 1.1 决策—源码—测试矩阵

| 核验项 | 决策来源 | 源码位置 / 实际行为 | 测试覆盖（静态） | 结果 |
|---|---|---|---|---|
| FeeCalculator 纯计算、无 DB | E2·Z S1-A 实施报告 | `packages/shared/src/fee-calculator.ts`（SHA `e559a51f…ab784cd`）模块头声明 PURE COMPUTATION ONLY；全文无 DB/网络调用 | `fee-calculator.test.ts` 25 例（SHA `8dd15c80…8ee868f`） | PASS |
| BigInt / floor、避免 Number 中间乘法 | E2·Z 设计 §12 #8 | `computeFeeAmountMinor()`：`(product * BigInt(rateBps)) / 10000n`，非负整数除法即 floor | 测试 `:74-104`（floor、0/10000 bps、MAX_SAFE_INTEGER、>2^53-1、非负） | PASS |
| 金额上限 2^53-1、fail-closed | E2·Z 设计 §3.2 | `MAX_AMOUNT_MINOR=9007199254740991n`；`assertAmountCeiling()`；`toBigIntAmount()` 拒绝 unsafe Number / 非数字字符串 | 测试 `:33-60/248-258` | PASS |
| bps 边界 [0,10000] | E2·Z 设计 §7.7 | `assertBps()` 拒绝非整数与越界 | 测试 `:62-72` | PASS |
| F-03 REGION→GLOBAL 回退、不叠加 | E2·Z 设计 §3.3/§7.7 | `selectFeePolicy()`：REGION 精确匹配优先，否则 GLOBAL；**不叠加**；候选不唯一即 fail-closed；排除 draft/disabled/history/未生效 | 测试 `:106-161` | PASS |
| 买家服务费 / 商户佣金独立 | E2·Z D1-02 | `FEE_TYPES=['buyer_platform_fee','merchant_commission']`，两类独立传入计算；`computeQuoteAmounts()` 中 buyer_payable=product+fee（不含佣金）、merchant_net=product−commission≥0 | 测试 `:227-258` | PASS |
| 零费用不生成 FeeLine（默认 DISABLED） | E2·Z D1-02 #6/§7.7 | `calculateFee()` 在无策略 / bps=0 / floor=0 时返回 `null`；S1-B `createQuote` 中 fee 传 0（`:168-172`） | 测试 `:163-225` | PASS |
| 未批准币种 fail-closed | E4·F ADR-016 治理 + E2·Z 设计 §12 #9 | `assertCurrencyApproved()` 校验 3 字母大写 + 白名单包含，否则抛普通 Error | 测试 `:166/212`；S1-B service `:157` 读 `approved_currency` | PASS（纯计算层）；币种治理本身另案 |
| Quote 类型 / 函数签名封装 | E2·Z S1-A 报告 | `quote-types.ts`（SHA `284cd455…871436`）：`QuoteView`/`CreateQuoteDto`/`FeeLineView`、`QuoteFinalizeParams`（10 参顺序与 SQL 一致）、`QuoteAccessLookupParams`、Intent 白名单、纯参数校验 | `quote-types.test.ts` 12 例（历史报告声明；当前静态未逐例展开） | PARTIAL（存在且对齐，未逐例静态复核） |
| OPEN-2：哪个 Quote 金额映射到 Order.amount_minor | E5·U | 源码明确 `TODO(OPEN-2)`；`computeQuoteAmounts()` 只算 Quote 内部五金额，**不**断言 Order 写入值 | 无权威测试 | NOT VERIFIED — INSUFFICIENT EVIDENCE |

### 1.2 S1-A 小结
当前源码与 ZIP 原生 S1-A 实施报告（SHA `e0888683…eb4f656d`）声明的实现范围一致，纯计算/边界/fail-closed 规则在源码中可定位；**但本报告不声称测试已运行通过**。OPEN-2 精确映射仍无原件，按任务要求标记 INSUFFICIENT EVIDENCE，不自行补写算法。

### 1.3 §R 本轮补充实测（Proposal B + Manifest 阶段）

| 编号 | 检查点 | 实测方法 / 结果（只读） | 结论 |
|---|---|---|---|
| R-1 | 测试是否覆盖真实实现而非仅合成 Mock | `fee-calculator.test.ts:1-14` 直接 `import {...} from './fee-calculator'`，全文 `0` 处 `vi.mock`/`jest.mock`；测试体直接调用 `toBigIntAmount`/`assertAmountCeiling`/`assertBps`/`computeFeeAmountMinor`/`computeQuoteAmounts`/`selectFeePolicy`/`calculateFee` 真实导出函数并断言 | 测试面向**真实实现**，非合成 Mock 替代 — PASS（静态；未运行） |
| R-2 | 是否存在未经批准的费用启用路径 | 应用层（`.ts`，排除测试）无写 fee policy / 启用收费的入口；`status='enabled'` 命中均为 `fee-calculator.ts` **读取判定**与 `0013_quote_fee.sql` 表定义/唯一索引/`gcos_fee_policy_require` 权限门面/`gcos_fee_policy_guard` 触发器（`:240-337,758-763`）；无 API 将 FeeLine 从默认 DISABLED 改为启用 | 未发现未经批准的收费启用代码路径；治理约束在 SQL 层 — PASS（源码静态）；真实权限执行仍 NOT VERIFIED（不连库） |

---

## 2. S1-B：Quote 业务规则逐项核验

每项格式：DECISION → SOURCE LOCATION → ACTUAL BEHAVIOR → TEST COVERAGE → RESULT

### D1 — 明文 Token 交付
- **DECISION**（E4·F）：明文 Token 只在首次 POST /quotes 响应返回；重试 `credentialDelivered:false`。
- **SOURCE**：`quote.service.ts:255-300`、`quote.dto.ts` `CreatedQuoteView`/`ReplayedQuoteView`、`quote.controller.ts:40-49`。
- **ACTUAL**：首次返回 `accessToken` + `credentialDelivered:true`；`!result.inserted` 分支返回 `credentialDelivered:false` + message，**无 accessToken 字段**。`ReplayedQuoteView` 类型无 `accessToken`。Quote 源码目录日志调用 0 处（无明显日志泄露路径）；明文 token 在内存生成、仅存 hash（`:228`）。
- **TEST**：`quote.service.test.ts:127`（首次）、`:149`（重试无明文）、`:163`（无字段）、`:175`（hash 传门面）；`:391`（撤销后重试不重新签发）。
- **RESULT**：**PASS**（源码+静态测试一致；未运行）。

### D3 — 金额不匹配
- **DECISION**（E4·F）：`QUOTE_AMOUNT_MISMATCH` → HTTP 422；不得把普通错误错映射为 422。
- **SOURCE**：`packages/shared/src/response.ts:31/58/67`（`QUOTE_AMOUNT_MISMATCH: 422`，创始人 2026-11-25 批准）；`quote-error.ts:49-66/97-100`；`quote.service.ts:357-358/538` `assertAmountMatches()`；`quote.service.test.ts:349`。
- **ACTUAL**：精确双条件 `22023 + QUOTE_AMOUNT_MISMATCH` 才映射 422；裸 `22023` → 400；`QUOTE_IDEMPOTENCY_CONFLICT` → 409；不混淆。DTO 层拒绝客户端金额字段（forbidNonWhitelisted），金额来自 Quote 快照。
- **TEST**：`quote-error.test.ts:49-66/97-106/119`；`open3-contract-sync.test.ts:79-87`；`quote.service.test.ts:349-357`。
- **RESULT**：**PASS**（源码+静态测试一致；未运行）。

### D4 — Quote + Access 同事务创建
- **DECISION**（E4·F）：不增加独立 Access create endpoint；POST /quotes 在同一 withTenant 事务创建 Quote 与 Access。
- **SOURCE**：`quote.controller.ts:25-31`（注释明确 A4 不实现）；`quote.service.ts:143 withTenant`、`:180-190 INSERT INTO quote`、`:228-232 callAccessCreate`。
- **ACTUAL**：Quote 与 Access 在同一 `withTenant` 回调事务内；控制器仅有 POST /quotes、consume、history、revoke 四个端点，无 `/access` 创建端点；DTO 注释确认无 Access 创建 DTO。
- **TEST**：`quote.service.test.ts:144-145`（SQL 含 INSERT quote 与 access_create）、`:299`（Access 失败整事务回滚）。
- **RESULT**：**PASS**（源码层一致；真实事务原子性需数据库验证，本轮未做 → 运行态仍 NOT VERIFIED）。

### OPEN-2 — 商品金额匹配
- **DECISION**：已由创始人决策，但**精确算法/字段映射/边界值未恢复**。
- **SOURCE**：`quote.service.ts:355-358/538`；`fee-calculator.ts` TODO 注释。
- **ACTUAL**：源码实现的是「`product_amount_minor == product_amount_snapshot`」一致性断言（防篡改），金额来自持久化 Quote 快照，不接受客户端金额。**无法确认这就是已批准的精确算法**。
- **TEST**：`quote.service.test.ts:213/349`。
- **RESULT**：**NOT VERIFIED — INSUFFICIENT EVIDENCE**（不补写、不认定）。

### OPEN-3 — 404 / 409 语义
- **DECISION**：404/409 行为已决策，但完整错误矩阵未恢复。
- **SOURCE**：`quote-error.ts:68-88/110-118`；`quote.controller.ts`；`GCOS-MVP05-OPEN-2-3-DECISION-REQUEST-001-REPORT.md`（ZIP 原生，SHA `e3ce5d21…280b52`）§5.1-5.4。
- **ACTUAL**：`P0002 → 404 NOT_FOUND`（统一防枚举）；`42501 → 403`；`22023 + QUOTE_IDEMPOTENCY_CONFLICT → 409`；裸 `22023 → 400 VALIDATION_ERROR`；未知错误 → 500 不外泄 DB 细节。ZIP 原生 Decision Request 明确：「无通用 NOT_FOUND 冻结码」「禁止用 `QUOTE_ALREADY_CONSUMED` 代替 409」。
- **TEST**：`quote-error.test.ts:18-44/69-88/110-127`。
- **RESULT**：**PASS（已恢复部分）**；完整错误矩阵未恢复，缺失项不补写。

### OPEN-4 — 费用管理权限
- **DECISION**（E4·F）：复用 `platform:fee:manage`，OWNER 权限；不新增 `platform:currency:manage`；不改冻结 0013 与 checksum。
- **SOURCE**：`infrastructure/db/0013_quote_fee.sql:289`（`IF p_permission = 'platform:fee:manage'`）；`01_FOUNDER_DECISIONS.md:20`（DESIGN ONLY）。
- **ACTUAL**：SQL 内有 permission 判断分支；**未发现平台币种管理 API 实施或 OWNER 权限的完整业务落地代码**（`platform:fee:manage` 全文仅 2 命中：SQL + 恢复文档）。
- **RESULT**：**PARTIAL — DESIGN ONLY**（治理架构与 SQL 钩子在，管理 API 实施未授权/未落地）。

### OPEN-5 — revoke 0-row 幂等
- **DECISION**（E4·F）：revoke 0-row 幂等；不复活凭证。
- **SOURCE**：`quote.service.ts:457-483`；`0013_quote_fee.sql` `gcos_quote_access_revoke`；`quote.controller.ts:97-106`。
- **ACTUAL**：`callAccessRevoke` 返回 0 行仍返回 `{revoked:true}`；注释说明门面只更新 `revoked_at IS NULL`。
- **TEST**：`quote.service.test.ts:253/376/391`。
- **RESULT**：**PASS**（应用层契约一致；**门面真实 DB 0-row 行为未运行验证**，标注 NOT VERIFIED 运行态）。

---

## 3. PAY-SM / DEC-003-1 方案 A

- **决策证据**（E2·Z）：ZIP 原生 `docs/PAY_EI_B1_IDENTITY_T0_DESIGN.md:85`、`PAY_EI_B2_DESIGN_FINAL_CLOSURE_R5.md:62` 明确记载 DEC-003-1 方案 A：`EVENT_ID_CONFLICT → fact.to='needs_review'`，保留首次摘要不覆盖，`requires_alert=true`，`fulfillment_signal=NONE`，`CANDIDATE ≠ 履约授权`。
- **源码**：`packages/contracts/src/payment-state-machine.ts`（SHA `10e83235…f8352a0f`）。
- **测试**：`packages/contracts/src/payment-state-machine.test.ts`（SHA `b9966082…37f936c`），静态测试名 T01–T25。

| 核验项 | 源码位置 / 实际行为 | 测试（静态） | 结果 |
|---|---|---|---|
| 相同 external_event_id + 相同 normalized content | `reducePayment: ... seenEventIds.has → seenEventDigests[id] === key` → `duplicate()`，`kind='DUPLICATE_NOOP'`，`fulfillment_signal='NONE'`，不写 seen | T14 `:227` | PASS |
| 相同 external_event_id + 不同 normalized content | `canonicalEventKey()` 确定性规范化（固定字段顺序、不含 occurred_at/from、不信任传入摘要）；digest 不同 → `conflict()` | T15 `:236`、T25 `:344` | PASS |
| EVENT_ID_CONFLICT 进入 needs_review | `conflict()`：`fact.to='needs_review'`、`reason='EVENT_ID_CONTENT_CONFLICT'` | T15 | PASS |
| 保留 first summary、不覆盖 | `conflict()` 用 `unchangedState()`（不写 seen），首次 digest 保留；`duplicate()` 不改状态 | T16 `:251` | PASS |
| 触发告警语义 | `EventIdConflictResult.requires_alert=true` | T15/T16 断言 | PASS（语义字段存在；非真实告警投递） |
| 阻止履约 | `conflict()` 与 `quarantined()` 均 `fulfillment_signal='NONE'`；`CANDIDATE` 仅作事实信号 | T07、T20 | PASS |
| 纯 reducer、无 IO/DB/网络/时钟/随机数 | 模块头冻结边界声明；全文无 IO 调用 | T23 确定性 100 次、T24 不修改输入 | PASS |
| 不实现退款/拒付/requires_action | `REQUIRES_ACTION`/`BUYER_ACTION_COMPLETED` → `rejected('UNSUPPORTED_EVENT')` | T18/T19 | PASS |
| 重复事件导致重复履约风险 | 终态保护、同 id 去重 + digest 比对、不写 seen | T20 `:295` | PASS（纯逻辑层） |
| §R-3 隐藏副作用实测 | 模块头冻结边界声明「无 IO/DB/网络/文件/时钟/随机数/外部状态依赖」；对 `fetch/axios/http/pg./pool/query(/console./Date./new Date/Math.random/setTimeout/setInterval/process.env` 全量扫描 **命中数 0** | 全文副作用模式 0 命中 | PASS（纯 reducer，无隐藏 DB/Provider/网络副作用） |

**PAY-SM 小结**：DEC-003-1 方案 A 在源码与静态测试用例中均可定位且一致；本轮 §R-3 实测确认 reducer 无隐藏 DB/Provider/网络/时钟/随机副作用。严格边界：这些是**纯 reducer 测试**，不等同于真实 Provider Webhook、数据库事务或 Worker 运行验证。PAY-EI 仍 DESIGN ONLY，未实施。

---

## 4. 测试命令与退出码

| 命令 | 是否运行 | 退出码 | 原因 |
|---|---|---|---|
| `pnpm --filter @gcos/shared test` | **NOT RUN — SAFETY BOUNDARY** | N/A | 工作区无 `node_modules`/`dist`；运行需安装依赖，超出 READ ONLY 授权 |
| `pnpm --filter @gcos/contracts test` | **NOT RUN — SAFETY BOUNDARY** | N/A | 同上 |
| `pnpm --filter @gcos/api test` | **NOT RUN — SAFETY BOUNDARY** | N/A | 同上；且该套件含 DB/S3/Redis 门控测试（历史 143 skipped），无法确认安全性 |
| 数据库相关测试 | **NOT RUN — SAFETY BOUNDARY** | N/A | 禁止连接 PostgreSQL / 执行 SQL |
| 静态源码/测试文本核对 | 已执行（只读命令） | 0 | `grep`/`cat`/`sed`/`sha256sum`，不写项目文件 |

---

## 5. 发现的风险与偏差（不实施）

1. **R-1（中）**：`quote.service.test.ts:229` 的「合法回放」夹具手工设置 `request_hash = hashToken(requestId)`，而生产 `createQuote` 写入 `computeRequestHash(productId, regionCode)`（详见报告 10 §4）。测试通过不代表生产重放路径可达。
2. **R-2（中）**：`approved_currency` fail-closed 依赖空表状态；C1–F6 BLOCKED 结论不可改写为本核验 PASS。
3. **R-3（低）**：OPEN-4 `platform:fee:manage` 为 SQL 钩子 + 设计声明，缺完整管理平台 OWNER 权限落地代码。
4. **R-4（低）**：S1-B 事务原子性（D4）仅在应用层 SQL 序列可定位，真实单事务回滚未做数据库验证。
5. **R-5（边界）**：PAY-SM 告警 `requires_alert=true` 是数据字段，不代表真实告警投递机制已实现。

---

## 6. 后续建议（不实施）

- 任何运行态测试需在**单独授权 + 隔离本地环境**下进行，并记录命令、退出码、SHA、环境身份。
- OPEN-2 精确算法、OPEN-3 完整错误矩阵若要定案，需创始人提供原始 ADR/冻结文档。
- R-1 涉及 DRQ-001，按创始人裁决「核对 WP-3 原件再定」处理，本轮不改码。
- 本轮所有结论为源码静态核验，不声称业务验收通过、不批准进入实施。

---

## 7. 无变更声明
本轮未修改任何业务源码、测试文件、SQL、Migration、`.env`、配置或依赖版本；未连接数据库、未启动 API/Worker、未调用任何 Provider。270 个源码文件核验前后 0 变更（见 `12_…MANIFEST.md`）。
