# 方案 4 历史基线对账最终交付报告

**任务：** `GCOS-MIGRATION-LEDGER-HISTORICAL-BASELINE-RECONCILIATION-001`  
**优先级：** P0  
**唯一目标数据库：** `gcos_mvp05_rt_down_test`  
**创始人裁决：** 方案 4 — 依据真实数据库结构证据重建 V2 历史基线  
**报告时间：** 2026-12-02 GMT+8  
**执行类型：** 最终交付收尾，不是新一轮 Migration 执行

## 1. 最终结论

```text
FINAL CENTRALIZED VERIFICATION: PASS WITH NON-BLOCKING FINDINGS
LIFECYCLE 17 DOWN -> UP: PASS
LIFECYCLE COUNT: 17 baseline-applied migrations
NOT_APPLIED COUNT: 7 (0016_buyer_session ... 0022_bridge_quote_optional)
CENTRALIZED CHECKS: 36/36 PASS
STRUCTURE: 17 VERIFIED_APPLIED / 7 NOT_APPLIED / 0 NOT_VERIFIED
V2 CURRENT: 17 rows, all UP, generation 3
V2 APPLIED: 51 rows (17 baseline UP + 17 lifecycle DOWN + 17 lifecycle UP)
V2 ATTEMPTS: 36 terminal rows (34 SUCCEEDED + 2 formally resolved FAILED)
UNKNOWN / ATTEMPTING: 0
FROZEN MIGRATION FILES: 48/48 SHA match, unchanged
0013 / 0015: AUTHORIZED MANUAL PATH DEVIATIONS DISCLOSED
FULL 24-MIGRATION UP -> DOWN -> UP: NOT CLAIMED
COMMERCIAL RELEASE: NOT READY
```

本轮只在获批范围内完成 **17 项基线 lifecycle `DOWN → UP`**。这不是 24 项迁移的完整 `UP → DOWN → UP`；`0016_buyer_session` 至 `0022_bridge_quote_optional` 依据真实结构证据保持 `NOT_APPLIED`，未进入本轮生命周期。

## 2. 交付范围与授权边界

1. 保留 `0013_quote_fee:DOWN` 失败现场、dump、日志、状态 JSON 与 SHA 证据。
2. 对 `0001`–`0022` 逐项核对 Legacy 记录、冻结 UP/DOWN SQL、真实数据库结构标记。
3. 通过 successor V2 的基线扩展表达 `APPLIED` / `SUPERSEDED` / `NOT_APPLIED` / `NOT_VERIFIED`，未修改原 successor 控制文件。
4. `0022` 与 `0013` 的失败 attempt 均通过正式函数解析为 `FAILED / ROLLED_BACK`，未直接 SQL 改写账本。
5. 依据创始人“授权人工路径（推荐）”，对 `0013` 的 cluster-wide `DROP ROLE` 与 `0015` 的 fail-closed no-op 建立人工确认路径；冻结 SQL 文件未修改。
6. 在 17 项 lifecycle-applied 上执行严格逆序 DOWN，再按注册表顺序执行 UP。
7. 对最终状态执行集中只读验收、重算 SHA 清单并执行 P0 非破坏性备份。

## 3. 基线状态表

证据：`STRUCTURE_RECONCILIATION_20261202.json`、`STRUCTURE_RECONCILIATION_REPORT_20261202.md`、`BASELINE_STATE_PAYLOAD.json`。

| V2 基线状态 | 真实数量 | 判定依据 | 迁移范围 |
|---|---:|---|---|
| `APPLIED` | 16 | 选定结构标记全部存在，Legacy 行与冻结 UP/DOWN 文件 SHA 一致 | 0001–0008、0010–0015、0013 patch、0014a |
| `SUPERSEDED` | 1 | `0009` 的 4 参数 bootstrap / 2 参数 revoke 被 `0010` UP 覆盖；`0010` DOWN 会先恢复其签名，故按 lifecycle-applied 纳入 | `0009_platform_owner_lifecycle` |
| `NOT_APPLIED` | 7 | 选定结构标记全部不存在；Legacy `COMMITTED` 不作为结构证明 | 0016–0022 |
| `NOT_VERIFIED` | 0 | 无部分结构标记，无 Legacy/SHA 证据不一致项 | 无 |
| **合计** | **24** | 覆盖 registry 全部 24 个 migration_id | 0001–0022 |

关键例外：

