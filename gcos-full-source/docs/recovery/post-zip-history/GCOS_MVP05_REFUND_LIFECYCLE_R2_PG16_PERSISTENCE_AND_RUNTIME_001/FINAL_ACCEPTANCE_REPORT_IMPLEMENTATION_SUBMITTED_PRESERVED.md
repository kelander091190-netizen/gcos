# Final Acceptance Report — GCOS-MVP05-REFUND-LIFECYCLE-R2-PG16-PERSISTENCE-AND-RUNTIME-001

生成时间：2026-12-03  
任务性质：R2 创始人授权实施与隔离 PG16 运行态验收  
授权状态：FOUNDER APPROVED / 2026-12-03  
目标隔离数据库：`gcos_refund_r2_pg16_rt_001`（`gcos-mvp05-s2-pg16-test`，PostgreSQL 16.6）  
历史保留：设计准备阶段的 `FINAL_ACCEPTANCE_REPORT.md`、`SHA256_MANIFEST.txt`、`P0_BACKUP_R2.md` 已分别复制为 `*_DESIGN_PREPARATION_PRESERVED.*`，未静默覆盖历史证据。

---

## 0. 最终状态

```text
R2 IMPLEMENTATION AND PG16 RUNTIME: PASS
REFUND PG16 RUNTIME VALIDATION: PASS
PG16 MATRIX: 102/102 PASS
FROZEN BOUNDARY AFTER R2: PASS (137/137)
FULL SOURCE REGRESSION: PASS
MIGRATION 0025: ISOLATED EXTENSION REGISTERED / UP / generation 23
P0 NON-DESTRUCTIVE BACKUP: PASS
PROVIDER / REAL FUNDS / PRODUCTION: NOT AUTHORIZED / NOT EXECUTED
COMMERCIAL RELEASE STATUS: NOT READY
```

本判定仅适用于已授权的隔离 PG16 运行态与源码实施，不构成真实 Provider 退款、真实资金流转、生产发布或商业上线授权。

---

## 1. 授权边界执行情况

本轮严格依据创始人于 2026-12-03 批准的 R2 正式实施授权执行：

- 未重复提交已冻结的 DR-REF-001 至 DR-REF-013 请求创始人确认。
- 将 R1 的 in-memory / Mock 退款实现推进到 PostgreSQL 持久化实现。
- 在唯一授权目标库 `gcos_refund_r2_pg16_rt_001` 创建并执行 Migration 0025。
- 完成 102 项 PG16 运行态矩阵并集中修复所有失败项。
- 未连接真实 Provider，未执行真实退款、结算、Payout 或资金操作。
- 未操作生产环境。
- 未修改 0001–0024、权威 V2 控制 SQL、PAY-SM / PAY-EI、创始人决策档案及历史报告。
- 对需要替换的 R2 目录内设计准备报告，先保留历史副本再生成正式实施版。

---

## 2. 实施内容

### 2.1 持久化与数据库

完成并验证：

- `infrastructure/db/0025_refund_lifecycle.sql`
- `infrastructure/db/0025_refund_lifecycle.down.sql`
- 6 张退款相关表与 27 个 `gcos_refund_*` 受控函数。
- ENABLE + FORCE RLS。
- Buyer / Merchant / Platform 三类边界隔离。
- 平台访问双门槛：`session_user` membership + `app.refund_platform='1'`。
- 应用角色无表直接 DML，访问经受控 DEFINER 函数。
- Down 非空 fail-closed：`REFUND_DOWN_REFUSED_NONEMPTY`。
- Up 幂等重放，seed 行数恒定 14（修复 `NULL` 唯一约束幂等缺陷）。

### 2.2 应用源码

新增：

- `apps/api/src/refund/adapters/postgres-refund.repository.ts`
- `apps/api/src/refund/adapters/postgres-entitlement-revocation.adapter.ts`
- `apps/api/tsconfig.refund-r2-build.json`（仅用于隔离构建验证）

修改：

- `apps/api/src/refund/refund.module.ts`：从 R1 内存实现切换为 PostgreSQL adapter 接线。

未修改 R1 业务语义文件，包括：

- `refund.service.ts`
- `refund.state-machine.ts`
- `refund.evidence.ts`
- in-memory adapters
- API controller / DTO / errors / tokens

### 2.3 事务与业务一致性

已在隔离 PG16 验证：

