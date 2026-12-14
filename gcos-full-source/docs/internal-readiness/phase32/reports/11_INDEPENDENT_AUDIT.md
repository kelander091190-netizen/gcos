# 11 / Phase32 独立只读审计报告（Agent 5 / WG32-07）

> 审计员：qa-audit（独立审计，独立于实施团队自评）　日期：2026-12-13
> 工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
> 性质：**独立只读审计**。未修改任何源码/文档/测试/Migration/配置；未运行迁移；未连接生产数据库。判定基于真实源码、真实日志与现场哈希计算；报告自述仅作线索，不作证据。
> 判定口径：SKIP 不算 PASS；无证据不判 PASS；无根据不判 FAIL。

---

## 一、逐项判定表

| # | 审计项 | 判定 | 核心证据路径 |
|---|---|---|---|
| 1 | 冻结边界真实性 | **PASS** | 现场 `sha256sum -c`；`infrastructure/db/*.sql`；`payment-state-machine.ts` |
| 2 | 前端假数据闭合 GAP-FE-01~06 | **PASS** | 6 个 page.tsx；`SimpleTablePageView.tsx:13-75`；`api-endpoints.ts` |
| 3 | legacy 订单幂等 GAP-LEGACY-01 | **PASS** | `0051_*.sql`；`order.service.ts:275-556`；`order.dto.ts`；`order-idempotency.unit.test.ts` |
| 4 | Ops 六 Port + ADM-006 | **PASS_WITH_GAPS** | `ops-repository-resolver.ts`；`postgres-ops-repositories.ts`；`ops.module.ts`；`0050_*.sql`；`feature-flag.gate.ts` |
| 5 | 测试真实性 | **PASS_WITH_GAPS** | `evidence/INTEGRATION_API_TEST2.log:181-182`；`INTEGRATION_TYPECHECK{2,3}.log`；现场重跑新测试 |
| 6 | E2E 真实性 | **PASS** | `scripts/phase32-commerce-e2e.mjs:19-25,1582-1586,1745`；`evidence/P32_E2E_NOFIXTURE.log`；`PHASE32_E2E_PLAN.md §5/§7` |
| 7 | 资金边界与未闭合项 | **PASS** | 各报告 BLOCKED/NOT_READY 章节；`LEDGER_REGISTRATION_PREP.md` |
| 8 | PRD 追踪 | **PASS** | `reports/PRD_136_TRACEABILITY_PHASE32.csv`（136 行 + 表头） |

---

## 二、逐项详细发现

### 1. 冻结边界真实性 — PASS

现场计算三文件 SHA256 并用 `sha256sum -c` 逐项比对，**三项全部 OK（exit 0）**：

| 文件 | 期望 = 实测 |
|---|---|
| `apps/api/src/auth/session.guard.ts` | `ae4ce7cd…7034d7de` ✅ |
| `apps/api/src/platform/platform.guard.ts` | `1f2cf6c2…a19bcaa2b81` ✅ |
| `packages/contracts/src/payment-state-machine.ts` | `b2eb4b06…25b09b5d9` ✅ |

- `order_payment_link`：`grep` 全仓命中仅在 docs（investigation/design/reports 说明"不存在/不新建"）；`infrastructure/db/` 无任何 `CREATE TABLE … order_payment_link`。**未新建该表，属实**。
- `fact.to` 出口：冻结文件哈希未变；源码引用（`payment-intake.service.ts`）与调查基线一致，未见新增履约写入路径或修改出口语义。**未改，属实**。

### 2. 前端假数据闭合 GAP-FE-01~06 — PASS

逐一读 6 个页面源码，静态假数据/假控件均已移除，均调用契约中的真实 API（路径在 `apps/web/src/lib/api-endpoints.ts` 有对应条目），金额仅展示服务端最小货币单位 `/100`，无前端计算应付：

