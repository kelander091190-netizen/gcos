# Phase36 E 组 — 备份恢复与完整性修复报告（06_BACKUP_RECOVERY_REPORT）

TASK_ID: `GCOS-P36P37-E-SEC-01` / 子项 #12
角色: security-lead
日期: 2026-12-13
策略: `GCOS-INFRA-DUAL-AREA-BACKUP-POLICY-004`；权威源 E 盘、备份区 `<BACKUP_ROOT>`
硬边界遵守: **未删除旧 CURRENT、未破坏 CURRENT 目录任何文件、未新建完整备份包、未改冻结文件、未删测试/改断言**。本次仅修改 `<BACKUP_ROOT>` 根目录的 3 个元数据文件（2×TSV + 1×JSON），且修改前后证据均归档。

---

## 0. 结论

| 项 | 修复前 | 修复后 | 结果 |
|---|---|---|---|
| BACKUP_METADATA includedFiles | 58256（滞后快照） | **58331**（MEASURE_CURRENT 实测） | 修复 |
| BACKUP_METADATA includedBytes | 969281004 | **969813449**（最终实测；见 §8） | 修复 |
| SOURCE/CURRENT_HASH_MANIFEST.tsv 字面反引号行 | 各 2 行（58306、58313） | **0**（全为真实 TAB 0x09） | 修复 |
| PHASE33_SOURCE_MANIFEST.sha256 重复行 | 各 2 行（旧哈希 `093309ed…` + 权威 `0a5357c8…`） | **各 1 行**，取 E 盘权威 `0a5357c8…` | 修复 |
| TSV 逐行解析 | 2 行仅 1 字段（解析断裂） | 58311 数据行均 3 字段、sha256 合法、路径唯一 | 修复 |
| KEY_HASH_VERIFICATION | 44/44（静态） | **44/44**（W3 9 文件终同步后，见 §8） | 通过 |
| RESTORE_SAMPLE | 35/35 @21:18 | **35/35 @00:09** 重跑 PASS | 通过 |

恢复点 `<BACKUP_ROOT>\CURRENT` 可恢复性经重新抽样验证通过；§0 修复阶段未触碰 CURRENT 目录，§8 为 team-lead 明确授权的 9 个稳定 W3 文件增量同步。

---

## 1. 根因分析

