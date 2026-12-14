# 15 — MVP-05 S2 持久化就绪与 Quote 凭证一致性核验报告

- 任务编号：`GCOS-MVP05-S2-PERSISTENCE-AND-QUOTE-INTEGRITY-001`
- 性质：FOUNDER DIRECTED DEVELOPMENT / 只读核验 + 业务代码设计
- 优先级：P0
- 执行时间：2026-11-28（GMT+8）
- 工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\`
- 接续依据：`14_MVP05_S2_CART_IMPLEMENTATION_REPORT.md`、`14A_MVP05_S2_CART_MIGRATION_DESIGN.md`

---

## 0. 结论摘要（先读）

| 项目 | 结论 |
|---|---|
| 第一部分 Quote 凭证一致性 | **PARTIAL / 存在 P0 缺口**：已消费/已过期 Quote 状态可被拦截；**已撤销凭证与凭证期Fail-Closed 在 Cart 链路完全不可见**；`POST /carts` 仅凭 `quoteId` 建 cart，不校验任何访问凭证 |
| 第二部分 持久化准备 | **DESIGN COMPLETE**：15A 最终 Migration 设计 + 15B Repository 方案/字段映射/测试计划已交付 |
| 业务源码修改 | **0 个**（本轮严格只读 + 设计，未改 `cart.*.ts`、`quote.*.ts`、任何 Service/Controller/DTO） |
| 冻结文件修改 | **0 个**（0013 及 patch/down、0001–0012、支付状态机、FeeCalculator 均未改） |
| SQL / Migration 执行 | **无**。未创建 `.sql`，未连库，未写入，未启服务 |
| 数据库运行态 | **未完成**（DB 适配器仍未绑定，`CartModule` 仍指向 `InMemory*`，非生产持久化） |
| 测试 | S2 代码层 16/16 PASS（上轮已执行）；本轮未新增可执行代码，未运行数据库测试 |

> 最重要的一句话：`POST /carts` 目前**不是凭证门禁**——同租户内只要知道一个 active Quote 的 ULID 就能建 cart。除非创始人裁决采用 15B §5 的 Q-A（凭证在 Checkout finalize 强制校验）或 Q-B（建 cart 即校验，需改 0013 intent 白名单），否则不得把 Cart 描述为"凭证安全"或"生产可用"。

---

## 1. 第一部分：Quote 凭证一致性核验（逐项）

### 1.1 `POST /carts` 的 quoteId 与 S1-B Quote Access 的实际关系

| 核验项 | 实际代码 | 证据 |
|---|---|---|
| DTO 入参 | `CreateCartDto` 只有 `buyerEmail`、`quoteId`；**无 `accessToken` / credential 字段** | `cart.dto.ts:18-25` |
| Service 取 Quote | `this.quotes.findQuote(auth.tenantId, dto.quoteId)` | `cart.service.ts:102` |
| 端口 | `CartQuotePort.findQuote(tenantId, quoteId)` — 参数里**没有 token** | `cart.ports.ts:12-14` |
| 内存适配器 | 按 `tenantId:quoteId` 从 Map 取值，无任何凭证校验 | `cart.memory.ts:30-41` |
| DB 门面 | `gcos_quote_access_lookup(token_hash, quote_id, intent)` 在 Cart 链路**从未被调用** | 0013 `:340-408`；grep 全 cart 目录 0 命中 |

**结论**：`quoteId` 在 Cart 链路只是一个"被服务端读取的 Quote 主键"，与 S1-B 的 `quote_access` 凭证体系**没有建立任何运行时关系**。S1-B 设计里 Quote 主键 ≠ 访问凭证；明文 token 只存 `token_hash`，查询必须经 `gcos_quote_access_lookup`。Cart 绕过了这套机制。

### 1.2 是否遵守"首次响应才交付明文 Token"

| 检查 | 结论 |
|---|---|
| S1-B `createQuote` 首次创建 | 返回 `accessToken` + `credentialDelivered:true`（`quote.service.ts:284-300`） |
| S1-B 同 key 幂等 replay | 返回 `credentialDelivered:false`，**无 token**（`quote.service.ts:271-282`） |
| 明文 token 是否持久化 | 否；只 `hashToken()` 后写 `token_hash`（`quote.service.ts:226-235`） |

**结论**：该规则在 **Quote 层被正确遵守**（本轮未改，维持冻结语义）。但 Cart 链路**不接收也不要求 token**，因此"首次交付"规则在 Cart 里根本没有被触发——这本身是问题，不是合规。

### 1.3 不允许仅凭可猜测的 Quote ID 绕过访问凭证

- Quote ID 是 26 字符 ULID（Crockford base32，含时间戳成分），**不是高熵凭证**；S1-B 明确把它与高熵 accessToken 区分。
- 现状：同租户会话下，任意知道/枚举到 `quoteId` 的调用者即可 `POST /carts` 建 cart，且 cart 一旦建立即携带该 Quote 的可信金额快照与 `requestHash`。
- **判定：FAIL（P0）**。这是本轮发现的核心缺口。

### 1.4 已消费、已撤销、已过期凭证的处理

| 状态 | 处理 | 代码位置 | 判定 |
|---|---|---|---|
| Quote `status='consumed'` | `assertQuoteUsable` → `QUOTE_ALREADY_CONSUMED` | `cart.domain.ts:176-178` | **PASS**（Quote 层） |
| Quote `status='expired'`/`'cancelled'` | → `QUOTE_EXPIRED` | `cart.domain.ts:179-184` | **PASS** |
| Quote `expires_at <= now`（30 分钟 TTL） | → `QUOTE_EXPIRED` | `cart.domain.ts:185-188` | **PASS** |
| **凭证 `quote_access.revoked_at`** | Cart 链路**无任何检查**；`CartQuoteSnapshot` 无此字段；`findQuote` 不查 `quote_access` | `cart.domain.ts:57-68`、`cart.ports.ts:13` | **FAIL（P0）** |
| **凭证 `credential_expires_at`（30 天凭证期）** | 同上，不可见 | 同上 | **FAIL（P0）** |
| `gcos_quote_access_lookup(...,'CONSUME')` 的 Fail-Closed（撤销/凭证期/租户漂移） | 存在于 DB 门面（0013 `:390-399`），但**只在 Checkout 消费阶段经 finalize 触发**，Cart 建 cart 阶段不触发 | 0013 `:634-644` | **PARTIAL** |

### 1.5 创建购物车幂等返回时，不同 Quote 是否错误复用

- `findActiveByBuyer(tenantId, product.storeId, buyerRef)` 的幂等键是 `(tenant, store, buyer)`，**不含 `quoteId`**（`cart.memory.ts:46-62`、`cart.service.ts:107-112`）。
- 命中后返回 `toCartView(existing, quote, now)`：传入的是**新 Quote**，用于计算 `checkoutReady`；但 `existing.quoteId` 仍是旧值。
- 后果：同一 buyer 在同一 store 用**不同的 Quote** 再次 `POST /carts` → 返回旧 cart，其 `quoteId` 为旧 Quote，而 `checkoutReady` 却按新 Quote 的金额/商品/有效期计算。可能出现"视图显示可结算、实际锚定的是另一 Quote"的不一致。
- **判定：FAIL（P0，需创始人裁决）**。建议在 15A §8 的方案 A 中加入 `existing.quoteId === dto.quoteId` 校验。

### 1.6 Quote 金额、币种、商品快照是否始终来自可信服务端数据

| 检查 | 结论 | 证据 |
|---|---|---|
| DTO 是否含金额字段 | 否（`buyerEmail`、`quoteId` 之外无金额/currency/snapshot） | `cart.dto.ts:18-25` |
| 金额来源 | `catalog.findProduct` + `quotes.findQuote` 两个服务端 port | `cart.service.ts:102-105,145-148` |
| 锚定一致性校验 | `assertQuoteAnchor`：productId、amount、currency 三者与 Quote 快照一致 | `cart.domain.ts:241-251` |
| 加购金额可信 | `addItem(product,...)` 用服务端 product 快照写入 `unitAmountMinor` | `cart.domain.ts:225-239,283-314` |
| 精度边界风险 | 领域用 JS `number`（上限 `MAX_SAFE_INTEGER`），DB 是 BIGINT 字符串；port 边界须显式转换且越界 fail-closed | `cart.domain.ts:43,153-158`；15B §4.2 |

**结论**：**PASS（代码层）**——客户端无金额入口，金额/币种/快照均来自服务端。但落库时 BIGINT↔number 转换是必须处理的精度边界（15B T12）。

---

## 2. 第二部分：持久化实现准备（已交付）

| 交付物 | 文件 | SHA-256 |
|---|---|---|
| Cart Migration 最终设计 | `docs/recovery/post-zip-history/15A_MVP05_S2_CART_MIGRATION_FINAL_DESIGN.md` | `420d612a04acacc9c529448319839470de02750dcd33bd1b402b8f2bc1aa0dd3` |
| PostgreSQL Repository 实施方案 + 字段映射 + 测试计划 | `docs/recovery/post-zip-history/15B_MVP05_S2_POSTGRES_REPOSITORY_PLAN.md` | `ff91d808add18e24c1441840bcbeff379c7ddc7136fdfac6d8078992b1f2e940` |

设计覆盖：Cart/CartItem 表、`tenant_id/store_id` 隔离、RLS `ENABLE+FORCE`、复合约束/FK、金额服务端写入、乐观并发 CAS、状态约束与转换守卫、幂等创建、事务边界（`withTenant`）、多实例一致性、API↔DB 字段映射、12 项 DB 集成测试计划。详见 15A/15B 全文。

---

## 3. 修改文件及 SHA-256

**业务源码、SQL、Migration、冻结文件：0 个改动。**

本轮工作区文件总数 303；相对本轮开始前基线：新增 2、修改 0、删除 0。

| 文件 | 操作 | SHA-256 |
|---|---|---|
| `docs/recovery/post-zip-history/15A_MVP05_S2_CART_MIGRATION_FINAL_DESIGN.md` | 新增 | `420d612a04acacc9c529448319839470de02750dcd33bd1b402b8f2bc1aa0dd3` |
| `docs/recovery/post-zip-history/15B_MVP05_S2_POSTGRES_REPOSITORY_PLAN.md` | 新增 | `ff91d808add18e24c1441840bcbeff379c7ddc7136fdfac6d8078992b1f2e940` |
| `docs/recovery/post-zip-history/15_MVP05_S2_PERSISTENCE_AND_QUOTE_INTEGRITY_REPORT.md` | 新增 | 自引用文件：写入本表时哈希会随内容变化，定稿 SHA-256 以本轮备份 `manifests/FILE_MANIFEST.csv` 为准 |

基线文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_BACKUP_SYSTEM\S2P2_PRE_SHA256.csv`（301 文件）。