- `orders/page.tsx`：无 `ORDERS[3]`；`apiGet(buyer_orders_get)`；四态 `loading/auth_required/error/empty/ready` 齐备。
- `order/[orderNo]/page.tsx`：令牌来自 URL/localStorage/用户输入，`apiPost(public_orders_orderNo_query_post)`；下载走真实 `download-url`，按钮按 `can_download` 启用（非写死 disabled）；无静态商品/金额/时间。
- `refunds/page.tsx`：无静态 2 条；改为单号查询 `buyer_refunds_refundId_get`（后端确无退款列表端点，如实降级）；保留资金冻结披露。
- `cart/[cartId]/page.tsx`：无 `ITEMS[2]`、无本地 qty state；GET/PATCH/DELETE 接真实 cart 契约，带 `expectedVersion` 乐观锁；四态齐备。
- `dashboard/fulfillment/[orderNo]/page.tsx`：写死 `currentIdx`/假时间线已移除，改为诚实 `BLOCKED_MIGRATION_0043` 态，无假订单事实。
- `platform/(console)/reconciliation/page.tsx`：title 由「财务与对账」改为「财务账本」，`SimpleTablePageView.tsx:28` 的 `REAL_ENDPOINTS` 确有该键 → `realMode=true` 走 `GET /platform/ledger`，`cfg.rows=[]` 不再回退静态 GMV；修复**真实有效**（非仅改文案）。

### 3. legacy 订单幂等 GAP-LEGACY-01 — PASS

- `0051_phase32_order_idempotency.sql:28-44`：`idempotency_key` 列可选；`UNIQUE(tenant_id,buyer_email,product_id,idempotency_key) WHERE idempotency_key IS NOT NULL` 为**部分唯一索引**，无 key 行不入索引 → 无 key 路径行为不变。
- `order.service.ts:38` 正则 `^[A-Za-z0-9._:-]{8,128}$` 服务端校验（DTO `order.dto.ts:44-49` 双重校验）；`x-request-id` 仅作 trace（controller `req.requestId`），**未作幂等键**。
- `order.service.ts:435-466`：key 路径 `INSERT … ON CONFLICT … DO NOTHING RETURNING`；rowCount=0 时 `replayByIdempotencyKey()` 回放；回放返回 `access_token:''` + `access_token_returned:false`（`:551-554`），**不重发明文 token**。
- 无 key 路径走独立 INSERT（`:445-449`），无额外 SELECT、参数 11 个，保持 legacy 行为。
- `order-idempotency.unit.test.ts`：5 个真实断言（fresh/replay/concurrent/malformed/no-key），非摆设。

### 4. Ops 六 Port + ADM-006 — PASS_WITH_GAPS

逐项核验任务指定点，**全部属实**：
- `ops-repository-resolver.ts:75-89`：postgres 模式六个 adapter 缺任一即抛 `OpsRepositoryIncompleteError`（fail-closed）；无混合 bundle、无双写包装；`ops.module.ts:122-125` 工厂在 bootstrap 执行，故缺适配器时启动即失败。
- `postgres-ops-repositories.ts`：Dispute/Ticket/Notification/Outbox/PlatformAdmin/Audit 六类真实 PG 适配器齐备，`asBundle()` 组装。
- `0050_phase32_feature_flag.sql`：`default_enabled BOOLEAN NOT NULL … CHECK(default_enabled=FALSE)`（:83）；五维 scope（environment/country_code/tenant_id/provider_code/module，:12/:115-131）；event 表 append-only trigger（:167-169）；`PLATFORM_SRE` 仅 `platform:dashboard:read`+`platform:role:manage`（:67-69）最小权限；三表均 `ENABLE`+`FORCE ROW LEVEL SECURITY`（:177-178/190-191/209-210）；GRANT 无 DELETE（:278-290）。
- `feature-flag.gate.ts:35-49` fail-closed（缺失/出错一律 disabled）；`feature-flag.service.ts:255,316` create/mutate 前 `assertKillSwitchNotActive()` 消费 KILL_SWITCH；五维匹配（`feature-flag.types.ts:52-58`）属实。
- 迁移哈希与 WG32-06 报告一致（现场 sha256 比对 0050 up/down 均 OK）。

