# GCOS-MVP05-PAYMENT-EVENT-PERSISTENCE-PG16-RUNTIME-VALIDATION-001 — 最终集中报告

任务状态：`FOUNDER APPROVED — ISOLATED PG16 RUNTIME VALIDATION`
执行类型：专用隔离 PostgreSQL 16 运行态验证，不是源码实现任务，不是生产发布。
目标数据库：`gcos_mvp05_rt_down_test`
执行容器：`gcos-mvp05-s2-pg16-test`（`postgres:16.6`，`127.0.0.1:55432 -> 5432/tcp`）
总体结论：**FAIL — 1 个 P0 运行态阻断发现 PAY-EI-001；其余生命周期、结构、安全与故障注入项通过。**

---

## 1. 执行摘要

| 领域 | 结论 | 说明 |
|---|---|---|
| 隔离库身份 | PASS | `server_version=16.6`，`db=gcos_mvp05_rt_down_test`，`user=gcos_test_admin`；容器、镜像、端口绑定已核验 |
| 执行前 SHA / 冻结边界 | PASS | 冻结 registry 48/48 mismatch 0；0023 Up/Down、账本控制文件、PAY-SM 及支付冻结源码 SHA 与前置清单一致 |
| Migration 0023 Up | PASS | 通过 V2 Ledger 正式函数记录，attempt 37 `SUCCEEDED` |
| Migration 0023 Down fail-closed | PASS | attempt 38 因非空证据表正式记录 `FAILED` / `ROLLED_BACK` / `55000`，未删除证据，当前仍为 UP |
| Schema / constraints / indexes | PASS | 10 张表、全部约束、索引、部分唯一索引均存在 |
| RLS / 租户隔离 | PASS | 10 张表 `ENABLE + FORCE`；跨租户读、写、同 `external_event_id` 均 fail-closed |
| DEFINER / ACL | PASS | 11 个新增 PAY-EI DEFINER owner、ACL、`search_path` 正确；原有 27/21 基线未漂移 |
| DEF-27 / DEF-30 冻结脚本 | EXPECTED DEVIATION | 前置 DEF-27 PASS、DEF-30 因 0020 未在该库 lifecycle-applied 而不适用；0023 后计数由 27 变 38 是 +11 个 PAY-EI 函数的预期结果，独立 PAY-EI 验收 PASS |
| PAY-EI 集成与故障测试 | **FAIL** | 11 项通过，1 项失败：真实重复投递路径命中 `provider_event_inbox_pkey`，adapter 仅分类 `provider_event_inbox_l1_uq` |
| 并发统一锁序 | PASS | `operation_control -> operation_attempt`，等待方阻塞约 1.5s，无死锁 |
| 生产 / 真实 Provider | 未触碰 | 未连接生产、真实 Provider、真实密钥、真实资金、退款或结算 |

---

## 2. 授权与执行边界

创始人聊天批准已登记于 `FOUNDER_APPROVAL_REGISTRATION.md`：

```text
FOUNDER APPROVED — ISOLATED PG16 RUNTIME VALIDATION
FOUNDER APPROVAL: RECEIVED VIA CHAT
FORMAL SIGNATURE: NOT REQUESTED
UNIQUE TARGET DATABASE: gcos_mvp05_rt_down_test
```

严格保持以下边界：

- 只使用专用隔离 PG16 测试库。
- 不修改冻结 Migration 0001–0022。
- 不修改 V2 ledger control SQL 或 baseline extension。
- 不手工改写 ledger 状态；所有生命周期通过 `gcos_migration_*_v2` 正式函数记录。
- 不为通过 Down 而删除任何证据。
- 不连接生产、真实 Provider、真实资金、退款或结算。
- 不将隔离 PG16 PASS 表述为生产就绪或商业发布批准。

---

## 3. 前置核验

### 3.1 容器与数据库身份

证据：`DB_IDENTITY_PRECHECK.log`

```text
container=gcos-mvp05-s2-pg16-test
image=postgres:16.6 port_bindings={"5432/tcp":[{"HostIp":"127.0.0.1","HostPort":"55432"}]}
databases=gcos_mvp05_rt_down_test,gcos_mvp05_rt_test,gcos_mvp05_s2_test,postgres
server_version=16.6 (Debian 16.6-1.pgdg120+1) db=gcos_mvp05_rt_down_test user=gcos_test_admin
```

### 3.2 SHA 与冻结文件

证据：`PRECHECK_SHA.log`、`FINAL_FROZEN_SHA.log`、`FINAL_SOURCE_SHA_CHECK.log`

- 冻结 registry：48 rows，mismatch 0。
- 0023 Up / Down、V2 ledger control、baseline extension、PAY-SM reducer、`payment.ts`、`webhook.ts`、`amount.ts`、`order.service.ts` 全部与前置 SHA 一致。
- 源码交付 manifest：17/17 `OK`。

### 3.3 执行前逻辑备份

证据：`PRE_0023_BACKUP.dump`、`PRE_0023_BACKUP.sha256`、`PRE_0023_BACKUP_LIST.txt`

