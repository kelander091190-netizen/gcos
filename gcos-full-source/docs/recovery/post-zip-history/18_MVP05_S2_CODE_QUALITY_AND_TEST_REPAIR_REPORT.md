# 18 — MVP-05 S2 代码质量与测试修复报告

- 任务编号：`GCOS-MVP05-S2-CODE-QUALITY-AND-TEST-REPAIR-001`
- 日期：2026-11-28
- 类型：FOUNDER AUTHORIZED BOUNDED CODE REPAIR
- 优先级：P0
- 基线：17 号报告及验证后的当前工作区
- 结论：**授权范围内修复完成；8 项验收命令全部真实执行且退出码 0；按停止条件提交验收。**

## 1. 执行摘要

| 授权项 | 结果 |
|---|---|
| A. P0 `ApiErrorCode` 类型回归 | 已修复：补齐 5 个既有共享错误码，无新码、无语义变化、无新增断言绕过 |
| B. P1 Cart 测试断言 | 已修复：先 `setQuantity` 再断言小计 6000，业务实现未改，16–21 号用例保留 |
| C. P1 Quote 测试代码质量 | 已修复：删除 1 个未使用变量、10 处 `as any` 替换为判别联合窄化 |
| D. P1 OpenAPI 原件恢复 | 已找到可信原件并按字节恢复，SHA 与原始 ZIP 条目一致，未改写契约 |

工作区相对执行前：**修改 3 个文件、新增 1 个恢复文件、0 删除**（不含 `node_modules`/`dist` 构建产物）。

## 2. 修改文件清单与前后 SHA-256

执行前基线：`E:\AI智能\2026-11-27-22-41-29\GCOS_BACKUP_SYSTEM\CQR_PRE_SHA256.csv`（423 文件）。
执行后清单：`E:\AI智能\2026-11-27-22-41-29\GCOS_BACKUP_SYSTEM\CQR_AFTER_SHA256.csv`（424 文件）。

| 文件 | 状态 | 修改原因 | 执行前 SHA-256 | 执行后 SHA-256 |
|---|---|---|---|---|
| `apps/api/src/common/api-error.ts` | 修改 | 补齐 5 个 `ApiErrorCode` 遗漏码 | `3fa09c13ec3ee2671e77f5d1e5cb6657cefe8aaea6c25dea71969655a61165c3` | `e6114ffaeab1ec732278b2057583d05f044562818f740bc188afb0bf6b5bf236` |
| `apps/api/src/cart/cart.service.test.ts` | 修改 | 第 15 项测试改为 `add` + `setQuantity` 的语义 | `ab7687aab4c50c1fd289196402488e2b40ef4bc8d31af7fd5d770d727823ffcb` | `d91af11a31ee93eb824adc89a388421afcc2e5159df48ce217a75075abb8dca2` |
| `apps/api/src/quote/quote.service.test.ts` | 修改 | 消除未使用变量与 `no-explicit-any` | `110d3a3b921b105f5610a0f1f6d9760c5c17bd0179f17c59c4d0661e3babd414` | `f6f81be3005529f361bf0f44e3e47d16e2646874267a3b23b226d7d84be9e34b` |
| `docs/07_OPENAPI_P0.yaml` | 新增（恢复） | 从可信 ZIP 原件按字节恢复缺失契约文件 | NEW | `21d9365f5ee85f285a77366261ac98309944dfa90ebcdacdb1a96a4201886a36` |

本报告为自引用文件，最终 SHA 由本轮备份 manifest 记录。

## 3. 每个问题的修复说明

### A. `ApiErrorCode` 类型回归（P0）

- 核对：`packages/shared/src/response.ts` 的冻结 `ErrorCode` 已包含 `CART_MERCHANT_MISMATCH`、`CART_VERSION_CONFLICT`、`PRICE_CHANGED`、`QUOTE_EXPIRED`、`QUOTE_ALREADY_CONSUMED`；16 号任务把 `CartService` 改用 `ApiErrorCode` 时，这 5 个码未被列入 API-local 联合类型，导致 typecheck 9 处错误。
- 修复：仅在这 5 个码加入 `ApiErrorCode`，并注明“已存在于冻结共享词表，恢复类型正确性，非新码”。
- 未改：`CART_QUOTE_CONFLICT → HTTP 409` 仍保留；共享/契约 `ERROR_CODES` 未动；错误码语义、HTTP 状态映射未变；未新增 `any`、未新增类型断言、未关闭任何检查。`apiError()` 中原有的 `code as ErrorCode` 是项目既有“API-local 扩展在信封边界收敛”设计，本轮未改。

### B. Cart 测试断言（P1）

- 核对：`addItem` 的设计是每次加购固定 1 件，数量由 `setQuantity` 单独变更；原第 15 项直接以 `add(quantity: 2)` 期望小计 6000，与实现语义不符。
- 修复：测试先 `add(PRODUCT_2, quantity: 1)`，再 `setQuantity(PRODUCT_2, quantity: 2, expectedVersion: added.version)`，然后断言 `subtotalMinor === 6000`、`items[1].quantity === 2`。
- 未改业务实现；16–21 号幂等/Quote 冲突用例原样保留。

### C. Quote 测试代码质量（P1）

- 未使用变量：`makeStatefulFake()` 内重复声明的 `const calls: QueryCall[] = []` 删除；该函数本来就从 `makeFakePool` 取回同一个 `recordedCalls` 并返回，行为不变。
- `no-explicit-any`：10 处 `createQuote(...) as any` 替换为 `firstCreated(service, requestId)` 辅助函数；该函数以 `credentialDelivered` 判别字段把返回联合类型窄化为 `CreatedQuoteView`，若发生幂等重放则显式报错（比原 `as any` 更严格）。
- 所有 T1–T11 场景、断言、Fake Pool 语义保持原样，未删除测试、未弱化断言。