- `0016_buyer_session` 的 `buyer_audit_log` 因 D-13 在 DOWN 中保留，不能作为 0016 已应用的证据。
- `0009` 的 `SUPERSEDED` 是生命周期映射，不表示原始 4/2 参数签名在最终库中可见。

## 4. V2 基线表

证据：`POST_UP_STATE_20261202_1756.json`、`FINAL_CENTRALIZED_VERIFICATION_20261202.json`。

| 项目 | 实际值 |
|---|---|
| 目标数据库 | `gcos_mvp05_rt_down_test` |
| 实时连接身份 | `gcos_test_admin` / server port `5432` |
| 权威控制源 | `infrastructure/db/postgres_migration_ledger_control_v2.sql` |
| 基线扩展 | `infrastructure/db/postgres_migration_ledger_control_v2_baseline_extension.sql` |
| `gcos_migration_baseline_v2` 行数 | 24 |
| 基线状态分布 | APPLIED 16 / SUPERSEDED 1 / NOT_APPLIED 7 / NOT_VERIFIED 0 |
| 基线 generation | 1 |
| 基线证据文件 | `STRUCTURE_RECONCILIATION_20261202.json` |
| 基线证据 SHA-256 | `fbb5a34fc958df399f6c2093096309fdc83c9f5c55fd4ad78f3a21385e64bf18` |
| 基线恢复审计表行数 | 1 |
| 恢复审计证据 | `BASELINE_STATE_PAYLOAD.json` |
| 恢复审计证据 SHA-256 | `03dfa4e461ec59ab7386a6f49168220634a6b2c8290b2c8e5b9782edbbc44de2` |

## 5. current / applied / attempt 状态表

证据：`POST_UP_STATE_20261202_1756.json`。

| 表 | 真实行数 | generation | 方向 / 状态分布 | 说明 |
|---|---:|---|---|---|
| `gcos_migration_registry_v2` | 48 | — | 24 UP + 24 DOWN | registry 全部冻结文件 SHA 一致 |
| `gcos_migration_current_v2` | 17 | 3 | 17 UP | 仅含 17 项 lifecycle-applied；0016–0022 不在 current |
| `gcos_migration_applied_v2` | 51 | 1 / 2 / 3 | 17 UP(gen1) + 17 DOWN(gen2) + 17 UP(gen3) | 每行 SHA 按方向与 registry 一致 |
| `gcos_migration_attempt_v2` | 36 | 2 / 3 | 34 SUCCEEDED + 2 FAILED；DOWN 19 次 + UP 17 次 | 全部终态；无 UNKNOWN / ATTEMPTING |
| `gcos_migration_applied` (legacy) | 24 | — | 24 UP / COMMITTED | 仅保留历史证据，不参与当前状态判定 |

失败 attempt 明细：

| attempt | migration | direction | generation | 状态 | transaction_result | 处置证据 |
|---:|---|---|---:|---|---|---|
| 1 | `0022_bridge_quote_optional` | DOWN | 2 | FAILED | ROLLED_BACK | `gcos_migration_attempt_abort_v2`，证据 `PRE_FREEZE_STATE_20261202_172313.json` |
| 6 | `0013_quote_fee` | DOWN | 2 | FAILED | ROLLED_BACK | `gcos_migration_attempt_abort_v2`，证据 `LIFECYCLE_DOWN_STOP_RECORD_20261202_1732.md` |
| 7 | `0013_quote_fee` | DOWN | 2 | SUCCEEDED | COMMITTED | `MANUAL-DROP-ROLE-NOOP-CONFIRMED` |
| 2 | `0015_security_definer_owner_hardening` | DOWN | 2 | SUCCEEDED | COMMITTED | `MANUAL-NOOP-CONFIRMED` |

## 6. DOWN / UP 实际执行顺序

证据：`LIFECYCLE_DOWN_MANUAL_RETRY.log`、`LIFECYCLE_UP_EXECUTION.log`。

### 6.1 DOWN 实际顺序

```text
0015_security_definer_owner_hardening:DOWN  (人工 no-op)
0014_cart:DOWN
0014a_cart_guard_fix:DOWN
0013_quote_access_write.patch:DOWN
0013_quote_fee:DOWN                        (首次 FAILED，随后人工路径 SUCCEEDED)
0012_website_public_index_acl:DOWN
0011_website_builder:DOWN
0010_platform_owner_audit_identity:DOWN
0009_platform_owner_lifecycle:DOWN
0008_platform_owner_uniqueness:DOWN
0007_platform_admin:DOWN
0006_orders_delivery:DOWN
0005_file_scan_security:DOWN
0004_product:DOWN
0003_file_object:DOWN
0002_store:DOWN
0001_auth_tenant:DOWN
PHASE_DOWN_RETRY_EXIT=0
```

