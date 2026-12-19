# P0-A 独立安全验收最终报告

任务编号：`GCOS-POST-E-P0-A-INDEPENDENT-SECURITY-ACCEPTANCE-001`  
关联实施任务：`GCOS-POST-E-P0-A-RESOLVE-UNKNOWN-SAFETY-CONTAINMENT-001`  
报告时间：2026-12-05T08:56:00Z  
验收性质：独立、只读、证据驱动；实施方自证不被接受为 PASS 依据。

---

## 1. 最终验收结论

```text
FINAL_ACCEPTANCE_STATUS: PASS_WITH_LIMITATIONS

P0_A_IMPLEMENTATION_COMPLETE: YES
P0_A_SOURCE_CONTAINMENT_INDEPENDENTLY_VERIFIED: YES
P0_A_UNQUALIFIED_INDEPENDENT_PASS: NO
P0_04_FINAL_CLOSURE: NO
P0_01_P0_02_P0_03_CLOSURE: NO
GCOS_COMMERCIAL_RELEASE_READY: NO
COMMERCIAL RELEASE STATUS: NOT READY
```

核心问题的分层回答：

> 是否已经从整个系统层面阻断未经 Provider 权威证据验证的 UNKNOWN 恢复成功及其后续 `GCOS_CASH_CLEARING` 过账链路？

```text
CURRENT_TYPESCRIPT_SOURCE: YES — 已阻断
CURRENT_PRODUCTION_DI_DEFAULT: YES — 证据适配器 fail-closed
EXISTING_COMPILED_DIST_RUNTIME: NOT_CONFIRMED — 旧 dist 仍含旧风险分支
FULL_DEPLOYED_SYSTEM: NOT_UNCONDITIONALLY_CONFIRMED
```

因此本次只能授予 `PASS_WITH_LIMITATIONS`，不能授予无保留 PASS。

---

## 2. 验收边界与声明

本次未执行以下操作：

```text
SOURCE_MODIFIED: NO
TEST_MODIFIED: NO
MIGRATION_CREATED: NO
MIGRATION_EXECUTED: NO
SQL_EXECUTED: NO
DATABASE_CONNECTED: NO
RLS_ROLE_GRANT_DEFINER_CHANGED: NO
PROVIDER_CONNECTED: NO
REAL_FUNDS_TOUCHED: NO
PRODUCTION_CONFIG_CHANGED: NO
DEPLOYMENT_EXECUTED: NO
F_G_H_AUTHORIZED: NO
P0_B_P0_C_P0_D_STARTED: NO
BACKUP_DELETED: NO
FULL_BACKUP_CREATED: NO
```

普通验收文档按 POLICY-004 增量同步 CURRENT，不创建新的正式完整代码备份。官方 `update-current` 已完成文件复制，但其收尾 `verify` 被既存长路径文档 mismatch 阻断；随后使用 Windows 扩展路径逐文件校验，六份新报告 SHA-256 与源文件一致，CURRENT 指针与增量日志已更新。该 verify 异常为既有备份系统长路径问题，不是本次验收报告内容错误。

---

## 3. 第一阶段：备份治理核验

| 项目 | 结果 |
|---|---|
| 备份 ID | `GCOS_BACKUP_20261205_160933` |
| 路径 | `<BACKUP_ROOT>/GCOS_BACKUP_20261205_160933` |
| 触发 | `CODE_CHANGE` |
| 创建时间 | `2026-12-05T08:23:52Z` |
| `BACKUP_PASS` | `2026-12-05T08:23:53Z` |
| `CURRENT_SET` | `2026-12-05T08:24:20Z` |
| 文件数 | 19,468 |
| ZIP 数 | 20 |
| ZIP CRC | PASS，坏包 0 |
| SHA-256 | PASS |
| 恢复抽样 | 12/12 PASS |
| missing / deleted | 0 / 0 |
| prune / format | 未发生 |

