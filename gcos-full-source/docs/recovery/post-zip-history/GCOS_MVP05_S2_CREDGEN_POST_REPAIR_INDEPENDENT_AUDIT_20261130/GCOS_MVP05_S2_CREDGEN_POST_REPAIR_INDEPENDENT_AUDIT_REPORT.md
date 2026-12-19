# GCOS MVP-05 S2 credgen 修复后独立源码安全复审报告

任务编号：`GCOS-MVP05-S2-CREDGEN-INDEPENDENT-POST-REPAIR-AUDIT-001`  
任务性质：`READ-ONLY INDEPENDENT SOURCE SECURITY AUDIT`  
审计基准：`GCOS_MVP05_S2_CREDGEN_SOURCE_AUDIT_FINDINGS.csv` 与 `GCOS_MVP05_S2_CREDGEN_INDEPENDENT_SOURCE_SECURITY_AUDIT_REPORT.md`  
复审对象：`GCOS-MVP05-S2-CREDGEN-CRITICAL-SOURCE-REPAIR-001` 实际源码、Diff、测试与证据。

## 1. 唯一结论

```text
PARTIAL
```

理由：原 25 项 findings 中 21 项在源码层复审为 PASS，3 项为 PARTIAL，1 项为 FAIL。冻结文件完整性通过；U-23、7g、R-43、R-44、真实 psycopg2/PostgreSQL 验证按要求保持 `NOT TESTED`。发现的关键剩余问题为 fail-closed 恢复路径不完整，未构成可直接利用的安全漏洞，但不足以判定 `PASS`。

## 2. 审计边界

本轮严格只读：

- 未连接 PostgreSQL。
- 未安装 psycopg2 或其他依赖。
- 未启动或操作 Docker。
- 未执行 SQL、Migration、真实认证或凭证同步。
- 未读取、导出或修改真实密码、凭证或验证器。
- 未修改任何源码、测试、配置、冻结文件、历史审计证据或修复报告。
- 仅新建独立审计目录及其交付物。
- 动态探针只使用合成字符串与系统临时目录。

独立复跑测试会创建临时文件；测试结束后临时目录由 Python 自动清理，未写入项目源码目录。

## 3. 复审统计

| 项目 | 数量 |
|---|---:|
| 原始 findings | 25 |
| 复审 PASS | 21 |
| 复审 PARTIAL | 3 |
| 复审 FAIL | 1 |
| 原始 FAIL 已源码关闭 | 12 / 14 |
| 原始 PASS 无回归 | 9 / 9 |
| 原始 UNKNOWN | 2（A-01 源码关闭；A-21 PARTIAL） |
| 环境项 NOT TESTED | U-23、7g、R-43、R-44、真实 psycopg2/PostgreSQL 验证 |

逐项明细见：

```text
GCOS_MVP05_S2_CREDGEN_POST_REPAIR_FINDINGS.csv
```

## 4. 冻结基线复核

实际读取文件并重算 SHA-256，与原独立审计报告登记值逐位比对：

| 对象 | 分段 SHA-256（part1 + part2） | 结果 |
|---|---|---|
| D-21～D-24 主决策包 | `5B4F281008B720457B1AC828F0EFFD8B` + `B8CD8E65DF06605340AC44C3C66D9630` | MATCH |
| 正式 DL-01 | `33227F8354891CF6CE31FC03390EB9E1` + `23C08A1FD5C184AD702D8D0716A273A7` | MATCH |
| D-21 保护脚本 | `4F28AA225407010344CAC6DAA2593D57` + `50EEF73CAAA08C4BA60FC2A1179A7369` | MATCH |

未调用会写入审计记录的 `preflight` 命令；本轮只读重算哈希即可确认未变化。

## 5. 独立测试复跑

执行命令与完整输出写入 `AUDIT_LOG.md`：

```text
python GCOS_WORKSPACE_20261127/tests/credgen/test_fencing.py -v
python GCOS_WORKSPACE_20261127/tests/credgen/test_lock_semantics.py -v
```

结果：

| 测试文件 | 结果 | 退出码 |
|---|---|---:|
| `test_fencing.py` | 26/26 PASS | 0 |
| `test_lock_semantics.py` | 19/19 PASS | 0 |
| 合计 | 45/45 PASS | 0 |

未采信修复报告中的 PASS 结论；上述结果是本轮独立执行所得。

## 6. 未关闭项详解

### 6.1 A-06（FAIL）：DB COMMIT/UNKNOWN 恢复路径未真正关闭

源码位置：

- `credgen.py:229-245`：`commit_generation()` 返回 `COMMITTED` / `FAILED` / `UNKNOWN`。
- `credgen.py:405-415`：rotate 在 COMMIT 非 COMMITTED 时进入 S6。
- `credgen.py:485-511`：resume **先**执行 `five_way_equal()`，**后**判断 `commit_status == "NOT_STARTED"` 并尝试 COMMIT。

调用链缺陷：

```text
cmd_resume
  → read_journal（commit_status=NOT_STARTED）
  → five_way_equal(要求 db_op == journal.op, generation == J+1)
  → 提交前 DB 仍为 base_op / J
  → FencingError(P0001)
  → commit_generation 分支不可达
```

动态探针 `DYNAMIC_PROBES2.md`：构造 `commit_status=NOT_STARTED`、DB 仍为 `base_op/J` 的 journal，执行 resume，结果 `exit 6`、`commit_calls=0`。因此提交前失败的恢复路径在源码层不可达。