| DOWN 统计 | 数量 |
|---|---:|
| 基线范围内成功 | 17 |
| 失败后正式解析并人工重试成功 | 1（`0013_quote_fee`） |
| 基线范围外跳过 | 7（0016–0022） |
| 成功 attempt 总数 | 17 |
| FAILED attempt 总数 | 2（含 0022 基线前失败与 0013 首次失败） |

### 6.2 UP 实际顺序

```text
0001_auth_tenant:UP
0002_store:UP
0003_file_object:UP
0004_product:UP
0005_file_scan_security:UP
0006_orders_delivery:UP
0007_platform_admin:UP
0008_platform_owner_uniqueness:UP
0009_platform_owner_lifecycle:UP
0010_platform_owner_audit_identity:UP
0011_website_builder:UP
0012_website_public_index_acl:UP
0013_quote_fee:UP
0013_quote_access_write.patch:UP
0014a_cart_guard_fix:UP
0014_cart:UP
0015_security_definer_owner_hardening:UP
SKIP_OUT_OF_BASELINE_SCOPE 0016_buyer_session:UP
SKIP_OUT_OF_BASELINE_SCOPE 0017_buyer_identity:UP
SKIP_OUT_OF_BASELINE_SCOPE 0018_quote_line:UP
SKIP_OUT_OF_BASELINE_SCOPE 0019_checkout_attempt:UP
SKIP_OUT_OF_BASELINE_SCOPE 0020_guest_order_trust_anchor:UP
SKIP_OUT_OF_BASELINE_SCOPE 0021_order_fulfillment_bridge:UP
SKIP_OUT_OF_BASELINE_SCOPE 0022_bridge_quote_optional:UP
PHASE_UP_EXIT=0
```

| UP 统计 | 数量 |
|---|---:|
| 基线范围内成功 | 17 |
| 基线范围外跳过 | 7（0016–0022） |
| 成功 attempt 总数 | 17 |
| FAILED attempt 总数 | 0 |

## 7. 测试与静态核验

| 项目 | 实际命令 / 证据 | 结果 |
|---|---|---|
| 离线单元测试 | `python -m unittest discover -s scripts -p test_migration_ledger_successor.py` | `Ran 24 tests — OK` |
| registry 静态核验 | `migration_ledger_executor_v2.py --verify-registry` | rows=48，migration_ids=24，down_is_exact_reverse=true，file_sha_all_match=true |
| 最终结构只读核对 | `migration_ledger_historical_structure_audit.py` → `FINAL_STRUCTURE_RECONCILIATION_20261202.json` | 17 VERIFIED_APPLIED / 7 NOT_APPLIED / 0 NOT_VERIFIED |
| 集中验收 | `migration_ledger_roundtrip_final_verifier.py` → `FINAL_CENTRALIZED_VERIFICATION_20261202.json` | 36/36 PASS |
| 新增验收脚本语法 | `python -m py_compile scripts/migration_ledger_roundtrip_final_verifier.py` | PASS |
| 最终 SHA 清单 | `sha256sum -c SHA256_MANIFEST.txt` | 36/36 OK |
| 冻结文件 SHA | registry 对照工作区 48 个 UP/DOWN 文件 | 48/48 一致 |
| UNKNOWN 全局 guard | `gcos_migration_assert_no_unknown_attempt_v2()` 只读调用 | 无异常，UNKNOWN 0 |

集中验收首次运行发现 2 项**验收器逻辑判定偏差**（0009 `SUPERSEDED_BY_0010` 结构口径、applied 行排序口径），已合并为一次修正并复跑；修正只涉及只读验收脚本 `scripts/migration_ledger_roundtrip_final_verifier.py`，未修改数据库、冻结 Migration、控制 SQL 或执行账本。复跑结果 36/36 PASS。

## 8. 非阻断项与人工路径限制

