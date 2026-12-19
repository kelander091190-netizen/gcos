# 03 — 当前代码基线（交接时点真实核验）

> 本节数据来自交接任务开始时对 Git 远端 / 本地 / E 盘工作区 / I 盘备份的**现场复核**，不沿用报告中可能过期的字段。

## 1. Git 真实状态（2026-12-18 复核）

| 项 | 真实值 |
|---|---|
| 仓库 | `kelander091190-netizen/gcos` |
| 交付分支 | `delivery/full-source-20261214` |
| `refs/heads/delivery/full-source-20261214`（远端） | **`bc1244df1530bd5678760e16444b4780bc5cd2fc`** |
| 本地 clone HEAD | **`bc1244df1530bd5678760e16444b4780bc5cd2fc`** |
| `refs/heads/main`（远端，恒定不动） | `aeeb3afde795c2aa420bf9b8df99c031f2bffa6c` |
| 当前分支 | `delivery/full-source-20261214` |
| `git status --porcelain` | 空（工作区干净） |
| E 盘权威工作区 `.git` | 不存在（源码无 Git 元数据，HEAD 由交付克隆只读核验） |

复核命令（可复现）：
```
git -C <USER_HOME>/gcos_git_work/gcos_remediation_clone \
  ls-remote origin refs/heads/delivery/full-source-20261214 refs/heads/main
git -C <USER_HOME>/gcos_git_work/gcos_remediation_clone rev-parse HEAD
git -C <USER_HOME>/gcos_git_work/gcos_remediation_clone status --porcelain
```

## 2. 本地克隆与工作区路径

- Git 仓库根：`<USER_HOME>/gcos_git_work/gcos_remediation_clone`
- 源码子目录：`<USER_HOME>/gcos_git_work/gcos_remediation_clone/gcos-full-source`
- 唯一权威工作区（事实源，无 `.git`）：`<AUTHORITY_WORKSPACE>`
- 同步方式：E 盘为权威；改动用 `shutil.copyfile` 同步到克隆；Git 证据文件用 `git -c core.autocrlf=false add -f` 提交（避免 CRLF 破坏证据 blob 哈希）。
- 推送规则：只 fast-forward，禁止强推 / 合并 / PR / 改 `main`。

## 3. 见证提交链（由新到旧）

| 提交 | 说明 |
|---|---|
| `bc1244df` | GCOS-FINAL-INTERNAL-COMPLETION backup verify evidence：rolling sync PASS 68,271 文件 / 2,688,416,624 B，verify PASS manifestHash `6be7f0ff`，刷新 SHA256SUMS。**当前 HEAD** |
| `9a021f16` | final bookkeeping：internal completion report / release readiness / SHA256SUMS |
| `340f253b` | 实现提交：证据收口 + Step-up 源码/HTTP Ticket + KYB 语义 + 两处 Step-up 缺陷修复 + 账户关闭前置检查（HTTP 403 证据） + W2 模板复制 API + compat matrix + 前端 fail-closed + 143 行矩阵与决策包 |
| `86b97501` | GCOS-NEXT final closure：后端 Step-up、0066 再验证、PRD136 复核、DB 权限决策包、Commerce 35/0 + X04、SHA256SUMS 131 条 |
| `b162f789` | 0066 安全审计探针修正（直接 gcos_app / gcos_platform_app 登录代替 superuser SET ROLE，session_user 正确性） |
| `8dbf792b` | GCOS-NEXT rolling backup evidence（67,419 文件 / 2,686,246,351 B） |
| `47e1d586` | Platform completion docs + 0066 后安全证据 |
| `98a4e708` | Platform completion 127 文件：Media retry/pool、reporting 回归修复、Outbox 并发、admin/media 完整性与审计报告 |
| `c03f803a` / `409d1570` / `b2a7559f` | reporting 平台池分流、Media retry 修复、0066 后 DEFINER 池切换 |

## 4. 报告 HEAD 字段过期说明（重要）

`docs/internal-readiness/final-internal-completion/` 下多份报告写：
- `GIT_BASELINE = 86b9750189a289ece6a569eb26e77f22946ae837`（任务开始时基线）
- `GIT_FINAL_HEAD = 340f253b…`（实现提交，非最终 HEAD）

这两者都是**中途快照**。交接与下一次任务的 HEAD 口径以本文件第 1 节的现场复核为准：`bc1244df1530bd5678760e16444b4780bc5cd2fc`。下一轮任务应在报告开篇明确区分"任务基线 HEAD"与"最终交付 HEAD"，避免把 `86b97501…` 当成当前版本。

## 5. 交付目录与证据位置

- 最新交付：`docs/internal-readiness/final-internal-completion/`（10 份 Markdown + `GCOS_FINAL_INTERNAL_COMPLETION_MATRIX.csv` 143 行 + `SHA256SUMS` 277 条 + `evidence/`）。
- 前一轮：`docs/internal-readiness/next-platform-completion-commercial-closure/`（26+ 报告/CSV、evidence/**、SHA256SUMS 131 条）、`next-security-boundary-commerce-final/`、`next-platform-security-commerce-media/`、`phase-e-evidence-closure/`。
- 前端交接包：`docs/frontend-handoff/`（`0.1.0-m1a1` / OpenAPI `3.0.3`，77 页面 / 276 operations / 247 paths）。
- 统一源码基线：`docs/unified-completion/`（12 份顶层 + 13 份 contracts 机器证据）。
- 本交接包：`docs/handover/GCOS_CROSS_ACCOUNT_HANDOVER/`（本目录，尚未进 Git）。

## 6. 迁移台账状态

- 隔离 PG16 scratch 验证：0056–0060 65/0、0061–0064 192/0、0065 24/0、0066 108/0；Outbox 28/0；Media 故障注入 3/3、DRAFT HTTP 5/5。
- 权威 Ledger 未登记 0023–0066，`PHASE B: NOT AUTHORIZED`；生产库 / Migration 执行均未授权（G-08 / EXT-10）。
- 0067/0068 未写、未执行；禁止自行写迁移或改权威 Ledger。
