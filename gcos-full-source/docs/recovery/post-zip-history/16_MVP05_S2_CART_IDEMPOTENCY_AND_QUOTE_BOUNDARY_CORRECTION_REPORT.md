# 16 — MVP-05 S2 Cart 幂等与 Quote 边界修正实施报告

- 任务编号：`GCOS-MVP05-S2-CART-IDEMPOTENCY-AND-QUOTE-BOUNDARY-CORRECTION-001`
- 日期：2026-11-28
- 类型：FOUNDER AUTHORIZED CODE CORRECTION
- 优先级：P0
- 结论：**代码层实施完成，已停止，等待创始人验收**
- 重要限定：本任务**不代表** S2 PostgreSQL 持久化完成，**不代表** 0014 Migration 获授权，**不代表** Cart 已达到生产可用状态。

## 1. 执行摘要

创始人于 2026-11-28 正式批准：Q-01/Q-02 采用 **Q-A**（Cart 阶段不强制 Quote Access token，Quote ID 不是凭证）；Q-03 采用 **15A §8 方案 A**（同 active Cart 命中时校验 Quote 一致性，冲突返回 409 `CART_QUOTE_CONFLICT`）。

本轮据此完成：

1. **Cart 幂等修复**：在复用已有 active Cart 前调用 `assertSameQuoteAnchor(existing, dto.quoteId)`；同 Quote 幂等返回，不同 Quote 拒绝（409 `CART_QUOTE_CONFLICT`），不替换、不混用视图。
2. **Q-A 凭证边界文档**：新增 `16A_MVP05_S2_QUOTE_BOUNDARY_Q_A_DECISION.md`，保留 15/15A/15B 原文不变，明确 Cart 不是凭证校验层、Checkout 最终消费由 `gcos_quote_order_finalize` 独占 Fail-Closed 门禁。
3. **测试**：新增 6 项环境无关领域检查（原 16 项全部保留且无回归），执行结果 **22/22 PASS**；另在 Vitest 套件新增 6 项用例（编号 16–21），但因依赖缺失 **BLOCKED — 未运行**。
4. **冻结边界**：未创建/修改/执行任何 SQL 或 Migration；未连接数据库；未改 0013、支付状态机、FeeCalculator、`/public/orders`；未切换适配器。

## 2. 执行前基线与 Git 状态

- 工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`（已确认存在并解析到绝对路径）。
- 执行前全量 SHA-256 基线：`E:\AI智能\2026-11-27-22-41-29\GCOS_BACKUP_SYSTEM\S2C_PRE_SHA256.csv`，共 **304 个文件 / 2,444,395 字节**。
- 对照原件来源：上一份完整备份 `I:\GCOS\GCOS_BACKUP_20261128_012037` 中 `project_workspace/GCOS_WORKSPACE_20261127/`，与本轮执行前基线逐文件 SHA 一致（已抽查全部本轮修改文件与冻结文件）。
- **Git 状态**：工作区及其父目录均**不存在 `.git` 目录**，无法提供提交号或 diff-from-HEAD。本报告 diff 以“上一份备份原件 vs 当前磁盘文件”生成；**不伪造 Git 历史**。

## 3. 修改文件清单与 SHA-256

本轮共 **修改 5 个源码/测试文件，新增 2 份文档**（主报告自引用 SHA 由备份清单记录）。

| 文件 | 状态 | 修改原因 | 执行前 SHA-256 | 执行后 SHA-256 |
|---|---|---|---|---|
| `apps/api/src/common/api-error.ts` | 修改 | 按项目既有 API-local 扩展模式新增 `CART_QUOTE_CONFLICT`（409）；共享/契约错误码集合不动 | `a6a5f910648fc60b121d599e198b50dbd9fbf2b858ed7afe9319f422134b83c2` | `3fa09c13ec3ee2671e77f5d1e5cb6657cefe8aaea6c25dea71969655a61165c3` |
| `apps/api/src/cart/cart.domain.ts` | 修改 | `CartErrorCode` 增加 `CART_QUOTE_CONFLICT`；新增纯函数 `assertSameQuoteAnchor` | `508772317bdfcd020f155db7cfd197788ae8dd0ed7349e0bf5383195277b97fc` | `6a7616fc402e184aae788fe3ef43cad0637c201f9c768f603036b36d34983ff6` |
| `apps/api/src/cart/cart.service.ts` | 修改 | 创建幂等路径调用 Quote 一致性守卫；409 映射；错误封装改用 API-local `apiError` | `b269d0e2f58760b55de778754e0c60a4f1be7061d38b46faa0c4e0099b6eaa06` | `2edca953824f981eb64c9bb669e754f307cff6d1dbcc14b040964fce634783f0` |
| `apps/api/src/cart/cart.service.test.ts` | 修改 | 新增 6 项幂等/冲突/无混用/无回归 Vitest 用例 | `3c0dc2d38b07a93b5386fa2561b1abaf76fc63e94f436ac2d219a337f6a03218` | `ab7687aab4c50c1fd289196402488e2b40ef4bc8d31af7fd5d770d727823ffcb` |
| `apps/api/src/cart/cart.domain.check.mjs` | 修改 | 原 16 项检查原样保留；新增 6 项场景并写入独立结果文件 | `7fdd0106d73e7cae143ee22b66c634f4f3e16299d224d8faebc8f86e3a0dcda6` | `69532249e9a75acf5d3ddd3538ddf013853fb92d16441f3d960c27a5d12091dc` |
| `docs/recovery/post-zip-history/16A_MVP05_S2_QUOTE_BOUNDARY_Q_A_DECISION.md` | 新增 | Q-A / Q-03 决策补充，记录与 15A/15B 原设计差异及授权来源 | NEW | `0bbd76e1adc39521d12ae0e121e6b99c01f84eaa5ebf95c68c7be9afbc7ed0dd` |
| `docs/recovery/post-zip-history/16_MVP05_S2_CART_IDEMPOTENCY_AND_QUOTE_BOUNDARY_CORRECTION_REPORT.md` | 新增 | 本报告（自引用，最终 SHA 见本轮备份 manifest） | NEW | 见备份 manifest |

未修改任何 DTO 字段、Controller 路由、Module 绑定、`package.json`、`pnpm-lock.yaml` 或配置文件。

## 4. 完整 diff

以下为上一份备份原件与本轮当前文件的 unified diff（含新增文档全文）：

```diff
--- a/apps/api/src/common/api-error.ts
+++ b/apps/api/src/common/api-error.ts
@@ -61,7 +61,12 @@
   | 'QUOTE_IDEMPOTENCY_CONFLICT'
   // S1-B D3 (2026-11-25): order principal != Quote product principal (HTTP 422),
   // deliberately distinct from QUOTE_IDEMPOTENCY_CONFLICT (409).
