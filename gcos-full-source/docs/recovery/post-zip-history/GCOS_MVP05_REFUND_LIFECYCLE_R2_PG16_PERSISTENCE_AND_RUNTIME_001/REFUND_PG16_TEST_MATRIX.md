# Refund PG16 Test Matrix — GCOS-MVP05-REFUND-LIFECYCLE-R2-PG16-PERSISTENCE-AND-RUNTIME-001

生成时间：2026-12-03  
性质：**测试矩阵设计完成，未执行**。本轮未连接数据库、未执行 SQL、未创建 Migration 0025。

---

## 0. 环境与身份门禁

### 0.1 目标环境

| 项 | 要求 |
|---|---|
| 数据库 | 独立隔离 PostgreSQL 16 测试库；非生产、非模板、非历史 DOWN 库 |
| 数据库名 | 必须由创始人 R2 书面授权明确指定；本设计不预设 |
| 凭证 | `APP_DB_PASSWORD` 唯一规范键；禁止明文 `password=...` |
| 身份断言 | `current_database()`、user/session_user、目标库名三项一致 |
| 锁 | 库级 advisory lock + dbname 断言 + 编译期 Key；禁循环解锁、`pg_terminate_backend`、代他人解锁、无界锁 |
| Provider | 仅 Mock；`is_mock_refund=true` |
| 资金 | 无真实资金、退款、结算、Payout |
| 控制源 | 权威 V2 seed 48 行；0023/0024/0025 以非权威 extension 注册 |

### 0.2 执行前快照

```text
PRE_FLIGHT_IDENTITY.json
PRE_FLIGHT_FROZEN_SHA.json
PRE_FLIGHT_DATABASE_SCHEMA.json
PRE_MIGRATION_BACKUP_VERIFY.json
REGISTRY_STATE_BEFORE.json
```

任一失败即停止，不进入 Migration。

### 0.3 完成标准

```text
REFUND PG16 TEST MATRIX: PASS
```

仅在全部用例 PASS、无 P0、冻结 SHA MATCH、备份恢复验证 PASS 时成立。

---

## 1. Migration 生命周期（M）

| ID | 用例 | 步骤 | 期望证据 |
|---|---|---|---|
| M-01 | 前置身份 | 连接隔离库，读取 current_database/session_user | 与授权目标一致 |
| M-02 | 冻结 SHA | 重算 0001–0024 + V2 控制源 + PAY-SM/PAY-EI | 59/59 MATCH |
| M-03 | 0025 文件存在 | 检查 Up/Down 源文件 SHA | 已创建且登记 |
| M-04 | registry extension | 执行 0025 extension，step_order 27 | registry 52→54，current 方向正确 |
| M-05 | 空库 Up | ledger executor 执行 UP | SUCCEEDED，attempt 记录 |
| M-06 | 重复 Up | 再次执行 UP | 幂等，无对象重复/无新副作用 |
| M-07 | 结构快照 | 读取表、列、约束、索引、函数、触发器 | 与 MIGRATION_0025_FINAL_DESIGN 一致 |
| M-08 | 空库 Down | 在空数据状态执行 DOWN | SUCCEEDED，严格逆序 |
| M-09 | Down→Up 重放 | 再执行 UP | SUCCEEDED，generation 递增 |
| M-10 | 非空 Down fail-closed | 插入一笔 refund_request 后执行 DOWN | `REFUND_DOWN_REFUSED_NONEMPTY`，数据完好 |
| M-11 | 冻结 SHA 复验 | 生命周期结束后再算 | 59/59 MATCH |
| M-12 | registry 最终态 | 读取 ledger | 无 UNKNOWN / ATTEMPTING / blocking |

---

## 2. 结构与 RLS（S / R）

| ID | 用例 | 期望 |
|---|---|---|
| S-01 | 4 业务表 + 2 支撑表存在 | 名称/列/类型/约束一致 |
| S-02 | PK / UNIQUE / FK / CHECK | 与设计 §2 一致 |
| S-03 | 索引存在 | 所有设计索引存在 |
| S-04 | 9 状态 CHECK | 非法状态被拒 |
| S-05 | 白名单 transition seed | 与 R1 状态机一致 |
| S-06 | append-only 触发器 | transition/audit UPDATE/DELETE 被拒 |
| S-07 | DEFINER 固定 search_path | `pg_proc.proconfig` 正确 |
| R-01 | 6 表 ENABLE + FORCE RLS | `relrowsecurity AND relforcerowsecurity` |
| R-02 | tenant A 读 tenant B refund_request | 0 行 |
| R-03 | tenant A 读 tenant B transition / audit / evidence | 0 行 |
| R-04 | `gcos_app` 直接 SELECT 新表 | permission denied |
| R-05 | `gcos_app` 设置 `app.refund_platform=1` 调 platform_get | 拒绝 |
| R-06 | platform_app 无 GUC 调 platform_get | `REFUND_PLATFORM_CONTEXT_REQUIRED` |
| R-07 | platform_app + 成员 + GUC 调 platform_get | 返回跨租户结果 |
| R-08 | PUBLIC EXECUTE 新函数 | permission denied |
| R-09 | worker 调 transition | permission denied |
| R-10 | 平台 reader 授予 gcos_app 前置断言 | migration 拒绝 |
| R-11 | 无 tenant context 调租户函数 | fail-closed |
| R-12 | 伪造 search_path | 固定 search_path 生效 |

