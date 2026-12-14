# PIR004 新增测试报告

测试文件：`tests/credgen/test_publish_receipt_repair.py`

结果：24/24 PASS。完整日志：`NEW_24_TEST_RUN_PIR004.log`。全部使用 Fake Adapter、合成凭证与临时目录，未连接 PostgreSQL、未执行真实认证。

| 编号 | 测试 | 覆盖任务书要求 |
|---|---|---|
| 01 | intent 写入失败阻止发布 | intent 持久化失败不得调用 os.replace |
| 02 | 发布前已持久化 intent | 发布前 Journal/Evidence 均为 PUBLISH_INTENT |
| 03 | intent 后发布前崩溃可恢复 | 崩溃窗口 2、不重复发布 |
| 04 | 发布后 receipt 前崩溃可恢复 | 崩溃窗口 3、不重复发布 |
| 05 | receipt 临时文件写入失败 Fail-Closed | 崩溃窗口 4 |
| 06 | receipt 后 Journal 前崩溃可恢复 | 崩溃窗口 5 |
| 07 | Journal 后 Evidence 前崩溃可恢复 | 崩溃窗口 6 |
| 08 | 历史 P4 false Evidence Fail-Closed | 不使用方案 A 自动兼容 |
| 09 | 连续两次 resume 幂等 | 第 2 次拒绝且无发布/账本副作用 |
| 10 | 错误目标摘要拒绝 | 目标摘要不一致 |
| 11 | 目标外部替换拒绝 | 同路径外部替换 |
| 12 | receipt 缺失可补写 | 情况 2 |
| 13 | receipt 内容损坏拒绝 | receipt 损坏 |
| 14 | receipt 与 Journal 不匹配拒绝 | receipt/Journal 绑定 |
| 15 | receipt 与 Evidence 不匹配拒绝 | receipt/Evidence 绑定 |
| 16 | publish_nonce 不匹配拒绝 | nonce 一致性 |
| 17 | 不同 op 文件混用拒绝 | op 不一致 |
| 18 | 恢复不重复 COMMIT | commit_calls 仍为 1 |
| 19 | 恢复不重复发布 | 成功发布次数仍为 1 |
| 20 | 恢复不重复 precheck | auth_probe 与账本 precheck 均 1 |
| 21 | 恢复不重复 T-08 | 二次 resume 拒绝，账本不变 |
| 22 | A-16 attempt 状态 Fail-Closed | 账本约束不回退 |
| 23 | SEC-14 不泄露错误文本 | stderr 仅安全 SQLSTATE |
| 24 | 历史 published Evidence 无 PIR 拒绝 | 历史不兼容状态 Fail-Closed |

所有测试均执行真实函数、真实临时文件写入与真实账本状态转换；失败注入通过 mock 精确投放到 write_journal、publish_candidate、write_publish_receipt、rebind_recovery_evidence 四个边界，不使用静态文本匹配代替行为断言。