-  | 'QUOTE_AMOUNT_MISMATCH';
+  | 'QUOTE_AMOUNT_MISMATCH'
+  // S2 idempotency correction (founder-approved 2026-11-28,
+  // GCOS-MVP05-S2-CART-IDEMPOTENCY-AND-QUOTE-BOUNDARY-CORRECTION-001):
+  // an active cart anchored to a different Quote must fail with HTTP 409.
+  // API-local additive extension; @gcos/shared and @gcos/contracts stay frozen.
+  | 'CART_QUOTE_CONFLICT';
 
 /** Construct a shared-compatible error envelope (same shape as `err()`). */
 export function apiError(code: ApiErrorCode, message: string, requestId: string): ErrorEnvelope {

--- a/apps/api/src/cart/cart.domain.ts
+++ b/apps/api/src/cart/cart.domain.ts
@@ -18,6 +18,7 @@
 
 export type CartErrorCode =
   | 'CART_MERCHANT_MISMATCH'
+  | 'CART_QUOTE_CONFLICT'
   | 'CART_VERSION_CONFLICT'
   | 'QUOTE_EXPIRED'
   | 'QUOTE_ALREADY_CONSUMED'
@@ -219,6 +220,23 @@
 export function assertCartMutable(cart: Cart): void {
   if (cart.status !== 'active') {
     fail('VALIDATION_ERROR', `Cart cannot be mutated in state ${cart.status}`);
+  }
+}
+
+/**
+ * Idempotent-create guard (founder-approved 2026-11-28, Q-03 = 15A §8 option A).
+ * An existing active cart may be reused ONLY when it is anchored to the same
+ * Quote. This prevents a new Quote's product/amount/expiry/status from being
+ * composed into the old cart's view or checkoutReady flag. It does NOT touch
+ * Quote Access credentials: token verification remains exclusively at the
+ * final consumption gate (gcos_quote_order_finalize).
+ */
+export function assertSameQuoteAnchor(existing: Cart, quoteId: string): void {
+  if (existing.quoteId !== quoteId) {
+    fail(
+      'CART_QUOTE_CONFLICT',
+      'Active cart is anchored to a different Quote; create with the same Quote or cancel the cart',
+    );
   }
 }
 

--- a/apps/api/src/cart/cart.service.ts
+++ b/apps/api/src/cart/cart.service.ts
@@ -1,9 +1,11 @@
 import { HttpException, Inject, Injectable } from '@nestjs/common';
-import { err, ErrorCode, isQuoteUlid, newUlid } from '@gcos/shared';
+import { isQuoteUlid, newUlid } from '@gcos/shared';
+import { apiError, type ApiErrorCode } from '../common/api-error';
 import type { AuthContext } from '../auth/session.guard';
 import {
   CartDomainError,
   addItem,
+  assertSameQuoteAnchor,
   buildCheckoutInput,
   createCart,
   removeItem,
@@ -30,12 +32,16 @@
   UpdateCartItemDto,
 } from './cart.dto';
 
-/** Frozen shared ErrorCode mapping; no new error codes are introduced. */
-function httpStatusFor(code: ErrorCode): number {
+/**
+ * API-local HTTP status mapping. Existing codes keep their frozen statuses;
+ * CART_QUOTE_CONFLICT is the only addition (founder-approved 2026-11-28).
+ */
+function httpStatusFor(code: ApiErrorCode): number {
   switch (code) {
     case 'NOT_FOUND':
       return 404;
     case 'CART_MERCHANT_MISMATCH':
+    case 'CART_QUOTE_CONFLICT':
     case 'CART_VERSION_CONFLICT':
     case 'PRICE_CHANGED':
       return 409;
@@ -64,8 +70,11 @@
   ) {}
 
   private domainException(error: CartDomainError, requestId: string): HttpException {
-    const code = error.code as ErrorCode;
-    return new HttpException(JSON.stringify(err(code, error.message, requestId)), httpStatusFor(code));
+    const code = error.code as ApiErrorCode;
+    return new HttpException(
+      JSON.stringify(apiError(code, error.message, requestId)),
+      httpStatusFor(code),
+    );
   }
 
   private async run<T>(work: () => Promise<T>, requestId: string): Promise<T> {
@@ -81,16 +90,16 @@
     const cart = await this.repository.findById(tenantId, cartId);
     if (!cart) {
       throw new HttpException(
-        JSON.stringify(err('NOT_FOUND', 'Cart not found', requestId)),
+        JSON.stringify(apiError('NOT_FOUND', 'Cart not found', requestId)),
         404,
       );
     }
     return cart;
   }
 
-  private fail(code: ErrorCode, message: string, requestId: string): never {
+  private fail(code: ApiErrorCode, message: string, requestId: string): never {
     throw new HttpException(
-      JSON.stringify(err(code, message, requestId)),
+      JSON.stringify(apiError(code, message, requestId)),
       httpStatusFor(code),
     );
   }
@@ -109,7 +118,13 @@
         product.storeId,
         buyerRef,
       );
-      if (existing) return toCartView(existing, quote, new Date());
+      // Q-03 (founder-approved 2026-11-28): an active cart may only be reused
+      // for the SAME Quote. A different Quote must never be composed into the
+      // old cart's view/checkoutReady, and must never silently replace it.
+      if (existing) {
+        assertSameQuoteAnchor(existing, dto.quoteId);
+        return toCartView(existing, quote, new Date());
+      }
 
       const cart = createCart({
         id: newUlid(),

--- a/apps/api/src/cart/cart.service.test.ts
+++ b/apps/api/src/cart/cart.service.test.ts
@@ -59,6 +59,10 @@
 function codeOf(error: unknown): string {
   const response = (error as { getResponse(): string }).getResponse();
   return (JSON.parse(response) as { error: { code: string } }).error.code;
+}
+
+function statusOf(error: unknown): number {
+  return (error as { getStatus(): number }).getStatus();
 }
 
 describe('MVP-05 S2 single-merchant cart', () => {
@@ -282,6 +286,112 @@
     expect(input.items[1]!.quantity).toBe(2);
     expect(Object.keys(input).some((key) => key.includes('order'))).toBe(false);
   });
+
+  // --- S2 idempotency correction (founder-approved 2026-11-28, Q-03) ---
+
+  it('16. same buyer/store/Quote repeat create returns the same active cart', async () => {
+    const first = await service.create(createDto, authA, 'req-16');
+    const second = await service.create(
+      { buyerEmail: 'BUYER@EXAMPLE.COM', quoteId: QUOTE_1 },
+      authA,
+      'req-16',
+    );
+    expect(second.cartId).toBe(first.cartId);
+    expect(second.version).toBe(first.version);
+    expect(second.quoteId).toBe(QUOTE_1);
+    expect(second.items).toEqual(first.items);
+    expect(second.subtotalMinor).toBe(first.subtotalMinor);
+  });
+
+  it('17. different Quote at create returns HTTP 409 CART_QUOTE_CONFLICT', async () => {
+    await service.create(createDto, authA, 'req-17');
+    let failure: unknown;
+    try {
+      await service.create(
+        { buyerEmail: 'buyer@example.com', quoteId: QUOTE_2 },
+        authA,
+        'req-17',
+      );
+    } catch (error) {
+      failure = error;
+    }
+    expect(failure).toBeDefined();
+    expect(codeOf(failure)).toBe('CART_QUOTE_CONFLICT');
+    expect(statusOf(failure)).toBe(409);
+  });
+
+  it('18. Quote conflict does not change the original cart quoteId', async () => {
+    const original = await service.create(createDto, authA, 'req-18');
+    await expect(
+      service.create(
+        { buyerEmail: 'buyer@example.com', quoteId: QUOTE_2 },
+        authA,
+        'req-18',
+      ),
+    ).rejects.toSatisfy((error: unknown) => codeOf(error) === 'CART_QUOTE_CONFLICT');
+    const after = await service.get(viewId(original), authA, 'req-18');
+    expect(after.quoteId).toBe(QUOTE_1);
+    expect(after.version).toBe(original.version);
+  });
+
+  it('19. Quote conflict does not change original amounts or product snapshots', async () => {
+    let original = await service.create(createDto, authA, 'req-19');
+    original = await service.add(
+      viewId(original),
+      { productId: PRODUCT_2, quantity: 1, expectedVersion: original.version },
+      authA,
+      'req-19',
+    );
+    await expect(
+      service.create(
+        { buyerEmail: 'buyer@example.com', quoteId: QUOTE_2 },
+        authA,
+        'req-19',
+      ),
+    ).rejects.toSatisfy((error: unknown) => codeOf(error) === 'CART_QUOTE_CONFLICT');
+    const after = await service.get(viewId(original), authA, 'req-19');
+    expect(after.items.map((item) => item.productId)).toEqual([PRODUCT_1, PRODUCT_2]);
+    expect(after.items[0]!.unitAmountMinor).toBe(1000);
+    expect(after.items[1]!.unitAmountMinor).toBe(2500);
+    expect(after.items[0]!.name).toBe('Product 1');
+    expect(after.items[1]!.name).toBe('Product 2');
+    expect(after.subtotalMinor).toBe(3500);
+    expect(after.version).toBe(original.version);
+  });
+
+  it('20. Quote conflict cannot mix new Quote state into old cart checkoutReady', async () => {
+    const original = await service.create(createDto, authA, 'req-20');
+    await expect(
+      service.create(
+        { buyerEmail: 'buyer@example.com', quoteId: QUOTE_2 },
+        authA,
+        'req-20',
+      ),
+    ).rejects.toSatisfy((error: unknown) => codeOf(error) === 'CART_QUOTE_CONFLICT');
+    const after = await service.get(viewId(original), authA, 'req-20');
+    expect(after.quoteId).toBe(QUOTE_1);
+    expect(after.checkoutReady).toBe(true);
+    expect(after.subtotalMinor).toBe(1000);
+    const input = await service.checkoutInput(viewId(original), authA, 'req-20');
+    expect(input.quoteId).toBe(QUOTE_1);
+    expect(input.requestHash).toBe(REQUEST_HASH);
+    expect(input.subtotalMinor).toBe(1000);
+  });
+
+  it('21. same-Quote idempotency still works after a rejected conflicting create', async () => {
+    const original = await service.create(createDto, authA, 'req-21');
+    await expect(
+      service.create(
+        { buyerEmail: 'buyer@example.com', quoteId: QUOTE_2 },
+        authA,
+        'req-21',
+      ),
+    ).rejects.toSatisfy((error: unknown) => codeOf(error) === 'CART_QUOTE_CONFLICT');
+    const replay = await service.create(createDto, authA, 'req-21');
+    expect(replay.cartId).toBe(original.cartId);
+    expect(replay.quoteId).toBe(QUOTE_1);
+    expect(replay.checkoutReady).toBe(true);
+  });
 });
 
 function viewId(view: { cartId: string }): string {

--- a/apps/api/src/cart/cart.domain.check.mjs
+++ b/apps/api/src/cart/cart.domain.check.mjs
@@ -7,6 +7,7 @@
 import { writeFileSync } from 'node:fs';
 import {
   addItem,
+  assertSameQuoteAnchor,
   buildCheckoutInput,
   createCart,
   removeItem,
@@ -25,6 +26,7 @@
 const P3 = 'U'.repeat(26);
 const P4 = 'V'.repeat(26);
 const Q1 = 'W'.repeat(26);
+const Q2 = 'X'.repeat(26);
 const REQ = 'a'.repeat(64);
 
 function product(overrides = {}) {
@@ -240,16 +242,102 @@
   expectCode(() => transitionStatus(cancelled, 'active', cancelled.version, new Date()), 'VALIDATION_ERROR');
 });
 
-const summary = {
-  system: 'GCOS-MVP05-S2-SINGLE-MERCHANT-CART-IMPLEMENTATION-001',
-  runner: 'node --experimental-strip-types apps/api/src/cart/cart.domain.check.mjs',
-  total: results.length,
-  passed: results.filter((r) => r.result === 'PASS').length,
-  failed: results.filter((r) => r.result === 'FAIL').length,
-  result: results.every((r) => r.result === 'PASS') ? 'PASS' : 'FAIL',
-  results,
-};
+// --- S2 idempotency correction (founder-approved 2026-11-28, Q-03) ---
+await scenario('17_same_quote_idempotent_guard', async () => {
+  const ctx = setup();
+  const cart = await makeCart(ctx);
+  assertSameQuoteAnchor(cart, Q1);
+  const reused = await ctx.repo.findActiveByBuyer(T, S, 'buyer@example.com');
+  assert.equal(reused.id, cart.id);
+  assert.equal(reused.quoteId, Q1);
+});
+
+await scenario('18_different_quote_conflict', async () => {
+  const ctx = setup();
+  const cart = await makeCart(ctx);
+  expectCode(() => assertSameQuoteAnchor(cart, Q2), 'CART_QUOTE_CONFLICT');
+});
+
+await scenario('19_conflict_preserves_cart_state', async () => {
+  const ctx = setup();
+  const cart = await makeCart(ctx);
+  const before = structuredClone(cart);
+  expectCode(() => assertSameQuoteAnchor(cart, Q2), 'CART_QUOTE_CONFLICT');
+  const after = await ctx.repo.findById(T, cart.id);
+  assert.deepEqual(after, before);
+  assert.equal(after.quoteId, Q1);
+  assert.equal(after.version, before.version);
+  assert.deepEqual(after.items.map((i) => i.productId), [P1]);
+  assert.equal(after.items[0].unitAmountMinor, 1000);
+  assert.equal(after.items[0].name, 'Product 1');
+});
+
+await scenario('20_conflict_no_mixed_checkout_ready', async () => {
+  const ctx = setup();
+  const cart = await makeCart(ctx);
+  expectCode(() => assertSameQuoteAnchor(cart, Q2), 'CART_QUOTE_CONFLICT');
+  const q1 = await ctx.quotes.findQuote(T, Q1);
+  const view = toCartView(cart, q1, new Date());
+  assert.equal(view.quoteId, Q1);
+  assert.equal(view.checkoutReady, true);
+  assert.equal(view.subtotalMinor, 1000);
+  const input = buildCheckoutInput(cart, q1, new Date());
+  assert.equal(input.quoteId, Q1);
+  assert.equal(input.requestHash, REQ);
+  assert.equal(input.subtotalMinor, 1000);
+});
+
+await scenario('21_same_quote_idempotency_no_regression', async () => {
+  const ctx = setup();
+  const cart = await makeCart(ctx);
+  const q1 = await ctx.quotes.findQuote(T, Q1);
+  const once = toCartView(cart, q1, new Date());
+  assertSameQuoteAnchor(cart, Q1);
+  const twice = toCartView(cart, q1, new Date());
+  assert.equal(twice.cartId, once.cartId);
+  assert.equal(twice.version, once.version);
+  assert.deepEqual(twice.items, once.items);
+  assert.equal(twice.checkoutReady, true);
+});
+
+await scenario('22_original_16_scenarios_no_regression', async () => {
+  // This scenario runs before its own result is appended, so 21 results precede it.
+  assert.equal(results.length, 21, 'expected 16 original + 5 earlier correction scenarios');
+  assert.ok(
+    results.slice(0, 16).every((r) => r.result === 'PASS'),
+    'one of the original 16 scenarios regressed',
+  );
+});
+
+function summarize(system, entries) {
+  return {
+    system,
+    runner: 'node --experimental-strip-types apps/api/src/cart/cart.domain.check.mjs',
+    total: entries.length,
+    passed: entries.filter((r) => r.result === 'PASS').length,
+    failed: entries.filter((r) => r.result === 'FAIL').length,
+    result: entries.every((r) => r.result === 'PASS') ? 'PASS' : 'FAIL',
+    results: entries,
+  };
+}
+
+// Preserve the original 16-scenario evidence file byte-for-byte in shape.
+const summary = summarize(
+  'GCOS-MVP05-S2-SINGLE-MERCHANT-CART-IMPLEMENTATION-001',
+  results.slice(0, 16),
+);
 const outPath = new URL('../../../../../GCOS_BACKUP_SYSTEM/S2_DOMAIN_CHECK_RESULT.json', import.meta.url);
 writeFileSync(outPath, JSON.stringify(summary, null, 2) + '\n');
-console.log(JSON.stringify(summary, null, 2));
-if (summary.result !== 'PASS') process.exitCode = 1;
+
+// New correction evidence (16 original + 6 idempotency/quote-boundary scenarios).
+const correctionSummary = summarize(
+  'GCOS-MVP05-S2-CART-IDEMPOTENCY-AND-QUOTE-BOUNDARY-CORRECTION-001',
+  results,
+);
+const correctionPath = new URL(
+  '../../../../../GCOS_BACKUP_SYSTEM/S2C_IDEMPOTENCY_CHECK_RESULT.json',
+  import.meta.url,
+);
+writeFileSync(correctionPath, JSON.stringify(correctionSummary, null, 2) + '\n');
+console.log(JSON.stringify(correctionSummary, null, 2));
+if (correctionSummary.result !== 'PASS') process.exitCode = 1;

--- a/docs/recovery/post-zip-history/16A_MVP05_S2_QUOTE_BOUNDARY_Q_A_DECISION.md
+++ b/docs/recovery/post-zip-history/16A_MVP05_S2_QUOTE_BOUNDARY_Q_A_DECISION.md
@@ -0,0 +1,72 @@
+# 16A — MVP-05 S2 Cart 幂等修正与 Quote 凭证边界（Q-A）决策补充
+
+- 文档编号：`16A_MVP05_S2_QUOTE_BOUNDARY_Q_A_DECISION`
+- 日期：2026-11-28
+- 授权来源：创始人正式批准 `GCOS-MVP05-S2-CART-IDEMPOTENCY-AND-QUOTE-BOUNDARY-CORRECTION-001`
+- 类型：决策补充（DECISION SUPPLEMENT），**DESIGN / BOUNDARY ONLY**
+- 基线：`15_MVP05_S2_PERSISTENCE_AND_QUOTE_INTEGRITY_REPORT.md`、`15A_MVP05_S2_CART_MIGRATION_FINAL_DESIGN.md`、`15B_MVP05_S2_POSTGRES_REPOSITORY_PLAN.md`
+
+## 0. 证据与保留原则
+
+- 原始 `15`、`15A`、`15B` 文档**保持原样，不覆盖、不静默改写**；本文件是新增的独立决策补充记录。
+- 本文件记录创始人对 15 号主报告未解决问题 **Q-01 / Q-02 / Q-03** 的正式裁决，以及由此产生的与 15A/15B 原设计的差异。
+- 本文件不授权、不执行、不描述任何已完成的数据库变更；数据库运行态结论仍为 **未完成**。
+
+## 1. 创始人裁决
+
+| 编号 | 议题（15 号报告） | 裁决 | 执行含义 |
+|---|---|---|---|
+| Q-01 | `POST /carts` 是否必须校验 Quote Access token | **Q-A** | 不强制。Cart 创建不要求 token |
+| Q-02 | Quote ID 是否等同于访问凭证 | **Q-A** | 否。Quote ID 只是引用，不是凭证 |
+| Q-03 | 同 tenant/store/buyer 命中不同 Quote 的 active Cart | **15A §8 方案 A** | `existing.quoteId === dto.quoteId` 时幂等返回；不同时 HTTP 409 `CART_QUOTE_CONFLICT` |
+
+授权明确禁止：修改冻结的 0013 Quote Access intent 白名单或 SQL 门面、新增凭证旁路、修改支付状态机/FeeCalculator、连库、执行 Migration 0014、切换 CartModule 到 PostgreSQL 适配器。
+
+## 2. Q-A 凭证边界（必须遵守的产品语义）
+
+1. **Cart 创建不验证 Quote Access token。** `POST /carts` 只接收 `buyerEmail` 与 `quoteId`；`quoteId` 用于定位服务端 Quote 快照并锚定 Cart，不构成访问授权。
+2. **Quote ID 不是访问凭证。** 同租户内知道一个 active Quote 的 ULID 可以创建 Cart，但**不能**因此获得最终消费授权，也不能绕过凭证门禁。
+3. **Cart 不是 Quote 消费授权。** 创建 Cart、向 Cart 加购、读取 Cart 或生成 Checkout 输入，均不代表凭证已通过安全验证；任何 UI/API 文档/日志不得把 Cart 状态描述为“已通过凭证安全验证”。
+4. **Checkout / 最终消费必须由既有 `gcos_quote_order_finalize` 完成 Fail-Closed 门禁。** 该函数继续负责 Token 有效性、撤销状态（`revoked_at`）、凭证期限、租户边界、Quote 消费状态与首订单重放语义的校验。
+5. **不得放行以下最终消费情形**：凭证已撤销、凭证已过期、租户不匹配、Quote 已消费或状态非 active、金额/快照不匹配。任何一项失败都必须拒绝，不得降级为成功。
+6. **不得新增旁路逻辑或改动冻结门面。** 不修改 0013，不修改 `gcos_quote_access_lookup` / `gcos_quote_order_finalize` 的签名或 intent 白名单，不在 Cart 侧实现替代凭证校验。
+
+> 上述边界是对 15 号报告中“Cart 链路无凭证门禁”缺口的**产品裁决**：缺口被明确限定为“Cart 阶段设计上不校验”，而非“Checkout 阶段不校验”。最终消费安全性仍由 0013 门面承担，且必须在后续 Checkout 实现/验收中验证。
+
+## 3. Q-03 幂等修正（与 15A §8 的差异）
+
+### 3.1 原设计
+
+15A §8 记录：`findActiveByBuyer(tenant, store, buyer)` 命中条件不含 `quote_id`；建议方案 A 在命中时校验 `existing.quoteId === dto.quoteId`，冲突时返回 `QUOTE_IDEMPOTENCY_CONFLICT`（409）或 `VALIDATION_ERROR`，并标注“需创始人裁决”。
+
+### 3.2 本次裁决后的最终语义
+
+- 命中已有 active Cart 时：
+  - `existing.quoteId === dto.quoteId`：按既有幂等语义返回原 Cart，不创建新 Cart，不改变版本、金额、商品快照。
+  - `existing.quoteId !== dto.quoteId`：返回 **HTTP 409 + `CART_QUOTE_CONFLICT`**。
+- **不静默替换**已有 Cart 的 Quote，不用新 Quote 的金额、商品、有效期或状态计算旧 Cart 的 `checkoutReady`，不返回旧 Cart 与新 Quote 混合的视图。
+- 错误码与 15A 原文的差异：创始人明确指定 `CART_QUOTE_CONFLICT`，**取代**15A 中枚举的 `QUOTE_IDEMPOTENCY_CONFLICT` / `VALIDATION_ERROR` 建议。该码为 HTTP 409，与 `QUOTE_IDEMPOTENCY_CONFLICT`（Quote 创建幂等冲突）语义独立，不得混用。
+
+### 3.3 错误码实现方式（不破坏冻结契约）
+
+- `CART_QUOTE_CONFLICT` 采用项目既有的 **API-local 扩展模式**，加入 `apps/api/src/common/api-error.ts` 的 `ApiErrorCode`；`@gcos/shared` 的 `ERROR_CODES` 与 `@gcos/contracts` 的 `ERROR_CODES` 保持不变。
+- 理由：共享/契约错误码集合被 `packages/shared/src/error-codes.test.ts` 与 `packages/contracts/src/open3-contract-sync.test.ts` 作为冻结集合校验；`api-error.ts` 头部已明确授权“API 侧加法扩展，不改冻结契约源”。
+- CartService 的 HTTP 状态映射新增 `CART_QUOTE_CONFLICT → 409`；原有错误码状态保持不变。
+
+## 4. 未改变的部分
+
+- 单商户 Cart 边界、商品可售校验、服务端金额与商品快照来源、乐观并发 CAS、租户隔离、状态机、Checkout 只读输入。
+- `POST /carts` 的 DTO 字段：`buyerEmail`、`quoteId`；**未新增** token 字段，也未把 `quoteId` 改名为凭证。
+- 冻结 SQL/Migration 0001–0013（含 patch/down）、Payment、FeeCalculator、支付状态机、`/public/orders`。
+- `CartModule` 仍绑定 `InMemoryCartRepository`；内存适配器**不是**生产持久化实现。
+
+## 5. 本裁决不解决的问题
+
+- 0014 Cart Migration 未获授权、未创建、未执行；数据库运行态未完成。
+- PostgreSQL Repository 未实现，`CartModule` 未切换适配器。
+- Checkout / `gcos_quote_order_finalize` 的最终消费门禁尚未由本轮代码实现或端到端验证；需在独立 Checkout 授权与数据库测试中验收。
+- 已撤销凭证、凭证期限在 Cart 层不可见的问题按 Q-A **被接受为设计边界**，但必须在最终消费门禁处 Fail-Closed。
+
+## 6. 结论
+
+Q-A 与 15A §8 方案 A 已作为 2026-11-28 创始人冻结决定记录。Cart 阶段只做引用与幂等约束，不做凭证授权；凭证门禁唯一保留在既有 `gcos_quote_order_finalize`。本补充文档与 16 号实施报告共同构成本轮交付证据。
```

## 5. 业务流程与 API 契约

### 5.1 `POST /carts`（修正后）

1. `SessionGuard` 提供 `tenantId`，仅从 `AuthContext` 取租户；DTO 仅 `buyerEmail`、`quoteId`，**无 token 字段**。
2. 以 `(tenantId, quoteId)` 通过 `CartQuotePort.findQuote` 读取服务端 Quote 快照；不存在 → 404 `NOT_FOUND`。
3. 以 `quote.productId` 通过 `CartCatalogPort.findProduct` 读取服务端商品快照；不存在 → 404 `NOT_FOUND`。
4. 调用 `findActiveByBuyer(tenantId, storeId, buyerRef)`：
   - 无命中 → `createCart(...)` 落库并返回（原有幂等/金额/快照逻辑不变）。
   - 有命中 → `assertSameQuoteAnchor(existing, dto.quoteId)`：
     - 相同 → 返回原 Cart 视图，**不更新版本、不替换商品/金额**。
     - 不同 → **409 `CART_QUOTE_CONFLICT`**，不返回任何 Cart 视图。
5. Cart 阶段**不验证** Quote Access token；不生成订单、不消费 Quote、不启动支付。

### 5.2 错误码

- 新增：`CART_QUOTE_CONFLICT` → HTTP **409**（API-local `ApiErrorCode`）。
- 保持不变：`NOT_FOUND` 404；`CART_MERCHANT_MISMATCH`、`CART_VERSION_CONFLICT`、`PRICE_CHANGED` 409；`QUOTE_EXPIRED`、`QUOTE_ALREADY_CONSUMED`、`QUOTE_AMOUNT_MISMATCH` 422；`VALIDATION_ERROR` 400。
- 语义区分：`CART_QUOTE_CONFLICT` 是“已有 active Cart 绑定不同 Quote”；`QUOTE_IDEMPOTENCY_CONFLICT` 是“同幂等键不同请求内容”；不得混用。

### 5.3 Q-A 凭证边界

Cart 视图中的 `checkoutReady` 只表示服务端 Quote 快照与 Cart 快照一致且未过期，**不表示凭证已验证**。最终消费必须调用既有的 `gcos_quote_order_finalize`，由其 Fail-Closed 校验 Token、撤销状态、凭证期限、租户边界与消费状态。详见 `16A_MVP05_S2_QUOTE_BOUNDARY_Q_A_DECISION.md`。

## 6. 测试覆盖与真实执行结果（证据等级分离）

| 证据等级 | 内容 | 结果 |
|---|---|---|
| **CODE IMPLEMENTATION** | 源码已写入当前磁盘，SHA 见 §3，diff 见 §4 | 完成 |
| **STATIC CHECK** | `node --experimental-strip-types --check` 对 5 个修改文件全部 `exit=0`；词法结构正常 | **PASS**（仅语法解析，不等价于测试） |
| **UNIT TEST（环境无关）** | `node --experimental-strip-types apps/api/src/cart/cart.domain.check.mjs`，执行真实领域函数与真实内存端口，22 项场景 | **22/22 PASS**，结果 `GCOS_BACKUP_SYSTEM/S2C_IDEMPOTENCY_CHECK_RESULT.json`；原 16 项独立结果文件 `S2_DOMAIN_CHECK_RESULT.json` 未变 |
| **UNIT TEST（Vitest）** | `cart.service.test.ts` 已新增 16–21 号用例 | **BLOCKED — deps unavailable**；`pnpm --filter @gcos/api test` 输出 `vitest` 无法识别、`ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL`、`node_modules missing`。**未运行，不声称 PASS** |
| **DATABASE TEST** | 未连接任何数据库，未执行 SQL/Migration | **NOT RUN / NOT AUTHORIZED** |

环境无关检查 22 项覆盖任务要求的全部场景：

| # | 场景 | 结果 |
|---|---|---|
| 1–16 | 原 S2 领域检查（创建、加购、改量、删除、跨商户、商品不存在/不可售、Quote 不存在/过期/已消费、伪造金额、同 Cart 第二商户、租户隔离、并发 CAS、Checkout 输入、状态守卫） | 16/16 PASS（无回归） |
| 17 | 同一 tenant/store/buyer/Quote 复用守卫通过 | PASS |
| 18 | 不同 Quote 命中 active Cart → `CART_QUOTE_CONFLICT` | PASS |
| 19 | 冲突后 Cart 的 quoteId、版本、商品 ID、金额、快照不变 | PASS |
| 20 | 冲突后不出现新 Quote 状态与旧 Cart 混合的 checkoutReady；Checkout 输入仍锚定原 Quote | PASS |
| 21 | 相同 Quote 的正常幂等流程不回归 | PASS |
| 22 | 原 16 项检查无回归断言 | PASS |

Vitest 套件（16–21）覆盖同样的服务层语义，包括 HTTP 409 状态码与 `getStatus()` 校验；但因依赖缺失未执行。

## 7. 冻结文件 SHA 前后对照

以下文件执行前后 SHA-256 **完全一致**：

| 类别 | 文件 | SHA-256（前后相同） |
|---|---|---|
| SQL 0001–0013（含 patch/down） | 共 **28 个文件** | 全部 SAME；完整逐文件清单见 `GCOS_BACKUP_SYSTEM/S2C_FROZEN_SHA.txt` |
| 0013 主文件 | `infrastructure/db/0013_quote_fee.sql` | `a7ef1228d135921c3e29a0c80943c4cccb227e9e21471b978cef46f87adcc0bb` |
| 0013 access patch | `infrastructure/db/0013_quote_access_write.patch.sql` | `08f2669ee6204d9140942a4bd21c37f898fe8dd089b4ff66d4a0b95c85b8c5e4` |
| 支付状态机 | `packages/contracts/src/payment-state-machine.ts` | `10e832358481bfcc587cc62d8e695a04e817bdcf494f721bb15b8f8352a0f869` |
| FeeCalculator | `packages/shared/src/fee-calculator.ts` | `e559a51f1c034d7458cadc1f9f48ca3b1a5016ceecfba674cd10116d155bb784` |
| 共享错误码契约 | `packages/shared/src/response.ts` | `c0f474252d935443184438b48428b00ff5bab0d6ce4dab797057eaaa975716b3` |
| 契约错误码契约 | `packages/contracts/src/response.ts` | `344a32a9e08f81fcd2744d3d7fd7426d063eab8e0f3893fe2bea3ef97c0b1152` |
| Quote 服务/DTO | `apps/api/src/quote/quote.service.ts`、`quote.dto.ts` | 与执行前基线一致 |
| 旧建单路径 | `apps/api/src/order/public-order.controller.ts` | 与执行前基线一致，未启用为 Cart/Checkout 路径 |

`GCOS_BACKUP_SYSTEM/S2C_FROZEN_SHA.txt` 由本轮取证脚本生成，记录 28 个 SQL 文件与上述冻结源码的前后完整 SHA。

## 8. 禁止事项核验

| 禁止项 | 核验结果 |
|---|---|
| 创建/修改/执行 SQL、Migration（含 0014） | 无；SQL 目录 28 文件 SHA 全部不变，未新增文件 |
| 连接 PostgreSQL/其他数据库、写入或初始化 | 无；本轮只做本地文件读写与 Node 环境无关检查 |
| 实现 PostgreSQL Repository / 切换 CartModule 适配器 | 无；`app.module.ts`、`cart.module.ts` SHA 未变 |
| 修改 0001–0013 及 Patch/Down | 无（见 §7） |
| 修改 Quote Access 冻结规则或 0013 intent 白名单 | 无 |
| 修改 Payment / FeeCalculator / 支付状态机 | 无 |
| 启动真实支付、接入 Provider、启用 Fee Policy | 无 |
| 修改 `/public/orders` | 无 |

## 9. 与冻结设计的符合性

- **Q-A**：`POST /carts` DTO 未新增 token 字段；Cart 链路未新增凭证校验；未改 0013 门面；最终消费门禁仍归属 `gcos_quote_order_finalize`。
- **15A §8 方案 A**：Quote ID 一致性守卫在应用层实现，DB 幂等键设计不在本轮修改；冲突码按创始人指定为 `CART_QUOTE_CONFLICT` 而非 15A 原枚举值，差异已写入 16A。
- **S2 原决策**：单商户、服务端金额、商品快照校验、CAS、状态机、租户隔离、Checkout 只读输入均未改变。

## 10. 未解决问题与后续授权要求

1. **Vitest/typecheck/lint 未运行**：`node_modules` 缺失；需在依赖可用环境重新执行 `pnpm --filter @gcos/api test` 与 typecheck，特别是新增的 6 个服务层用例。
2. **Checkout 最终消费门禁未端到端验证**：Q-A 把凭证安全性完全归于 `gcos_quote_order_finalize`；需在独立 Checkout 授权中用数据库集成测试验证撤销/过期/租户/重放 Fail-Closed。
3. **0014 Migration 与 PostgreSQL Repository 未获授权**：数据库运行态未完成；内存适配器仍非生产持久化实现。
4. ~~Q-03 幂等冲突~~：本轮已修复（代码 + 环境无关检查通过）。
5. **错误码契约文档**：`CART_QUOTE_CONFLICT` 为 API-local 扩展，未写入 `@gcos/shared`/`@gcos/contracts` 的冻结集合，也未写入 OpenAPI 枚举；若后续要求对外契约同步，需单独授权，避免破坏现有冻结集合校验。

## 11. 停止条件

按任务书“完成 Cart 幂等修复、Q-A 文档更新和相关测试后立即停止”，本轮在此提交报告并等待创始人验收。未继续实施持久化、未执行数据库操作、未扩大授权范围。
