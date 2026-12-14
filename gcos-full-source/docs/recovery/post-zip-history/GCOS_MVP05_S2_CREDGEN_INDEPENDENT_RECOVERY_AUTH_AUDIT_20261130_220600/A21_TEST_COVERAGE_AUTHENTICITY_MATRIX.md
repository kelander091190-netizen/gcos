# A-21 测试覆盖与真实性复审矩阵

审计任务：`GCOS-MVP05-S2-CREDGEN-INDEPENDENT-RECOVERY-AUTH-AUDIT-001`

## 1. 独立复跑统计

| 测试文件 | 数量 | 独立结果 | 退出码 | 日志 |
|---|---:|---|---:|---|
| `test_fencing.py` | 26 | 26/26 PASS | 0 | `OFFLINE_TEST_RUN_INDEPENDENT_AUDIT_V2.log` |
| `test_lock_semantics.py` | 19 | 19/19 PASS | 0 | 同上 |
| `test_recovery_auth_repair.py` | 21 | 21/21 PASS | 0 | 同上 |
| 合计 | 66 | 66/66 PASS | 0 | 同上 |

## 2. 真实性判定

| 维度 | 观察 | 判定 |
|---|---|---|
| 是否真实执行 | 本轮直接运行三个测试文件，未采信修复报告 PASS | PASS |
| 是否检查副作用 | 断言 `adapter.commit_calls`、账本逐行内容、文件存在/缺失、Journal 状态、stderr | PASS |
| 是否仅断言返回码 | 否；关键测试均有状态与副作用断言 | PASS |
| 是否依赖真实数据库 | 否；Fake Adapter 与合成凭证 | 边界：环境 NOT TESTED |
| 是否使用内存补丁 | 是；用于模拟写入失败、read-once、子进程 stderr，补丁不落盘修改源码 | PASS |
| 跨进程 L1 | `test_two_processes_cannot_both_enter_l1` 在 Windows 真实 spawn 子进程 | PASS（本机） |

## 3. 新增 21 项覆盖映射

| 测试类 | 数量 | 覆盖目标 | 判定 |
|---|---:|---|---|
| `TestA06CommitRecovery` | 8 | NOT_STARTED/UNKNOWN/COMMITTED/断连/不确定状态的状态迁移 | PASS |
| `TestA16AuthLedger` | 7 | T08 失败后不重复认证、替换/缺失/跨 op/损坏/重复/并发 | PASS |
| `TestJournalAndEvidence` | 6 | Journal 写失败、证据写失败、单次读取、内容损坏、摘要不一致、op 不一致 | PASS |

## 4. 原有 45 项保留与回归

| 原测试文件 | 原数量 | 当前数量 | 结果 |
|---|---:|---:|---|
| `test_fencing.py` | 26 | 26 | 全部通过 |
| `test_lock_semantics.py` | 19 | 19 | 全部通过 |

## 5. 覆盖缺口

| 缺口 | 影响 | 本轮处理 |
|---|---|---|
| COMMIT 成功后、下一次 Journal 落盘前的进程崩溃 | 对应 R2-A06-01，resume 无法从 COMMITTING 收敛 | 动态探针复现，未修改测试 |
| 已有证据时二次 COMMIT 返回 UNKNOWN 的状态语义 | 对应 R2-A06-02，UNKNOWN 回落 COMMITTING | 动态探针复现，未修改测试 |
| 真实 PostgreSQL/psycopg2/连接池/U-23 | 不能推断生产环境安全 | 明确 NOT TESTED |

## 结论

A-21 的“66/66 通过”是本轮独立实测结果，测试真实性成立；但测试数量通过不能替代恢复协议完整性。两个崩溃/状态语义缺口由本轮动态探针补足证据，因此 A-21 判定 PARTIAL，而不是 PASS。