**GAP（如实记录，报告已自述）**：
- 六 Port 的 postgres 权威**未切换到 service 层**：`ops.module.ts:88-94` 中 `OPS_*_REPOSITORY` 仍 `useExisting: InMemory*`；`OPS_REPOSITORY_BUNDLE`（:126-150）解析出的权威 bundle **无任何业务 service 注入**（全仓 grep 仅模块注册/导出）。`postgres` 模式下同步 domain service 仍写 InMemory，真正权威写路径只有 `OPS_READ_STORE` + feature flag。故 GAP-OPS-01 的"模式切换"仅在 resolver 层闭合，业务层未闭合。报告 `WG32-06_LEGACY.md:16` 已如实披露。
- 生产 durable cutover 为 `NOT_READY`（需 0050 授权执行 + 运行态 e2e），无真实 PG 运行时 e2e（仅 fake-pool SQL 契约 + 迁移隔离验证）。

### 5. 测试真实性 — PASS_WITH_GAPS

- **SKIP 未计 PASS**：`INTEGRATION_API_TEST2.log:181-182` 明确分列 `151 passed | 17 skipped`、`1089 passed | 196 skipped`；`INTEGRATION_WEB_TEST.log` 10 files/103 tests 全 passed、无 skip 混入。
- **断言未被改制造 PASS**：抽查 `order-idempotency.unit.test.ts`、`feature-flag.gate.test.ts`，断言为真实业务断言（token 不重发、五维匹配、KILL_SWITCH 拦截、400 拒绝），无 `it.skip` 转正、无空断言。
- typecheck：最终 `INTEGRATION_TYPECHECK3.log` 0 error、全 Done；源码 `ops.http.ts:33` 已补 `FLAG_CAPABILITY_DISABLED`，`INTEGRATION_TYPECHECK2.log` 中的真实 TS2741 失败已被修复（中间态日志保留属正常迭代）。
- **GAP（证据新鲜度）**：报告 `WG32-06_LEGACY.md:49` 声称 `156 files / 1121 tests passed`，但归档的最终 API 日志 `INTEGRATION_API_TEST2.log`（18:57:14）实为 **151/1089（即基线数）**；5 个新测试文件 mtime 为 18:56:27–18:57:24，`feature-flag.gate.test.ts`（18:57:24）甚至晚于日志落盘 10 秒，**不可能出现在该次收集**。即报告 headline 数字无对应归档日志佐证。审计员现场独立重跑该 5 个文件：**5 files / 32 tests 全 PASS**，故测试本身真实、结论成立，但"156/1121"缺一份与之匹配的最终日志——属证据归档缺口，非伪造 PASS。

### 6. E2E 真实性 — PASS

- `scripts/phase32-commerce-e2e.mjs:19-25` FAIL-CLOSED POLICY 明确"BLOCKED is not PASS…No static demo data accepted"；`:1582-1586` 汇总 `allScenariosPassed: counts.PASS===SCENARIOS.length`、status `BLOCKED`（有 BLOCKED 时）；`:1745` `status!=='PASS' → process.exitCode=1`。
- `evidence/P32_E2E_NOFIXTURE.log`：A–E 五场景**全部 `[BLOCKED]`（CDP_UNAVAILABLE: preflight web=false edge=true）**，`PASS:0 FAIL:0 BLOCKED:5 allScenariosPassed:false`，无伪装 PASS。
- `PHASE32_E2E_PLAN.md §5.2` 记录 exit code=1；§5.3/§7 明确完整 E2E 因缺运行库表/fixture 判为 **BLOCKED 而非 PASS/PARTIAL**。属实。

### 7. 资金边界与未闭合项 — PASS

