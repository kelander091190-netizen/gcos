# 关键问题复现证据

审计任务：`GCOS-MVP05-S2-CREDGEN-INDEPENDENT-RECOVERY-AUTH-AUDIT-001`

探针脚本：`DYNAMIC_PROBE_SCRIPT.py`  
最终输出：`DYNAMIC_PROBE_OUTPUT_V2.txt`  
性质：只读动态探针；只使用合成字符串、系统临时目录与内存补丁；不修改业务源码；不连接数据库。

## 1. A06_REPEAT_UNKNOWN

构造：Journal=UNKNOWN/S6 且已有 RecoveryEvidence；DB 仍为 base_op/J；resume 时二次 commit 返回 UNKNOWN。

最终输出：

```json
{
  "commit_calls": [{"generation": 11, "op": "11111111111111111111111111111111"}],
  "evidence_journal_match": true,
  "evidence_recovery_id": "cccccccccccccccccccccccccccccccc",
  "evidence_recovery_match": true,
  "exit_code": 6,
  "journal_commit_status": "COMMITTING",
  "journal_failed_phase": "",
  "journal_phase": "S0.4",
  "journal_recovery_id": "cccccccccccccccccccccccccccccccc",
  "stderr": "P0001"
}
```

解释：证据与 Journal 一致，但 UNKNOWN 语义未落到最终 Journal；状态回落 COMMITTING。未发现重复提交或发布。若 DB 实际已提交，下一次 resume 将拒绝 COMMITTING。

## 2. A06_COMMIT_SUCCESS_PUBLISH_CRASH

构造：Journal=UNKNOWN/S6 且已有 RecoveryEvidence；DB 为 base_op/J；resume 中 commit 成功，随后在 publish 阶段注入 `FencingError("08006")` 模拟崩溃。

最终输出：

```json
{
  "commit_calls": [{"generation": 11, "op": "11111111111111111111111111111111"}],
  "evidence_journal_match": true,
  "first_exit_code": 6,
  "first_stderr": "P0001",
  "journal_commit_status": "COMMITTING",
  "journal_phase": "S0.4",
  "second_exit_code": 6,
  "second_stderr": "P0001",
  "target_exists": false,
  "tmp_exists": true
}
```

解释：DB 已提交一次；磁盘 Journal 仍为 COMMITTING/S0.4；目标未发布；tmp 仍存在；第一次恢复尝试因证据摘要不匹配进入 P0001，第二次恢复尝试因 COMMITTING 不在已提交允许集合而 P0001。构成可复现的有界恢复窗口。

## 3. A16_ATTEMPTED_NO_RETRY

构造：账本已有 precheck + t08_attempt，无 t08_success；DB 已提交且目标已发布；执行 resume。

最终输出：

```json
{
  "auth_probe_calls": 0,
  "commit_calls": [],
  "exit_code": 6,
  "ledger_after": [
    "precheck 11111111111111111111111111111111 aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "t08_attempt 11111111111111111111111111111111 bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
  ],
  "ledger_before": [
    "precheck 11111111111111111111111111111111 aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "t08_attempt 11111111111111111111111111111111 bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
  ],
  "stderr": "P0001"
}
```

解释：未产生第二次 precheck 或第二次 T08；满足认证次数约束。残差是瞬时 T08 失败后需要人工处置。

## 4. A16_EMPTY_LEDGER_PUBLISHED

构造：目标已发布，但账本为空；Journal 摘要同步改写为空账本摘要；RecoveryEvidence 重新绑定到该 Journal；执行 resume。

最终输出：

```json
{
  "auth_probe_calls": 0,
  "exit_code": 6,
  "ledger_lines": [],
  "stderr": "P0001",
  "target_exists": true
}
```

解释：已发布目标不能通过空账本重新执行 precheck，原 A-16 跨恢复重复 precheck 路径未复现。

## 5. SEC14_RESUME_BAD_OP

构造：不提供 adapter，使用非法 op 执行 resume。

最终输出：

```json
{
  "exit_code": 6,
  "stderr": "P0001",
  "stdout": ""
}
```

解释：失败输出仅安全 SQLSTATE，无 usage、异常文本、DSN 或口令。

## 6. 过程证据

`DYNAMIC_PROBE_OUTPUT.txt` 为首次探针输出；首次探针在 `A16_ATTEMPTED_NO_RETRY` 处因误用 `Adapter.auth_probes` 属性中断，未产生有效 A-16 结论。计数改为从 `connection_objects` 汇总后生成 `DYNAMIC_PROBE_OUTPUT_V2.txt`，最终结论只采用 V2。