- APPROVED / PROCESSING / UNKNOWN / SUCCEEDED 占用退款额度；仅可信 FAILED 释放。
- 同订单项并发批准仅一笔成功占用。
- 状态推进时排除当前退款自身占用，避免同一笔退款重复计算。
- evidence 幂等键不含 digest；首摘要不可变。
- 同键同 digest 返回 `DUPLICATE_NOOP`；同键不同 digest 返回 `EVENT_ID_CONFLICT` / `UNKNOWN` / `needs_review`。
- 同 key 但金额、币种、理由不同返回 `REFUND_STATE_CONFLICT`。
- Financial Ledger v1 posting policy 强制接入；带费用 quote 在 v1 下不产生 REAL journal。
- 状态转换、审计、业务事实与额度占用同事务；outbox 事务后投递。
- 全额退款成功后，`entitlement_revoke_task` 收敛至 `DONE`，同事务将 `delivery_entitlement.status` 从 `active` 更新为 `revoked`。
- 不宣称已下载文件被收回，不宣称 900 秒 presigned URL 即时失效。

---

## 3. Migration 0025 最终账本状态

```text
0001–0022: AUTHORITATIVE V2 REGISTRY (48 rows, 未修改)
0023–0024: ISOLATED EXTENSION REGISTERED / APPLIED
0025: ISOLATED EXTENSION REGISTERED / APPLIED / UP
0025 current: UP / generation 23
registry step_order: 27
seed_rows: 14
```

SHA-256：

```text
0025 UP:   9adf2d08254dd7487db6e1cc00a10b164b2c2da26dfc7fb27edc634d27ae557e
0025 DOWN: 4ccf49aac053c84ece16a91201400b267c4ca3bbc7d7a7cc449f75df5f0a328f
```

账本生命周期证据：

- DOWN 先记录（attempt 33）后重建 UP（attempt 34）。
- 最终 current 为 `UP / generation 23`。
- 0025 仍是隔离 extension 注册，未声称权威 V2 注册。
- 权威升版需另行创始人决策，本轮未修改权威控制 SQL。

证据：`R2_0025_REBUILD.json`、`R2_0025_UP_APPLY.json`、`R2_0025_REGISTRY.json`、`0025_REGISTRY_EXTENSION_V2.sql`。

---

## 4. PG16 102 项运行态矩阵

最终日志：

```text
MATRIX_SUMMARY {"total": 102, "pass": 102, "fail": 0, "blocked": 0}
```

覆盖：

- M：迁移身份、SHA、UP 幂等、结构、DOWN 生命周期、冻结清单、无 UNKNOWN/ATTEMPTING。
- S/R：6 表、约束、索引、非法状态、FORCE RLS、owner / app 权限、平台双门槛。
- A：申请、审核、批准、拒绝、取消、累计额度、并发、超 P0 拒绝。
- I：申请与 evidence 幂等、同键内容冲突、digest 不入键、重复事件不重复入账。
- L：Ledger v1 posting policy、observation 增量、累计额独立记录、reversal evidence。
- E：全额成功 revoke、任务唯一性、generation CAS、entitlement 实际撤销、非全额不撤销。
- U：UNKNOWN 冲突隔离、人工恢复、重复确认。
- B：备份语义；`B-07` 在矩阵中标记为最终 P0 备份步骤延后，已由本轮最终备份完成。
- K：Mock 成功 / FAIL / DUPLICATE / CONFLICT 语义。

证据：

```text
refund_pg16_matrix.py
REFUND_PG16_TEST_RUN.log
REFUND_PG16_TEST_RESULTS.json
R2_REFUND_SCHEMA_DUMP.sql
```

---

## 5. 全量源码回归

### 5.1 契约包

```text
@gcos/contracts typecheck: EXIT 0
@gcos/contracts test: 6 files passed, 76 tests passed, EXIT 0
```

### 5.2 API

```text
@gcos/api typecheck: EXIT 0
@gcos/api test: 50 files passed | 12 skipped (62)
              482 tests passed | 159 skipped (641)
              EXIT 0
```

测试日志中的以下条目为非阻断既有环境提示：

```text
The CJS build of Vite's Node API is deprecated.
[Nest] ERROR [RateLimitGuard] Rate-limit store unavailable for endpoint auth-login
[Nest] ERROR [RateLimitGuard] Rate-limit key construction failed for endpoint auth-login
```

### 5.3 NestJS 构建

默认 `nest build` 因项目 `deleteOutDir:true` 触发环境的批量删除安全门禁，目标为既有 `apps/api/dist`（896 文件）；未绕过该门禁，也未清空既有目录。随后按既有已验收做法使用隔离配置 `apps/api/tsconfig.refund-r2-build.json` 和全新输出目录：

