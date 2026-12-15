# 01 执行前保护：基线、备份与冻结边界

- 任务：`GCOS-PHASE-E-AUDIT-REMEDIATION-AND-CLOSURE`
- 执行日期（UTC+8）：2026-12-15 20:15 起
- 角色：WorkBuddy（代码修改、测试、构建、证据、提交）；ChatGPT（独立审计，不以自报结果代替验收）

## 1. 远端基线与分支边界

| 项 | 值 | 核对方式 |
|---|---|---|
| 交付分支 | `delivery/full-source-20261214` | `git ls-remote https://github.com/kelander091190-netizen/gcos.git refs/heads/delivery/full-source-20261214` |
| 远端 HEAD（基线） | `44cbb566f8ed6ceab5faa504637c022e5deb584e` | 同上，2026-12-15 20:15 核对 |
| `main` | `aeeb3afde795c2aa420bf9b8df99c031f2bffa6c` | 同上；本轮不修改、不合并、不建 PR、不强推 |

说明：基线 `44cbb566…` 即上一轮阶段 E 交付的文档回填提交，其父为交付主体 `c71b4b9985fefb29edcc48c21c6387170c0360e9`；工作区 `E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127` 为唯一权威源（无 `.git`），提交经临时克隆走本机 git HTTPS 凭据完成。

## 2. 备份

### 2.1 历史备份（保留，未清理）

`I:\GCOS` 既有完整备份 2 份（本轮开始前）：

- `GCOS_BACKUP_20261215_164701`（上一轮最终状态；`CURRENT` 指向，103,747/103,747 文件）
- `GCOS_BACKUP_20261215_021217`

### 2.2 本轮全量备份（`--code-change --no-prune`）

- 启动时间：2026-12-15 20:17:47（UTC+8），后台执行：
  `python GCOS_BACKUP_SYSTEM/gcos_backup.py backup --code-change --code-change-summary "GCOS-PHASE-E-AUDIT-REMEDIATION-AND-CLOSURE: ..." --no-prune`
- 说明：该次（20:17:47 启动）为第 1 次尝试，已于约 21:04 失败，日志保留为 `evidence/ev_backup_attempt1_failed.log`；第 2 次（21:10:41）失败日志 `evidence/ev_backup_attempt2_failed.log`；第 3 次（21:23:40 启动）成功，日志 `evidence/ev_backup.log`
- 备份 ID / 文件数 / 字节数 / CRC 校验结果：见本文 §2.4 回填段（已回填）

### 2.3 定向整改前快照（全量备份复制阶段并发保护）

因全量备份复制阶段耗时较长，在**第一次源码编辑之前**（2026-12-15 20:26 左右）对全部将触及的源码与文档做定向快照并逐个记录 SHA-256：

| 项 | 值 |
|---|---|
| 位置 | `E:\GCOS_PRE_REMEDIATION_SNAPSHOT_20261215` |
| 清单 | `SNAPSHOT_MANIFEST.json`（createdAt / baselineCommit / roots / 每文件 path+bytes+sha256） |
| 文件数 | 882 |
| 总字节 | 6,047,142 |
| 覆盖根 | `packages/shared/src`、`apps/api/src`、`apps/web/src`、`docs/internal-readiness/post-delivery-audit-remediation`、`scripts`、`packages/shared/package.json` |
| 排除 | `node_modules`、`__pycache__`、`.next`、`dist` |

用途：① 整改前后逐文件对比的原始副本；② 若全量备份复制阶段与编辑并发导致个别文件版本不确定，可用本快照 + 远端基线 `44cbb566…` 还原精确的整改前状态。

### 2.4 备份完成回填（2026-12-15 23:23 UTC+8，第三次尝试成功）

| 项 | 值 |
|---|---|
| 备份 ID | `GCOS_BACKUP_20261215_212340` |
| 位置 | `I://GCOS//GCOS_BACKUP_20261215_212340`（`--no-prune`，非破坏） |
| 启动 / 完成 | 第 3 次尝试 21:23:40 启动，进程 23:23:40 退出 `BACKUP_RC=0`（耗时 2h00m01s）；`manifests/BACKUP_META.json`：`created_at 2026-12-15T15:10:43+00:00`、`status` / `non_destructive_mode` / `retention_mode` 见文件；`trigger=CODE_CHANGE` |
| 文件数 | **106,174** |
| 总字节 | **27,146,882,962 B（≈25.28 GiB）** |
| zip | 21 个（`zip_count: 21`，脚本对每个 `.zip` 做 `testzip` 完整性检查） |
| 校验 | `verification: PASS`；`crc: PASS`；恢复样本 `sampled 12 / verified 12 / mismatches [] / result PASS`（确定性等距抽样 + 全部关键文件，复制到临时目录逐文件 SHA-256 复核后清理） |
| 缺失源（预先存在，非本轮造成） | `C://Users//Administrator//Downloads//GCOS (2).zip`、`C://Users//Administrator//Downloads//GCOS-Win11一键启动包`（历史已知缺失，脚本 `missing_files` 如实列出） |
| prune | `mode: NON_DESTRUCTIVE`、`action: PRUNE_SKIPPED`、`deleted: []`、`managed_count: 3`——保留全部历史备份：`GCOS_BACKUP_20261215_164701`、`GCOS_BACKUP_20261215_021217` 与本轮 `…_212340`，旧备份未移动/未删除/未覆盖 |
| 原始日志 | `evidence/ev_backup.log`（1,237 B，SHA-256 `7f93f898b8a22571f941b28c5b480c52e11eefed697149965c53d7966e57f23d`） |

