# REPAIR005 独立进程硬崩溃测试报告

测试方法：`tests/credgen/test_independent_process_hard_crash.py` + `tests/credgen/hardcrash_worker.py`

性质：真正的独立操作系统进程测试，不使用 mock 抛异常代替进程终止。

## 1. 崩溃机制

- worker 的 `rotate-crash` 模式执行完整离线 rotate（Fake Adapter + 合成凭证 + 临时目录）。
- 在 `write_journal(journal_path, published)` 成功之后、`rebind_recovery_evidence()` 调用之前，调用 `os._exit(77)` 强制终止进程。
- `os._exit` 不执行 Python 的 `except`、`finally`、`atexit` 或任何清理性状态修复；`cmd_rotate()` 的异常处理器、`enter_recovery()` 均不会执行。
- 副作用计数在 `os._exit` 前用 `os.fsync` 落盘，仅用于测试观测，不修改业务状态。

## 2. 现场真实性

独立捕获脚本 `CAPTURE_HARDCRASH_EVIDENCE.py` 的实测输出：

```text
worker_exit=77
journal_phase=S0.7
journal_publish_state=PUBLISHED
evidence_publish_state=PUBLISH_INTENT
evidence_published=false
```

现场原始磁盘字节保存在 `hardcrash_scene_bytes_*/`，逐文件 SHA 与字节数在 `HARDCRASH_SCENE_MANIFEST_*.csv`，摘要在 `HARDCRASH_SCENE_SUMMARY_*.json`。

恢复测试在**同一目录、同一文件路径**下启动新的独立进程，不复制现场到其它目录，避免绝对路径伪影。

## 3. 测试结果

```text
Ran 19 tests in 37.5s
OK
```

用例清单：

| 编号 | 用例 | 结果 |
|---|---|---|
| 01 | 硬崩溃现场合法性（S0.7/PUBLISHED + PUBLISH_INTENT/false + receipt 有效 + target SHA 匹配） | PASS |
| 02 | 合法现场独立进程 resume 收敛（Evidence 重绑为 PUBLISHED/true） | PASS |
| 03 | 二次 resume 幂等（无重复 COMMIT/发布/认证，target/receipt 字节不变） | PASS |
| 10 | Receipt 缺失 → Fail-Closed | PASS |
| 11 | Receipt 自校验失败 → Fail-Closed | PASS |
| 12 | Receipt 与 Journal 不匹配 → Fail-Closed | PASS |
| 13 | Target 不存在 → Fail-Closed | PASS |
| 14 | Target SHA-256 不匹配 → Fail-Closed | PASS |
| 15 | publish_nonce 不匹配 → Fail-Closed | PASS |
| 16 | Evidence 内容自校验失败 → Fail-Closed | PASS |
| 17 | Journal 损坏 → Fail-Closed | PASS |
| 18 | 非法 publish_state → Fail-Closed | PASS |
| 19 | op 不匹配 → Fail-Closed | PASS |
| 20 | recovery_id 不匹配 → Fail-Closed | PASS |
| 21 | 缺少 intent → Fail-Closed | PASS |
| 22 | 历史 P4 状态 → Fail-Closed，不自动兼容 | PASS |
| 23 | 连续三次 resume 无重复发布/COMMIT 副作用 | PASS |
| 24 | Evidence 持久化失败 → Fail-Closed | PASS |
| 25 | Evidence 持久化后进程再次崩溃 → 只补做未完成 T08，无重复 COMMIT/发布/precheck | PASS |

## 4. 副作用约束

正向恢复用例（02）的独立进程副作用记录：

- `commit_calls == 0`、`commit_events == 0`：不重复 DB COMMIT。
- Target 文件 SHA-256 恢复前后不变：不重复 `os.replace()` 发布。
- Receipt 文件 SHA-256 恢复前后不变：Receipt 未被非必要覆盖。
- precheck 由账本 digest 与 `assert_precheck_once` 保证不重复；T-08 由账本 `record_t08_attempt_once` / `assert_exactly` 保证不重复。
- 二次/多次 resume 用例（03、23）验证 `commit_calls == 0`、`commit_events == 0`，target/receipt 字节不变。

## 5. 与既有测试的区别

PIR004 的 `test_07_journal_published_evidence_rebind_crash_resumes` 用 mock 让 `rebind_recovery_evidence()` 抛 `FencingError`，该异常被 `cmd_rotate()` 的 `except` 捕获并调用 `enter_recovery()`，把状态改写为 S6/PUBLISHED 后才 resume。它不是真实进程终止现场。

本轮新增测试用 `os._exit` 在两条持久化语句之间终止真实进程，不执行任何业务异常处理器，精确覆盖 PIR004 独立审计发现的 W6 窗口。