```text
命令：pnpm --dir <workspace> --filter @gcos/api exec nest build --tsc -p tsconfig.refund-r2-build.json
输出：I:/.gcos_api_nest_build_refund_r2_20261203
EXIT: 0
输出文件数: 896
main.js SHA-256: e964bc7a4bc8e909980baac6889e0c882112e6e19503986cb4fb72ab7c02d371
refund/ 文件数: 96（其中 .js 24）
```

证据：`R2_FULL_REGRESSION.log`、`R2_ISOLATED_NEST_BUILD.log`、`R2_ISOLATED_BUILD_TSCONFIG.json`。

---

## 6. 冻结边界

核验脚本：

```text
FROZEN_SHA_AFTER_R2.js
FROZEN_SHA_AFTER_R2.log
```

结果：

```text
FROZEN_59: 59/59 MATCH
R1_SOURCE_UNCHANGED_EXCEPT_MODULE: 26/26 MATCH
G0_SIGNED_DOCS: 9/9 MATCH
FOUNDER_DECISION_ARCHIVE: 12/12 MATCH
REFUND_DESIGN_PROPOSAL: 10/10 MATCH
OTHER_FROZEN_FILES_EXPLICIT: 8/8 MATCH
R2_AUTHORIZED_CHANGES_EXPLICIT: 7/7 MATCH
R2_NEGATIVE_ASSERTIONS: 6/6 MATCH / OK
TOTAL: 137/137 MATCH, failures=0
```

关键边界：

- PAY-SM / PAY-EI：`payment-state-machine.ts`、`payment.ts`、`webhook.ts`、`amount.ts` 未变。
- `refund.service.ts`、`refund.state-machine.ts`、in-memory adapters 未变。
- Migration 0001–0024 未变。
- 权威 V2 控制 SQL 与 baseline extension 未变。
- R2 唯一新增/变更的业务接线、adapter、Migration 0025 与隔离构建配置均已显式登记 SHA。

---

## 7. P0 非破坏性备份

```text
BACKUP_ID: GCOS_BACKUP_20261203_173812
PATH: <BACKUP_ROOT>/GCOS_BACKUP_20261203_173812
MODE: --no-prune / NON_DESTRUCTIVE / PRUNE_SKIPPED

file_count: 15023
total_bytes: 1848635407
zip_count: 22
CRC: PASS
restore_sample: 12/12 PASS / 0 mismatches
missing_files: []
prune: deleted=[] / safe_stop=false / reason=null

VERIFY:
checked: 15023
mismatches: []
generated_checked: 7
generated_mismatches: []
critical_files: all true
result: PASS
```

会话记录采用静态快照 `I:/.btmp/WB_SNAPSHOT_R2_FINAL`，避免主会话 jsonl 持续写入造成复制竞态。配置：`GCOS_BACKUP_SYSTEM/TEMP_CONFIG_REFUND_R2_FINAL_20261203.json`。

说明：备份执行时包含截至执行时点的源码、SQL、证据与已保留的历史报告；本最终报告及其 SHA 清单在备份后生成。设计准备阶段原报告已先行保存并纳入备份。证据：`R2_FINAL_BACKUP.log`、`R2_FINAL_BACKUP_VERIFY.log`、`P0_BACKUP_R2.md`。

---

## 8. 残余风险与未授权事项

| 项目 | 当前状态 |
|---|---|
| 0025 权威注册 | 仅隔离 extension registered；权威 V2 升版未决策 |
| 真实 Provider | 未接入 |
| 真实退款 / 资金 / 结算 / Payout | 未执行 |
| 生产数据库、生产部署 | 未执行 |
| 带费用 quote 的 REAL revenue posting | v1 不闭合；DR-M1A2-002 保持 OPEN |
| 已下载文件与 presigned URL | 不承诺即时收回或失效 |
| 24h UNKNOWN 自动超时 | 按设计不自动变更状态 |
| 商业发布 | NOT READY |

---

## 9. 最终判定

```text
MIGRATION 0025 EXECUTION: PASS (ISOLATED EXTENSION ONLY)
REFUND POSTGRES PERSISTENCE: PASS
REFUND PG16 RUNTIME VALIDATION: PASS
PG16 TEST MATRIX: 102/102 PASS
FULL SOURCE REGRESSION: PASS
NESTJS ISOLATED BUILD: PASS
FROZEN BOUNDARY AFTER R2: PASS
P0 NON-DESTRUCTIVE BACKUP: PASS

R2 IMPLEMENTATION AND PG16 RUNTIME: PASS
COMMERCIAL RELEASE STATUS: NOT READY
PROVIDER / REAL FUNDS / PRODUCTION: NOT AUTHORIZED
```
