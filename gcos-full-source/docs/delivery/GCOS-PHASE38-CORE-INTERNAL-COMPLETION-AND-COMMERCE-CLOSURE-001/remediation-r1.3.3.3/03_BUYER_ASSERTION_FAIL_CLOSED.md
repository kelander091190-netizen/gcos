# R1.3.3.3 — Buyer Assertion 密钥缺失 Fail Closed

## 1. 真实缺陷（本轮修复）

上一轮 `apps/api/src/ops/persistence/ops-context.ts` 的 `applyBuyerAssertionContext` 用
`const key = tryBuyerAssertionSecret(); if (key) { ...设置 assertion... }` 包裹——
密钥缺失时**静默跳过** assertion 设置。虽然数据库端 0077 会 fail closed（无签名→NULL），
但违反应用层 fail-closed 要求：可能被误当匿名买家、或退化为裸 `app.user_id` GUC。

## 2. 修复（源码实测）

`applyBuyerAssertionContext` 改为：

```ts
if (!/^guest_[0-9A-HJKMNP-TV-Z]{26}$/.test(buyerRef)) {
  throw new Error('OPS_CONTEXT_BUYER_INVALID');
}
const key = buyerAssertionSecretFromEnv();   // 缺失/空/格式错误 → throw BUYER_ASSERTION_SECRET_INVALID
const assertion = issueBuyerAssertion(buyerRef, key);
await client.query(`SELECT set_config($1, $2, true)`, [BUYER_REF_GUC, buyerRef]);
await client.query(`SELECT set_config('app.user_id', $1, true)`, [buyerRef]); // 仅 transport，非身份源
await client.query(`SELECT set_config($1, $2, true)`, [BUYER_ASSERTION_GUC, assertion]);
```

`buyerAssertionSecretFromEnv()` 校验：`env` 存在、hex 格式、长度恰为 32 字节，
任一不满足抛 `BUYER_ASSERTION_SECRET_INVALID`（错误可监控，不含密钥材料）。
密钥在写任何 GUC **之前**解析——不存在静默跳过、不退化裸 GUC、不当匿名、不信任客户端 buyerRef。

## 3. fail-closed 测试（7/7 PASS）

`evidence/ops_context_fail_closed.log` 覆盖：
1. FC-01 正常密钥 → 写入 buyer_ref + buyer_assertion + app.user_id transport，签名格式正确。
2. FC-02 缺失密钥 → 抛 `BUYER_ASSERTION_SECRET_INVALID`，零 GUC 写入。
3. FC-03 空密钥 → 同上 fail closed。
4. FC-04 错误格式密钥 → 同上 fail closed。
5. FC-05 无效 buyerRef → 抛 `OPS_CONTEXT_BUYER_INVALID`。
6. FC-06 错误信息不含密钥材料。
7. FC-07 未写入裸 app.user_id 作为身份源（仅 transport，且伴随有效签名）。

## 4. 兼容性

修复后重跑 R1.3.3.2 买家攻击测试 `evidence/buyer_assertion_regression_r1_3_3_3.log`：
**14/14 PASS**——fail-closed 未破坏合法买家/平台/商户路径（vitest 已默认注入测试密钥）。

## 5. 生产配置要求

生产必须配置 `GCOS_BUYER_ASSERTION_SECRET`（32 字节 hex），否则所有买家身份路径 fail closed
（见 `12_KNOWN_GAPS.md`、`PRODUCTION_READINESS = NOT_READY`）。

**BUYER_ASSERTION_FAIL_CLOSED：PASS**