```text
SHA256: 5292a6dee191f5749c82d799a7d446cd94998bc6ab81040f3b770a0cb42d468a
pg_restore -l: PASS（509 行目录）
```

### 3.4 0023 Registry 扩展

证据：`0023_REGISTRY_EXTENSION_V2.sql`、`0023_REGISTRY_EXTENSION.log`

通过受控 SQL 函数新增 0023 UP/DOWN 两行，registry 从 48 增至 50。冻结 successor control SQL 未改。

---

## 4. Migration Ledger 生命周期

执行入口：`pay_ei_0023_ledger_executor.py`，通过正式 V2 函数：

```text
gcos_migration_attempt_begin_v2
gcos_migration_assert_attempt_allowed_v2
gcos_migration_mark_applied_v2
gcos_migration_attempt_finish_v2
```

### 4.1 Up

证据：`0023_UP_LEDGER.log`

```json
{
  "direction": "UP",
  "attempt_id": 37,
  "file_sha256": "7aee7f8f390eb80668e1665af984c4fe87978f95474cecfc62b0877d75268ee8",
  "status": "APPLIED_RECORDED"
}
```

### 4.2 Down fail-closed

证据：`PRE_DOWN_EVIDENCE_COUNTS.log`、`0023_DOWN_FAIL_CLOSED_LEDGER.log`、`POST_DOWN_STATE.log`

执行前证据表：

```text
event_conflict_record          | 1
payment_state_transition_audit | 1
provider_event_inbox           | 1
recovery_audit                 | 1
```

Down 结果：

```json
{
  "direction": "DOWN",
  "attempt_id": 38,
  "status": "FAILED_RECORDED",
  "sqlstate": "55000",
  "error": "PAY_EI_DOWN_EVENT_EVIDENCE_NOT_EMPTY"
}
```

执行后确认：

- current 仍为 `UP`，generation 1。
- attempt 37 `SUCCEEDED`，attempt 38 `FAILED` / `ROLLED_BACK`。
- applied 52，blocking attempts 0。
- 10 张 PAY-EI 表仍存在，4 张证据表行数未变。
- 未强制删除任何证据。

---

## 5. 运行态测试矩阵

### 5.1 结构与安全

证据：`PG16_SCHEMA_SECURITY_ASSERT.log`

```text
PAY_EI_SCHEMA_PASS: 10 required tables present
PAY_EI_CONSTRAINT_PASS: all expected constraints present
PAY_EI_INDEX_PASS: all expected indexes and partial unique index present
PAY_EI_RLS_PASS: 10 tables ENABLE+FORCE with tenant isolation policies
PAY_EI_DEFINER_PASS: 11 functions verified; original 27/21 baseline unchanged
PAY_EI_APPEND_ONLY_PASS: 4 invoker-rights guards and triggers present
PAY_EI_GRANT_PASS: least-privilege table ACLs verified
```

### 5.2 PAY-EI 集成与故障注入

证据：`PG16_PAY_EI_RUNTIME_TESTS.log`

| # | 场景 | 结果 |
|---|---|---|
| 1 | L1 重复投递 | **FAIL — PAY-EI-001**；结构唯一约束存在，但真实 adapter 路径命中 PK |
| 2 | DEC-003-1 EVENT_ID_CONFLICT | PASS；首次摘要保留，无 transition/fulfillment |
| 3 | 租户隔离与跨租户同 external_event_id | PASS；RLS 42501 + 全局 L1 23505 fail-closed |
| 4 | UNKNOWN / generation fencing / recovery audit | PASS；DB 侧持久化与恢复函数可见性通过 |
| 5 | Alert outbox lease / retry / dead-letter | PASS；stale generation 被拒绝 |
| 6 | Worker crash / T-reap / generation fencing | PASS；旧 generation 完成失败，新 generation 完成成功 |
| 7 | Append-only 审计 | PASS；4 张证据表的 UPDATE/DELETE 均被 trigger 拒绝 |

> 说明：COMMIT `UNKNOWN` 的真实提交失败注入属于源码层测试；本轮 PG16 验证的是 `UNKNOWN` 持久化、可见性、恢复审计和 generation fencing 的数据库支持，不宣称真实网络/进程崩溃下的 COMMIT 结果已在本轮复现。

### 5.3 并发统一锁序

证据：`PG16_CONCURRENCY_LOCK_ORDER.log`

```json
{
  "status": "PASS",
  "lock_order": "operation_control -> operation_attempt",
  "elapsed_seconds": { "holder": 1.5, "waiter": 1.5 },
  "errors": []
}
```

---

## 6. DEF-27 / DEF-30

