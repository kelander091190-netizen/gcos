# R2 Implementation Authorization Request — GCOS-MVP05-REFUND-LIFECYCLE-R2-PG16-PERSISTENCE-AND-RUNTIME-001

生成时间：2026-12-03  
文档性质：**实施授权请求（未获批）**。  
当前状态：

```text
R2 DESIGN PREPARATION: COMPLETE
R2 IMPLEMENTATION AUTHORIZATION: PENDING
DATABASE / SQL / MIGRATION EXECUTION: NOT AUTHORIZED
PROVIDER / REAL FUNDS: NOT AUTHORIZED
PRODUCTION: NOT AUTHORIZED
```

本文件不是授权书。只有在创始人明确书面批准后，R2 实施才能启动。

---

## 1. 前置基线

- R1 已通过正式验收：源码、构建、API 回归、冻结边界均 PASS。
- G0 已完成 ADR-REF-010 SIGNED 归档。
- DR-REF-001…013 已 APPROVED，但“决策批准 ≠ 实施授权”。
- R2 设计准备已完成，冻结基线 SHA 与 0025 文件缺席状态已核验。
- 权威 V2 控制源仍只注册 0001–0022；0023/0024 仅隔离 extension 注册；0025 未创建。

---

## 2. 请求授权范围

### 2.1 允许：源码实施（隔离、不接真实资金）

1. 新增 PostgreSQL Refund Repository 实现文件：
   - `apps/api/src/refund/adapters/postgres-refund.repository.ts`
   - `apps/api/src/refund/adapters/postgres-entitlement-revocation.adapter.ts`
2. 新增 R2 定向测试与 PG16 集成测试文件。
3. 允许为接线目的修改：
   - `apps/api/src/refund/refund.module.ts`
   - `apps/api/src/app.module.ts`（仅当 DI 绑定必须）
4. 不得修改 R1 已验收业务语义文件：
   - `refund.service.ts`
   - `refund.state-machine.ts`
   - `refund.evidence.ts`
   - `refund.types.ts`
   - `refund.ports.ts`
   - `financial-ledger/**` 冻结业务语义
   - `packages/contracts/**` 冻结语义

### 2.2 允许：Migration 源码创建

授权后创建：

```text
infrastructure/db/0025_refund_lifecycle.sql
infrastructure/db/0025_refund_lifecycle.down.sql
```

以及隔离用非权威注册 extension：

```text
docs/recovery/post-zip-history/GCOS_MVP05_REFUND_LIFECYCLE_R2_PG16_PERSISTENCE_AND_RUNTIME_001/0025_REGISTRY_EXTENSION_V2.sql
```

约束：

- Up 幂等。
- Down 非空 fail-closed。
- step_order 27。
- 不修改 0001–0024。
- 不修改冻结 V2 控制源或 baseline extension。

### 2.3 允许：隔离 PG16 数据库操作

仅在创始人明确指定目标数据库名后允许：

1. 建立数据库连接并断言：
   - `current_database()` 等于授权目标；
   - session/user 身份符合授权；
   - 目标不是生产、不是模板、不是历史 DOWN 库。
2. 执行 Migration 0025 Up / Down 生命周期。
3. 执行 0025 registry extension（非权威，step_order 27）。
4. 创建 0025 专用角色：
   - `gcos_refund_owner`
   - `gcos_refund_platform_reader`
   - `gcos_refund_platform_app`
   - 可选 worker 角色（需在授权书中列明）
5. 创建 RLS 策略、DEFINER 函数、append-only 触发器、索引。
6. 执行授权范围内的 GRANT / REVOKE。
7. 运行 102 项 PG16 测试矩阵。
8. 创建隔离测试库逻辑备份并做恢复抽样。
9. 归档运行态证据、SHA 清单、最终报告。

### 2.4 允许：Mock 与账务

- 仅 Mock Refund Adapter。
- Mock 结果必须明示 `is_mock_refund=true`。
- 允许调用 0024 受控账务函数在隔离库产生 observation 或 v1 合规 journal。
- 允许读取/对账 `financial_reversal_state`。

---

## 3. 明确禁止

即使本请求获批，以下仍需单独授权或永久禁止：

1. 真实 Provider 接入。
2. 真实资金、真实退款、结算、Payout。
3. 生产数据库连接或生产数据读写。
4. 修改权威 V2 Migration 控制源、baseline extension、0001–0024。
5. 把 0023/0024/0025 写入权威 seed。
6. 修改 PAY-SM / PAY-EI 冻结语义。
7. 增加商户审批端点。
8. 自动重试 UNKNOWN、自动冲回、自动撤销权限。
9. 宣称已下载文件被远程收回。
10. 宣称 presigned URL 立即失效。
11. 修改历史报告或冻结 SHA 证据以掩盖状态。
12. 使用 `psycopg2 password=...` 明文或 `APP_DB_PASSWORD` 以外的凭证键。
13. 循环解锁、`pg_terminate_backend`、代他人解锁、无界锁。
14. 非破坏性备份 prune 或删除旧备份。

---

## 4. 需要创始人明确填写的授权项

| 项 | 需要明确 |
|---|---|
| A. 阶段授权 | 是否批准启动 R2 实施、Migration 0025 源码创建、隔离 PG16 执行 |
| B. 目标数据库 | 精确数据库名；未指定则不得连接 |
| C. 角色创建 | 是否批准创建 `gcos_refund_owner` / platform reader / platform app / worker |
| D. RLS/ACL | 是否批准在隔离库创建 RLS 策略、GRANT/REVOKE |
| E. 接线修改 | 是否批准修改 `refund.module.ts` / `app.module.ts` 的 DI 接线 |
| F. 0024 调用 | 是否批准在隔离库调用 0024 posting / reversal state 函数 |
| G. Backup | 是否批准隔离库逻辑备份与恢复到新隔离库 |
| H. 真实 Provider | 默认 **NO**；如需改变必须单独授权 |
| I. 生产 | 默认 **NO**；本请求不包含生产 |

建议创始人书面回复格式：

```text
APPROVE R2 IMPLEMENTATION WITH SCOPE A/B/C/D/E/F/G:
TARGET DATABASE = <精确库名>
REAL PROVIDER = NO
REAL FUNDS = NO
PRODUCTION = NO
```

若任一项未明确，保持：

```text
R2 IMPLEMENTATION AUTHORIZATION: PENDING
```

---

## 5. 交付与停止条件

实施完成后应提交：

1. `MIGRATION_0025_LIFECYCLE.json`
2. `REFUND_PG16_TEST_RESULTS.json`
3. `REGISTRY_STATE_AFTER.json`
4. `FINAL_RUNTIME_STATE.json`
5. `BACKUP_RECOVERY_VERIFY.json`
6. `FROZEN_SHA_AFTER_R2.log`
7. `SHA256_MANIFEST_R2_IMPLEMENTATION.txt`
8. R2 最终验收报告
9. P0 非破坏备份记录

停止条件：

- 任一冻结 SHA 不匹配。
- 目标库身份不符。
- 0025 Up/Down 任一 P0 失败。
- 非空 Down 未 fail-closed。
- 备份或恢复验证失败。
- 发现真实资金/生产路径。
- 权威注册治理被绕过。

---

## 6. 授权请求结论

```text
R2 DESIGN PREPARATION: COMPLETE
R2 IMPLEMENTATION AUTHORIZATION: PENDING
DATABASE / SQL / MIGRATION EXECUTION: NOT AUTHORIZED
PROVIDER / REAL FUNDS: NOT AUTHORIZED
PRODUCTION: NOT AUTHORIZED
```

本轮提交设计包后停止，等待创始人书面授权。