### D. OpenAPI 原件恢复（P1）

| 候选 | 来源 | 字节 | SHA-256 | 判定 |
|---|---|---:|---|---|
| `02_设计文档及其他产出/docs/07_OPENAPI_P0.yaml` | 原始 ZIP `GCOS_产出物分类打包_20261126.zip` 同名条目；恢复档案与各次备份均镜像 | 23,662 | `21d9365f5ee85f285a77366261ac98309944dfa90ebcdacdb1a96a4201886a36` | **可信原件，已恢复** |
| `02_设计文档及其他产出/GCOS逐项对照包/docs/07_OPENAPI_P0.yaml` | 同一 ZIP 内的逐项对照子集 | 12,642 | `ccb6d3031bec831265c8fa01ed77ac8de8906839bfb7acbaf42eb85e4e107a7a` | 较早 M0 冻结骨架；缺 S1-B D3 码与状态绑定文本，非当前契约基线 |

- 选择依据：恢复后的文件包含 `QUOTE_AMOUNT_MISMATCH`、`NOT_FOUND to HTTP 404`、`QUOTE_IDEMPOTENCY_CONFLICT to HTTP 409`、`QUOTE_AMOUNT_MISMATCH to HTTP 422`，与当前 `contracts` 契约测试及 S1-B 已批准 D3 决策一致；另一候选缺这些同步内容。
- 恢复方式：从恢复档案按字节复制，SHA 与 ZIP 条目逐一核对一致；**未修改、未重写任何 OpenAPI 契约内容**。

## 4. 完整 diff

上一份备份原件（或 NEW）与本轮当前文件的 unified diff：