各报告对真实资金退款、生产 cutover、权威账本 APPLIED、0043/0044 执行、真实 Provider 均如实标注，无写成 PASS：
- `LEDGER_REGISTRATION_PREP.md:1,11,52-55`：BLOCKED_AUTH / NOT_READY；未伪造 APPLIED、未连生产、0043/0044/0046-0049 未执行。
- `WG32-06_LEGACY.md:50-56`：权威账本补登 BLOCKED_AUTH、0043/0044 状态裁决 BLOCKED、FEATURE_FLAG_CHANGE 幂等 operation BLOCKED、生产 cutover NOT_READY。
- `WG32-01_02_ORDER_PAYMENT.md:99-106`：真实 Provider 关联受资金边界冻结、0019/0018 权威库 APPLIED 状态待运行库账本确认、legacy 端点无支付意图。
- `WG32-05_FRONTEND.md:46-51`、`PHASE32_E2E_PLAN.md:93-95`：履约/退款/对账 BLOCKED 如实披露。

### 8. PRD 追踪 — PASS

`PRD_136_TRACEABILITY_PHASE32.csv`：1 表头 + 136 行（要求 136）。`phase32_relevance` 分布 `IN_SCOPE=34 / CONTEXT_ONLY=102`；交易域条目（BUY-001~010、ORD、PAY、REFUND 等）均标 `IN_SCOPE`，覆盖 21 个域前缀。完整、可用。

---

## 三、总体判定

# **PASS_WITH_GAPS**

理由：Phase32 核心实施真实、可核验——冻结边界三哈希未变、无 `order_payment_link` 新表、`fact.to` 出口未改；6 个前端假数据页真实接 API 并具四态；legacy 幂等服务端强校验 + 部分唯一索引 + 回放不重发 token；feature flag 迁移约束（default_enabled=FALSE、五维、append-only、SRE 最小权限、三表 FORCE RLS）全部落实；测试/E2E 无 SKIP 冒充 PASS、无伪造 PASS；资金边界与未闭合项诚实标注。未发现需判 FAIL 的造假或冻结越界。

存在 3 项实质性 GAP（六 Port 权威未切到 service 层、生产 cutover/真实 PG e2e 未闭合、报告测试数缺匹配归档日志）及 2 项轻微问题，故不判 PASS，判 PASS_WITH_GAPS。

---

## 四、独立门禁结论

| 门禁 | 独立结论 | 说明 |
|---|---|---|
| `ENGINEERING_GATE` | **PASS_WITH_GAPS（有条件）** | typecheck 干净、单元/API/Web 测试真实通过、迁移隔离 Up/Down 验证、冻结边界完好；但六 Port postgres 权威未在 service 层切换、生产 durable cutover = NOT_READY、完整浏览器 E2E = BLOCKED、报告测试数缺最终归档日志。缺口均已如实披露，不影响工程实施真实性，但不可当作全量完成。 |
| `COMMERCIAL_RELEASE` | **BLOCKED / NOT_READY** | 真实资金退款冻结（REFUND_AUTHORITATIVE_EVIDENCE_MISSING）、权威账本 APPLIED 未登记、0043/0044 未执行、真实 Provider 未授权、完整 E2E未提供服务与 fixture 全部未闭合。按资金边界冻结原则，**明确不得判 PASS、不得对外宣称商业可发布**。 |

---

## 五、发现的问题清单