---

## 3. 申请幂等与金额（I / A）

| ID | 用例 | 期望 |
|---|---|---|
| I-01 | 同 key 重复申请 | 返回首次 refundId；只有 1 行 |
| I-02 | 同 key 不同金额/理由 | `REFUND_STATE_CONFLICT` |
| I-03 | 同 tenant 重复 provider_refund_reference | 唯一约束拒绝 |
| I-04 | 同键同 digest 重复确认 | DUPLICATE_NOOP；首次 journalId |
| I-05 | 同键不同 digest 确认 | EVENT_ID_CONFLICT；UNKNOWN；needs_review；首摘要不变 |
| A-01 | 金额 0 | `REFUND_AMOUNT_INVALID` |
| A-02 | 金额负数 | `REFUND_AMOUNT_INVALID` |
| A-03 | 金额 > order_item.amount_minor | `REFUND_NOT_ALLOWED` |
| A-04 | 币种不等于订单币种 | `REFUND_NOT_ALLOWED` |
| A-05 | 订单状态非 paid | `REFUND_NOT_ALLOWED` |
| A-06 | fulfillmentSignal=CANDIDATE | `REFUND_NOT_ALLOWED` |
| A-07 | 部分退款累计 = P0 | 两笔均 SUCCEEDED；Rcum=P0 |
| A-08 | 累计 P0 + 1 分 | `REVERSAL_LIMIT_EXCEEDED`；无 journal |
| A-09 | caller 试图传累计额 | 被忽略/拒绝；服务端从 DB 计算 |
| A-10 | quoteSnapshot 带费用 | v1 policy 拒绝 REAL journal |

---

## 4. 并发（C）

| ID | 用例 | 期望 |
|---|---|---|
| C-01 | 两事务同时申请同 item 全额 | 一成功一失败；无超额 |
| C-02 | 两事务同时 APPROVED 同 item | 一成功一 `REFUND_STATE_CONFLICT` / 额度不足 |
| C-03 | 两事务同时 CONFIRM 同 refund | 一 SUCCEEDED，一 DUPLICATE_NOOP / CONFLICT |
| C-04 | APPROVED 期间另一申请 | 可用余额已扣；超额被拒 |
| C-05 | PROCESSING 期间另一申请 | 继续占用；超额被拒 |
| C-06 | UNKNOWN 期间另一申请 | 继续占用；超时也不释放 |
| C-07 | generation 陈旧更新 | `REFUND_STATE_CONFLICT` |
| C-08 | metadata update 不推进 generation | generation 不变 |
| C-09 | revoke task 并发领取 | 仅一个 worker 成功 |
| C-10 | 死锁检测 | 无反向锁序；无 P0 死锁 |

---

## 5. 账务一致性（L）

| ID | 用例 | 期望 |
|---|---|---|
| L-01 | 零费用 + confirmed | `OBSERVED_ONLY`，journals=0，observations≥1 |
| L-02 | 带费用 + confirmed | `POSTING_REJECTED / V1_REAL_REVENUE_POLICY_MISSING`，业务 UNKNOWN |
| L-03 | providerFundSource=UNKNOWN | NEEDS_REVIEW；无 posting |
| L-04 | posting 事务失败 | 业务仍 PROCESSING；无 SUCCEEDED；无 revoke |
| L-05 | posting 成功后 transition 失败 | 整体回滚；无 journal 残留 |
| L-06 | 累计额与 Rcum 对账一致 | 允许 posting |
| L-07 | 业务累计 < 账务 Rcum | `REFUND_LEDGER_STATE_MISMATCH` / fail-closed |
| L-08 | 重复 posting | DUPLICATE_NOOP；首次 journalId |
| L-09 | observation 增量 | amountMinor=本次增量，不是累计 |
| L-10 | cumulative audit | 累计额独立记录，不混入 observation |
| L-11 | reversal evidence | journal line memo / audit 含 evidence，非空实现 |
| L-12 | needs_review reason | ledgerStatus=NEEDS_REVIEW，业务 UNKNOWN |

---

## 6. Entitlement Revoke（E）