```diff
--- a/apps/api/src/common/api-error.ts
+++ b/apps/api/src/common/api-error.ts
@@ -62,6 +62,16 @@
   // S1-B D3 (2026-11-25): order principal != Quote product principal (HTTP 422),
   // deliberately distinct from QUOTE_IDEMPOTENCY_CONFLICT (409).
   | 'QUOTE_AMOUNT_MISMATCH'
+  // Restored 2026-11-28 (GCOS-MVP05-S2-CODE-QUALITY-AND-TEST-REPAIR-001):
+  // these five codes already exist in the frozen @gcos/shared ERROR_CODES
+  // vocabulary and keep their original semantics. They were omitted when
+  // CartService switched from ErrorCode to ApiErrorCode; adding them restores
+  // type correctness without any new code, cast or semantic change.
+  | 'CART_MERCHANT_MISMATCH'
+  | 'CART_VERSION_CONFLICT'
+  | 'PRICE_CHANGED'
+  | 'QUOTE_EXPIRED'
+  | 'QUOTE_ALREADY_CONSUMED'
   // S2 idempotency correction (founder-approved 2026-11-28,
   // GCOS-MVP05-S2-CART-IDEMPOTENCY-AND-QUOTE-BOUNDARY-CORRECTION-001):
   // an active cart anchored to a different Quote must fail with HTTP 409.

--- a/apps/api/src/cart/cart.service.test.ts
+++ b/apps/api/src/cart/cart.service.test.ts
@@ -272,14 +272,23 @@
 
   it('15. builds stable checkout input without creating an order', async () => {
     const cart = await service.create(createDto, authA, 'req-15');
+    // addItem intentionally adds exactly one unit; quantity is a separate
+    // setQuantity operation. Set it to 2 before asserting the 6000 subtotal.
     const added = await service.add(
       viewId(cart),
-      { productId: PRODUCT_2, quantity: 2, expectedVersion: cart.version },
+      { productId: PRODUCT_2, quantity: 1, expectedVersion: cart.version },
       authA,
       'req-15',
     );
-    const input = await service.checkoutInput(viewId(added), authA, 'req-15');
-    expect(input.cartId).toBe(added.cartId);
+    const updated = await service.setQuantity(
+      viewId(added),
+      PRODUCT_2,
+      { quantity: 2, expectedVersion: added.version },
+      authA,
+      'req-15',
+    );
+    const input = await service.checkoutInput(viewId(updated), authA, 'req-15');
+    expect(input.cartId).toBe(updated.cartId);
     expect(input.quoteId).toBe(QUOTE_1);
     expect(input.requestHash).toBe(REQUEST_HASH);
     expect(input.subtotalMinor).toBe(6000);

--- a/apps/api/src/quote/quote.service.test.ts
+++ b/apps/api/src/quote/quote.service.test.ts
@@ -2,7 +2,7 @@
 import type { Pool, PoolClient } from 'pg';
 import type { AuthContext } from '../auth/session.guard';
 import { QuoteService } from './quote.service';
-import type { CreateQuoteDto, ConsumeQuoteDto } from './quote.dto';
+import type { CreateQuoteDto, ConsumeQuoteDto, CreatedQuoteView } from './quote.dto';
 
 /**
  * S1-B Quote service orchestration tests — MOCK pool, NO PostgreSQL.
@@ -460,7 +460,6 @@
   const accesses = new Map<string, FakeAccess>(); // key = token_hash
   const idempotencyIndex = new Map<string, string>(); // tenant|key -> quoteId
   const orders: string[] = []; // every order INSERT simulated by the facade
-  const calls: QueryCall[] = [];
 
   const quoteToRow = (q: FakeQuote) => ({
     ...quoteRow(),
@@ -564,6 +563,19 @@
     buyerEmail: 'buyer@example.com', requestId, accessToken,
   });
 
+  /**
+   * Narrow the discriminated create result to the first-delivery branch using
+   * its `credentialDelivered` literal, instead of an `as any` cast. A replay
+   * here is a test setup failure, so it fails explicitly rather than silently.
+   */
+  async function firstCreated(service: QuoteService, requestId: string): Promise<CreatedQuoteView> {
+    const created = await service.createQuote(CREATE_DTO, AUTH, requestId);
+    if (!created.credentialDelivered) {
+      throw new Error(`expected first create to deliver credential: ${requestId}`);
+    }
+    return created;
+  }
+
   it('T1 first create writes the CONTENT hash (computeRequestHash), not a token/id hash', async () => {
     const { pool, calls } = makeStatefulFake();
     const created = await new QuoteService(pool).createQuote(CREATE_DTO, AUTH, 't1');
@@ -576,7 +588,7 @@
 
   it('T2 first consume: $9=accessToken hash, $10=DB q.request_hash (content hash)', async () => {
     const db = makeStatefulFake();
-    const created = await new QuoteService(db.pool).createQuote(CREATE_DTO, AUTH, 't2') as any;
+    const created = await firstCreated(new QuoteService(db.pool), 't2');
     await new QuoteService(db.pool).consumeQuote(
       created.quoteId, CONSUME_DTO('trace-A', created.accessToken), AUTH, 't2c',
     );
@@ -589,7 +601,7 @@
   it('T3 same Quote + same valid Token + DIFFERENT requestId → first order, HTTP-style 200 result', async () => {
     const db = makeStatefulFake();
     const svc = new QuoteService(db.pool);
-    const created = await svc.createQuote(CREATE_DTO, AUTH, 't3') as any;
+    const created = await firstCreated(svc, 't3');
     const first = await svc.consumeQuote(created.quoteId, CONSUME_DTO('req-ONE', created.accessToken), AUTH, 't3a');
     const replay = await svc.consumeQuote(created.quoteId, CONSUME_DTO('req-TWO-DIFFERENT', created.accessToken), AUTH, 't3b');
     expect(replay.consumedOrderId).toBe(first.consumedOrderId);
@@ -599,7 +611,7 @@
   it('T4 consumed replay MUST call the facade (no app-layer short circuit)', async () => {
     const db = makeStatefulFake();
     const svc = new QuoteService(db.pool);
-    const created = await svc.createQuote(CREATE_DTO, AUTH, 't4') as any;
+    const created = await firstCreated(svc, 't4');
     await svc.consumeQuote(created.quoteId, CONSUME_DTO('r1', created.accessToken), AUTH, 't4a');
     const before = db.calls.filter((c) => /gcos_quote_order_finalize/.test(c.sql)).length;
     await svc.consumeQuote(created.quoteId, CONSUME_DTO('r2', created.accessToken), AUTH, 't4b');
@@ -610,7 +622,7 @@
   it('T5 one Quote produces exactly ONE order even after N replays', async () => {
     const db = makeStatefulFake();
     const svc = new QuoteService(db.pool);
-    const created = await svc.createQuote(CREATE_DTO, AUTH, 't5') as any;
+    const created = await firstCreated(svc, 't5');
     await svc.consumeQuote(created.quoteId, CONSUME_DTO('r1', created.accessToken), AUTH, 't5a');
     await svc.consumeQuote(created.quoteId, CONSUME_DTO('r2', created.accessToken), AUTH, 't5b');
     await svc.consumeQuote(created.quoteId, CONSUME_DTO('r3', created.accessToken), AUTH, 't5c');
@@ -620,7 +632,7 @@
   it('T6 INVALID token cannot obtain the first order', async () => {
     const db = makeStatefulFake();
     const svc = new QuoteService(db.pool);
-    const created = await svc.createQuote(CREATE_DTO, AUTH, 't6') as any;
+    const created = await firstCreated(svc, 't6');
     await svc.consumeQuote(created.quoteId, CONSUME_DTO('r1', created.accessToken), AUTH, 't6a');
     await expect(
       svc.consumeQuote(created.quoteId, CONSUME_DTO('r2', 'not-a-real-token-aaaaaaaaaaaaaa'), AUTH, 't6b'),
@@ -630,7 +642,7 @@
   it('T7 REVOKED token cannot obtain the first order', async () => {
     const db = makeStatefulFake();
     const svc = new QuoteService(db.pool);
-    const created = await svc.createQuote(CREATE_DTO, AUTH, 't7') as any;
+    const created = await firstCreated(svc, 't7');
     await svc.consumeQuote(created.quoteId, CONSUME_DTO('r1', created.accessToken), AUTH, 't7a');
     await svc.revokeAccess(created.quoteId, { accessToken: created.accessToken }, AUTH, 't7revoke');
     await expect(
@@ -641,7 +653,7 @@
   it('T8 credential EXPIRY is enforced by the facade (app layer does not short-circuit)', async () => {
     const db = makeStatefulFake();
     const svc = new QuoteService(db.pool);
-    const created = await svc.createQuote(CREATE_DTO, AUTH, 't8') as any;
+    const created = await firstCreated(svc, 't8');
     await svc.consumeQuote(created.quoteId, CONSUME_DTO('r1', created.accessToken), AUTH, 't8a');
     // Force the stored credential past expiry in the fake DB.
     const access = [...db.accesses.values()].find((a) => a.quote_id === created.quoteId)!;
@@ -653,8 +665,8 @@
 
   it('T9 create idempotency: same key + same content stays replay (credentialDelivered:false)', async () => {
     const svc = new QuoteService(makeStatefulFake().pool);
-    const first = await svc.createQuote(CREATE_DTO, AUTH, 't9a') as any;
-    const replay = await svc.createQuote(CREATE_DTO, AUTH, 't9b') as any;
+    const first = await firstCreated(svc, 't9a');
+    const replay = await svc.createQuote(CREATE_DTO, AUTH, 't9b');
     expect(first.credentialDelivered).toBe(true);
     expect(replay.credentialDelivered).toBe(false);
     expect(replay.quoteId).toBe(first.quoteId);
@@ -676,7 +688,7 @@
   it('T11 ACTIVE quote past Quote TTL still rejected in app layer (existing rule kept)', async () => {
     const db = makeStatefulFake();
     const svc = new QuoteService(db.pool);
-    const created = await svc.createQuote(CREATE_DTO, AUTH, 't11') as any;
+    const created = await firstCreated(svc, 't11');
     const q = db.quotes.get(created.quoteId)!;
     q.expires_at = new Date(Date.now() - 1000); // Quote TTL expired, still active
     await expect(

--- a/docs/07_OPENAPI_P0.yaml
+++ b/docs/07_OPENAPI_P0.yaml
@@ -0,0 +1,616 @@
+openapi: 3.1.0
+info:
+  title: GCOS Core API — P0 Contract (M0 design)
+  version: 0.1.0-m0
+  description: >
+    GCOS v2.2 P0 API contract skeleton. Derived from PRD v2.2 and requirements.
+    NOT final: endpoints, fields, enums and errors must be completed before M1.
+    B-path Provider endpoints are NOT declared here; Provider mapping is OPEN and
+    live_enabled=false. Provider raw payloads are never returned to buyers.
+servers:
+  - url: https://api.example.invalid
+    description: Placeholder — replace after cloud environment decision (OPEN_DECISION)
+security:
+  - sessionCookie: []
+tags:
+  - name: Identity
+  - name: Tenant
+  - name: Onboarding
+  - name: Store
+  - name: Catalog
+  - name: Checkout
+  - name: Order
+  - name: Payment
+  - name: Finance
+  - name: File
+  - name: Admin
+  - name: Webhook
+paths:
+  /health/live:
+    get:
+      tags: [Ops]
+      security: []
+      operationId: healthLive
+      summary: Liveness probe
+      responses:
+        '200': { $ref: '#/components/responses/Ok' }
+  /health/ready:
+    get:
+      tags: [Ops]
+      security: []
+      operationId: healthReady
+      summary: Readiness probe (DB/Redis/file store)
+      responses:
+        '200': { $ref: '#/components/responses/Ok' }
+        '503': { $ref: '#/components/responses/ErrorResp' }
+  /auth/register:
+    post:
+      tags: [Identity]
+      security: []
+      operationId: manageAuth_001
+      summary: AUTH-001 Register unique identity by email
+      requestBody:
+        required: true
+        content:
+          application/json:
+            schema: { $ref: '#/components/schemas/RegisterRequest' }
+      responses:
+        '201': { description: Registration created }
+        '400': { $ref: '#/components/responses/ErrorResp' }
+  /auth/verify-email:
+    post:
+      tags: [Identity]
+      security: []
+      operationId: manageAuth_002
+      summary: AUTH-002 Verify email with rate-limited one-time code
+      requestBody:
+        $ref: '#/components/requestBodies/VerifyEmail'
+      responses:
+        '200': { $ref: '#/components/responses/Ok' }
+        '429': { $ref: '#/components/responses/ErrorResp' }
+  /auth/login:
+    post:
+      tags: [Identity]
+      security: []
+      operationId: manageAuth_003
+      summary: AUTH-003 Create session (secure cookie); MFA challenge if enabled
+      responses:
+        '200': { description: Authenticated; gcos_session cookie set }
+        '401': { $ref: '#/components/responses/ErrorResp' }
+  /auth/mfa:
+    post:
+      tags: [Identity]
+      security: []
+      operationId: manageAuth_004
+      summary: AUTH-004 Verify MFA for privileged roles
+      responses:
+        '200': { $ref: '#/components/responses/Ok' }
+        '401': { $ref: '#/components/responses/ErrorResp' }
+  /tenants:
+    post:
+      tags: [Tenant]
+      operationId: manageTenant_001
+      summary: TEN-001 Create tenant (server-derived context)
+      responses:
+        '201': { description: Tenant created }
+  /tenants/{tenantId}/members:
+    post:
+      tags: [Tenant]
+      operationId: manageTenant_003
+      summary: TEN-003 Invite member (RBAC)
+      parameters:
+        - $ref: '#/components/parameters/TenantId'
+      responses:
+        '201': { description: Invitation created }
+        '403': { $ref: '#/components/responses/ErrorResp' }
+  /merchant/onboarding:
+    post:
+      tags: [Onboarding]
+      operationId: manageOnboarding_001
+      summary: ONB-001 Submit merchant application (GCOS review independent from Provider)
+      responses:
+        '202': { description: Application accepted for review }
+  /merchant/onboarding/{applicationId}/provider-state:
+    get:
+      tags: [Onboarding]
+      operationId: manageOnboarding_003
+      summary: ONB-003 Read Provider onboarding status (Provider-hosted reference only)
+      parameters:
+        - { in: path, name: applicationId, required: true, schema: { type: string } }
+      responses:
+        '200': { description: Provider onboarding snapshot }
+  /stores:
+    post:
+      tags: [Store]
+      operationId: manageStore_001
+      summary: STORE-001 Create store (one active store per tenant)
+      responses:
+        '201': { description: Store created }
+        '409': { $ref: '#/components/responses/ErrorResp' }
+  /stores/{storeId}/publish:
+    post:
+      tags: [Store]
+      operationId: manageStore_005
+      summary: STORE-005 Publish/rollback store version
+      parameters:
+        - $ref: '#/components/parameters/StoreId'
+      responses:
+        '201': { description: Published version created }
+  /products:
+    post:
+      tags: [Catalog]
+      operationId: manageCatalog_002
+      summary: CAT-002 Create immutable product draft
+      responses:
+        '201': { description: Product draft created }
+  /products/{productId}/publish:
+    post:
+      tags: [Catalog]
+      operationId: manageCatalog_009
+      summary: CAT-009 Publish product version with audit
+      parameters:
+        - { in: path, name: productId, required: true, schema: { type: string } }
+      responses:
+        '201': { description: Product version published }
+  /cart:
+    post:
+      tags: [Checkout]
+      operationId: checkout_003
+      summary: BUY-003 Single-merchant cart; reject cross-merchant add
+      responses:
+        '200': { description: Cart state }
+        '409': { $ref: '#/components/responses/ErrorResp' }
+  /quotes:
+    post:
+      tags: [Checkout, Quotes]
+      operationId: checkout_004
+      summary: BUY-004 / S1-B A1 — Create immutable quote + Access atomically
+      description: >
+        S1-B A1 (D4 unique creation entry). Tenant is derived server-side from the
+        session only; the body carries NO amount/currency/snapshot/tenant fields.
+        Quote and Access are created in one withTenant transaction. First success
+        returns the plaintext credential ONCE (HTTP 201, credentialDelivered:true);
+        a same-key same-content replay returns HTTP 200 with credentialDelivered:false
+        and NO credential (D1, unrecoverable). Same key + different content -> 409;
+        amount/currency disagreement -> 422 (D3). No Idempotency-Key header is
+        consumed by this implementation — the idempotency key is the body field
+        `idempotencyKey` only (the header form is NOT claimed).
+      requestBody:
+        required: true
+        content:
+          application/json:
+            schema: { $ref: '#/components/schemas/QuoteCreateRequest' }
+      responses:
+        '201':
+          description: Quote created; plaintext credential delivered once (credentialDelivered=true)
+          content:
+            application/json:
+              schema: { $ref: '#/components/schemas/QuoteCreatedResponse' }
+        '200':
+          description: Same-key replay; resource state only, no credential (credentialDelivered=false)
+          content:
+            application/json:
+              schema: { $ref: '#/components/schemas/QuoteReplayResponse' }
+        '400': { $ref: '#/components/responses/ErrorResp' }
+        '404': { $ref: '#/components/responses/ErrorResp' }
+        '409': { $ref: '#/components/responses/ErrorResp' }
+        '422': { $ref: '#/components/responses/ErrorResp' }
+  /quotes/{quoteId}/consume:
+    post:
+      tags: [Quotes]
+      operationId: quoteConsume
+      summary: S1-B A2 — Consume a Quote into an order (trusted amount from Quote snapshot)
+      description: >
+        Session-authenticated. p_amount_minor and all product snapshots are derived
+        server-side from the persisted Quote row; client amount/snapshot fields are
+        rejected by the whitelist ValidationPipe. OPEN-2/D3: order principal must
+        equal Quote product principal or QUOTE_AMOUNT_MISMATCH / 422 is returned.
+        Idempotent legal replay (already consumed, same requestHash) returns the
+        original order; different requestHash -> QUOTE_IDEMPOTENCY_CONFLICT / 409.
+      parameters:
+        - $ref: '#/components/parameters/QuoteId'
+      requestBody:
+        required: true
+        content:
+          application/json:
+            schema: { $ref: '#/components/schemas/QuoteConsumeRequest' }
+      responses:
+        '200':
+          description: Quote consumed (or legal replay); order binding returned
+          content:
+            application/json:
+              schema: { $ref: '#/components/schemas/QuoteConsumeResponse' }
+        '400': { $ref: '#/components/responses/ErrorResp' }
+        '404': { $ref: '#/components/responses/ErrorResp' }
+        '409': { $ref: '#/components/responses/ErrorResp' }
+        '422': { $ref: '#/components/responses/ErrorResp' }
+  /quotes/{quoteId}/history:
+    get:
+      tags: [Quotes]
+      operationId: quoteHistory
+      security:
+        - bearerAuth: []
+      summary: 'S1-B A3 — Read Quote history via Authorization Bearer credential'
+      description: >
+        Credential-gated, NO merchant session. The access token is carried ONLY in
+        `Authorization: Bearer <token>`; there is NO query-parameter credential and
+        NO compatibility entry. Missing/malformed/invalid credentials fail closed.
+        Response carries `Cache-Control: no-store` and `Pragma: no-cache`; ETag is
+        removed — credential-protected content is never cached. Every response is
+        the same uniform NOT_FOUND envelope (anti-enumeration). Only token_hash
+        (SHA-256) reaches the database facade.
+      parameters:
+        - $ref: '#/components/parameters/QuoteId'
+      responses:
+        '200':
+          description: Quote history (no-store)
+          headers:
+            Cache-Control:
+              schema: { type: string, const: no-store }
+            Pragma:
+              schema: { type: string, const: no-cache }
+          content:
+            application/json:
+              schema: { $ref: '#/components/schemas/QuoteHistoryResponse' }
+        '401': { $ref: '#/components/responses/ErrorResp' }
+        '404': { $ref: '#/components/responses/ErrorResp' }
+  /quotes/{quoteId}/access/revoke:
+    post:
+      tags: [Quotes]
+      operationId: quoteAccessRevoke
+      summary: S1-B A5 — Revoke a Quote Access credential (idempotent)
+      description: >
+        Session-authenticated, idempotent. 0 matching rows is treated as success.
+        This is NOT an Access creation endpoint — POST /quotes/{quoteId}/access
+        (A4) was removed by D4 and is deliberately absent. No credential rotation
+        or recovery entry exists.
+      parameters:
+        - $ref: '#/components/parameters/QuoteId'
+      requestBody:
+        required: true
+        content:
+          application/json:
+            schema: { $ref: '#/components/schemas/QuoteRevokeRequest' }
+      responses:
+        '200':
+          description: Credential revoked (or already revoked — idempotent success)
+          content:
+            application/json:
+              schema: { $ref: '#/components/schemas/QuoteRevokeResponse' }
+        '400': { $ref: '#/components/responses/ErrorResp' }
+        '404': { $ref: '#/components/responses/ErrorResp' }
+  /orders:
+    post:
+      tags: [Order]
+      operationId: checkout_007
+      summary: BUY-007 Create order from valid quote; idempotent; one order per quote
+      parameters:
+        - $ref: '#/components/parameters/IdempotencyKey'
+      requestBody:
+        required: true
+        content:
+          application/json:
+            schema: { $ref: '#/components/schemas/OrderRequest' }
+      responses:
+        '201': { description: Order created }
+        '409': { $ref: '#/components/responses/ErrorResp' }
+  /orders/{orderId}:
+    get:
+      tags: [Order]
+      operationId: manageOrder_001
+      summary: ORD-001 Read order snapshot (owner/buyer/guest-token scoped)
+      parameters:
+        - $ref: '#/components/parameters/OrderId'
+      responses:
+        '200': { description: Order snapshot }
+        '404': { $ref: '#/components/responses/ErrorResp' }
+  /orders/{orderId}/payments/mock-intents:
+    post:
+      tags: [Payment]
+      operationId: processPayment_002
+      summary: PAY-002 A-path mock payment intent; NON-PRODUCTION only
+      parameters:
+        - $ref: '#/components/parameters/OrderId'
+        - $ref: '#/components/parameters/IdempotencyKey'
+      responses:
+        '201': { description: Mock intent created }
+  /payments/{paymentId}:
+    get:
+      tags: [Payment]
+      operationId: processPayment_004
+      summary: PAY-004 Retrieve authoritative payment state (timeout/late result)
+      parameters:
+        - { in: path, name: paymentId, required: true, schema: { type: string } }
+      responses:
+        '200': { description: Payment state }
+  /orders/{orderId}/refund-requests:
+    post:
+      tags: [Payment]
+      operationId: processPayment_008
+      summary: PAY-008 Create refund request (original currency/channel; idempotent)
+      parameters:
+        - $ref: '#/components/parameters/OrderId'
+        - $ref: '#/components/parameters/IdempotencyKey'
+      requestBody:
+        required: true
+        content:
+          application/json:
+            schema: { $ref: '#/components/schemas/RefundRequest' }
+      responses:
+        '202': { description: Refund request accepted }
+        '422': { $ref: '#/components/responses/ErrorResp' }
+  /provider/webhooks/{provider}:
+    post:
+      tags: [Webhook]
+      security: []
+      operationId: processPayment_006
+      summary: PAY-006 Verify signature, persist inbox, fast ACK, async process
+      parameters:
+        - { in: path, name: provider, required: true, schema: { type: string, enum: [mock, airwallex] } }
+      responses:
+        '202': { description: Persisted for async processing }
+        '400': { description: Invalid signature or payload }
+  /merchant/payout-center/summary:
+    get:
+      tags: [Finance]
+      operationId: manageFinance_006
+      summary: Provider-originated settlement states only; no GCOS wallet balance
+      responses:
+        '200': { description: Provider settlement snapshot with source & synced_at }
+  /files/upload-grants:
+    post:
+      tags: [File]
+      operationId: manageFile_002
+      summary: FILE-002 Short-lived presigned upload grant (tenant-scoped)
+      responses:
+        '201': { description: Upload grant created }
+  /files/{fileId}/download-grants:
+    post:
+      tags: [File]
+      operationId: manageFile_004
+      summary: FILE-004 Short-lived, tenant/order-scoped signed download grant
+      parameters:
+        - { in: path, name: fileId, required: true, schema: { type: string } }
+      responses:
+        '201': { description: Download grant created }
+        '423': { $ref: '#/components/responses/ErrorResp' }
+  /admin/providers/capabilities:
+    get:
+      tags: [Admin]
+      operationId: adminAction_004
+      summary: ADM-004 Read Provider capability registry (approval status & evidence)
+      responses:
+        '200': { description: Capability registry }
+components:
+  securitySchemes:
+    sessionCookie:
+      type: apiKey
+      in: cookie
+      name: gcos_session
+    bearerAuth:
+      type: http
+      scheme: bearer
+      bearerFormat: opaque
+      description: >
+        S1-B A3 history access credential. Opaque single-use token, presented only
+        in the Authorization header; never persisted in recoverable form.
+  parameters:
+    TenantId:
+      in: path
+      name: tenantId
+      required: true
+      schema: { type: string, pattern: '^[0-9A-HJKMNP-TV-Z]{26}$' }
+      description: ULID; not an authorization credential — server context decides scope
+    StoreId:
+      in: path
+      name: storeId
+      required: true
+      schema: { type: string }
+    OrderId:
+      in: path
+      name: orderId
+      required: true
+      schema: { type: string }
+    IdempotencyKey:
+      in: header
+      name: Idempotency-Key
+      required: true
+      schema: { type: string }
+      description: >
+        NOTE: S1-B Quote creation does NOT consume this header; it uses the body
+        field `idempotencyKey` only. This parameter remains for legacy endpoints
+        that actually implement the header.
+    QuoteId:
+      in: path
+      name: quoteId
+      required: true
+      schema: { type: string, pattern: '^[0-9A-HJKMNP-TV-Z]{26}$' }
+      description: Quote ULID; tenant scope is decided server-side, not by this parameter.
+  requestBodies:
+    VerifyEmail:
+      required: true
+      content:
+        application/json:
+          schema:
+            type: object
+            required: [email, code]
+            properties:
+              email: { type: string, format: email }
+              code: { type: string, maxLength: 10 }
+  responses:
+    Ok:
+      description: Success
+      content:
+        application/json:
+          schema: { type: object, properties: { ok: { type: boolean } } }
+    ErrorResp:
+      description: Error
+      content:
+        application/json:
+          schema: { $ref: '#/components/schemas/Error' }
+  schemas:
+    RegisterRequest:
+      type: object
+      required: [email, password]
+      properties:
+        email: { type: string, format: email }
+        password: { type: string, minLength: 12 }
+    Money:
+      type: object
+      required: [amount_minor, currency]
+      properties:
+        amount_minor: { type: integer, format: int64 }
+        currency: { type: string, pattern: '^[A-Z]{3}$' }
+    QuoteRequest:
+      type: object
+      description: M0 skeleton node retained for history; S1-B uses QuoteCreateRequest below.
+      required: [cart_id, transaction_currency]
+      properties:
+        cart_id: { type: string }
+        display_currency: { type: string }
+        transaction_currency: { type: string }
+    # ---- S1-B Quote DTOs (match apps/api/src/quote/quote.dto.ts) ----
+    QuoteCreateRequest:
+      type: object
+      description: S1-B A1. No amount/currency/snapshot/tenant fields are accepted.
+      required: [productId, idempotencyKey]
+      properties:
+        productId: { type: string, pattern: '^[0-9A-HJKMNP-TV-Z]{26}$' }
+        idempotencyKey: { type: string, minLength: 1, maxLength: 255 }
+        regionCode: { type: string, minLength: 2, maxLength: 16, pattern: '^[A-Za-z0-9_-]+$' }
+    QuoteAmounts:
+      type: object
+      properties:
+        productAmountMinor: { type: string }
+        buyerPlatformFeeMinor: { type: string }
+        buyerPayableTotalMinor: { type: string }
+        merchantCommissionMinor: { type: string }
+        merchantNetAmountMinor: { type: string }
+    QuoteCreatedResponse:
+      type: object
+      description: Envelope { ok:true, data, request_id }. Plaintext token shown ONCE.
+      properties:
+        ok: { type: boolean, const: true }
+        data:
+          type: object
+          required: [quoteId, status, expiresAt, accessToken, credentialDelivered]
+          properties:
+            quoteId: { type: string }
+            status: { type: string }
+            expiresAt: { type: string, format: date-time }
+            accessToken: { type: string, description: Plaintext credential, returned once, never persisted }
+            credentialExpiresAt: { type: string, format: date-time }
+            credentialDelivered: { type: boolean, const: true }
+            amounts: { $ref: '#/components/schemas/QuoteAmounts' }
+            pricingCurrency: { type: string, pattern: '^[A-Z]{3}$' }
+        request_id: { type: string }
+    QuoteReplayResponse:
+      type: object
+      description: Same-key replay — NO accessToken field; credential cannot be recovered (D1).
+      properties:
+        ok: { type: boolean, const: true }
+        data:
+          type: object
+          required: [quoteId, credentialDelivered]
+          properties:
+            quoteId: { type: string }
+            status: { type: string }
+            expiresAt: { type: string, format: date-time }
+            consumedOrderId: { type: string, nullable: true }
+            credentialDelivered: { type: boolean, const: false }
+            message: { type: string }
+        request_id: { type: string }
+    QuoteConsumeRequest:
+      type: object
+      description: S1-B A2. amountMinor / productNameSnapshot / productDescSnapshot are NOT accepted.
+      required: [buyerEmail, requestId, accessToken]
+      properties:
+        buyerEmail: { type: string, format: email }
+        requestId: { type: string, minLength: 1, maxLength: 255 }
+        accessToken: { type: string, minLength: 20, maxLength: 512, description: Plaintext credential; hashed server-side }
+    QuoteConsumeResponse:
+      type: object
+      properties:
+        ok: { type: boolean, const: true }
+        data:
+          type: object
+          properties:
+            quoteId: { type: string }
+            newStatus: { type: string }
+            consumedOrderId: { type: string, nullable: true }
+            requestHash: { type: string }
+        request_id: { type: string }
+    QuoteHistoryResponse:
+      type: object
+      properties:
+        ok: { type: boolean, const: true }
+        data:
+          type: object
+          properties:
+            quoteId: { type: string }
+            status: { type: string }
+            expiresAt: { type: string, format: date-time }
+            consumedOrderId: { type: string, nullable: true }
+            productNameSnapshot: { type: string }
+            productDescSnapshot: { type: string, nullable: true }
+            productAmountMinor: { type: string }
+            pricingCurrency: { type: string }
+        request_id: { type: string }
+    QuoteRevokeRequest:
+      type: object
+      required: [accessToken]
+      properties:
+        accessToken: { type: string, minLength: 20, maxLength: 512 }
+    QuoteRevokeResponse:
+      type: object
+      properties:
+        ok: { type: boolean, const: true }
+        data:
+          type: object
+          properties:
+            quoteId: { type: string }
+            revoked: { type: boolean, const: true }
+        request_id: { type: string }
+    OrderRequest:
+      type: object
+      required: [quote_id, terms_accepted]
+      properties:
+        quote_id: { type: string }
+        terms_accepted: { type: boolean }
+        guest_email: { type: string, format: email }
+    RefundRequest:
+      type: object
+      required: [reason, amount]
+      properties:
+        reason: { type: string }
+        amount: { $ref: '#/components/schemas/Money' }
+    Error:
+      type: object
+      description: >
+        Frozen error envelope. OPEN-3 (founder-approved 2026-11-24) binds
+        NOT_FOUND to HTTP 404 (uniform anti-enumeration response, no resource
+        existence leak) and QUOTE_IDEMPOTENCY_CONFLICT to HTTP 409 (same
+        idempotency key, different request content, distinct from
+        QUOTE_ALREADY_CONSUMED legal replay). S1-B D3 (founder-approved
+        2026-11-25) binds QUOTE_AMOUNT_MISMATCH to HTTP 422 (order principal
+        differs from Quote product principal), distinct from the 409 conflict;
+        no SQLSTATE mapping is expressed. This 13-code skeleton
+        historically omits VALIDATION_ERROR / INTERNAL_ERROR; that difference is
+        preserved.
+      required: [error]
+      properties:
+        error:
+          type: object
+          required: [code, message, request_id, retryable]
+          properties:
+            code:
+              type: string
+              enum: [AUTH_INVALID_CREDENTIALS, AUTH_RATE_LIMITED, TENANT_ACCESS_DENIED,
+                CART_MERCHANT_MISMATCH, CART_VERSION_CONFLICT, QUOTE_EXPIRED,
+                QUOTE_ALREADY_CONSUMED, PRICE_CHANGED, PAYMENT_STATE_CONFLICT,
+                REFUND_NOT_ALLOWED, FILE_QUARANTINED, POLICY_NOT_ALLOWED, NOT_SUPPORTED,
+                NOT_FOUND, QUOTE_IDEMPOTENCY_CONFLICT, QUOTE_AMOUNT_MISMATCH]
+            message: { type: string }
+            request_id: { type: string }
+            retryable: { type: boolean }
+            details: { type: array, items: { type: object } }
```

