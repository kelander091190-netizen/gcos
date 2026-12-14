# A-16 认证账本生命周期复审矩阵

审计任务：`GCOS-MVP05-S2-CREDGEN-INDEPENDENT-RECOVERY-AUTH-AUDIT-001`

账本行格式：

```text
precheck <op> <nonce>
t08_attempt <op> <nonce>
t08_success <op> <nonce>
```

| # | 生命周期事件 | 期望账本状态 | 源码约束 | 实际观察 | 判定 | 证据 |
|---:|---|---|---|---|---|---|
| 1 | 首次 rotate 成功 | precheck + t08_attempt + t08_success 各 1 | `AuthLedger.record_*_once()`；`assert_exactly()` | 3 行、顺序正确、nonce 来自 Journal | PASS | `test_full_rotate_writes_db_target_generation_and_ledger` |
| 2 | precheck 失败 | 空账本，不发布 | `auth_precheck()` 失败先于 `record_precheck_once()` | 账本 0 行，target 无 .cred | PASS | `test_precheck_failure_does_not_publish` |
| 3 | T08 认证失败 | precheck + t08_attempt，无 success | credgen 写 attempt；T08 失败不写 success | 2 行；evidence.published=true | PASS | `test_t08_failure_enters_manual_recovery_after_publish` |
| 4 | T08 失败后 resume | 账本不变，不产生第二次认证 | `t08_state()==ATTEMPTED` 时 fail | 账本前后相同；auth_probe_calls=0；exit 6 P0001 | PASS（需人工介入） | `A16_ATTEMPTED_NO_RETRY` |
| 5 | T08_success 已写入后 resume | 账本不变，返回既有成功结果 | `t08_state()==SUCCEEDED` → `assert_exactly()` | 不再次调用 T08，账本不变 | PASS | `test_unknown_with_committed_db_does_not_recommit` 关联路径；`AssertExactly` |
| 6 | 账本文件被替换为其他 nonce | 拒绝 | Journal 绑定 `auth_ledger_sha256` | exit 6 P0001 | PASS | `test_replaced_ledger_is_detected` |
| 7 | 账本缺失 | 拒绝 | `AuthLedger.open_existing()` 要求文件存在 | exit 6 P0001 | PASS | `test_missing_ledger_is_rejected` |
| 8 | 跨 op resume | 拒绝 | CLI `--op` 与 Journal/DB/tmp 全等；账本 op 行全等 | exit 6 P0001 | PASS | `test_changed_op_identity_is_rejected` |
| 9 | 账本格式损坏 | 拒绝 | `_lines_unlocked()` 全行校验 | exit 6 P0001 | PASS | `test_corrupted_ledger_is_detected` |
| 10 | 重复 precheck | 拒绝 | `record_precheck_once()` 与 `assert_precheck_once()` | exit 6 P0001 | PASS | `test_duplicate_precheck_record_is_detected` |
| 11 | 并发 precheck | 仅一个成功 | Windows 命名互斥体 `Local\\GCOS_credgen_auth_<op>` | 子进程 exit 55P03；账本仍空 | PASS | `test_concurrent_precheck_is_blocked` |
| 12 | 已发布目标 + 空账本 | 拒绝第二次 precheck | `NO_PRECHECK && published → fail` | 账本仍空；auth_probe_calls=0；exit 6 P0001 | PASS | `A16_EMPTY_LEDGER_PUBLISHED` |
| 13 | 生产 CLI 指定 `--auth-ledger` | 参数阶段拒绝 | `FORBIDDEN_CLI_PREFIXES` | exit 6 P0001 | PASS | `test_cli_adapter_injection_rejected` |
| 14 | T08 非白名单 adapter 路径 | 拒绝 | `allowed_test_adapter_path()` 固定 | 抛 GateError | PASS | `test_t08_rejects_non_whitelisted_adapter_path` |

## 结论

A-16 在第二轮修复后判定关闭。账本与 op、Journal 摘要、nonce、target 目录形成绑定；同一 op 不因 resume 产生第二次 precheck 或第二次 T08。ATTEMPTED 状态不重试属于有意 fail-closed，残差是需要人工处置瞬时失败。