**指针说明（防误读）**：备份工具日志 `current: GCOS_BACKUP_20261215_212340` 指其管理的备份集合当前项。`I://GCOS//CURRENT` 目录、`I://GCOS//CURRENT_HASH_MANIFEST.tsv`、`I://GCOS//BACKUP_METADATA.json` 属另一独立任务 `GCOS-BACKUP-CURRENT-INITIALIZATION-001`（2026-12-14 初始化的工作副本增量镜像，58,885 文件 / 1,162,517,685 B），**本轮 backup 工具未改写它们**（mtime 仍为 2026-12-14），不得把 `CURRENT` 目录当作本轮完整备份。

**失败尝试（如实记录，原始日志保留在 `evidence/`）**：

| 尝试 | 启动 | 失败时刻 | 现象 | 原因 | 日志 |
|---|---|---|---|---|---|
| 1 | 20:17:47 | ~21:04 | `copy_and_manifest` 的 `shutil.copy2` 抛 `FileNotFoundError [WinError 2]`（traceback 见日志） | 备份源 `workspace_full` 含 `apps/web/.next`，而 20:50 前后因 sandbox 批量删除阈值拦截至卡死而清空并重建 `.next`；备份源 `tmp_intermediates` 指向 `E://tmp`，本轮又在 `/e/tmp` 下做 git 克隆/校验/移动——复制阶段源文件消失 | `ev_backup_attempt1_failed.log`（1,349 B，`10a662e0…d3d`）；残留 `I://GCOS//.staging//FAILED_GCOS_BACKUP_20261215_201747` 未删 |
| 2 | 21:10:41 | ~21:16 | 同上（同一行号 traceback） | 当时仍在 `/e/tmp` 内做克隆校验与文件移动 | `ev_backup_attempt2_failed.log`（1,349 B，同 SHA—同一 traceback）；残留 `I://GCOS//.staging//FAILED_GCOS_BACKUP_20261215_211041` 未删 |
| 3 | 21:23:40 | 23:23:40 成功 | — | 启动前把 git 克隆移至 `C://Users//Administrator//gcos_git_work//`、停止一切对 `E://tmp` 的写入，运行期间不再触动该目录 | `ev_backup.log` |

- 失败残留：`I://GCOS//.staging//` 另有 2026-12-13 既有的 `FAILED_GCOS_BACKUP_20261213_162415`（非本轮）；3 个 FAILED 目录为失败尝试的不完整暂存（占用 I 盘空间，未自动清理；清理需独立授权，本轮未删）。
- 与定向快照（§2.3）的关系：全量备份第 3 次 21:23:40 启动，晚于全部源码改动（最晚 20:5x）与提交 1/2/3（21:15–21:17），故备份内的源码/测试/脚本为整改后最终状态；但备份启动后、完成前（21:24–23:23）仅做过文档回填写入（`07_FINAL_STATUS.md` §4.1、`14_FINAL_DELIVERY_REPORT.md` §8、`01` §2.4、`evidence/ev_INDEX.md` 与本表所列 `ev_backup*.log`），这些文档在备份中的版本可能为中间态，**最终以提交 4 为准**。整改前精确状态仍以定向快照（882 文件 SHA-256）+ 远端基线 `44cbb566…` 为准。

## 3. 冻结边界（执行前实测，整改后复核）

| 文件 | SHA-256 前 16 位（整改前） |
|---|---|
| `apps/api/src/auth/session.guard.ts` | `ae4ce7cd4bcafe66` |
| `apps/api/src/platform/platform.guard.ts` | `1f2cf6c27ef6fe05` |
| `packages/contracts/src/payment-state-machine.ts` | `b2eb4b063146dd3f` |
| `infrastructure/db/` UP 迁移文件数 | 57（本轮不新增/不修改） |

## 4. 本轮禁止事项（执行前声明）

- 不执行生产数据库操作、生产部署、真实 Provider 操作、未经授权的 Migration（`infrastructure/db` 迁移零改动）。
- 不修改 MFA shadow 状态（`MFA_ENFORCEMENT_MODE` 不变），不绕过 RLS。
- 不改变阶段 E 已冻结的资金、退款、结算与身份业务语义；金额字符串/BigInt 精确换算/`amountMinor` 数据合同与 `ISO_4217_EXPONENTS` 精度规则不回退；不重新引入前端固定 `/100`。
- 不修改 `main`、不强推、不擅自创建 PR；仅向 `delivery/full-source-20261214` 追加提交。
- 不启用真实 MinIO/ClamAV 外部服务；不宣称真实上传扫描链路已验收；不虚报漏洞扫描/渗透测试完成。
- 原 PRD 136 项完成矩阵不因本次整改自动升级；`COMMERCIAL_RELEASE=NOT_READY` 不变。
