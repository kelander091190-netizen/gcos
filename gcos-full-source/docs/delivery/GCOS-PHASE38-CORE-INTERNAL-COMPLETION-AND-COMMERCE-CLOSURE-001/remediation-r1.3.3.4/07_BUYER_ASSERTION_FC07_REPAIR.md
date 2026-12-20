# 07 Buyer Assertion FC-07 修复

## 原缺陷

原 FC-07 使用无效 `buyerRef`（`bad-ref`），在读取密钥前被 `OPS_CONTEXT_BUYER_INVALID` 短路，因此没有进入 `BUYER_ASSERTION_SECRET` 错误分支，无法证明密钥材料错误时是否泄露敏感信息。

## 修复

文件：`apps/api/src/ops/persistence/ops-context-fail-closed.test.ts`

测试重写为 FC-01–FC-10，FC-07 现在使用：

- 有效 buyerRef；
- 64 字符但非 hex 的 secret；
- 断言精确错误 `BUYER_ASSERTION_SECRET_INVALID`；
- 断言 `client.calls.length === 0`，即密钥错误发生在任何 GUC 写入之前；
- 断言错误字符串和日志不包含 secret 原文。

## 覆盖范围

1. secret 缺失。
2. secret 为空。
3. secret 长度错误。
4. secret 非 hex。
5. 正确 secret 时正常生成 assertion。
6. 错误日志不泄露 secret。
7. 错误响应不泄露 secret。
8. 不退化为裸 `app.user_id`。
9. 不退化为匿名身份。
10. 不接受客户端提供的 buyerRef 替代可信主体。

## 结果

该组测试与 P1-01 相关测试共 3 个文件、25 项，在此前定向回归中全部通过；本轮完整回归结果见 `09_root_full_test.log` 与最终报告。
