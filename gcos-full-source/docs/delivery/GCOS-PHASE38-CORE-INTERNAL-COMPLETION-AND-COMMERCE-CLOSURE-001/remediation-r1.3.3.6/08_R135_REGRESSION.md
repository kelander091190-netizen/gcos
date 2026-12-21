# 08 R1.3.3.5 专项回归

执行 R1.3.3.5 三个专项测试文件，结果：**24/24 PASS**。

| 套件 | 数量 | 结果 |
|---|---|---|
| `phase38-r1-3-5-worker-db-privilege.integration.test.ts` | 11 | PASS |
| `phase38-r1-3-5-worker-idempotency.integration.test.ts` | 5 | PASS |
| `phase38-r1-3-5-worker-runtime-module.integration.test.ts` | 8 | PASS |

重点回归：

- 全部 Worker DB 角色非 superuser、非 BYPASSRLS。
- 连接池身份与 Worker 声明一致。
- 平台 definer 函数仅平台角色可执行；pay-ei 函数仅 app 作用域。
- WP-07 伪造 GUC 跨租户为零行；WP-08 平台 GUC 伪造失败；WP-09 事务 GUC 不串池。
- Outbox CAS/fencing、失败释放与死信路径仍成立。
- 真实 Module 装配 8/8 仍成立，FileScanWorker 新增 app pool 未破坏 DI。

证据：`evidence/07_r135_regression.log`。
