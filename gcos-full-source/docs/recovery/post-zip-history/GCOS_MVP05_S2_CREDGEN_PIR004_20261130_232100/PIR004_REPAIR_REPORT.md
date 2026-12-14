# GCOS PIR004 定向源码修复报告

任务：`GCOS-MVP05-S2-CREDGEN-PUBLISH-EVIDENCE-RECOVERY-REPAIR-004`

最终结论：

```text
REPAIR PASS — READY FOR INDEPENDENT AUDIT
```

本结论仅指离线源码级修复与行为级测试通过，不代表真实 PostgreSQL、真实 Windows/NTFS 断电或生产环境验证通过。

## 1. 已关闭目标

- 采用创始人批准的 PIR 方案：新增 `S0.6/PUBLISH_INTENT` 与 `S0.7/PUBLISHED`。
- 发布前持久化目标路径、文件名、目标 SHA-256、publish_nonce 与操作身份；intent 未落盘不得发布。
- 发布成功后原子写 receipt、重读复核、推进 Journal、幂等重绑 Evidence。
- 显式 resume 按五类状态恢复；历史 P4 现场不具备新证据时保持 Fail-Closed，不使用方案 A 自动兼容。
- 不重复 COMMIT、不重复发布、不重复 precheck、不重复 T-08；A-16 账本约束保留。
- SEC-14 输出仅安全 SQLSTATE；receipt 不含秘密；receipt 自校验不称为数字签名。

## 2. 修改范围

修改 5 个文件、新增 1 个测试文件：

```text
scripts/credgen/state.py
scripts/credgen/credgen.py
tests/credgen/test_fencing.py
tests/credgen/test_recovery_auth_repair.py
tests/credgen/test_commit_persistence_repair.py
tests/credgen/test_publish_receipt_repair.py (新增)
```

未修改 D21–D24、DL-01、D21 保护脚本、t08_auth_gate.py、production_adapter.py、fake_adapter.py、test_lock_semantics.py 或任何历史审计证据。

## 3. 验证

- 原有 75 项回归：75/75 PASS。
- 新增 PIR 故障注入：24/24 PASS。
- 全量：99/99 PASS。
- 冻结三项：MATCH。
- 执行前源码/测试基线 9/9 MATCH；上一轮审计证据 11/11 MATCH。
- Windows/NTFS 断电与真实环境保持 NOT TESTED。

## 4. 后续流程

本轮完成后应冻结源码与测试，进入独立只读审计；不得据此自动进入真实 PostgreSQL 验证、真实凭证操作或正式发布。