## 5. 测试验收（真实命令 / 退出码 / 数量 / 结果）

日志目录：`E:\AI智能\2026-11-27-22-41-29\GCOS_BACKUP_SYSTEM\CQR_*.log`

| # | 项目 | 真实命令 | 退出码 | 测试数量 | 结果 |
|---|---|---|---:|---|---|
| 1 | Cart Vitest | `cd apps/api && pnpm exec vitest run src/cart/cart.service.test.ts` | 0 | 21/21 | **PASS** |
| 2 | Quote Vitest | `cd apps/api && pnpm exec vitest run src/quote` | 0 | 57/57（4 文件） | **PASS** |
| 3 | API 全量 Vitest | `pnpm --filter @gcos/api test` | 0 | 150 passed / 143 skipped（23 文件，13 passed / 10 skipped） | **PASS** |
| 4 | API typecheck | `pnpm --filter @gcos/api typecheck` | 0 | 0 error | **PASS** |
| 5 | API lint | `pnpm --filter @gcos/api lint` | 0 | 0 error | **PASS** |
| 6 | shared 测试 | `pnpm --filter @gcos/shared test` | 0 | 53/53（5 文件） | **PASS** |
| 7 | contracts 测试 | `pnpm --filter @gcos/contracts test` | 0 | 76/76（6 文件） | **PASS** |
| 8 | Cart 领域检查 22/22 | `node --experimental-strip-types apps/api/src/cart/cart.domain.check.mjs` | 0 | 22/22 | **PASS** |

