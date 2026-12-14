> **UPDATED VERSION — 2026-12-03 — GCOS-MVP05-REFUND-FOUNDER-DECISION-ARCHIVE-001**
> Supersedes: `GCOS_MVP05_REFUND_LIFECYCLE_DESIGN_AND_CHANGE_PROPOSAL_001/REFUND_PG16_TEST_MATRIX.md` (SHA-256 `5778ee79c2aa634a40e1b06e9bc55071bfb0a6b3cb5540b6ffd3e34ab6506b5b`).
> 原始版本保留于原目录，未覆盖、未删除。本版依据创始人已批准 DR-REF-001…013 更新；批准 ≠ 实施授权。
> 实施授权 PENDING；不授权 SQL/Migration/数据库/Provider/真实资金/生产变更。

# Refund PG16 Test Matrix — GCOS-MVP05-REFUND-LIFECYCLE-DESIGN-AND-CHANGE-PROPOSAL-001

生成时间：2026-12-03
性质：**设计完成（测试矩阵定义），未执行**。所有用例为 Migration 0025 实施授权后、在隔离 PG16 库执行的目标矩阵；本任务不连接数据库、不执行任何 SQL。

## 1. 测试环境与身份

- 目标：隔离 PG16 测试库（新库，非生产、非历史、非模板库），仿 0023/0024 的 `GCOS_MVP05_*_PG16_RUNTIME_VALIDATION` 阶段。
- 前置：安装权威 V2 控制 SQL + baseline extension（48 行 seed）→ legacy import → 0023/0024 独立 extension → 0025 独立 extension（step 27）。
- 全程 `APP_DB_PASSWORD` 唯一规范键；禁 `psycopg2 password=...` 明文（D-21 约束）；advisory lock 库级 + dbname 断言 + 编译期 Key；禁循环解锁 / `pg_terminate_backend` / 代他人解锁 / 无界锁。
- 结果判定：`REFUND PG16 TEST MATRIX: PASS` 仅在全部用例 PASS 且无 P0 时成立。

## 2. Migration 生命周期用例

| ID | 用例 | 步骤 | 期望 |
|----|------|------|------|
| M-01 | 空库 Up | 安装 0025 Up | SUCCEEDED，attempt 记录，registry +2 行（52→54） |
| M-02 | 空库 Down | Up 后 Down | SUCCEEDED，对象按逆序 drop，不影响 0001–0024 |
| M-03 | Down→Up 重放 | M-02 后再 Up | SUCCEEDED，generation 递增 |
| M-04 | 非空库 Down fail-closed | 插入至少一笔 refund_request 后 Down | 拒绝 `REFUND_DOWN_REFUSED_NONEMPTY`，数据完整 |
| M-05 | 重复 Up | 已 Up 再执行 Up | 幂等，无副作用（IF NOT EXISTS） |
| M-06 | 冻结 SHA | 对比 0001–0024 / V2 控制 SQL / PAY-SM 等冻结文件 | 全部 MATCH，未被修改 |

## 3. 结构 / 约束 / 隔离用例

| ID | 用例 | 期望 |
|----|------|------|
| S-01 | 4 张表 + 索引 + 约束存在 | 与 MIGRATION_0025 提案 §1–2 一致 |
| S-02 | RLS ENABLE + FORCE | `pg_class.relrowsecurity AND relforcerowsecurity` 均为真（4 张表） |
| S-03 | 租户隔离 | tenant A session 读 tenant B 退款单/transition/audit → 0 行 |
| S-04 | 平台 reader | platform role 经 SECURITY DEFINER 函数跨租户可读；直接表读被 RLS 拒绝 |
| S-05 | 函数权限 | PUBLIC EXECUTE 已 REVOKE；gcos_app/platform role 分别可调用授权函数 |
| S-06 | DEFINER 身份复核 | 伪造 tenant context 时函数内部拒绝（fail-closed） |
| S-07 | 锁序 | 与 0024 账务锁序无交叉持有；并发场景无死锁 |

## 4. 幂等 / 金额 / 并发用例

| ID | 用例 | 期望 |
|----|------|------|
| I-01 | 同 idempotency_key 重复申请 | 返回首次 refundId，无第二笔 |
| I-02 | 同 refundId+providerRefundReference 重复确认 | `DUPLICATE_NOOP`，无第二笔 financial_event/journal |
| I-03 | 同 tenant 重复 provider_refund_reference | 唯一约束拒绝 |
| I-04 | 同 external_event_id 不同摘要 | `EVENT_ID_CONFLICT` / `needs_review`，首次摘要不可变，无履约（沿用 PAY-EI） |
| A-01 | 部分退款 + 全款累计 = P0 | 两笔均 SUCCEEDED；Rcum=P0 |
| A-02 | 累计超 P0 1 分 | `REVERSAL_LIMIT_EXCEEDED`，无 posting |
| A-03 | 单笔金额 0 / 负 / > item 金额 | `REFUND_AMOUNT_INVALID` |
| A-04 | 币种与订单不一致 | 拒绝 |
| C-01 | 两事务同时申请同 item 且各自全额 | 一成功，一因额度/`REFUND_STATE_CONFLICT` 失败，无超额 |
| C-02 | 两事务同时 CONFIRM 同 refund | 一 SUCCEEDED，一 DUPLICATE_NOOP/CONFLICT |
| C-03 | APPROVED 期间另一申请 | 可退余额已扣预留，超额被拒 |