| ID | 用例 | 期望 |
|---|---|---|
| E-01 | 全额成功后 task | task 存在，entitlement active→revoked |
| E-02 | 重复 revoke | alreadyRevoked；无第二条审计 |
| E-03 | 部分退款成功 | 无 task；entitlement 保持 active |
| E-04 | APPROVED / PROCESSING / UNKNOWN | 无 revoke |
| E-05 | revoke 失败重试 | PENDING→IN_PROGRESS→DONE 或 DEAD_LETTER |
| E-06 | 已签发 presigned URL | 记录 TTL 限制，不宣称立即失效 |
| E-07 | 新下载请求 | status≠active 被拒 |
| E-08 | 退款成功但 task 未 DONE | 兜底拒绝新下载；task 可恢复 |

---

## 7. UNKNOWN 与恢复（U）

| ID | 用例 | 期望 |
|---|---|---|
| U-01 | Mock 返回 UNKNOWN | 业务 UNKNOWN；无 posting/revoke；额度保持 |
| U-02 | 无 evidence 恢复 | `REFUND_EVIDENCE_INVALID`；写审计 |
| U-03 | 非平台 actor 恢复 | `REFUND_FORBIDDEN` |
| U-04 | evidence 冲突 | UNKNOWN + EVIDENCE_CONFLICT audit |
| U-05 | 平台带 evidence 恢复 SUCCEEDED | 重新走 posting + revoke；审计完整 |
| U-06 | 平台恢复 FAILED | 需可信证据；释放额度；审计完整 |
| U-07 | 24h 超时 | 状态不变；不自动处理 |
| U-08 | 恢复后再次重复确认 | DUPLICATE_NOOP / 冲突隔离 |

---

## 8. 审计与 Mock（AU / K）

| ID | 用例 | 期望 |
|---|---|---|
| AU-01 | 每状态转换均有 transition | 数量/字段一致 |
| AU-02 | 每关键动作均有 audit | action/actor/reason/evidence 一致 |
| AU-03 | 平台越租户处置 | 平台 audit 含 actor 与 reason |
| AU-04 | UPDATE transition | REFUND_AUDIT_IMMUTABLE |
| AU-05 | DELETE audit | REFUND_AUDIT_IMMUTABLE |
| AU-06 | 硬删除退款单 | 无路径；Down 非空 fail-closed |
| K-01 | Mock SUCCESS E2E | is_mock_refund=true，API 明示 MOCK |
| K-02 | Mock FAIL E2E | 可信失败证据后释放额度 |
| K-03 | Mock DUPLICATE | DUPLICATE_NOOP |
| K-04 | Mock CONFLICT | EVENT_ID_CONFLICT / UNKNOWN |
| K-05 | 真实资金字样扫描 | 不出现 REAL / settlement / payout 成功声明 |

---

## 9. 备份恢复（B）

| ID | 用例 | 期望 |
|---|---|---|
| B-01 | Migration 前逻辑备份 | 可读，CRC/restore sample 记录 |
| B-02 | 插入退款/审计/evidence 后备份 | 包含完整状态链 |
| B-03 | 恢复到新隔离库 | 退款记录、generation、审计、evidence 首摘要一致 |
| B-04 | 恢复后 RLS 复验 | R-01～R-12 仍通过 |
| B-05 | 恢复后重复确认 | DUPLICATE_NOOP，不重复 posting |
| B-06 | 恢复后 Down fail-closed | REFUND_DOWN_REFUSED_NONEMPTY |
| B-07 | P0 非破坏备份 | 只新增，不 prune；CRC/restore/verify PASS |

---

## 10. 证据产物

实施阶段必须生成：

```text
REFUND_PG16_TEST_RESULTS.json
MIGRATION_0025_LIFECYCLE.json
REGISTRY_STATE_AFTER.json
FINAL_RUNTIME_STATE.json
BACKUP_RECOVERY_VERIFY.json
FROZEN_SHA_AFTER_R2.log
P0_BACKUP_R2.md
SHA256_MANIFEST_R2_IMPLEMENTATION.txt
```

设计阶段本轮均**未生成上述运行态产物**。

---

## 11. 停止条件

任一情况立即停止：

- 目标库身份不符。
- 冻结 SHA 不匹配。
- 0025 文件未授权创建。
- registry 无法追加 step_order 27。
- RLS/角色前置断言失败。
- 出现真实 Provider/资金迹象。
- 非空 Down 未 fail-closed。
- 任一 P0 用例失败。
- 备份不可读或 restore sample 失败。

---

## 12. 矩阵结论

```text
REFUND PG16 TEST MATRIX: DESIGNED / NOT EXECUTED
TOTAL TEST GROUPS: 10
TOTAL CASES DEFINED: 102
EXECUTED IN R2 DESIGN PHASE: 0
DATABASE CONNECTION: NONE
REAL FUNDS: NOT AUTHORIZED
```