无 BLOCKED、无 FAIL 项。运行器为 Vitest 2.1.9 / pnpm 10.28.2 / Node 22.22.2。

## 6. 冻结文件未变证明

相对执行前基线（逐文件 SHA-256 复算，详见 `CQR_AFTER_SHA256.csv`）：

| 类别 | 数量 | 变更 |
|---|---:|---:|
| `infrastructure/db/` SQL（0001–0013 含 patch/down） | 28 | **0** |
| `package.json` / `pnpm-lock.yaml` / `pnpm-workspace.yaml` | 3 | **0** |
| `packages/shared/src/response.ts`、`packages/contracts/src/response.ts` | 2 | **0** |
| `packages/contracts/src/payment-state-machine.ts`、`packages/shared/src/fee-calculator.ts` | 2 | **0** |
| `apps/api/src/cart/cart.service.ts`、`cart.module.ts`、`app.module.ts` | 3 | **0** |
| `apps/api/src/quote/quote.service.ts`、0013 主文件 | 2 | **0** |

关键 SHA：`0013_quote_fee.sql` `a7ef1228d135921c…`；支付状态机 `10e832358481bfcc…`；FeeCalculator `e559a51f1c034d74…`；锁文件 `e0e6ce97c3336be7…`；CartService `2edca953824f981e…`（与 16 号执行后一致）。

未创建/修改/执行 SQL 或 Migration；未连接数据库；未实施 PostgreSQL Repository；未切换 `CartModule` 适配器（仍为 InMemory）；未进行支付或 Provider 操作；未升级依赖；未部署生产环境。

## 7. 剩余事项

- 数据库运行态与 0014 Migration 仍未授权、未实施；内存适配器仍非生产持久化实现。
- Checkout 最终消费的凭证门禁端到端验证仍需独立授权的数据库测试。
- 本轮未改任何业务实现；除上述授权文件与可信原件恢复外，工作区源码保持 17 号验证后状态。

## 8. 停止条件

授权修复、全部验收测试与边界核验均已完成，报告完成即停止，等待创始人验收。