1. **N1 — 0013 人工路径已授权偏差。** 冻结 `infrastructure/db/0013_quote_fee.down.sql` 保持不变。该文件中的 cluster-wide `DROP ROLE IF EXISTS gcos_s1_owner;` **未执行**，只在运行时被注释为 no-op；不得声称原始 `DROP ROLE` 已完成验证。证据为 `0013_MANUAL_CONFIRMATION.md`、attempt 6/7 与 `MANUAL-DROP-ROLE-NOOP-CONFIRMED`。
2. **N2 — 0015 人工 no-op 已授权偏差。** DOWN 阶段没有执行冻结的 fail-closed no-op SQL，只通过 successor V2 函数记录人工确认状态；不得声称冻结 no-op SQL 已完整执行。证据为 attempt 2 的 `MANUAL-NOOP-CONFIRMED`。
3. **N3 — 非完整 24 项生命周期。** 0016–0022 保持 `NOT_APPLIED`，24 项完整 roundtrip 明确 `NOT CLAIMED`。
4. **N4 — 商业发布关闭。** 生产 DB/Redis、支付 Provider、真实资金/退款、邮件、云部署、S6–S8 均未授权，`COMMERCIAL RELEASE: NOT READY`。

## 9. P0 非破坏性备份与验证

| 项目 | 实际值 |
|---|---|
| 备份编号 | `GCOS_BACKUP_20261202_180348` |
| 备份路径 | `<BACKUP_ROOT>/GCOS_BACKUP_20261202_180348` |
| 策略 | `GCOS-PERMANENT-BACKUP-POLICY-001`，`NON_DESTRUCTIVE (--no-prune)` |
| 文件数量 | 10878 |
| 总字节数 | 1,079,847,408 |
| ZIP 数量 | 22 |
| 逐文件 SHA-256 校验 | 10878/10878 PASS |
| ZIP CRC / testzip | 22/22 PASS |
| 关键文件完整性 | 8/8 PASS |
| 恢复抽样 | 12/12 PASS，mismatches 0 |
| 缺失文件 | 0 |
| 删除 / prune | 无删除，`PRUNE_SKIPPED` |
| backup_log append | `BACKUP_PASS` |

备份生成文件 SHA-256：

| 生成文件 | SHA-256 |
|---|---|
| `GCOS_BACKUP_REPORT.md` | `308a51facb762a2a419b044f52b19967d012047bd90a759c9deff9a3d72017bd` |
| `manifests/FILE_MANIFEST.csv` | `df501d3362b49d18258d71de776ad43f8b0c6c7501e5080d36c1a9f108661a34` |
| `manifests/BACKUP_META.json` | `c9dad35c628babb630eebefffde6525adba9fe5dc153dd32a1b2af0d8690cb43` |
| `manifests/RESTORE_SAMPLE.json` | `de2e1575e59f03703a00167df61c1331843bbf18835e96ae427edea8de032d59` |

说明：备份系统不提供单一“整备份 SHA-256”；上表列出实际生成并已验证的备份清单/元数据 SHA-256。ZIP 明细见备份内 `GCOS_BACKUP_REPORT.md`。

## 10. 最终 SHA 清单一致性

证据：`SHA256_MANIFEST.txt`。

```text
MANIFEST_ENTRIES: 36
sha256sum -c SHA256_MANIFEST.txt: 36 OK, 0 FAILED
```

清单覆盖本报告、集中验收 JSON、最终结构 JSON、POST-UP 状态 JSON、失败/停止记录、日志、dump、授权与人工路径证据，以及 9 个权威源码/控制文件。清单自身不纳入 SHA 校验，避免自引用。

生成顺序：先定稿最终报告、交付摘要与证据索引，再按现有清单生成流程写入 `SHA256_MANIFEST.txt`，随后执行全量 `sha256sum -c`。若报告在清单生成后发生任何文字修正，必须同步重算清单并再次全量校验。本轮对第 7 节数字冲突的修正已按该顺序执行，修正后 36 项有效条目全部重新校验通过，不存在报告定稿后未重新校验的情况。

## 11. 最终状态

```text
GCOS-MIGRATION-LEDGER-HISTORICAL-BASELINE-RECONCILIATION-001: PASS WITH NON-BLOCKING FINDINGS
LIFECYCLE 17 DOWN -> UP: PASS
FINAL CENTRALIZED VERIFICATION: 36/36 PASS
0013 / 0015: MANUAL PATH LIMITATIONS DISCLOSED
0016-0022: NOT_APPLIED
FULL 24-MIGRATION ROUNDTRIP: NOT CLAIMED
P0 BACKUP GCOS_BACKUP_20261202_180348: PASS
COMMERCIAL RELEASE: NOT READY
```