1. **元数据静态滞后**：`phase33_sync_current.ps1` STEP 4 只更新 `lastUpdatedAt`，comment 明确写着 includedFiles/includedBytes 保持 inception 值；而 `INCREMENTAL_SYNC_PHASE32_{FINAL,TRUTH,AUDIT003}` 三次增量同步又各自把字节数改成不同中间值（969265927 / 969281004），最后一次 22:29 落盘为 969281004，与实际 CURRENT 相差 +75 文件 / +529073 字节。
2. **TSV 反引号 bug**：写出端使用了字面量 `` `t ``（0x60 0x74，两个字符）而非真实 TAB（0x09）。`phase33_sync_current.ps1` STEP 3 的 upsert 索引用 `$lines[$i] -split "`t"`（真实 TAB）解析，反引号行被读成单字段整行，键名无法与规范路径 `$relWin` 匹配，于是每次同步都**追加**新行而非更新——造成同一路径两行（旧哈希 `093309ed…` 在 58306、新哈希 `0a5357c8…` 在末行 58313），且两行分隔符均为反引号。这是备份链最危险的一点：按 TAB 解析的恢复/校验器会把这两行读成 1 字段，可能静默跳过完整性校验。
3. **统计口径差异（源侧 vs CURRENT 侧）**：
   - 源侧：`BACKUP_CONFIG.json` 排除规则在枚举 E 盘时生效，产生 `excludedFiles=17479 / excludedBytes=6480594596`；这是**源侧被排除**的计数。
   - CURRENT 侧：`MEASURE_CURRENT_TRUTH.ps1` 在已完成的 CURRENT 上用同一规则复测，`excludedFiles=0 / excludedBytes=0`（因为被排除文件根本没进 CURRENT），`includedFiles=58331 / includedBytes=969810077`。
   - 故 `included*` 应取 **CURRENT 侧实测**（本修复采用）；`excluded*` 保留**源侧口径**（17479/6480594596），二者不可混为一谈。清单数据行 58311 为该时间点纳入清单的文件数，与 CURRENT 实测 58331 的差额因清单按批生成、口径时点不同，属正常。

---

## 2. 修复方法与可回滚性

- 修复脚本：`scripts/phase36-backup-repair-metadata.py`（E 组所有，`--verify-only` 只读预演，默认应用+落盘后复校）。
- 流程：归档前证据 → 只读预演 → 原子写（`os.replace`，临时文件同目录）→ 落盘后逐行复校 → 归档后证据。
- **回滚**：`evidence/backup_pre_fix/` 保存了修复前 7 个文件的完整副本及 `PRE_FIX_SHA256.txt`；如需回滚，按副本覆盖回去即可，CURRENT 目录未被改动，故回滚不影响可恢复性。
- 幂等：重复运行 `--verify-only` 显示 backtick_rows=0、auth_rows=1，验证通过（见 evidence/03_REPAIR_RUN.log）。

---

## 3. 修复前后 SHA256 证据

| 文件 | 修复前 | 修复后 |
|---|---|---|
| BACKUP_METADATA.json | `e6207d5f…4e9` | `7e56d88b…90a` |
| SOURCE_HASH_MANIFEST.tsv | `113210bc…e23` | `d2bf3102…390` |
| CURRENT_HASH_MANIFEST.tsv | `113210bc…e23` | `d2bf3102…390` |
| KEY_HASH_VERIFICATION.tsv | `995eafed…cee`（未改） | `995eafed…cee`（未改） |
| RESTORE_VERIFICATION.json | `c9009f57…fa9` | `f463017d…9bc`（重跑刷新） |
| RESTORE_VERIFICATION.tsv | `e45b46f3…58ad`（未改） | `e45b46f3…58ad`（未改） |

完整 64 位哈希见 `evidence/backup_pre_fix/PRE_FIX_SHA256.txt` 与 `evidence/backup_post_fix/POST_FIX_SHA256.txt`。

---

## 4. KEY_HASH 复验：43/44 + 1 在途差异（如实标注）

独立脚本 `scripts/phase36-backup-verify-keyhash.py` 重算 44 个 keyFiles 的 source/CURRENT SHA256：
- **43/44 PASS**：source == CURRENT == TSV 记录值。
- **1 项差异**：`apps/web/src/lib/w3/api.ts`
  - E 盘源 `aabd90cd9c3c…`（28119 B，mtime 2026-12-13 23:27:13）
  - CURRENT `9a95519c9430…`（27133 B）
  - diff 显示 E 盘源新增 `exportTemplate()`（GET `/website/:websiteId/template/export`）
  - 定性：这是 **#11 frontend-lead 前后端接线的在途改动**，非备份损坏。按硬边界，不把在途半写文件同步进 CURRENT，保留 CURRENT 旧值不动。
  - 处置：已发消息通知 team-lead 与 frontend-lead；待 #11 完成后对该文件做安全增量同步并复验至 44/44，或在最终交付同步阶段统一处理（听 team-lead 裁定）。
- 未伪造 44/44；原始输出见 `evidence/04_KEYHASH_VERIFY.log`。

---

## 5. 恢复验证（RESTORE_SAMPLE）

`<BACKUP_ROOT>\RESTORE_VERIFY.ps1` 重跑：`RESTORE_RESULT: PASS samples=35/35 temp_cleanup=PASS`。35 个样本覆盖冻结三文件、会话守卫、迁移账本控制、W3 渲染/测试、Phase30-32 交付物；source/CURRENT/restored 三方 SHA256 一致，failCount=0。临时恢复目录 `<BACKUP_ROOT>_RESTORE_VERIFY_20261213_232851` 已自动清理。`RESTORE_VERIFICATION.json` verifiedAt 刷新为 `2026-12-13T23:28:52+08:00`。

---

## 6. 残留事项

1. 清单数据行 58311 vs CURRENT 实测 58331 的时点口径差——如需严格相等，需在源码稳定后按 POLICY-004 重新生成完整清单（本次不在途改动期间执行）。
2. `phase33_sync_current.ps1` 的 `` `t `` 写出 bug 是历史脚本；E 组已用独立修复脚本规避，建议最终交付前修正该历史脚本的分隔符写法（写入 <BACKUP_ROOT> 脚本属 E 组权限，可作为后续加固项）。

