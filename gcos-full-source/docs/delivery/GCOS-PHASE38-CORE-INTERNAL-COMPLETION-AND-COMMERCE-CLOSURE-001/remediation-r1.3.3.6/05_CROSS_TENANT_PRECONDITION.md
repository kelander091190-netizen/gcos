# 05 跨租户攻击测试前置条件

测试文件：`apps/api/src/unified/phase38-r1-3-6-cross-tenant-precondition.integration.test.ts`  
结果：**8/8 PASS**。

## 前置条件真实性

1. `migadmin` 受控测试角色创建 tenant A、tenant B 与两个 app_user。
2. 为两个 tenant 创建 `MERCHANT_OWNER` membership；这是 `gcos_trusted_tenant_id()` 绑定 signed principal 的必要条件。
3. 在 tenant B 创建真实 `quota_reservation` 行。
4. CT-00 admin 读回该行，确认 victim row 存在且可读。

只有完成上述前置条件后，才执行攻击断言：

- tenant A 自己的 signed assertion 读 tenant B：0 行；
- tenant B 自己的 signed assertion 读自己的行：1 行；
- 裸 GUC 无 assertion：0 行；
- 错误 key assertion：0 行；
- 256 次错误 key 断言全部拒绝；
- 真实 token 接受、garbage 拒绝；
- 平台角色无 `quota_reservation` SELECT 权限。

## 与 R1.3.3.5 WP-07 的区别

WP-07 只设置伪造 GUC 并断言 0 行，不能排除 victim row 不存在导致的 vacuous pass。本轮先由 admin 证明 victim row 存在，再由 tenant B 证明自身可读，最后才断言 tenant A 不可读，因此零行结论有真实前提。

证据：`evidence/05_cross_tenant_precondition.log`、`evidence/06_all_new_tests.log`、`evidence/19_assertion_probe_before.log`、`evidence/20_assertion_probe_after.log`。
