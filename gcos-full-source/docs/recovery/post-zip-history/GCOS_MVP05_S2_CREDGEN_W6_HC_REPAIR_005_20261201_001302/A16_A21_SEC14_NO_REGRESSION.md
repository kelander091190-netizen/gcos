# A-16 / A-21 / SEC-14 无回归证据（REPAIR005）

## 验证方式

`FULL_TEST_RUN_REPAIR005.log`：全量 `python -m unittest discover -s tests/credgen -p "test_*.py" -v`，118/118 PASS。

原 75 项、PIR004 24 项测试均未删除、未跳过、未降低断言；本轮仅新增 19 项独立进程测试与 2 个 worker/测试文件。

## A-16（认证账本跨恢复绑定）

- `test_fencing`、`test_recovery_auth_repair`、`test_publish_receipt_repair` 中全部 A-16 相关测试通过。
- 独立进程硬崩溃测试中，`ledger.assert_digest`、`assert_precheck_once`、`record_t08_attempt_once`、`assert_exactly` 全部保留；正向恢复不重复 precheck/T-08。
- 账本路径仍由 Journal 绑定校验（`validate_auth_ledger_path`），生产 CLI 仍禁止 `--auth-ledger` 覆盖。

## A-21（Journal/Evidence 单次读取与 TOCTOU）

- `test_journal_is_read_exactly_once_during_resume`：PASS。
- `test_evidence_is_read_exactly_once_and_later_change_is_ignored`：PASS。
- 本次修复中曾尝试"重读磁盘做最终复核"，导致这两项失败；已改为验证 `recover_publish_state()` 返回的、已原子持久化的对象间一致性，不再调用 `read_journal`/`read_recovery_evidence`，两项恢复 PASS。

## SEC-14（异常信息仅安全 SQLSTATE）

- `test_23_sec14_no_secret_leak_on_receipt_failure` 等全部通过。
- 新增合法落后态分支的所有失败路径均调用 `fail("P0001")`，不回显异常文本、DSN、密码、verifier 或连接对象。
- `hardcrash_worker.py` 在 Journal 损坏/字段异常时归一为 `os._exit(6)`，不打印异常内容。
- 故障注入使用 `FencingError("P0001")`，仅承载白名单 SQLSTATE。

## 冻结约束

- D21–D24、DL-01、D21 保护脚本未修改，见 `FROZEN_BASELINE_CHECK.txt`。
- t08_auth_gate.py、production_adapter.py、fake_adapter.py、原三个测试文件未修改，见 `UNCHANGED_FILES_CHECK.csv`。