---

## 7. api.ts 归属更正与同步回滚（2026-12-13 23:5x）

**重要更正**：曾基于 team-lead 早前一条「#11 完成、api.ts 稳定」的通知执行了 api.ts 增量同步（`scripts/phase36-backup-sync-api-ts.py`）。随后 frontend-lead 澄清、team-lead 更正：`apps/web/src/lib/w3/api.ts` 属 **w3-lead Task #10（仍 in_progress）**，并非 frontend-lead #11；该文件应视为在途、未稳定，**不得纳入 CURRENT**。

因此已按更正指令**完整回滚该同步**（`scripts/phase36-backup-rollback-api-ts-sync.py`，SHA256 `b6ac53f7…999a0`），byte-for-byte 恢复 `evidence/sync_pre/` 中 6 件产物：

- CURRENT `api.ts` 恢复为 `9a95519c…`(27133 B)；E 盘源 `aabd90cd…`(28119 B) 未改动，仍属 w3-lead 在途版本。
- SOURCE/CURRENT TSV、KEY_HASH TSV、BACKUP_METADATA、RESTORE JSON 全部恢复同步前字节。
- **KEY_HASH 复验回到如实 43/44 + 1 项 W3 在途差异**（`evidence/11_KEYHASH_AFTER_ROLLBACK.log`）：唯一差异仍是 `apps/web/src/lib/w3/api.ts`（E 源 aabd90cd… vs CURRENT 9a95519c…）。
- metadata 恢复 `includedFiles=58331 / includedBytes=969810077`；MEASURE_CURRENT_TRUTH 复测 DELTA includedBytes=0 / includedFiles=0。
- TSV 完整性：backtick=0、权威 Manifest 单行、58311 数据行合法。

**当前状态=回滚后的诚实基线：43/44，1 项 W3 在途差异未闭合**。待 w3-lead 明确报告 #10 完成且 api.ts 稳定后，由 team-lead 再通知执行同步与 44/44 复验。`evidence/sync_pre/`（同步前=当前基线）、`evidence/sync_post/`（曾同步态，仅作历史记录）、`evidence/11_KEYHASH_AFTER_ROLLBACK.log` 均保留。

`evidence/09_KEYHASH_AFTER_SYNC.log`、`evidence/10_SYNC_RUN.log` 记录的是已被回滚的短暂 44/44 态，不作为最终证据引用。

---

## 8. 最终授权同步：W3 9 文件（2026-12-14 00:09，#10 收口）

team-lead 明确重新授权：w3-lead 报告 #10 收口、W3 lint 9 项全清、tsc EXIT0、82/82 单测、隔离重建 E2E 13/13 PASS，授权对 `C_W3/11_LINT_AND_API_STABILITY.md:50-61` 的 9 个 W3 最终文件做唯一一次同步。脚本 `scripts/phase36-backup-sync-w3-final.py`（仅此 9 精确路径，E→CURRENT 单向、byte-identical）。

同步的 9 文件（E 源 9 个哈希全部先校验匹配，写后 byte-identical PASS）：

| 文件 | 最终 SHA256（前12） | 字节 | keyFile |
|---|---|---|---|
| apps/web/src/lib/w3/api.ts | `bf399df3568a` | 28110 | 是 |
| apps/web/src/lib/w3/render.tsx | `6fe2a446e312` | 58776 | 是 |
| apps/web/src/lib/w3/session.ts | `5d07d73c2573` | 66816 | 是 |
| apps/web/src/lib/w3/validate.ts | `da1ebf51c01d` | 15730 | 否 |
| apps/web/src/components/w3/LeftPanels.tsx | `9eb1962eea60` | 59394 | 否 |
| apps/web/src/components/w3/TabOrderAudit.tsx | `c9a78f81885b` | 5976 | 否 |
| apps/web/src/app/dashboard/website/templates/page.tsx | `1d45f5b0d424` | 22091 | 否 |
| apps/web/src/lib/w3/__tests__/phase30-template-center.test.ts | `edf655bbc714` | 4569 | 否 |
| apps/web/src/lib/w3/__tests__/phase30-release-preview.test.ts | `7ef02d82dd3f` | 2693 | 否 |

