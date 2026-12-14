# Phase E Evidence — S5 Trust Anchor Migration 与 DEF-30 安全基线

**任务编号：** `GCOS-MVP05-BUYER-CHECKOUT-CONTINUOUS-IMPLEMENTATION-001`
**阶段：** Phase E（S5；方案 A 已批准；设计修订 COMPLETE）
**证据性质：** Migration 文件创建 + 独立验收脚本；无 DB/Redis/执行

---

## 1. 冻结边界核验

- 0006 / 0013 / 0014 / 0015 原文件未改（Phase A/B 基线 SHA 一致）。
- `gcos_quote_order_finalize` 10 参数签名、CONSUME/HISTORY_READ intent 白名单未改。
- 0020 排在 0015 之后：新增 3 个 DEFINER 后，0015 的 27-count 若重跑应 fail-closed（预期行为，设计 §5.4）。
- 不修改 0015 与既有 G12（27/21）；DEF-30 为独立验收脚本。
- 无回填历史订单；不接受客户端 buyer_ref；D-13 无硬删。
- D-7 同事务编排状态澄清（独立复审 F-02）：Phase A/B 的 `BuyerOrderService.createOrder()` 已在同一 `withTenant` 事务内按序写 `customer_order → order_item → order_access → anchor → bridge`（公开 Buyer 订单路径）。但 Quote Checkout 完整链 `finalize → anchor → order_item → order_access → bridge → checkout_attempt` 的**端到端运行态编排尚未接线**：`decideCheckoutAttempt` / `computeCheckoutFingerprint` / `buildQuoteSnapshotV2` / `computeRequestHashV2` 目前只有测试调用方，无生产入口，且无 `POST /buyer/checkout` 路由。该集成属后续独立授权范围，不得据本阶段文件创建宣告 D-7 端到端完成。

## 2. 新增文件与 SHA-256

| 文件 | SHA-256 | 角色 |
|---|---|---|
| infrastructure/db/0020_guest_order_trust_anchor.sql | a04815627c9ecfd775b0d7ee816fe97c29beffa6efeb24e06db6d2e6223434d0 | Trust Anchor 表 + 3 DEFINER + 不可变触发器（未执行） |
| infrastructure/db/0020_guest_order_trust_anchor.down.sql | bd520bb6f8e5d150a60f65108e30d8c131892e395f9f1ca89ccd110a69dc813d | Down（未执行） |
| infrastructure/db/postgres_security_acceptance_def30.sql | 860257c02ab838463d9807f541e29f612e78a012d16bd224c160cb7d41dd1e63 | DEF-30/EXEC-24/TEST-0/PUBLIC-0 独立验收脚本 |
| apps/api/src/buyer/trust-anchor-migrations.static.test.ts | 6e261cb03868093208d0ae74caf1da77d668b72ae1ece45be9489834fd4df49c | 0020 + DEF-30 静态结构断言 |

## 3. 实现要点（对应最终设计修订）

### 表结构（§4）
- 单一复合 FK `(order_id, order_no, tenant_id) → customer_order(id, order_no, tenant_id) MATCH FULL ON DELETE RESTRICT`；新增唯一目标索引 `customer_order_id_no_tenant_uq`（新对象，不改 0006）。
- 完整约束：buyer_ref `^guest_...$`、digest/order_no 格式、`anchor_state IN ('ACTIVE','REVOKED')`、生命周期一致性、source_channel↔quote_id、订单三元组唯一、order_no 唯一。
- RLS DISABLED + NO FORCE（精确键信任域）；gcos_app 无任何表 DML。

### 三个 DEFINER 函数（§5）
- `create(10 args)`：校验 buyer_ref/order_no/digest 格式、app.tenant_id 与 p_tenant_id 一致、订单三元组存在、app_user 存在、source 规则；计算 anchor_digest；重复创建按 digest 幂等/冲突；并发 23505 重读比较不覆盖。
- `lookup(TEXT,TEXT)`：按 buyer_ref+order_no+ACTIVE 返回精确键行；未命中返回空集（防枚举）；不返回明文 email。
- `revoke(TEXT,TEXT,TEXT)`：ACTIVE→REVOKED 幂等；原因必填；不删行。
- 全部 owner=`gcos_s1_owner`（非 superuser）、`SET search_path=pg_catalog, public, pg_temp`、REVOKE PUBLIC/gcos_test_app、GRANT gcos_app。
- 触发器函数 `gcos_guest_order_trust_anchor_immutable_guard()` 为 SECURITY INVOKER（prosecdef=false），不计入 DEF-30。

### DEF-30 验收脚本
- G30-1～7 断言：3 函数存在且 DEFINER、DEFINER 总数=30、gcos_app EXECUTE=24、PUBLIC/gcos_test_app EXECUTE=0、owner/search_path 精确、触发器 INVOKER、gcos_app 无表 DML。
- 全部 `RAISE EXCEPTION 'DEF30_FAIL: ...' USING ERRCODE='55000'` fail-closed。

### pgcrypto 前置
- `CREATE EXTENSION IF NOT EXISTS pgcrypto` 提供 `digest(...,'sha256')`；属 0020 单独执行授权范围，须在批准 Up 前审查。

## 4. 离线验证

| 项目 | 结果 | 日志 |
|---|---|---|
| Phase E 静态测试 | 9/9 PASS | I:/cont_phaseE_statictest2.log |
| API typecheck | PASS | 同上命令内 |

静态断言覆盖：未执行/无回填/排在 0015 后、复合 FK + 唯一目标索引、不可变状态机、精确键域、3 DEFINER + INVOKER 触发、不碰 finalize/白名单；DEF-30 基线 30/24/TEST-0、owner/search_path、触发器 INVOKER、无表 DML、不改 0015/G12。

## 5. 边界声明

```text
MIGRATION 0020 + DEF-30 SCRIPT: FILE CREATED, NOT EXECUTED
REAL POSTGRESQL / REDIS: NOT RUN
SQL / MIGRATION EXECUTION: NOT RUN
0015 / G12 FROZEN BASELINE: UNCHANGED (27/21)
DEF-30 BASELINE: DESIGN/SCRIPT ONLY (NOT VERIFIED AGAINST DB)
0016–0020 MIGRATION LEDGER REGISTRATION / EXECUTION: NOT AUTHORIZED
PRODUCTION / PAYMENT / S6–S8: NOT AUTHORIZED
COMMERCIAL RELEASE: NOT READY
```
