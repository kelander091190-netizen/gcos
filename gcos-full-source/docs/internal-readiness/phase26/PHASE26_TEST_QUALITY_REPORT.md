# 模块 H：测试质量与门禁修复

## 修复内容

`cart.postgres.integration.test.ts` 原先硬编码 `expect(database).toBe('gcos_mvp05_s2_test')`，在授权的全量隔离库 `gcos_full_mig_verify_008` 上导致整个测试文件 FAIL，尽管测试逻辑本身不是失败。

修复方式：断言 `ALLOWED_TEST_DB_NAMES.has(database)` 且校验冻结常量仍为原值。没有删除测试、没有无条件跳过、没有屏蔽错误。

## 最终统计

```text
API vitest full:
  Test Files: 152 passed | 6 skipped (158)
  Tests:      1135 passed | 0 failed | 97 skipped (1232)
  Collection Errors: 0
  Exit Code: 0

Web vitest:   1 file passed / 3 tests passed / 0 failed
API typecheck: PASS
Web typecheck: PASS
verify:baseline: PASS 21/21
verify:migration-ledger: PASS 54/54
```

skipped 97 项按既有登记：多为 MinIO/ClamAV、专用库、MFA 等环境/授权阻断；本轮未把它们改写成无条件跳过。

早期一次全量运行出现 8 个失败，根因是为浏览器验收临时写入隔离库的 `PLATFORM_OWNER` 夹具与 owner-bootstrap 测试冲突；移除夹具后复跑为 0 failed。夹具与正式实现严格区分。

原始日志：`API_TESTS.log`、`PHASE26_TARGETED_TESTS.log`、`GATES.log`。