P0-A 源码修改时间均晚于备份创建时间，例如：

```text
refund-unknown-evidence.ts          2026-12-05T08:29:26Z
refund.ports.ts                     2026-12-05T08:29:36Z
fail-closed...adapter.ts            2026-12-05T08:29:47Z
refund.module.ts                    2026-12-05T08:30:11Z
refund.service.ts                   2026-12-05T08:31:41Z
refund-unknown-containment.test.ts  2026-12-05T08:34:32Z
```

判定：

```text
BACKUP_GOVERNANCE_STATUS: PASS
GOVERNANCE_EVIDENCE_INSUFFICIENT: NO
```

---

## 4. 第二阶段：源码与调用链核验

已独立核验：

- `resolveUnknown()` 当前实现与全部生产调用点；
- Migration 0027 Binding repository / service 查询路径；
- Binding 与 tenant、order、item、amount、currency、evidence 的关联校验；
- Evidence Digest 生成、传递、重算与可信边界；
- 生产 `FailClosedUnknownRecoveryEvidenceAdapter`；
- generation、状态转换、重复请求控制；
- 所有 `GCOS_CASH_CLEARING` 出现位置；
- Ledger posting 与 entitlement revocation 触发入口。

关键结论：

```text
PRODUCTION_CALLER_COUNT: 1
PRODUCTION_CALLER: PlatformRefundController.resolveUnknown()
CURRENT_SOURCE_WRITES_CASH_CLEARING_IN_RESOLVE_UNKNOWN: NO
DEFAULT_EVIDENCE_ADAPTER: UNAVAILABLE / FAIL_CLOSED
LEDGER_POSTING_FROM_UNKNOWN_RECOVERY: NOT_REACHABLE_BY_DEFAULT
ALTERNATE_SOURCE_BYPASS_FOUND: NO
```

生产仓储使用 PostgreSQL advisory transaction lock，不是仅进程内锁；但本次未连接 PG16，未验证跨进程运行态并发。

---

## 5. 第三阶段：安全负向测试核验

独立重跑：

```text
Test Files  6 passed (6)
Tests       67 passed (67)
```

P0-A 新增负向测试：

```text
15 / 15 PASS
```

当前完整 API 源码套件：

```text
Test Files  55 passed | 12 skipped (67)
Tests       535 passed | 159 skipped (694)
```

失败后统一断言保持：

```text
status: UNKNOWN
ledgerStatus: NOT_ATTEMPTED
providerFundSource: UNKNOWN
ledger posting calls: 0
entitlement revocation calls: 0
```

限制：

| 场景 | 覆盖状态 |
|---|---|
| 事务失败和重试 | INDIRECT_ONLY |
| 过账成功但调用响应丢失 | INDIRECT_ONLY |
| 跨进程并发 | 代码层有 advisory lock；运行态未验证 |

---

## 6. 第四阶段：冻结边界复核

| 范围 | 结果 |
|---|---|
| PAY-SM | 1/1 文件与备份一致 |
| PAY-EI | 23/23 文件与备份一致 |
| Financial Ledger v1 | 33/33 文件与备份一致 |
| Migration 0024 | 2/2 文件与备份一致 |
| Migration 0025 | 2/2 文件与备份一致 |
| Migration 0027 | 2/2 文件与备份一致 |
| Refund R2 | 冻结语义文件未改；10 个 P0-A 授权文件变更/新增 |

```text
FROZEN_BOUNDARY_STATUS: PASS
BYPASS_FOUND: NO
```

---

## 7. 第五阶段：Buyer HTTP wiring 失败归因

历史 5 个失败已逐项取得：

```text
1. does not accept Merchant Cookie as Buyer authentication — expected 500 to be 401, line 205
2. enforces Buyer CSRF even when a Merchant Session is present — expected 500 to be 403, line 223
3. rejects a Buyer Session already bound to a different formal account — expected 500 to be 401, line 247
4. requires both Buyer Cookie and formal account auth for identity links — expected 500 to be 401, line 255
5. POST /buyer/orders requires Buyer Session and CSRF — expected 500 to be 401, line 276
```

