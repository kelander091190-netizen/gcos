# 08 — 测试数字 / 备份 / 证据索引

## 1. 测试数字（来自最终内部完成轮，配套日志见 evidence/）

| 层 | 结果 |
|---|---|
| API `tsc` | 0 |
| API 全量 vitest | **203 files passed / 21 skipped；1843 passed / 218 skipped（合计 2061）**，EXIT 0 |
| API `nest build` | EXIT 0 |
| Web `tsc` | 0 |
| Web vitest | **21 files / 323 passed**（一次文件系统扫描 flaky 超时，单独重跑 17/17、全量重跑全绿） |
| Web `next build` | EXIT 0（独立 distDir，W3 dup verify；BUILD_ID `JZLowGnE…`） |
| PG16 迁移 | 0056–0060 65/0；0061–0064 192/0；0065 24/0；0066 108/0 |
| Outbox 并发 | 28 PASS / 0 FAIL（真 PG16） |
| Media | 故障注入 3/3；DRAFT HTTP 5/5；media vitest 13 files/364 |
| Step-up HTTP Ticket | PASS 22 / FAIL 0 / BLOCKED 6 / SKIP 0；修复后聚焦重跑 3/3 |
| 浏览器 E2E | Edge 159 headless，购买主链 35 PASS / 0 FAIL；X04 PASS；移动端 MB01–MB04 PASS；20 项完整场景未全跑 |
| 账户生命周期 | identity vitest 12 files / 71；HTTP 403 `ACCOUNT_CLOSURE_OPEN_ORDERS` |
| Commerce 浏览器+HTTP | 35 PASS / 0 FAIL，X04 PASS（单 runner 保证服务存活） |
| 依赖 audit | critical 0 / high 0 / moderate 4 / low 0（未删依赖、未关扫描） |
| 敏感扫描 | 21 条分诊 BENIGN（历史示例/测试夹具），真实凭据 0 |

> 上述数字大多在 HEAD `86b97501…`–`340f253b…` 区间取得；最终 HEAD `bc1244df…` 只追加台账 / 备份证据 / SHA256SUMS。下一轮须按 `05` §6 收口版本对应关系；不得把 SKIP / BLOCKED 计入 PASS。

## 2. I 盘唯一滚动备份（交接时点现场实测）

| 项 | 实测值 |
|---|---|
| 路径 | `<BACKUP_ROOT>\CURRENT`（唯一备份，无第二份完整副本） |
| 文件数 | **68,271** |
| 字节数 | **2,688,416,624 B**（≈2.50 GiB） |
| 排除文件 | 39,717 / 13,619,987,013 B（不计入备份） |
| keyHash | 44/44 |
| restore 抽样 | 35/35，`result=PASS` |
| 最后同步 | 2026-12-18T09:56:35+08:00，`INCREMENTAL_SYNC_PASS` |
| 上次同步明细 | newFiles 828 / modifiedFiles 69 / copiedFiles 897 / copiedBytes 2,157,935；deletedInSourceNotPropagated 9 |
| 元数据文件位置 | `<BACKUP_ROOT>/BACKUP_METADATA.json`、`<BACKUP_ROOT>/RESTORE_VERIFICATION.json`、`<BACKUP_ROOT>/ROLLING_SYNC_LOG.ndjson`、`<BACKUP_ROOT>/KEY_HASH_VERIFICATION.tsv`（在 `<BACKUP_ROOT>` 根，**不在** `CURRENT` 内） |
| metadata 字段 | `singleRollingBackup=true`、`retention=1`、`stagingIsWorkingCopyNotRestorePoint=false` |

备份规则与唯一命令见 `07` §1。历史 staging 已改名移出备份根（如 `<BACKUP_ROOT>_STAGING_LEFTOVER_20261217C`），不删除、不清理。

## 3. 证据索引

- 最新交付：`docs/internal-readiness/final-internal-completion/`
  - `GCOS_FINAL_INTERNAL_COMPLETION_REPORT.md` / `.csv`(143 行) / `.md`
  - `GCOS_FINAL_ACCOUNT_LIFECYCLE_REPORT.md` / `GCOS_FINAL_W3_ACCEPTANCE_REPORT.md` / `GCOS_FINAL_ADMIN_INTEGRATION_REPORT.md`
  - `GCOS_FINAL_SECURITY_REMEDIATION_REPORT.md` / `GCOS_FINAL_ARCHITECTURE_DECISIONS.md` / `GCOS_FINAL_REMAINING_EXTERNAL_DEPENDENCIES.md`
  - `GCOS_FINAL_INTERNAL_COMPLETION_REPORT.md` / `GCOS_FINAL_RELEASE_READINESS_REPORT.md` / `STEP_UP_HTTP_TICKET_REPORT.md`
  - `SHA256SUMS`（277 条，覆盖该目录产出物与证据）
  - `evidence/`：`ACCOUNT_CLOSURE_PREREQ_HTTP.md`、`ROLLING_VERIFY_FINAL.json`、`W2_TEMPLATE_DUPLICATE_IMPLEMENTATION.md`、`api_full_suite.log`、`next_build.log`、`vitest_phaseG_retry.log`、`vitest_web.log`、`web_full_suite.log`、`step_up_ticket/`（含 HTTP Ticket 各轮日志）
- 前序：`docs/internal-readiness/next-platform-completion-commercial-closure/`（26+ 报告、`PLATFORM_FUNCTION_PRIVILEGE_AUDIT.csv` 44 行、`NO_RLS_TABLE_CLASSIFICATION.csv` 35 行、`DELETE_PRIVILEGE_REVIEW.csv`、`GCOS_FINAL_REMAINING_GAPS.md` G-01…G-17、SHA256SUMS 131 条）。
- 更早：`docs/internal-readiness/next-security-boundary-commerce-final/`、`next-platform-security-commerce-media/`、`phase-e-evidence-closure/`、`phase36-37/`。
- 前端 / 统一基线：`docs/frontend-handoff/`（77 页面 / 276 operations / 247 paths）、`docs/unified-completion/`（12 顶层 + 13 contracts）。
- 数据库：`infrastructure/db/0066_phase_platform_security_boundary.sql`（22,097 B，SHA `6b3360d5…`）与 down（12,861 B，`a42aecba…`）；`scripts/next_0066_db_verify.sh` 108/0。

## 4. SHA256SUMS 口径

- 本交接目录 `SHA256SUMS` 覆盖 `00`–`09` 十份 Markdown（不含自身）。
- 各交付目录的 `SHA256SUMS` 是对应目录的产出物校验和；不要混用不同目录的 SUM。
- 校验方式（在目录内）：`sha256sum -c SHA256SUMS`；证据文件在 Git 克隆中须以 LF 落盘后回读 blob 哈希比对。
- 本交接包文件尚未提交 Git（见 `00` §3）；纳入交付分支须在下一轮核验后单独授权。
