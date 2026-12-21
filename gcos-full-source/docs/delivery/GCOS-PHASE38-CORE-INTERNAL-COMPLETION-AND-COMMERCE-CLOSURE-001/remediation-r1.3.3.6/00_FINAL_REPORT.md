# GCOS Phase38 R1.3.3.6 最终报告

任务：`GCOS-PHASE38-R1.3.3.6-WORKER-ACTUAL-EXECUTION-AND-LEAST-PRIVILEGE-FINAL-CLOSURE-001`

基线：`2638f2ce1c17786b02d049e661b086f667dbb3d3`（R1.3.3.5 最终 HEAD）  
main：`aeeb3afde795c2aa420bf9b8df99c031f2bffa6c`（未变）  
分支：`delivery/internal-closure-full-source-20261219`

## 1. 定位

本轮是 R1.3.3.5 的最终专项整改，关闭 ChatGPT 独立 GitHub 审计提出的两类缺口：

- P1-01：Worker 实际运行链、数据库身份、最小权限证据不足。R1.3.3.5 只证明 Worker 从真实 NestJS Module 装配，未调用 `runOnce()`，因此不能证明真实执行路径。
- P1-02：跨租户攻击测试前置条件不足。R1.3.3.5 WP-07 只断言返回零行，没有先证明目标租户 B 确实存在可读数据，结论可能 vacuous。

本轮不重新设计 Worker，不启动 Phase39/R1.4，不建 PR、不合并、不部署、不改 main、不执行生产迁移、不配置生产密钥、不接入真实支付/KYC Provider。

## 2. 实际发现并修复的真实问题

真实执行 Worker、而不是只装配 Worker 后，发现并修复了 4 类真实缺陷：

1. **SLA Worker 生产 SQL 缺陷**
   - `INSERT ... RETURNING` 引用了源 CTE 别名 `u`，PostgreSQL 报 `missing FROM-clause entry for table "u"`。
   - `ops_sla_event.id` 为 `CHAR(26)`，原 `EVENT_ID` 生成 32 字符，报 `value too long for type character(26)`。
   - 修复：`apps/api/src/ops/sla-worker.service.ts`，audit INSERT 改为 `aud AS (...) CTE`，事件 ID 改为 26 位 hex。

2. **FileScanWorker 连接池/权限缺陷**
   - 原实现用 `gcos_platform_app` 平台池同时做 definer claim 和租户表写入，但 `file_object` 仅授权 `gcos_app`，真实执行报 `permission denied for table file_object`。
   - 修复：`apps/api/src/files/file-scan.worker.ts` 增加可选 `DATABASE_POOL` app pool；平台池只调用 `gcos_file_scan_claim`，`withTenant()` 写入走 app pool；缺少 app pool 时 fail closed。

3. **租户断言签名校验缺陷（新增迁移 0079）**
   - 0075 的“constant-time”比较用 XOR 累加差异：`v_diff := v_diff # (a # b)`，不同字节对可以相互抵消。
   - 隔离 PG16 实测：错误 key 伪造 assertion **8/200 被接受**；修复后 **0/200 被接受**，真实 token 20/20 仍接受。
   - 修复：`infrastructure/db/0079_phase38_r1_3_6_tenant_assertion_constant_time_fix.sql`，差异改用加法累加，保留签名格式、TTL、membership 绑定、owner 与 grants。仅在隔离测试库应用，未执行生产迁移。

4. **测试 fixture 真实性问题**
   - 跨租户测试原先没有 membership，tenant B 自己的 assertion 也读不到自己的行；补充 `MERCHANT_OWNER` membership 后，CT-02 才真正证明不是全局 deny。
   - Worker 实际执行测试补齐 `incoming_version_id`、append-only 事件/attempt 保留策略、run-unique fixture 身份，避免用假前提制造 PASS。

## 3. P1-01 结论：Worker 实际运行链

新增 `phase38-r1-3-6-worker-runtime-execution.integration.test.ts`，8/8 PASS，真实调用生产 `runOnce()`/`tick()`：