## 5. 账务 / 权限撤销 / UNKNOWN 用例

| ID | 用例 | 期望 |
|----|------|------|
| L-01 | SUCCEEDED + providerRefundConfirmed=false | `postRefundSucceeded` → `OBSERVED_ONLY`，journals=0，observations≥1 |
| L-02 | SUCCEEDED + confirmed=true + 有效 evidence | 平衡 reversal journal（debit=credit），state Rcum/generation 更新 |
| L-03 | providerFundSource=UNKNOWN | `NEEDS_REVIEW`，无 posting，业务状态转 UNKNOWN |
| L-04 | 超累计上限调用 posting | `REVERSAL_LIMIT_EXCEEDED`，无 journal |
| L-05 | **【DR-011】累计额服务端计算** | 只传 refundId，服务端从持久化退款记录 SUM；caller 传入累计额被拒/忽略；锁定在可信事务边界 |
| L-06 | **【DR-012】v1 policy 强制覆盖退款** | 带费用 quote + confirmed 退款在 v1 下强制 observation-only，无 REAL journal；未获批准费用冲回被阻 |
| L-07 | **【DR-013】同键不同 evidence digest** | `EVENT_ID_CONFLICT`/needs_review，不返回 DUPLICATE_NOOP；observation 记增量、累计独立审计；reversal evidence 非空 |
| E-01 | **【DR-002=C】全额 SUCCEEDED 后 revoke** | 全额成功 → `delivery_entitlement.status: active→revoked`，幂等重复 revoke 成功 |
| E-01b | **【DR-002=C】部分退款成功不撤销** | 部分退款 SUCCEEDED → entitlement 仍 active，无 revoke task |
| E-02 | revoke 后 getBuyerDownload | 新下载请求被拒（`ORDER_NOT_PAID`/`ENTITLEMENT_REVOKED`） |
| E-03 | 已签发 presigned URL（DR-007 接受限制） | 撤销后剩余 TTL（≤900s）内仍可能有效；不宣称立即失效或远程收回 |
| E-04 | revoke 失败重试 | task 状态 PENDING→IN_PROGRESS→DONE，DEAD_LETTER 告警 |
| E-05 | 退款成功但 revoke 未 DONE | 兜底检查拒绝下载 |
| U-01 | PROCESSING 结果不可判定 | 业务状态 UNKNOWN，无 posting、无 revoke；PROCESSING/UNKNOWN 均占用额度 |
| U-02 | UNKNOWN 无证据恢复尝试 | 拒绝（fail-closed），写审计；不自动改变状态；24h 仅目标 |
| U-03 | **【DR-006】平台专属 + SHA-256 恢复** | 仅平台专属人员持权威证据+SHA-256 可恢复，写不可变审计 |
| U-04 | **【DR-004】Mock 退款端到端** | `is_mock_refund=true`，API 明示 MOCK，不出现真实资金字样 |
| U-05 | **【DR-009】FAILED 释放额度需证据** | 无可信失败证据不得释放额度；entitlement 恢复与账务反向冲回分开，无自动反向冲回 |

## 6. 审计用例

| ID | 用例 | 期望 |
|----|------|------|
| AU-01 | 尝试 UPDATE/DELETE transition/audit | immutable guard 拒绝 |
| AU-02 | 每状态转换有对应 transition + audit | 数量/字段一致，含 actor/reason/evidence |
| AU-03 | 平台跨租户处置 | 独立平台审计含操作者 tokenHash + 理由 |
| AU-04 | 硬删除退款单 | 无删除路径；Down 非空 fail-closed |

## 7. 完成标准

- M-01…M-06、S-01…S-07、I/A/C、L/E/U、AU 全部 PASS，且冻结 SHA MATCH、无 P0。
- 输出物：`REFUND_PG16_TEST_RESULTS.json`、`MIGRATION_0025_LIFECYCLE.json`、`FINAL_RUNTIME_STATE.json`、`BACKUP_RECOVERY_VERIFY.json`（实施阶段产出）。
- 本任务阶段：`REFUND PG16 TEST MATRIX: DESIGNED / NOT EXECUTED`。