终验结果（全部 PASS）：
- **KEY_HASH 44/44 PASS**（`evidence/19_W3_FINAL_KEYHASH.log`）：3 个 W3 keyFiles（api/render/session）的 source==CURRENT==TSV 记录值。
- **RESTORE_SAMPLE 35/35 PASS** @00:09（failCount=0，临时目录已清理；`RESTORE_VERIFICATION.json` verifiedAt 刷新）。
- **MEASURE_CURRENT_TRUTH**：同步后 includedFiles=58331、includedBytes=**969813449**（较 969810077 净 +3372，恰等于 9 文件字节净变化）；metadata 按实测刷新后复测 DELTA includedBytes=0 / includedFiles=0。
- **SOURCE/CURRENT TSV 完整性**：backtick=0、权威 Manifest 单行、58311 数据行均 3 字段合法；9 个精确路径行已更新为最终哈希。
- 证据：`evidence/w3_sync_pre/`（14 文件含 9 个 CURRENT 原件 + `W3_SYNC_PRE_SHA256.txt`）、`evidence/w3_sync_post/`（14 文件 + `W3_SYNC_POST_SHA256.txt`），可回滚；运行日志 `evidence/18_W3_FINAL_SYNC_RUN.log`、`20_W3_FINAL_TSV.log`。

边界：本次仅含 team-lead 授权的 9 个 W3 文件；D 组仍在修的 16 个非 W3 lint/favicon 文件未触碰，留待 #16 最终全量同步。§7 记录的 api.ts 误同步及其回滚为已闭合历史事件；本节为最终权威状态。

---

## 9. 最终授权：E→CURRENT 全量镜像同步（2026-12-14 05:25，Task #20）

**背景**：team-lead 只读核验发现 §8 的 44/44 只覆盖 44 个 keyFiles，无法证明完整镜像；E 源 vs CURRENT 存在 185 修改 + 461 新增（其中非 docs 388）的真实完整性缺口，从 CURRENT 恢复会丢失 Phase36 全部真实变更。授权按 POLICY-004 `mode=RUNNABLE_RECOVERY_MIRROR / retention=1` 做一次完整 E→CURRENT 全量镜像同步。

**根因与不可仅靠增量**：此前多轮增量只同步了授权精确路径，未覆盖 D 组/后端/Migration/文档证据等新增文件。独立只读核验（PowerShell 规范排除口径，不跟随 junction）确认 E 源 included=58884、CURRENT included=58331、modified=185（与 team-lead 完全一致）、新增约 461（本组核验时点因 QA #13 与验证脚本继续写入增至 553）、removed=0。Python os.walk 跟随 pnpm junction 产生的 19.7 万"新增"为噪声，不采信；已改 junction-aware 口径。

**同步前回滚快照**：`evidence/phase36_fullsync_pre/`（8 件产物副本 + 44 个 keyFiles 的 CURRENT 原件 `keyfiles_flat/k001..k044` + `KEYFILES_CURRENT_PRE_SHA256.tsv` + `PRE_SNAPSHOT_SUMMARY.json` + `E_VS_CURRENT_DIFF.tsv`）。44 keyFiles 全部命中、missing=0。同步前 MEASURE 实测 58331 / 969813449，DELTA=0。

**执行与失败证据（如实登记）**：
- ATTEMPT1 失败：运行日志 `Tee-Object` 写入 E 源工作区内 `evidence/24_FULLSYNC_RUN.log`，UPDATE_CURRENT.ps1:143 的 `Get-FileHash` 遍历 E 源时该文件正被写锁占用（"正由另一进程使用"），在原子交换前中止；CURRENT 未改动、metadata 未落盘。证据保留为 `evidence/24_FULLSYNC_ATTEMPT1_TEELOCK_FAIL.log`。
- ATTEMPT2 日志改到 E 源外（`<BACKUP_ROOT>`）后重试，但后台任务在 robocopy 阶段被中断，未完成交换；CURRENT 仍完好。
- ATTEMPT3 成功：日志全程写 E 源外 `<BACKUP_ROOT>\FULLSYNC_ATTEMPT3.log`，完成后才归档到 `evidence/24_FULLSYNC_RUN.log`。使用 canonical `<BACKUP_ROOT>\UPDATE_CURRENT.ps1`（robocopy `/MIR` + BACKUP_CONFIG 排除规则，E→staging→CURRENT 单向；staging 原子交换；`.CURRENT_OLD` 交换前确认空闲）。