- RE-01 FileScanWorker：claim 由 `gcos_platform_app` 执行，租户写入由 `gcos_app` 执行；文件最终 `available/clean`，二次扫描 claimed=0。
- RE-02 OutboxWorker：平台池 claim/完成，NOOP sink 真实投递，状态 `SENT`，二次运行 claimed=0。
- RE-03 SlaWorker：真实 due instance 进入 `BREACHED`，事务内平台 GUC 生效。
- RE-04 QuotaExpiryWorker：通过平台 definer 过期真实 reservation。
- RE-05 PaymentRecoveryWorker：真实 claim/complete worker_task，状态 `DONE`。
- RE-06 LedgerRecoveryWorker：纯分类器边界，无 DB pool。
- RE-07 所有捕获身份均为 `gcos_app` 或 `gcos_platform_app`，无 superuser 业务路径。
- RE-08 事务内身份 GUC 实证：平台池 `platform_ops_scope=1`、actor 正确；app 池 tenant assertion/tenant GUC 正确且无平台 scope。

外部服务边界：ClamAV/MinIO/S3 使用受控 stub，只证明 Worker 运行链，不声称真实外部服务行为。

## 4. P1-02 结论：跨租户前置条件真实性

新增 `phase38-r1-3-6-cross-tenant-precondition.integration.test.ts`，8/8 PASS：

- CT-00 admin 先创建 tenant A/B、真实 membership、tenant B 的 `quota_reservation`，并读回证明 victim row 存在。
- CT-01 tenant A 用自己的 signed assertion 读 tenant B：0 行。
- CT-02 tenant B 用自己的 signed assertion 读自己的行：1 行，证明 RLS 不是全局 deny。
- CT-03 裸伪造 GUC 无 assertion：0 行。
- CT-04 错误 key 伪造 assertion：0 行。
- CT-07 256 次错误 key 断言全部拒绝，关闭 0075 偶发误接受缺陷。
- CT-05 真实 token 接受、garbage 拒绝。
- CT-06 `gcos_platform_app` 对 `quota_reservation` 无 SELECT 权限。

## 5. 保留的已有能力

R1.3.3.5 的 24 项专项回归全部 PASS；API 全量 2363 PASS / 0 FAIL / 273 SKIP；Worker 26、Shared 81、Contracts 76、Web 344 全部 PASS。API/Worker build、API typecheck/lint、Shared/Contracts/Web typecheck 均为 EXIT 0。Web lint 0 error / 9 warning（既有未使用变量，非本轮引入）。

## 6. 最终 20 Gate

| # | Gate | 状态 |
|---|---|---|
| 1 | BASELINE_RECONCILIATION | PASS |
| 2 | UNCOMMITTED_CHANGES_PRESERVED | PASS |
| 3 | SAFETY_BACKUP_BOOTSTRAP | PASS（34932 files / 2420870239 bytes / key 66/66 / restore 35/35） |
| 4 | SAFETY_BACKUP_INDEPENDENT_VERIFY | PASS（9/9 checks true / bad=0 / duplicate=0） |
| 5 | NO_PRODUCTION_MIGRATION_DEPLOY | PASS |
| 6 | WORKER_REAL_EXECUTION | PASS |
| 7 | WORKER_IDENTITY_CAPTURE | PASS |
| 8 | WORKER_DB_ROLE_LEAST_PRIVILEGE | PASS |
| 9 | FILESCAN_POOL_SPLIT | PASS |
| 10 | SLA_REAL_BUG_FIX | PASS |
| 11 | OUTBOX_REAL_EXECUTION | PASS |
| 12 | QUOTA_EXPIRY_REAL_EXECUTION | PASS |
| 13 | PAYMENT_RECOVERY_REAL_EXECUTION | PASS |
| 14 | LEDGER_RECOVERY_BOUNDARY | PASS |
| 15 | CROSS_TENANT_PRECONDITION | PASS |
| 16 | ASSERTION_FORGERY_CLOSED | PASS |
| 17 | R135_REGRESSION | PASS |
| 18 | ENGINEERING_REGRESSION | PASS（Web build 沿用 R1.3.3.5 护栏阻断记录，未绕过护栏） |
| 19 | EVIDENCE_AND_GIT_DELIVERY | PASS（39/39 manifest 与 Git blob 一致；git ls-remote + GitHub connector 双通道核验） |
| 20 | READINESS_DECLARATION | NOT_READY |

## 7. 停止条件

完成内部可验证工作后推送当前 delivery 分支并停止，等待 ChatGPT 独立 GitHub 审计。不建 PR、不合并、不部署、不启动 Phase39/R1.4；main 不变。

**PRODUCTION_READINESS = NOT_READY**  
**DEPLOYMENT_READINESS = NOT_READY**
