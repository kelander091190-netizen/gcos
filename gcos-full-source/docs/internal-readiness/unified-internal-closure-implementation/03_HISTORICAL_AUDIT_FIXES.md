# 03 — 历史审计遗留问题修复核对

- 任务：GCOS-UNIFIED-INTERNAL-CAPABILITY-CLOSURE-IMPLEMENTATION-001
- 执行要求第 5 项：同步修复此前独立审计发现的所有可修复问题
- 核对时间：2026-12-15 04:15

## 1. Phase36/37 唯一工程 gap：D14-CURRENCY-GAP

**原始描述**：D14 备份捕获点后 3 份 E_SECURITY 文档 E≠CURRENT（时效 gap，非源码缺陷、非备份损坏）。

**核对结果**：

| 文档 | 时间戳 | 判定 |
|---|---|---|
| `E_SECURITY_RELIABILITY/01_ASSET_INVENTORY.md` | 2026-12-13 23:22 | 捕获点后未更新 |
| `E_SECURITY_RELIABILITY/02_THREAT_MODEL.md` | 2026-12-13 23:22 | 捕获点后未更新 |
| `E_SECURITY_RELIABILITY/03_PERMISSION_AUDIT.md` | 2026-12-13 23:30 | 捕获点后未更新 |
| `04_PERFORMANCE_REPORT.md` / `05_RELIABILITY_REPORT.md` | 2026-12-13 23:32 | 同期 |
| `06_BACKUP_RECOVERY_REPORT.md` / `07_SECURITY_FIXES.md` / `08_EVIDENCE_INDEX.md` | 2026-12-14 05:31 | 已更新 |

**处置**：本次 C-2 已执行全新完整备份 `GCOS_BACKUP_20261215_021217`（103,452 文件 / 26,960,476,118 B / SHA256+CRC+恢复 12/12 全 PASS），并生成本任务独立证据报告（00/01/02），**时效差由新备份+新证据覆盖**。原 3 份文档属 Phase36/37 历史归档，不改动（保持历史真实性）。

## 2. 备份元数据静态快照失真（原 00_BASELINE_INVENTORY §5 待修复项 #1）

| 项 | 原审计值 | 当前实测 | 结论 |
|---|---|---|---|
| `includedFiles` | 58,256（Phase32 静态快照） | **58,885** | 已更新 |
| `includedBytes` | 969,281,004 | **1,162,517,685** | 已更新 |
| `lastUpdatedAt` | 旧值 | 2026-12-14T05:25:27+08:00 | 已更新 |
| `keyFilesVerified` | — | 44 | 正常 |

**结论**：已修复（由后续 INIT-CURRENT 流程覆盖），无需再改。

## 3. TSV 末行 TAB 写成字面反引号（原 #2）

实测：
```
grep -c '`' <BACKUP_ROOT>/SOURCE_HASH_MANIFEST.tsv        → 0
grep -c '`' <BACKUP_ROOT>/CURRENT_HASH_MANIFEST.tsv       → 0
末行: tsconfig.base.json<TAB>520<TAB>3cab4e45...<CRLF>
```

**结论**：已修复（末行为真实 TAB `^I` + CRLF `^M$`），无需再改。

## 4. 本次新发现并已处理的审计问题

| 问题 | 处置 |
|---|---|
| `GITHUB_SNAPSHOT_INTEGRITY_REPORT.md` 远端停留在旧版（`d7b8ea1b`，4052 B CRLF），本地为新版（4413 B LF），三轮提交未同步 | 已在 `00_PRE_IMPLEMENTATION_READONLY_VERIFICATION.md` §3 记录。推送时须同步更正其中过期的 HEAD 表述（本地写 b272dc5，实际 HEAD ef14b8b） |
| 8 项验收原判据「缺 DB 持久化落地」表述失真 | 已在 `02_RECLASSIFICATION_AFTER_PG16.md` 按 L1/L2/L3 三层能力拆分解決 |
| 此前 grep 只搜 `*.controller.ts` 误判领域未实现 | 已纠正：四个领域模块齐备，仅缺 HTTP controller，已派发实施 |

## 5. 仍需保留的阻塞（不可内部修复）

| 项 | 原因 |
|---|---|
| S6–S8 商业 MFA enforce | 未授权，保持 shadow |
| 真实 Provider / 资金 / 渠道 / 邮件 / 短信 | BLOCKED_EXTERNAL / BLOCKED_AUTH |
| 0043/0044/0046 等 Migration 执行 | 任务书明令禁止 |
| 默认 InMemory cutover | 任务书明令禁止 |
| 生产 DB / 云部署 | 未授权 |
| `COMMERCIAL_RELEASE` | **NOT_READY**，不因代码实施改变 |
