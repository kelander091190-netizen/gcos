# GCOS credgen 修复后测试独立复核

任务编号：`GCOS-MVP05-S2-CREDGEN-INDEPENDENT-POST-REPAIR-AUDIT-001`  
复核对象：`tests/credgen/test_fencing.py`、`tests/credgen/test_lock_semantics.py`、`fake_adapter.py`、修复后日志与独立动态探针。

## 1. 独立执行结果

本轮未复用修复报告中的数字，实际执行：

```text
python GCOS_WORKSPACE_20261127/tests/credgen/test_fencing.py -v
python GCOS_WORKSPACE_20261127/tests/credgen/test_lock_semantics.py -v
```

结果：

| 文件 | 数量 | 退出码 | 结果 |
|---|---:|---:|---|
| `test_fencing.py` | 26 | 0 | 26 PASS |
| `test_lock_semantics.py` | 19 | 0 | 19 PASS |
| 合计 | 45 | 0 | 45 PASS |

完整命令与输出见 `AUDIT_LOG.md`。测试运行在 Python 3.13.12，只连接 Fake Adapter，不连接数据库。

## 2. 自证与假阳性复核

### 2.1 原自证断言是否已移除

原 `test_fencing.py:140` 使用 `assertIsNot(connect_calls[0], connect_calls[1])` 比较两个字典，恒为真。  
现 `fake_adapter.py:149-171` 增加 `connection_objects`，`test_fencing.py:232` 断言两个真实 `FakeConnection` 对象 identity 不同。该修复有效，未发现新的字典自证断言。

### 2.2 Fake Adapter 是否只提供期望值

`FakeConnection` 同时提供行为与观测状态（events、commit_calls、connection_objects、held、pid）。这是离线 Mock 的固有属性，但关键测试使用独立可证伪判据：

- `test_wrong_current_database_rejected`：注入错库，期望 `FencingError(P0001)`。
- `test_pid_change_after_acquire_fails_closed`：注入 pid 变化，期望 `55P03`。
- `test_commit_failures_map_to_recovery_state`：注入 FAILED/UNKNOWN/提交后断连，检查 journal 与证据。
- `test_two_processes_cannot_both_enter_l1`：真实双进程，不依赖 Fake Adapter。

因此 45/45 可作为源码层行为证据，但不能证明真实 PostgreSQL 行为。

## 3. 原 14 项 FAIL 的测试覆盖复核

| finding | 关键测试 | 是否真实覆盖目标行为 | 复核意见 |
|---|---|---|---|
| A-02 | `test_lock_semantics.py:107` | YES | 错库注入直接触发 `connect_direct` 的 `current_database()` 断言 |
| A-03 | `test_lock_semantics.py:96/116/124` | SOURCE YES / ENV NO | 注入 uses_pool/not_direct 有效；真实池语义未测 |
| A-06 | `test_fencing.py:199/305` | PARTIAL | 覆盖 COMMIT 调用与失败证据；未覆盖 NOT_STARTED resume 可达性 |
| A-07 | `test_fencing.py:266/284` | YES | 覆盖 T08 失败进入 S6 与跳过重复发布 |
| A-08 | `test_fencing.py:341/348` | YES | 覆盖 journal.op_db 与单次 journal 读取 |
| A-10 | `test_fencing.py:384` | YES | 覆盖 tmp 归属、固定库与直接 unlink 静态禁令 |
| A-11 | `test_fencing.py:161` | YES | 动态验证任意 pgcode 映射 P0001 |
| A-12 | `test_fencing.py:179` | YES | 内存补丁模拟 stderr 任意文本，验证不回显 |
| A-13 | `test_fencing.py:170` | YES | 直接调用 T08 parser 失败分支，断言无 usage |
| A-16 | `test_fencing.py:428/199` | PARTIAL | 单账本计数有效；跨 resume 重复 precheck 未由测试拒绝 |
| A-17 | `test_fencing.py:135/193` | YES | 覆盖生产 CLI 拒绝与 T08 白名单 |
| A-18 | `test_fencing.py:147` | SOURCE YES / ENV NO | 源码检查通过；未安装/执行 psycopg2 |
| A-19 | `test_lock_semantics.py:226` | YES | 真实 Windows 双进程竞争 |
| A-20 | `test_fencing.py:232` | YES | 真实连接对象 identity 断言 |

## 4. 关键调用链覆盖情况

### 4.1 已覆盖

- `main → validate_cli_no_override → build_parser`
- `main → cmd_rotate → L1Guard → connect_direct → LockSession.acquire → read_baseline_after_lock → commit_generation → auth_precheck → publish_candidate → run_t08 → AuthLedger.assert_exactly`
- `main → cmd_resume → read_journal → five_way_equal → check_phase_transition(S6+evidence) → publish_candidate（仅未发布时）→ run_t08`
- `run_t08 → subprocess.run(T08) → AuthLedger.record_t08_once`
- `T08 main → SafeArgumentParser → load_adapter（白名单）→ validate_direct_connection → auth_probe → emit`

### 4.2 未覆盖或无效覆盖

| 缺口 | 证据 | 影响 |
|---|---|---|
| NOT_STARTED resume 可达性 | `DYNAMIC_PROBES2.md`：exit 6、`commit_calls=0` | A-06 FAIL |
| `journal.commit_status == "UNKNOWN"` 分支 | `DYNAMIC_PROBES.md`：UNKNOWN 后仍 `NOT_STARTED` | 分支不可达 |
| 跨 resume 累计认证次数 | `DYNAMIC_PROBES3.md`：total_prechecks=2 | A-16 PARTIAL |
| `enter_recovery()` 写 journal 失败 | `credgen.py:367-370` 静默 `pass` | 证据与 journal 可能不一致 |
| RecoveryEvidence 双读 TOCTOU | `credgen.py:471`、`492` | 理论竞态 |
| 真实 PostgreSQL / pool / T08 环境 | 全部 Fake | U-23、7g、R-43、R-44 NOT TESTED |

## 5. 动态探针说明

所有探针只使用合成字符串与系统临时目录，不连接数据库、不安装依赖、不修改源码。

- `DYNAMIC_PROBES.md`：UNKNOWN COMMIT 后 journal 状态与恢复证据。
- `DYNAMIC_PROBES2.md`：NOT_STARTED journal 的 resume 不可达证明。
- `DYNAMIC_PROBES3.md`：同一 op 跨恢复时累计 precheck=2。

## 6. 测试证据总体判定

45/45 PASS 证明：在 Fake Adapter 与离线注入条件下，SEC-14 白名单、固定库身份、锁协议、单次 journal 读取、发布后恢复、双进程 L1、CLI/T08 注入边界等源码行为成立。

但测试**不足以**证明：

- A-06 的提交前恢复路径可用。
- A-16 的跨恢复认证次数精确。
- 真实 PostgreSQL、连接池、pg_hba、连接配额、真实认证环境安全性。

因此测试复核结论为 `PARTIAL`，与总报告一致。