| 时点 | 脚本 | 结果 | 解释 |
|---|---|---|---|
| 0023 Up 前 | `DEF27_PRE_0023.log` | PASS | 该库当前为 27/21 基线 |
| 0023 Up 前 | `DEF30_PRE_0023.log` | FAIL（不适用） | 0020 trust-anchor 未在此库 lifecycle-applied |
| 0023 Up 后 | `DEF27_POST_0023.log` | FAIL（预期计数变化） | 38 DEFINER = 原 27 + PAY-EI 11 |
| 0023 Up 后 | `DEF30_POST_0023.log` | FAIL（不适用） | trust-anchor 签名仍不存在，与 0023 无关 |
| 0023 Up 后 | `PG16_SCHEMA_SECURITY_ASSERT.log` | PASS | 独立验证 11 个新函数及原 27/21 未漂移 |

冻结脚本未修改、未放宽。新增函数需要独立验收脚本，已在结构安全断言中完成。

---

## 7. 阻断发现 PAY-EI-001

完整证据：`PG16_RUNTIME_FINDING_PAY_EI_001.md`

核心事实：

- adapter 使用确定性 `l1_key = provider + ':' + external_event_id`。
- `provider_event_inbox` 的 `l1_key` 是主键。
- 真实重复投递首先命中 `provider_event_inbox_pkey`。
- `classifyPgUniqueViolation()` 仅识别 `provider_event_inbox_l1_uq`，因此返回 `OTHER_23505` 并抛出。
- 结果：重复投递不能转为 `DUPLICATE`，冲突 payload 也不能转为 `EVENT_ID_CONFLICT`。

影响：破坏 PAY-EI 运行态幂等与 DEC-003-1 冲突隔离。源码层 Fake Pool 测试因直接模拟 `provider_event_inbox_l1_uq` 而未发现。

处理：本轮只做验证，不进行源码修复；需另行批准定向修复与复验。

---

## 8. SHA 对比

| 项目 | 结果 |
|---|---|
| 0023 Up / Down SHA 与 live registry | MATCH |
| 冻结 registry 48 行文件 SHA | 48/48 MATCH，0 mismatch |
| 冻结支付源码 5 文件 | MATCH |
| V2 ledger control + baseline extension | MATCH |
| 源码交付 manifest | 17/17 OK |

---

## 9. 证据索引

- `FOUNDER_APPROVAL_REGISTRATION.md`
- `PRECHECK_SHA.log`
- `DB_IDENTITY_PRECHECK.log`
- `PRE_0023_BACKUP.dump` / `.sha256` / `_LIST.txt`
- `0023_REGISTRY_EXTENSION_V2.sql` / `.log`
- `pay_ei_0023_ledger_executor.py`
- `0023_UP_LEDGER.log`
- `PG16_SCHEMA_SECURITY_ASSERT.sql` / `.log`
- `PG16_PAY_EI_RUNTIME_TESTS.sql` / `.log`
- `PG16_CONCURRENCY_LOCK_ORDER.py` / `.log`
- `DEF27_PRE_0023.log` / `DEF27_POST_0023.log`
- `DEF30_PRE_0023.log` / `DEF30_POST_0023.log`
- `PRE_DOWN_EVIDENCE_COUNTS.log`
- `0023_DOWN_FAIL_CLOSED_LEDGER.log`
- `POST_DOWN_STATE.log`
- `PG16_RUNTIME_FINDING_PAY_EI_001.md`
- `FINAL_FROZEN_SHA.log`
- `FINAL_SOURCE_SHA_CHECK.log`
- `FINAL_ACCEPTANCE_REPORT.md`
- `P0_BACKUP_CONFIG_SHORT.json`
- `P0_BACKUP_EXECUTION.log`
- `BACKUP_RESULT.md`

---

## 10. P0 备份

`P0_BACKUP_STATUS: PASS — GCOS_BACKUP_20261202_201536`

```text
non_destructive: true
file_count: 11144
total_bytes: 1135715070
zip_count: 22
crc: PASS
restore_sample: 12/12 PASS, 0 mismatches
missing_files: []
prune: PRUNE_SKIPPED, deleted: []
```

直接 `RUN_BACKUP.cmd` 首次因已知会话路径长度/竞态触发 `WinError 3`，未创建备份、未删除文件。随后使用同一备份程序的短路径稳定快照配置完成非破坏性备份；详见 `BACKUP_RESULT.md` 与 `P0_BACKUP_EXECUTION.log`。

---

## 11. 最终状态

```text
PG16 RUNTIME VALIDATION: FAIL — PAY-EI-001 blocking idempotency defect
MIGRATION LEDGER STATUS: 0023 UP CURRENT; DOWN fail-closed recorded as FAILED; 0 blocking attempts
DEF-27 / DEF-30: frozen scripts not applicable post-0023 by design; original 27/21 baseline unchanged; PAY-EI 11 DEFINER acceptance PASS
PAY-EI INTEGRATION STATUS: RUNTIME VALIDATION FAILED — IDEMPOTENCY CONSTRAINT CLASSIFICATION MISMATCH
COMMERCIAL RELEASE STATUS: NOT READY
```

本轮不授权、不声称、不隐含：

- 生产数据库执行；
- 真实 Provider / 真实资金 / 退款 / 结算；
- 生产就绪；
- 商业发布批准。
