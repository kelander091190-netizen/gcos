# UNKNOWN 阻断与受控恢复验证报告（V2）

**证据：** `OFFLINE_TESTS.log`、`MIGRATION_LEDGER_V2_STATE_MODEL.md`  

---

## 1. 已关闭问题

| 审计发现 | V2 修复 | 验证 |
|---|---|---|
| UNKNOWN 可被 `attempt_finish` 二次改写 | `attempt_finish_v2` 只选择 `ATTEMPTING` 行 | `test_unknown_cannot_be_rewritten_by_finish` PASS |
| UNKNOWN 全局停止只是流程规则 | `gcos_migration_assert_no_unknown_attempt_v2()` 无参数，检查所有 attempt | `test_global_unknown_blocks_new_attempt` PASS |
| `attempt_resolve` 证据仅非空 | 需要证据引用长度 ≥8 与小写 hex(64) 证据 SHA-256 | `test_resolve_requires_verifiable_evidence` PASS |
| UNKNOWN 可在无证据时变终态 | 仅 `attempt_resolve_v2()` 可终态化 UNKNOWN，并校验 APPLIED 历史 | `test_resolve_unknown_with_evidence` PASS |

---

## 2. 终态化规则

```text
attempt_finish_v2(outcome='UNKNOWN'):
  ATTEMPTING -> UNKNOWN
  transaction_result = UNKNOWN
  finished_at = NULL

attempt_finish_v2(outcome='SUCCEEDED'|'FAILED'):
  only ATTEMPTING accepted
  UNKNOWN rejected

attempt_resolve_v2(status='SUCCEEDED'):
  only UNKNOWN accepted
  evidence_ref length >= 8
  evidence_sha256 matches ^[0-9a-f]{64}$
  APPLIED row for same (migration_id,direction,generation,sha) must exist

attempt_resolve_v2(status='FAILED'):
  same evidence requirements
  APPLIED row must not exist
```

---

## 3. 离线测试结果

```text
Ran 16 tests
OK
```

包括 UNKNOWN 二次改写阻断、全局 UNKNOWN 阻断、证据缺失阻断、证据 SHA 缺失阻断和受控恢复成功路径。

---

## 4. 边界

该报告证明离线状态机和 SQL 控制语义一致，不证明真实 PostgreSQL 中已执行 DDL 或触发函数。阶段 B 仍未授权。
