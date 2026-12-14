# GCOS-MVP05-BUYER-CHECKOUT-RUNTIME-INTEGRATION-001 独立只读复审完整结论

**复审员：** `rt-independent-reviewer-fg`  
**复审性质：** 独立、只读、源码与证据复核  
**总体判定：** `7/7 PASS；0 FAIL；3 NON-BLOCKING FINDINGS`  
**复审边界：** 未修改任何文件、未连接数据库、未执行写操作。除阅读源码外，独立执行了 `sha256sum`、ripgrep/env 静态扫描交叉验证，未直接采信既有复审文档。

---

## 1. D-4 AUTO-RESUME DISABLED — PASS

- `apps/api/src/buyer/buyer-checkout.service.ts:194-199` 调用 `decideCheckoutAttempt(attempt, fingerprint, {}, Date.now())`；第 197 行为空对象 `{}` 且注释 "never supply a pending timeout"，全文件无 `pendingTimeoutMs` 传入或默认值。
- `apps/api/src/order/checkout-attempt.ts:11-17` 声明 NO default timeout；`:96-101` pending 且 config 缺失/非正时 fail `CHECKOUT_PENDING_TIMEOUT_UNFROZEN`；`:89-90` failed→REPLAY_ERROR；`:93-95` abandoned→ABANDON_PENDING；`:114-115` unknown→ATTEMPT_STATUS_UNKNOWN。
- 服务侧闭环：`buyer-checkout.service.ts:202-207` 映射为 `CHECKOUT_PENDING_RECOVERY_REQUIRED`；`:216-217` failed 拒绝；`:219-220` conflict 拒绝；`:222-227` RECOVER_PENDING/ABANDON_PENDING 一律 fail-closed。pending/failed/unknown 均未被推断为成功或失败。
- 并发重放不重复创建订单/消费 Quote：`:232-257` 先查同 Quote 的 succeeded attempt 命中即 replay；`:364-374` finalize 返回已消费订单时进入 replay 分支，跳过 order_item/order_access/anchor/bridge 写入；`:438-439` 唯一约束冲突进入 `replayByQuote`（`:448-489`，全新 `withTenant` 只读事务）；`:426-427` 重放不返回 accessToken。
- 冻结门面幂等佐证：`infrastructure/db/0013_quote_access_write.patch.sql:451-465` 已消费 Quote 直接返回 `consumed_order_id` 且不 INSERT 新订单；`:452-453` request_hash 不一致则 `QUOTE_IDEMPOTENCY_CONFLICT`。约束见 `infrastructure/db/0019_checkout_attempt.sql:64-66` `checkout_attempt_quote_success_uq`。

## 2. D-7 同事务链 — PASS（附 NB-1）

`buyer-checkout.service.ts:178-432` 为单一 `withTenant`：

```text
Buyer Session email :179-189
→ fingerprint/requestHash v2 :196/:259 → :516-588
→ checkout_attempt pending :261-270
→ quote 校验 :272-290
→ cart/quote_line 快照 :292-335
→ 冻结 finalize :345-357
→ order_item :376
→ order_access :377-381
→ Trust Anchor :382-392
→ fulfillment bridge :393-400
→ checkout_attempt succeeded :412-418
```

`apps/api/src/db/database.module.ts:56-73` 为 `BEGIN` / `SET LOCAL` / `COMMIT`，catch 统一 `ROLLBACK`，任一步失败整体回滚。

NB-1：初始 access lookup（`:163-167`）在事务外，仅用于取 tenant_id；事务内 CONSUME 二次校验由冻结 finalize 完成（`0013 patch:432-437`）。

## 3. 最小权限与校验强度 — PASS

- `quote.store_id` 已移除：`QuoteRow` 接口 `:59-72` 无该字段；`loadCartRows :618` 从 `product p.store_id` 取值；`loadTrustedLines :643-645` 校验 `product.store_id === cart.store_id`；requestHash/snapshot 使用 `cart.store_id`（`:575`、`:701`）。校验强度未降低。
- quote FOR UPDATE 已移除：quote 查询 `:272-279` 无 FOR UPDATE；串行化由冻结 finalize 内部 `SELECT ... FOR UPDATE` 承担（`0013 patch:444-445`）。
- 同 Quote 不同 key 重放：`:232-257` + `:438-439` / `:448-489`；不创建第二个 succeeded attempt，不重发 token（`:426-427`、`:763-767`）。
- 唯一约束冲突后全新只读事务重放且不重发 accessToken：catch `:438-439` → `replayByQuote :453` 新 `withTenant` → `readReplay :763-767` 无 accessToken 字段。
- `GCOS_RT_DEBUG`：全仓库 ripgrep 仅命中 docs/log/脚本，`apps/api/src` 0 处引用，已移除。
- fee/tax 用 `ZERO_HASH` / `'NONE'` 显式哨兵（`:549-554`、`:676-680`），不扩大 `gcos_app` 对 fee-policy 表的授权；finalize 金额断言（`0013 patch:481-483`）防止客户端金额覆盖。

## 4. 冻结边界 — PASS

独立执行 `sha256sum`，7 个冻结文件与 `STRUCTURE_AND_SECURITY_RERUN.log:46-53` 记录的 SHA-256 逐字节一致：