### 3.1 关键冻结文件核验（与本轮开始前基线比对，全部 MATCH）

| 文件 | SHA-256 |
|---|---|
| `apps/api/src/cart/cart.service.ts` | `b269d0e2f58760b55de778754e0c60a4f1be7061d38b46faa0c4e0099b6eaa06` |
| `apps/api/src/quote/quote.service.ts` | `4e18e3de5a7ec08e2496987e732236e627f1a6a362b2ee443ea226b5140ff5cc` |
| `infrastructure/db/0013_quote_fee.sql` | `a7ef1228d135921c3e29a0c80943c4cccb227e9e21471b978cef46f87adcc0bb` |
| `apps/api/src/cart/cart.memory.ts` | `20a520cabb2364d201c3644195c9ce3e552a38bc945739d548b51bbc9947ec03` |
| `apps/api/src/cart/cart.ports.ts` | `34bbaf3bb7c150e872569718c72f38110002bd9e82b042f377e32c54c4ed9f42` |

---

## 4. 未解决问题（提交创始人裁决）

| 编号 | 级别 | 问题 | 建议 |
|---|---|---|---|
| **Q-01** | P0 | `POST /carts` 不校验任何 Quote 访问凭证，仅凭 quoteId 建 cart | 裁决 15B §5 的 Q-A（凭证在 Checkout finalize 强制校验，不改冻结 SQL）或 Q-B（建 cart 即校验，需改 0013 intent 白名单，须独立授权） |
| **Q-02** | P0 | 已撤销凭证 / 凭证过期在 Cart 全链路不可见 | Q-A 下明确"Cart 非凭证门禁"并文档化；Q-B 下新增 `CART_ANCHOR` intent 门面（改冻结设计，需授权） |
| **Q-03** | P0 | 幂等键不含 quoteId，不同 Quote 错误复用同一 active cart | 采用 15A §8 方案 A：命中时校验 `existing.quoteId === dto.quoteId`，不同则 409 |
| **Q-04** | P1 | BIGINT↔number 精度边界；port 层须显式转换并越界 fail-closed | 授权适配器实现时按 15B §4.2/T12 处理 |
| **Q-05** | P1 | `PostgresCartCatalog` SQL 草案中 `deleted_at IS NULL` 与当前 `0004_product.sql` schema 不一致（该表无 `deleted_at`，软删除用 `status/archived_at`）；S1-B `quote.service.ts:150` 也有相同历史遗留 | 授权落库前确认口径，统一改用 `status='active'` |
| **Q-06** | P1 | 数据库运行态未验证（gcos_tenant_id()、gcos_app 无 BYPASSRLS、RLS FORCE 均来自 SQL 声明，未实测） | 0014 授权后按 15B T1–T12 执行集成测试 |
| **Q-07** | P2 | Vitest/typecheck/lint 因依赖缺失不可运行 | 依赖可用后补跑 `cart.service.test.ts` |

