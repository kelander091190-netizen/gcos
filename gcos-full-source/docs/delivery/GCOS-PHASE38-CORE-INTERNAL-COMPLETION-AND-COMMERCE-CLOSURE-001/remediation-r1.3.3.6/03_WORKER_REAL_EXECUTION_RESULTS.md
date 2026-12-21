# 03 Worker 真实执行结果

测试文件：`apps/api/src/unified/phase38-r1-3-6-worker-runtime-execution.integration.test.ts`  
结果：**8/8 PASS**。

| Case | 断言 | 结果 |
|---|---|---|
| RE-01 | FileScan claim 平台角色、写入 app 角色、文件 clean、二次幂等 | PASS |
| RE-02 | Outbox claim/投递/SENT、二次不重投 | PASS |
| RE-03 | SLA due instance BREACHED、平台身份 | PASS |
| RE-04 | QuotaExpiry 平台 definer 过期 reservation | PASS |
| RE-05 | PaymentRecovery 真实 task claim/complete | PASS |
| RE-06 | LedgerRecovery 无 DB pool，纯分类器 | PASS |
| RE-07 | 所有捕获身份均为真实应用角色 | PASS |
| RE-08 | 事务内平台/租户 GUC 真实生效 | PASS |

## 外部服务披露

- S3 为受控 stub，返回固定字节；ClamAV 使用 mock scanner。
- 因此本轮证明的是 Worker 内部真实运行链、DB 事务与权限边界，不声称真实 ClamAV/MinIO/S3 行为。
- 真实支付/KYC Provider 未接入。

## 修复前后对照

- 修复前：RE-01 `permission denied for table file_object`；RE-03 `missing FROM-clause entry for table "u"` 与 `value too long for type character(26)`。
- 修复后：8/8 PASS，且没有通过提升权限、绕过 RLS、超级用户调用或关闭护栏取得 PASS。

证据：`evidence/04_worker_runtime_execution.log`、`evidence/06_all_new_tests.log`。