```text
0006_orders_delivery.sql=365d2cd4…8627
0013_quote_fee.sql=a7ef1228…c0bb
0013_quote_access_write.patch.sql=08f2669e…8c5e4
0014_cart.sql=5c8291cb…cf97
0014a_cart_guard_fix.sql=adf51a93…afed
0015_security_definer_owner_hardening.sql=9ee0c37a…1e6e7
postgres_security_acceptance.sql=aed37100…e344
```

- finalize 10 参数签名未变：`0013 patch:416-420` 与 `0013_quote_fee.sql:618-622` 一致。
- intent 白名单未变：`0013_quote_fee.sql:357` `IF p_intent NOT IN ('CONSUME','HISTORY_READ')`。

## 5. Migration 0020 与 DEF-30 — PASS

- `infrastructure/db/0020_guest_order_trust_anchor.sql:113-116` 注释说明 DEFINER 函数 owner 为 `gcos_s1_owner`，表不同 owner 会运行时 42501；`:116` `ALTER TABLE public.guest_order_trust_anchor OWNER TO gcos_s1_owner` 目的正当。
- 未扩大 `gcos_app`：三个 DEFINER 函数仅 GRANT EXECUTE TO gcos_app（`:297-299`、`:336-339`、`:377-380`），并 REVOKE FROM PUBLIC/gcos_test_app（`:291-296`、`:337-338`、`:378-379`）；表 REVOKE ALL FROM PUBLIC/gcos_app/gcos_test_app（`:384-386`）；immutable guard 为 SECURITY INVOKER 且 REVOKE ALL（`:170-173`）。
- DEF-30 目标仍为 30/24/0/0：`infrastructure/db/postgres_security_acceptance_def30.sql:46-59` G30-2 count=30；`:61-75` G30-3 gcos_app EXECUTE=24；`:77-99` G30-4 PUBLIC/gcos_test_app 显式 EXECUTE=0。`DEF30_ACCEPTANCE.log:1-3` 显示 `definer_before=30 / definer_after=30`。

## 6. 测试证据 — PASS（附 NB-3）

`apps/api/src/buyer/buyer-checkout.runtime.integration.test.ts`：

- 首次创建 `:289-296`；同 key 重放 `:298-302`；不同 key 同 Quote 重放 `:304-307`；cartVersion 冲突 `:333-338`；pending fail-closed `:340-366`（attempt 仍 pending、订单数 0）；并发不同 key 同 Quote 单订单 `:368-385`（orderId 集合 size=1、仅一次 token 返回、订单数 1）。
- 事务结果断言 `:319-330`：`orders/items/access/bridges/succeeded_attempts` 均为 1。
- 无 token 泄漏/校验放宽：只断言 `accessTokenReturned`（`:294`、`:301`、`:307`、`:377`），不断言/不打印 accessToken；`readReplay :763-767` 不返回 token；`buyer.controller.ts:139` 原样返回 service 结果，无额外注入。
- 证据：`RUNTIME_INTEGRATION_TEST.log:3-9` 为 4 passed/4，`:17` GCOS_RT_DEBUG unset；`OFFLINE_VERIFICATION.log:19-29` 离线 typecheck PASS、66 passed/4 skipped、全量 350 passed/159 skipped。

## 7. 敏感信息 / 调试日志 / 硬编码生产凭证 — PASS（附 NB-3）

- 静态扫描真实凭证模式（AKIA/ghp_/sk-/PRIVATE KEY/长 Bearer）在 `apps`、`packages`、`scripts`、`tests` 中无命中。
- `.env.example` 明示 "NO real secrets" 且均为 dev-only 占位；工作区无 `.env` 实体文件。
- 所有硬编码字面量均为测试夹具/占位且已标注：`vitest.config.ts:15` `vitest-only-…`、`test-db.config.test.ts:23-24` `…-not-a-real-credential`、`database.config.test.ts:14-15` `UNIT_TEST_…_NOT_A_SECRET`、`quote.service.test.ts:219` 等 `plaintext-access-token-value`。无生产凭证。
- 生产源码无 `console.*`；错误信封 `apps/api/src/common/all-exceptions.filter.ts:51` 仅含 code/message/requestId/retryable，不含 token/SQL/DSN。

---

## NON-BLOCKING FINDINGS

1. **NB-1**：初始 Quote Access lookup（`buyer-checkout.service.ts:163-167`）在 `withTenant` 事务外，仅用于取得 tenant_id；事务内 CONSUME 校验由冻结 finalize 完成。不构成绕过，但若要求“Quote Access 校验全程在单一事务内”需注意此边界。
2. **NB-2**：同一 PROCEED 请求内 `buildFingerprint` 计算两次（`:196` 和 `:259`），期间仅有只读 `succeededByQuote` 查询（`:232-243`），结果一致；仅轻微冗余。
3. **NB-3**：复审时 `buyer-checkout.runtime.integration.test.ts:292` 存在条件诊断 `console.log('RT_CHECKOUT_FIRST_BODY', ...)`，仅在错误信封时触发且无 token。该测试诊断日志已在收尾时移除，最终 `RT_INDEPENDENT_REVIEW.py` 的 `NO_TEST_DIAGNOSTIC_BODY_LOG` 为 PASS；生产源码 `GCOS_RT_DEBUG` 已完全移除。

---

## 结论

未发现任何阻断项，7 项全部通过。最终判定：

```text
INDEPENDENT REVIEW: PASS WITH NON-BLOCKING FINDINGS
RUNTIME ACCEPTANCE: PASS WITH NON-BLOCKING FINDINGS
COMMERCIAL RELEASE: NOT READY
```