---

## 5. 与冻结设计的符合性

- 未修改 S1-B 任何已冻结决策（Quote 凭证规则、首次交付、30 分钟 TTL、消费重放语义）。
- 未修改全局多租户、交易关系直接、单商户购物车、BigInt/NUMERIC 金额规则、双费用架构、FeeLines 默认 DISABLED、不托管/不二清、Mock 支付、真实 Provider 关闭。
- 未创建新 SQL/Migration；未修改冻结 Migration 0013、支付状态机、FeeCalculator、`/public/orders`。
- 未连库、未执行 SQL、未创建生产订单、未启动真实支付、未初始化币种、未开启 Fee Policy、未绕过 RLS。
- 未启用旧 `/public/orders` 作为第二建单路径。
- 内存适配器**明确不是生产持久化实现**，`CartModule` 绑定未切换。

---

## 6. 停止条件

按任务书"完成持久化设计和 Quote 凭证一致性核验后停止"，本轮**到此停止**，提交本报告供创始人验收。不擅自修复 Q-01/Q-02/Q-03（涉及 Quote 凭证规则与幂等语义，属冻结决策范围），等待独立授权。

下一阶段需创始人授权事项：① Q-01/Q-02 凭证门禁裁决；② Q-03 幂等校验修复；③ `0014_cart` Migration（up/down）；④ `CartModule` 切换到 DB 适配器并连库执行 T1–T12。