当前独立重跑：

```text
buyer-http-wiring.test.ts: 8/8 PASS
full API source suite: 535 passed / 159 skipped / 0 failed
```

归因：

- Buyer 测试与 P0-A 变更文件导入闭包交集为 0；
- 闭包内 44 个源码文件全部与前置备份一致；
- 没有证据支持 P0-A 引入回归；
- 历史失败不可复现，根因未最终确认，保留为环境/flaky 验收风险。

---

## 8. 限制项清单

| ID | 限制 | 影响 |
|---|---|---|
| L-01 | `apps/api/dist/refund/refund.service.js` 与 `dist_pre_final_20261204` 仍含旧 `GCOS_CASH_CLEARING` 分支 | 若直接运行 `start`（`node dist/main.js`）且未重建，旧逻辑可能生效 |
| L-02 | 生产证据适配器默认 fail-closed，Provider Retrieve 合同/API/字段/状态枚举未闭合 | P0-04 不能最终关闭 |
| L-03 | 事务失败/重试、过账成功但响应丢失无独立故障注入 | 仅间接覆盖，不能作为直接 PASS |
| L-04 | 跨进程并发未在 PG16 运行态验证 | 只有代码级 advisory lock 证据 |
| L-05 | 历史 Buyer 500 失败不可复现且根因未最终确认 | 保留环境/flaky 风险，不归因为 P0-A |

其中 L-01 是本次不能给出无保留 PASS 的主要限制。

---

## 9. 状态分层

| 层次 | 状态 |
|---|---|
| P0-A 实施完成 | YES，SOURCE_CODE_ONLY |
| P0-A 源码 containment 独立验收 | PASS_WITH_LIMITATIONS |
| P0-A 无保留独立 PASS | NO |
| P0-04 最终关闭 | NO |
| P0-01 / P0-02 / P0-03 关闭 | NO |
| F/G/H 授权 | NO |
| GCOS 商业发布就绪 | NO |

---

## 10. 交付物与哈希

| 文件 | 字节数 | SHA-256 |
|---|---:|---|
| `P0_A_INDEPENDENT_SOURCE_REVIEW.md` | 8623 | `1477f1554d1e0dca8dcb2e201169b294e7bf09a1fd19c934b500516052890984` |
| `P0_A_CASH_CLEARING_CALLCHAIN_AUDIT.md` | 7339 | `7dac0a888843000d255b8dd48da0b006c4024b4ebd95b7513b95437bc492f3c9` |
| `P0_A_SECURITY_NEGATIVE_TEST_VERIFICATION.md` | 6023 | `27ab3bc5121e355c5ebba83a742ccdf6e4c355be8c70901be1922825963e02c2` |
| `P0_A_FROZEN_BOUNDARY_INDEPENDENT_REVIEW.md` | 6559 | `9a8a5a29e8397fe49853ba56da8f9abb22c4a639f8e552e269b490939b46adc0` |
| `P0_A_BUYER_FAILURE_ATTRIBUTION.md` | 6376 | `eb0b6a7df69dba09d5929ff36bbdebea6168ad26f2b2a0da9aae314391e76476` |
| `P0_A_INDEPENDENT_ACCEPTANCE_REPORT.md` | 本文件 | 由收尾校验计算，不纳入自引用哈希表 |

---

## 11. 最终声明

```text
FINAL_ACCEPTANCE_STATUS: PASS_WITH_LIMITATIONS
UNQUALIFIED_PASS: NO
P0_04_CLOSURE: NO
P0_01_P0_02_P0_03_CLOSURE: NO
F_G_H_AUTHORIZED: NO
COMMERCIAL RELEASE STATUS: NOT READY
```
