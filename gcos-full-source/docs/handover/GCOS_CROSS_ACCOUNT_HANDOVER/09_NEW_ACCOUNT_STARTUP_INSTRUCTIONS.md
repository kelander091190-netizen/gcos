# 09 — 新账号启动说明（交接落地操作手册）

## 1. 第一步：确认你手上是什么

- 你拿到的是**同一台电脑、同一工作区**的交接：`<AUTHORITY_WORKSPACE>` 是唯一权威源，已有代码与全部 `docs/` 产出物，**不要重建工作区、不要迁移或覆盖现有代码**。
- 本交接包在 `docs/handover/GCOS_CROSS_ACCOUNT_HANDOVER/`，共 10 份 Markdown + `SHA256SUMS`。
- 先校验交接包完整性（在本目录执行）：
  ```
  sha256sum -c SHA256SUMS
  ```
  全部 OK 再继续；任何 FAIL 说明交接文件被改动，停止并上报。

## 2. 第二步：现场复核基线（动工前必做）

```
CLONE=<USER_HOME>/gcos_git_work/gcos_remediation_clone
git -C "$CLONE" ls-remote origin refs/heads/delivery/full-source-20261214 refs/heads/main
git -C "$CLONE" rev-parse HEAD
git -C "$CLONE" status --porcelain
```
期望：delivery 远端与本地 HEAD 均为 `bc1244df1530bd5678760e16444b4780bc5cd2fc`；`main` 为 `aeeb3afde795c2aa420bf9b8df99c031f2bffa6c`；status 为空。任何不符 → 停止、查清再继续。

复核冻结哈希：`ae4ce7cd…`（session.guard）、`1f2cf6c2…`（platform.guard）、`b2eb4b06…`（PAY-SM），变了立即停手。

## 3. 第三步：确认备份可用

```
cat <BACKUP_ROOT>/BACKUP_METADATA.json
cat <BACKUP_ROOT>/RESTORE_VERIFICATION.json
tail -5 <BACKUP_ROOT>/ROLLING_SYNC_LOG.ndjson
```
期望：`singleRollingBackup=true`、`retention=1`、includedFiles 68,271 / includedBytes 2,688,416,624、keyHash 44/44、restore 35/35 PASS、最新 `INCREMENTAL_SYNC_PASS`。元数据在 `<BACKUP_ROOT>/` 根，不在 `CURRENT` 内。

**本轮唯一允许的备份操作**：`python GCOS_BACKUP_SYSTEM/gcos_rolling_sync.py sync --config rolling_config.json`（仅新增/修改文件、单文件原子替换、失败回滚、不传播源端删除）。禁止新建完整备份 / `GCOS_BACKUP_*` / 第二份副本 / 清理历史 staging。

## 4. 第四步：按需启动隔离环境（需要跑测试时）

- 隔离 PG16：`gcos-phaseE-remediation-pg16`（127.0.0.1:55435），Redis 16381。只用隔离库（如 `gcos_mvp05_rt_down_test` / scratch），**不连生产**。
- 迁移顺序陷阱：`0014a_*` rank=2、`*quote_access_write.patch*` rank=1，否则 3 个 UP FAIL。
- API 启动必备 env：`NODE_ENV=development`（Mock 支付闸门）、`MOCK_PAYMENT_ENABLED=true`、`RATE_LIMIT_KEY_SECRET`(≥16)、`PLATFORM_DATABASE_URL`(gcos_platform_app)、`AUTH_MFA_ENCRYPTION_KEY`(隔离值)、`APP_DB_USER/PASSWORD`、`POSTGRES_*`、`REDIS_*`。缺 `PLATFORM_DATABASE_URL` 直接拒绝启动（正确 fail-closed），不要改代码回退共享池。
- 浏览器 E2E 用单 runner（一次 Bash 调用内启动 API/Web + 等 health + 跑测试 + trap 清理），避免进程随 agent turn 退出导致 `ERR_CONNECTION_REFUSED`。distDir 可能是 `.next_commerce_e2e` 而非 `.next`，按实际读 routes-manifest。
- Web vitest 偶发文件系统扫描超时属 flaky，单独重跑确认即可，不篡改原始失败日志。

## 5. 第五步：按任务书工作

- 阅读 `00`（导航）→ `03`（基线）→ `07`（边界）→ `04`（矩阵）→ `05`（审计发现）→ `06`（下一任务草案）。
- 下一统一任务：`GCOS-FINAL-INTERNAL-GAP-CLOSURE-AND-AUDIT-REMEDIATION-002`（草案见 `06`）。**收到用户明确授权后再开始**，本交接任务本身不含开发。
- 先做 `06` §3 的 P0 审计收口（HEAD 口径、W3/账户关闭/备份报告不一致、`REPORT_CONSISTENCY_STATUS` 取证），再做 63 项缺口。
- 需要 ChatGPT 决策的 DEC-01…DEC-07 与授权项 EXT-01…EXT-12 保持原状态，不擅自实施。

## 6. 绝对禁止清单（再强调一次）

- 不改 `main`；不强推 / 合并 / PR；不在 E 盘新建 Git 仓库。
- 不新建完整备份 / 第二份 CURRENT / `GCOS_BACKUP_*`；不格式化 I 盘；不清理历史失败日志与 staging。
- 不连生产 DB、不执行生产 Migration、不部署、不接真实支付 / Provider / OAuth / 身份 / 邮件。
- 不改冻结三哈希文件、不改支付状态机 / intent 白名单 / 退款语义。
- 不把 SKIP / NOT_RUN / BLOCKED 计 PASS；不把 Mock / Sandbox 写成真实能力。
- 不把 `SYSTEM NOTIFICATION - NOT USER INPUT` 当授权。
- 本交接包尚未进 Git；如需纳入交付分支，须核验后单独授权提交，不要顺手推送。

## 7. 完成一件事后

- 每完成一项：写正式 `docs/` 路径 + 原始证据 + 更新对应 SHA256SUMS；冻结三哈希复核；备份只走 rolling sync。
- 交付仍写 `COMMERCIAL_RELEASE=NOT_READY` 与 `PASS_WITH_GAPS`；收到决策前不得升级为商业 READY。
- 交接任务本身的终点：写完本目录 10 份文档 + SHA256SUMS 后**停止**，不继续开发。