| 编号 | 严重度 | 问题 | 具体位置 | 建议 |
|---|---|---|---|---|
| F-01 | 中（GAP，已自述） | 六 Port postgres 模式权威未在业务层切换：service 仍 `useExisting: InMemory*`，`OPS_REPOSITORY_BUNDLE` 无业务消费者 | `apps/api/src/ops/ops.module.ts:88-94`、`:126-150` | 明确标注为"resolver 层 fail-closed 已闭合、service 层权威未切换"；生产启用前须把 service 改接 bundle 或经 `OPS_READ_STORE`/atomic 权威路径 |
| F-02 | 中（证据归档） | 报告声称 156 files/1121 tests，归档最终 API 日志实为 151/1089；5 个新测试文件在测试收集后才创建，无匹配最终日志 | `reports/WG32-06_LEGACY.md:49` vs `evidence/INTEGRATION_API_TEST2.log:181-182`；新测试 mtime 18:56:27–18:57:24 | 补一份包含全部新测试（156/1121）的最终 API 日志归档；审计员现场重跑 5 文件确认 32/32 PASS，测试真实但报告数字缺证据 |
| F-03 | 中（GAP，部分闭合） | `FeatureFlagGate` 定义并导出，但未见任何业务能力代码调用 `isCapabilityEnabled/assertCapabilityEnabled`；ADM-006"运行时 gate 消费"仅落实 KILL_SWITCH 自护与门类注册 | `apps/api/src/ops/feature-flag/feature-flag.gate.ts`；消费点仅 `ops.module.ts:43,152,175` 与 `feature-flag.service.ts:136,255,316` | 明确"gate 类可用但未接入具体业务 capability 调用点"，或补一处真实业务消费点 |
| F-04 | 低（迭代留存） | typecheck 中间态日志含真实失败（TS2741 `FLAG_CAPABILITY_DISABLED` 缺失），最终态已修复 | `evidence/INTEGRATION_TYPECHECK2.log` vs `INTEGRATION_TYPECHECK3.log`；修复于 `apps/api/src/ops/ops.http.ts:33` | 报告注明以最终 TYPECHECK3 为准，避免误读中间失败日志 |
| F-05 | 低（信息性，非渲染路径） | 静态假数据常量 `financePage`（GMV/对账批次假值）仍留在共享配置中，虽 reconciliation 页已不引用、不在渲染路径 | `apps/web/src/lib/admin-pages.ts:122-138` | 可清理死代码以防未来误用；当前不影响 GAP-FE-06 闭合判定 |

> 说明：F-01/F-03 系实施报告已主动披露的限制，审计员独立核实一致，未发现隐瞒；列为 GAP 而非 FAIL。F-02 经现场重跑确认测试真实通过，列为证据归档缺口。无发现任何冻结边界越界、测试断言造假或资金/发布状态虚报。

---

## 六、审计签署

- 审计方法：只读源码审阅 + 现场 `sha256sum` 实算 + `grep` 全仓核验 + 证据日志逐行核对 + 对存疑项现场独立重跑测试（未改任何文件、未连生产库、未运行迁移）。
- 本文件为本次审计员唯一写入文件。
- 最终独立判定：**PASS_WITH_GAPS**；`ENGINEERING_GATE = PASS_WITH_GAPS（有条件）`；`COMMERCIAL_RELEASE = BLOCKED / NOT_READY`。

---

## 七、team-lead 审计后复核附注（2026-12-13 19:10，不改变审计判定）

- **F-02 已消除**：总控于 19:07:34 补跑并归档 `evidence/FINAL_API_TEST.log`，真实 summary 为 `156 passed | 17 skipped (173)` files、`1121 passed | 196 skipped (1317)` tests，日志 mtime（19:07:34）晚于全部 5 个新测试文件（最晚 18:57:24）。报告所引 156/1121 现与归档日志一致，证据链闭合。`reports/00_PHASE32_FINAL_DELIVERY_REPORT.md` §5 已引用该日志。
- **F-04 说明**：`INTEGRATION_TYPECHECK2.log` 为中间态（TS2741，ops.http.ts 缺 FLAG_CAPABILITY_DISABLED），已由 impl-ops 在同批补上；`INTEGRATION_TYPECHECK3.log` 与 `FINAL_TYPECHECK.log` 均为 exit 0。以 FINAL_TYPECHECK.log 为最终门禁证据。
- **F-01/F-03/F-05 保留如实**：均为实施报告已主动披露的限制/信息项，本阶段不强行闭合（F-01/F-03 涉及生产 cutover 与业务消费点接线；F-05 为死代码），维持 PASS_WITH_GAPS 判定。
- 本附注由 team-lead 写入，未修改任何源码/测试/迁移，审计员的独立判定与上表问题清单保持不变。
