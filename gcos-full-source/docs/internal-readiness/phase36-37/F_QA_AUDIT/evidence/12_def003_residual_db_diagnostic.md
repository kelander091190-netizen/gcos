# DEF-003 残留在库诊断（只读，不改测试/夹具/源码）

UTC: 2026-12-13T15:42Z
AUDITOR: qa-lead
背景：backend-lead 需要 400 的 error.code 定性。原失败日志 11 只记 status=400 未记 body；team-lead 禁止 QA 修改测试/断言。故改从失败测试留在 gcos_buyer_rt_006 的残留行做只读推断。

## 只读查询结果（gcos_buyer_rt_006 @ gcos-mvp05-s2-pg16-test:55432）
- `checkout_attempt` 全表仅 2 行，均 status=pending、error_code 空：
  - `rt:pending:key`（15:37:32，来自通过的 PENDING_RECOVERY 负向测试，属预期遗留）
  - 一行 12-10 历史行
- 失败的正向测试键 `rt:first:key` / `rt:concurrent:b` **没有**留下 checkout_attempt 行。
- 15:37:00 之后 `customer_order` 新增 0 行。

## 推断（供 backend-lead 验证，非最终定性）
1. 正向 checkout 在创建 checkout_attempt **之前**就返回 400；候选前置校验：loadTrustedLines（price/file 校验）、quote/cart 一致性、buildFingerprint、guard 校验。
2. 这与负向 2 项通过不矛盾：负向项在更早的 version/state 校验点就被拒（409），未走到 attempt 创建。
3. error_code 未落库（attempt 行都没建），只能从 response body 取得 → 需 backend-lead 按其方案只读复刻请求抓 `response.text()`。QA 已提供完整 env（见发往 backend-lead 的复现命令消息）。

## QA 边界声明
- 未修改任何测试、夹具、断言、生产源码（遵 team-lead 指示）。
- 保留 11_buyer_runtime_postfix_correctdb.log 的 2 failed 原始证据不改。