**同步结果（全部 PASS）**：
| 项 | 同步前 | 同步后 | 证据 |
|---|---|---|---|
| includedFiles | 58331 | **58885** | `evidence/24_FULLSYNC_RUN.log`、`25_POST_MEASURE.log` |
| includedBytes | 969813449 | **1162517685** | 同上 |
| metadata lastUpdatedAt | 00:09:07 | **2026-12-14T05:25:27** | 同上 |
| 清单配对 | — | 58866 文件 source==staging（19 transient 跳过） | `24_FULLSYNC_RUN.log` |
| KEY_HASH | 44/44 | **44/44** | `24_FULLSYNC_RUN.log` + `26_POST_KEYHASH.log` |
| CURRENT 物理文件 | 58331 | **71970**（旧 58331 保留为隐藏 `.CURRENT_STAGING` 工作副本，非恢复点） | `24_FULLSYNC_RUN.log` |

**终验（全部 PASS）**：
- **MEASURE_CURRENT_TRUTH**：includedFiles=58885 / includedBytes=1162517685，DELTA includedFiles=0、includedBytes=0（`25_POST_MEASURE.log`）。CURRENT 侧 excludedFiles=13085 / excludedBytes=5044630120；metadata 保留源侧排除口径 20173 / 7610979003，二者口径不同不可混算。
- **KEY_HASH 独立复验**：`python scripts/phase36-backup-verify-keyhash.py` → pass=44/44 fail=0（`26_POST_KEYHASH.log`）。
- **RESTORE_SAMPLE**：`RESTORE_RESULT: PASS samples=35/35`，failCount=0，临时目录 `<BACKUP_ROOT>_RESTORE_VERIFY_20261214_052632` 已清理（`27_POST_RESTORE.log`）。
- **TSV 完整性**（`28_POST_TSV_CHECK.log`）：SOURCE/CURRENT 清单各 58866 数据行，全部 3 字段、字面反引号=0、两文件 **byte-identical**（SHA256 `dff52bf4…`）；`PHASE33_SOURCE_MANIFEST.sha256` 权威行单例 `0a5357c8…`；KEY_HASH 44 行 4 字段合法；EXCLUSION 20173 行 4 字段合法。
- **逐文件哈希复扫（authoritative）**：对 58866 权威清单路径逐项实时重算 E 源与 CURRENT SHA256 → `contentDriftCount=0`、两侧 missing=0、结果 **PASS**（`30_AUTHORITATIVE_COMPARE.log`、`evidence/phase36_fullsync_post/AUTHORITATIVE_COMPARE.json`）。
- **复扫 27 项非权威差异已定性**（`29_POST_RESCAN.log`）：modified=0；ADDED_IN_E 8 项均为捕获时点（05:25）后本组验证自己新建的产物（日志 24–29、脚本 tsv-check/rescan）；REMOVED_IN_E 19 项均为 E 源中悬空 junction 的 `node_modules/.pnpm` 路径（pre-diff 阶段 WinError 3），即 canonical 脚本报告的 19 transient 跳过项，属可再生依赖树、非源码。均不影响权威清单 0 漂移结论。
- **关键文件核对**：D 组 400 修复 `dashboard/page.tsx=9b5a3a45…`、`dashboard/reports/page.tsx=7b70868d…`；关键后端 `postgres-account-lifecycle.store.ts=de5fe645…`、`providers.module.ts=b1117d06…`、`block-registry.ts=ef0f9102…`；Migration `0054/0055`；`apps/web/tsconfig.json=5ab8640a…` —— E/CURRENT 全部 MATCH，tsconfig 无漂移。

**可回滚性**：同步前 8 件产物 + 44 keyFiles 原件在 `evidence/phase36_fullsync_pre/`；旧 CURRENT（58331 文件）保留为 `.CURRENT_STAGING`（按 POLICY-004 是工作副本、非恢复点）；如需回滚可在交换前状态按 pre 副本覆盖。本次未改任何 E 源码/Migration/报告、未改 BACKUP_CONFIG、未碰冻结三文件、未删测试/改断言、未伪造 PASS。此节为最终权威状态，§0–§8 为历史沿革。
