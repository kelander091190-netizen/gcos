# Phase C Evidence — S3 多商品 Quote 快照与 requestHash v2

**任务编号：** `GCOS-MVP05-BUYER-CHECKOUT-CONTINUOUS-IMPLEMENTATION-001`
**阶段：** Phase C（S3；D-6 APPROVED — A）
**证据性质：** 纯函数 + Migration 文件创建；无 DB/Redis；v1 历史不回填

---

## 1. 冻结边界核验

- 未修改 `0013_quote_fee.sql` / `0006` / `0014` / `0015`（SHA 与 PHASE_AB_EVIDENCE.md 一致，静态测试断言）。
- `gcos_quote_order_finalize` 10 参数签名未改；`CONSUME` / `HISTORY_READ` intent 白名单未改。
- 0018 新增函数为 `RETURNS TRIGGER` 的 SECURITY INVOKER，不是 SECURITY DEFINER，故 0015 的 27 DEFINER / 21 app-EXECUTE 断言不受影响。
- D-10（DR-004 重放语义）保持不裁决；本阶段未改消费重放路径。
- 历史 v1 requestHash 不回填、不改写；v2 仅用于 NEW quote 路径。

## 2. 新增文件与 SHA-256

| 文件 | SHA-256 | 角色 |
|---|---|---|
| apps/api/src/quote/quote-request-hash-v2.ts | b6aef1442bb965ba1769700711800f367cde6b48c1b42ae0de3c2bb728d26162 | canonical requestHash v2 纯函数（D-6 §4.1 字段全覆盖） |
| apps/api/src/quote/quote-request-hash-v2.test.ts | 5f5ad41f7c3d35adfb6d2525d0bba455da0353a4f1873fbd19f0c23c101a07e1 | v2 hash 单元测试 |
| apps/api/src/quote/quote-snapshot-v2.ts | 2c2665cafb8e61bcd4bcae0fcc0f87f4863f077aef74823aded2b0ab3dbffe03 | 服务端全 item 快照构造器（金额服务端重算） |
| apps/api/src/quote/quote-v2-migrations.static.test.ts | e9bcb5c1a93d22ff271e0db9668f4a5cfbab26280fc1e84cd55805f6893986d1 | 0018 静态结构与冻结边界断言 |
| infrastructure/db/0018_quote_line.sql | a3c072d5a58112d4c4409fa79371803a1bb626bcb35b1373d788c93cc06bc6ec | quote_line Migration（未执行；独立复审 F-05 后统一 search_path 并修正 TRUNCATE 注释） |
| infrastructure/db/0018_quote_line.down.sql | cdb24b4e7c69e5dc5ecd1f869154b0c43353a6049713b04778426a2807d1d0f7 | quote_line Down（未执行） |

## 3. 实现要点

### requestHash v2（`quote-request-hash-v2.ts`）
- 纯函数、fail-closed；字段覆盖：`v=2, tenantId, storeId, cartId, cartVersion, buyerRef, pricingCurrency, regionCode, items[], subtotalMinor, feePolicyVersion, taxPolicyVersion, feeLinesHash, termsVersion`。
- items 每行的价格是服务端快照；`lineAmountMinor = unitAmountMinor × quantity` 由函数派生，不接受客户端值。
- canonical JSON：键字典序、无空白、整数（禁 float/指数）、金额 minor 整数、items 按 lineNo 升序、币种大写、输出 64 位小写 hex。
- 拒绝：空 items、重复 lineNo、quantity 越界、非大写币种、越界金额、非法 hash。

### 多商品快照（`quote-snapshot-v2.ts`）
- 输入是服务端加载的 Cart 行（已按商品表重定价）；客户端不提交金额/数量。
- 逐行重算 lineAmountMinor 与 subtotal（BigInt，2^53-1 上限）；拒绝空 Cart、重复 productId/cartItemId、混合币种。
- 返回 quote_line 行 + 重算 subtotal + v2 hash + canonical JSON（供验证）。

### Migration `0018_quote_line.sql`
- 表结构对应设计 §3.1：`UNIQUE(tenant_id,quote_id,line_no)`、`UNIQUE(tenant_id,quote_id,cart_item_id)`、复合 FK `(quote_id,tenant_id)→quote(id,tenant_id)`、`(product_id,tenant_id)→product(id,tenant_id)`。
- DB 断言 `line_amount_minor = unit_amount_minor * quantity`；数量 1–99；hash/currency/regcode 格式约束。
- RLS ENABLE+FORCE + 租户策略；仅 `GRANT SELECT, INSERT` 给 `gcos_app`。
- 不可变触发器（UPDATE/DELETE fail closed）；无硬删、无级联删；D-13 一致。

## 4. 离线验证

| 项目 | 结果 | 日志 |
|---|---|---|
| v2 hash + 快照测试 | 15/15 PASS | I:/cont_phasec_v2test2.log |
| Phase C 全部测试（含静态） | 22/22 PASS | I:/cont_phasec_all3.log |
| API typecheck | PASS | I:/cont_phasec_typecheck2.log |

测试包含：确定性、item 顺序不变性、数量/金额/费用/税务/条款版本变化均改变 hash、v1/v2 区分、空 items/重复 line/越界 quantity/币种 fail-closed、快照金额重算、篡改价格改变 hash、空 Cart/重复商品/混合币种拒绝、冻结文件 SHA 一致。

## 5. 边界声明

```text
MIGRATION 0018: FILE CREATED, NOT EXECUTED
REAL POSTGRESQL: NOT RUN
REAL REDIS: NOT RUN
SQL / MIGRATION EXECUTION: NOT RUN
HISTORICAL v1 QUOTES: NOT BACKFILLED / NOT REWRITTEN
DR-004 REPLAY SEMANTICS: NOT ADJUDICATED
PRODUCTION / PAYMENT / S6–S8: NOT AUTHORIZED
COMMERCIAL RELEASE: NOT READY
```

注：v2 纯函数与快照构造器为本阶段可独立验证的核心。将 v2 写入运行态 `POST /quotes` 创建路径并落 `quote_line`，需在 Phase D/E 与 checkout/quote 服务集成后完成；本阶段未改 `quote.service.ts` 的既有单商品 v1 路径，避免破坏历史行为与 DR-004 基线。
