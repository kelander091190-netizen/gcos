# Phase36 E 组 — 安全/可靠性修复与回滚清单（07_SECURITY_FIXES）

TASK_ID: `GCOS-P36P37-E-SEC-01` / 子项 #12
角色: security-lead
日期: 2026-12-13

---

## 1. 本次实际变更清单

| # | 变更 | 文件/位置 | 性质 | 回滚 |
|---|---|---|---|---|
| 1 | includedFiles 58256→58331、includedBytes 969281004→969810077、lastUpdatedAt 刷新 | `<BACKUP_ROOT>\BACKUP_METADATA.json` | 元数据口径修复（CURRENT 侧实测） | 用 `evidence/backup_pre_fix/BACKUP_METADATA.json` 覆盖 |
| 2 | 2 行字面反引号 `` `t `` → 真实 TAB 0x09；重复行折叠为 E 盘权威 `0a5357c8…` 单行 | `<BACKUP_ROOT>\SOURCE_HASH_MANIFEST.tsv`、`CURRENT_HASH_MANIFEST.tsv` | 完整性校验修复 | 用 pre_fix 的两个 TSV 副本覆盖 |
| 3 | 新增修复脚本（幂等、`--verify-only`） | `scripts/phase36-backup-repair-metadata.py` | E 组工具 | 删除脚本即可（不影响运行时） |
| 4 | 新增独立 KEY_HASH 复验脚本 | `scripts/phase36-backup-verify-keyhash.py` | E 组工具 | 同上 |
| 5 | 重跑恢复抽样刷新结果 | `<BACKUP_ROOT>\RESTORE_VERIFICATION.json`（35/35 PASS） | 验证产物 | 用 pre_fix 副本覆盖 |

**未变更**：CURRENT 目录任何文件、任何冻结文件、任何源码测试、RLS/SQL（db-lead #8 边界）、前端源码（frontend-lead #11 边界）。

---

## 2. 修复前后证据

- 修复前：`evidence/backup_pre_fix/`（7 文件 + `PRE_FIX_SHA256.txt`）。
- 修复后：`evidence/backup_post_fix/`（6 文件 + `POST_FIX_SHA256.txt`）。
- 完整哈希逐文件对照见 `06_BACKUP_RECOVERY_REPORT.md` §3。
- 任何修复失败均可回滚：因 CURRENT 目录未被触碰，回滚元数据后恢复点仍为原 35/35 可恢复状态。

---

## 3. 未执行/待裁定项（如实登记）

1. ~~**`apps/web/src/lib/w3/api.ts` KEY_HASH 差异（43/44）——未闭合**~~ **已闭合**：#10 收口后，team-lead 明确授权对 9 个 W3 最终文件做唯一一次同步（`phase36-backup-sync-w3-final.py`，含 api/render/session 三个 keyFiles），KEY_HASH 44/44、RESTORE 35/35、metadata 969813449、DELTA=0、TSV 合法。详见 06 报告 §8；同步前后证据 `evidence/w3_sync_pre/`、`evidence/w3_sync_post/`。§7 的误同步与回滚为已闭合历史事件。
2. **RLS 双 GUC 平台维口径**：属 db-lead #8，仅审计登记，未改 SQL。
3. **TSV 数据行 58311 vs CURRENT 实测 58331 时点口径差**：清单按批生成，差额为生成时点后增量入库文件；如需严格相等，待源码稳定后按 POLICY-004 重生成完整清单。
4. **历史脚本 `phase33_sync_current.ps1` 的 `` `t `` 写出 bug**：已通过独立修复脚本规避；根治建议在该脚本中把字面 `` `t `` 改为真实 TAB 转义（后续加固项）。
5. **需集成环境的故障注入**（Redis 断连、DB 连接失败、进程重启、长压测资源泄漏）：交 qa-lead #13；本次仅隔离单测 + 静态审计。
6. ~~**D 组 16 个非 W3 lint/favicon 文件**：仍在修，未纳入本次同步；按 team-lead 安排留待 #16 最终全量同步。本次仅授权同步 9 个 W3 文件。~~ **已闭合**：Task #20 E→CURRENT 全量镜像同步（见 06 报告 §9）已覆盖 D 组 16 文件、全部后端/Migration/文档证据。D 组 400 修复 `dashboard/page.tsx=9b5a3a45…`、`dashboard/reports/page.tsx=7b70868d…` 在 E/CURRENT 均 MATCH；`apps/web/tsconfig.json=5ab8640a…` 无漂移。

---

## 5. E→CURRENT 全量镜像同步变更清单（Task #20，2026-12-14 05:25）

| # | 变更 | 位置 | 性质 | 回滚 |
|---|---|---|---|---|
| 1 | CURRENT 全量镜像：58331→58885 文件、969813449→1162517685 字节 | `<BACKUP_ROOT>\CURRENT`（robocopy /MIR 单向 + staging 原子交换） | 恢复点完整性修复 | `evidence/phase36_fullsync_pre/`（8 件产物 + 44 keyFiles 原件）；旧 CURRENT 保留为 `.CURRENT_STAGING` |
| 2 | 重生成 SOURCE/CURRENT/EXCLUSION/KEY_HASH 四份 TSV + metadata 刷新 | `<BACKUP_ROOT>\*.tsv`、`BACKUP_METADATA.json` | 由 canonical UPDATE_CURRENT.ps1 生成 | 用 `phase36_fullsync_pre/` 同名副本覆盖 |
| 3 | FULLSYNC 快照/差异基线/TSV 校验/复扫/权威对账脚本（5 个） | `scripts/phase36-backup-fullsync-*.py/.ps1` | E 组只读工具 | 删除脚本即可，不影响恢复点 |
| 4 | 关键文件哈希核对（D 组 400/后端 3 项/Migration 0054-0055/tsconfig） | E/CURRENT 逐文件 SHA256 | 只读核对 | 无变更 |

**终验结果**：KEY_HASH 44/44、RESTORE 35/35、TSV byte-identical（58866 行、反引号 0、权威行单例）、权威清单 58866 路径逐项复扫 0 漂移、DELTA 0/0。失败历史：ATTEMPT1 日志自锁、ATTEMPT2 后台中断，证据 `24_FULLSYNC_ATTEMPT1_TEELOCK_FAIL.log` 保留；ATTEMPT3 成功日志 `24_FULLSYNC_RUN.log`。详见 06 报告 §9。

**硬边界遵守**：只做 E→CURRENT 单向；未改 E 源码/Migration/报告、未改 BACKUP_CONFIG、未碰冻结三文件、未删测试或改断言、未伪造 PASS；D14 属 qa-lead 独立终验，本组未执行。

---

## 4. 硬边界遵守声明

本次任务全程遵守：禁止真实身份证件/真实 Provider/生产 DB/生产部署；禁止绕过 RLS 或改冻结三文件；禁止删除旧 CURRENT 后再生成新备份；禁止破坏旧 CURRENT（CURRENT 目录零改动）；修复失败可回滚（前后证据齐全）；禁止删测试或改断言制造 PASS（84+22 测试为原样运行）。