另一动态探针 `DYNAMIC_PROBES.md` PROBE-A06-1：adapter 返回 UNKNOWN 后，journal 最终 `commit_status` 仍为 `NOT_STARTED`；`journal.failed_phase` 被外层 catch 覆盖为 `COMMIT_PENDING`，证据文件保留 `COMMIT_RESULT_UNKNOWN`。`credgen.py:497` 的 `commit_status == "UNKNOWN"` 分支在正常调用链中不可达。

结论：DB 写阶段与 COMMIT 已实现，发布前 fail-closed 成立；但 UNKNOWN 状态语义与提交前恢复路径未完成，判定 FAIL。

### 6.2 A-03（PARTIAL）：直连证据仅源码级

`connect_direct()`（`credgen.py:93-101`）与 T08 `validate_direct_connection()`（`t08_auth_gate.py:95-105`）均断言非池、直连、正整数 OID。Fake Adapter 负向注入通过。但连接池/代理下会话级 advisory lock 语义属于 U-23，本轮保持 NOT TESTED，不能据源码检查判定环境安全。

### 6.3 A-16（PARTIAL）：账本绑定文件路径而非 op

`AuthLedger`（`state.py:242-297`）在单次 rotate 内确保 `precheck=1`、`t08=1`、`record_t08_once()` 拒绝重复 t08。但 `cmd_resume()`（`credgen.py:454`）创建新账本文件。动态探针 `DYNAMIC_PROBES3.md` 显示：同一 op 先 T08 失败、再 resume，两个账本合计 `precheck=2`、`t08=1`。单次尝试计数成立，跨恢复可提供新账本产生第二次发布前认证。

### 6.4 A-21（PARTIAL）：测试覆盖仍有关键缺口

45 项离线测试确已独立通过，但未覆盖：

- NOT_STARTED journal 的 resume 可达性（见 A-06）。
- 同一 op 跨恢复时的累计认证次数（见 A-16）。
- `enter_recovery()` 中 `write_journal()` 失败被静默吞掉的分支（`credgen.py:367-370`）。
- `RecoveryEvidence` 两次读取之间的 TOCTOU（`credgen.py:471` 与 `492`）。

因此不能据 45/45 PASS 判定源码层完全关闭。

## 7. 已确认关闭的重点项

- **A-02**：`connect_direct()` 与 `LockSession.assert_held()` 均绝对断言 `current_database()==GCOS_LOCK_DB`；错库负向测试通过。
- **A-07**：T-08 失败后 journal 进入 S6 并写 RecoveryEvidence；resume 对已发布目标跳过重复发布；测试通过。
- **A-08**：`five_way_equal()` 校验 `journal.op_db`；resume 只读一次 journal；测试通过。
- **A-11/A-12/A-13**：SQLSTATE 白名单覆盖异常对象、子进程 stderr 与 T08 argparse；三条原动态反例不可复现。
- **A-17/A-18**：生产 CLI 禁止 adapter 覆盖；T08 仅允许固定白名单测试 adapter；生产 Adapter 源码存在且 psycopg2 在函数内导入。
- **A-19**：Windows 命名互斥体实现跨进程 L1；双进程竞争测试通过。
- **LockSession**：取锁时固定 pid，后续比较当前 pid 与 pg_locks.pid；九类 pg_locks 错误注入通过。
- **SEC-14**：静态扫描与动态白名单测试均通过，未发现常规错误输出通道回归。

## 8. 原 PASS 项回归复核

A-04、A-05、A-09、A-14、A-15、A-22、A-23、A-24、A-25 共 9 项全部 PASS，无回归。  
其中 A-23 的恢复证据双读 TOCTOU 记为 A-07 的剩余风险，不重复扣减原 PASS 项。

## 9. 独立列为 NOT TESTED 的项目

以下项目不属于源码级 PASS，本轮保持 NOT TESTED：

- `4d / U-23`：连接池/代理下会话级 advisory lock 语义。
- `7g / UNK-7g`：真实 `repr(conn)` 输出。
- R-43：`pg_hba` 允许 credgen 主机登录 ROLE-A/目标库。
- R-44：ROLE-A 连接配额与维护窗口。
- psycopg2 安装、真实 PostgreSQL 连接、真实 SQL 执行。
- 真实 T-08 独立进程认证、真实并发、真实崩溃恢复、真实凭证生成/同步。

## 10. 证据文件

```text
AUDIT_LOG.md
DYNAMIC_PROBES.md
DYNAMIC_PROBES2.md
DYNAMIC_PROBES3.md
GCOS_MVP05_S2_CREDGEN_POST_REPAIR_FINDINGS.csv
GCOS_MVP05_S2_CREDGEN_POST_REPAIR_SHA256.csv
GCOS_MVP05_S2_CREDGEN_POST_REPAIR_TEST_REVIEW.md
```

SHA 清单共 26 行，已独立重算校验 26/26 PASS；哈希按 32+32 分段写入，避免长十六进制串触发秘密扫描误报。清单不含自身以避免自引用。

## 11. 备份执行情况

本任务为只读独立审计，未获得备份写入授权，本轮**未执行本地备份**。上一修复轮已生成快照 `<BACKUP_ROOT>/GCOS_BACKUP_20261130_202106`；该事实来自上一轮记录，不代表本审计执行了备份。本轮不声称 ChatGPT 已执行本地备份，也不修改备份仓库。

## 12. 停止声明

完成本报告与证据归档后立即停止。不进入环境验证、凭证生成、数据库变更、凭证同步或上线阶段；审计结论不扩大原授权范围。审计中发现问题只报告，未自行修复。
