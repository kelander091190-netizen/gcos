# Phase36 E 组 — 证据索引与 SHA256（08_EVIDENCE_INDEX）

TASK_ID: `GCOS-P36P37-E-SEC-01`
角色: security-lead
日期: 2026-12-13

---

## 1. 交付报告

| 文件 | SHA256 |
|---|---|
| 01_ASSET_INVENTORY.md | `56fb2ea0db43821362c072d98312645e7a177e967dcb19a3ab24ca9d3709f96a` |
| 02_THREAT_MODEL.md | `c6ca259af856ea7fd5003a4e33c4d4e688bf9de2ea2a19fa48e9c98a787b43dc` |
| 03_PERMISSION_AUDIT.md | `b3f7df4def24d9a5df68b723c41ca3c225676c0acb57c695e6e7edcef74c64ff` |
| 04_PERFORMANCE_REPORT.md | `99b247319e45826a03c41665ff7bdc73ebc4dcbd1e4346fc4861379472407ba7` |
| 05_RELIABILITY_REPORT.md | `c3be923dc4b5a944083fdac72229596e83550352b4b1880c4a9f2c5ff3455180` |
| 06_BACKUP_RECOVERY_REPORT.md | `487d126bc1f48994d1decab52e11090f8c690fb6fc8900497ed7da4e2a3b5052` |
| 07_SECURITY_FIXES.md | `c96f5f4ac38c7b6c4872c1639fce905a6cc177bc272db53e60593a3d441a1e68` |
| 08_EVIDENCE_INDEX.md | （本文件，哈希随内容自变） |

## 2. 修复/复验脚本（E 组所有）

| 文件 | SHA256 |
|---|---|
| scripts/phase36-backup-repair-metadata.py | `262a27549c4ead9d236d8a7a36ee156aac28cbc6d9e0b06d1708d63ce78d9b57` |
| scripts/phase36-backup-verify-keyhash.py | `e6408a662b9cdfd02d2e356461c0bdc5a0d86817f44fc5c70678821ebc47591d` |
| scripts/phase36-backup-sync-api-ts.py | `d52000f31447d35af31ade2fa38363b5369613bb256ca2ff9d46941c3e5acd40` | 曾据错误归属执行、已回滚，仅作历史 |
| scripts/phase36-backup-rollback-api-ts-sync.py | `b6ac53f7541446f0a05b4bc93e3c6e447c124d4dadc909e984290864729999a0` | 回滚脚本（历史） |
| scripts/phase36-backup-sync-w3-final.py | `4301000ac656c5aa311dddb49412ca101e14de7a6693093f7e8bfd46f11020da` | **最终授权**：9 个 W3 文件同步 |
| scripts/phase36-backup-fullsync-pre-snapshot.ps1 | `b0cc581d874559c5b692813af2281a04c557c0ed04d1f1573bd87870c18ccbe1` | 全量同步前回滚快照 |
| scripts/phase36-backup-fullsync-diff-baseline.py | `46a202589371e6644ce7e4d90adf04e5c7c89e78e3c2cd8e887bc712e4448f0c` | 同步前差异基线（只读） |
| scripts/phase36-backup-fullsync-tsv-check.py | `b729ca047c6d71b5b66e7c6f9f4affa58924bb5dd74fd53f50ec0adb1a73113b` | 同步后 TSV 完整性校验 |
| scripts/phase36-backup-fullsync-rescan.py | `41aadb4ab5eab8ca694aabdf381fe757e92bb6d732e516fbeaf5b1b4277b9085` | 同步后 junction-aware 复扫 |
| scripts/phase36-backup-fullsync-authoritative-compare.py | `b63065927519087cb8746eef92b19825177731b043f1b09d2bdbba687c266982` | **权威** 58866 路径逐项哈希对账 |

## 3. 原始证据日志

| 文件 | SHA256 | 说明 |
|---|---|---|
| evidence/01_SURVEY_RAW.txt | `6fd5272922487a206a7b94c72385d820ce99397152d25a3a527de6afcf96cc28` | 安全资产静态调查 |
| evidence/02_BACKUP_RAW.txt | `b4235534aeb1851b5ac2c208d5fcd7808f00248cbd7a675d0a0007827e4fbc9f` | 备份修复前状态 |
| evidence/03_REPAIR_RUN.log | `3d063e08f43240f6a59a01d2e17d6f1397ba6a4b0c9fa046c3bdfbecfb691a0f` | 修复脚本运行与幂等复验 |
| evidence/04_KEYHASH_VERIFY.log | `142d87f6d95d1dbd96009443893c50d4ecac54389046eaa6c2d1852df73e1417` | KEY_HASH 43/44 + 在途差异 |
| evidence/05_PERMISSION_AUDIT_RAW.txt | `982845773af495648a25bb66eb8e5053acc56454389ac342ce839e6f44903d41` | 权限矩阵/MFA 策略摘录 |
| evidence/06_SECURITY_TESTS.log | `c5e3808ba655047c9c1bf5f25ffb2ddf3cb8faf914e823fdd81694e1b675e0fa` | 9 文件 84 测试 PASS |
| evidence/07_CRYPTO_BENCH.log | `2e572e39c5c9ecd8cf6107cad1acd326ae1a7d6d3563757af3cb65e698d570e6` | 加密原语微基准 |
| evidence/08_WORKER_TESTS.log | `c82f85221c2de92e6437a30c011ee079f01b9ad10ba8291c455d65d53a88731d` | Worker 6 文件 22 测试 PASS |
| evidence/09_KEYHASH_AFTER_SYNC.log | `c1d45f093edbfa12c62a06d5f33bb94f71d661af8a551450b85a566e608014c5` | 曾同步态 44/44（已回滚，仅历史） |
| evidence/10_SYNC_RUN.log | `4849a8516a739315f1d5a56d20fb94d98c1c171c9f4c02160758e64c4d6f13c6` | 曾同步运行日志（已回滚，仅历史） |
| evidence/11_KEYHASH_AFTER_ROLLBACK.log | `142d87f6d95d1dbd96009443893c50d4ecac54389046eaa6c2d1852df73e1417` | 历史：回滚态 43/44 |
| evidence/12_FINAL_SYNC_RUN.log | `258f1334e2d0ff0c20ef56a71b13f503a610e90b8135e370f73822d4e468a2ef` | 历史：曾授权同步（已回滚） |
| evidence/13_FINAL_KEYHASH.log / 14_FINAL_TSV_CHECK.log / 15_SOURCE_DRIFT_INVESTIGATION.log | — | 历史：源漂移调查 |
| evidence/16_FINAL_ROLLBACK.log | `d12d64edc26c917f174796393dd840f693426a4b10e338a517ecc42d914777b0` | 历史：回滚执行 |
| evidence/17_KEYHASH_POST_FINAL_ROLLBACK.log | `d5e794a9106e1f9ab0d7afb1d7d7084134ff03ed82dcf7c58953a678f6efe257` | 历史：回滚后 41/44（W3 3 文件在途） |
| evidence/18_W3_FINAL_SYNC_RUN.log | `fa5d38e0d2ef95372d1466f2cb630b8a3d849fb47975dedf7d35984e425039c6` | **最终** 9 W3 文件同步运行日志 |
| evidence/19_W3_FINAL_KEYHASH.log | `c1d45f093edbfa12c62a06d5f33bb94f71d661af8a551450b85a566e608014c5` | **最终** KEY_HASH 44/44 PASS |
| evidence/20_W3_FINAL_TSV.log | `bfab0fc8bf92d5e7661e72259b8aaa35e29fa40594980dc920ca38bc694f9417` | **最终** TSV 完整性 PASS |
| evidence/21_PRE_SNAPSHOT.log | `301cf1d5158a451f973a3548f5cff69adcf13b6953e15da032a914be874ade6c` | 全量同步前回滚快照（8 产物 + 44 keyFiles 原件） |
| evidence/21_PRE_SNAPSHOT_ATTEMPT1_MAXPATH_FAIL.log | `727f2e3c9f00b06a7bc896226a9d8489ead3e5cd93c85ee04e17f21321cb29c5` | 快照首次 MAX_PATH 失败（历史） |
| evidence/22_PRE_DIFF_BASELINE.log | `9dc155e6cd8df7344ca7b5fc012c1511b435e26fe4820b5551da9150f0b35ead` | 同步前独立差异基线（185 修改，与 lead 一致） |
| evidence/23_PRE_MEASURE.log | `2298e9328037f21c17fc572a59d355c98f63a15a5ec8b8dcbbb562370ea826f2` | 同步前 MEASURE 实测 58331/969813449 |
| evidence/24_FULLSYNC_ATTEMPT1_TEELOCK_FAIL.log | `dad23ef844de87bedd5eeae875af460f2ecb085db207bab2006b892c73dc5f7f` | ATTEMPT1 日志自锁失败（历史证据，保留） |
| evidence/24_FULLSYNC_RUN.log | `f7aef113170b995049260948de84301216ee9a7d583f0412aaa852fb9320ab86` | **最终** ATTEMPT3 全量镜像成功日志 |
| evidence/25_POST_MEASURE.log | `69ecf27d2b99129a0991723f004b0a13cb04784d15d7de9b6e4673bc2a7646ec` | 同步后 MEASURE 58885/1162517685 DELTA=0 |
| evidence/26_POST_KEYHASH.log | `c1d45f093edbfa12c62a06d5f33bb94f71d661af8a551450b85a566e608014c5` | 同步后 KEY_HASH 44/44 PASS |
| evidence/27_POST_RESTORE.log | `8d0a2077598c1263aee16f34447d800ab8fe5217673f6475ce3b5de240050c95` | 同步后 RESTORE 35/35 PASS |
| evidence/28_POST_TSV_CHECK.log | `29af7ea0447666148cd7bb00471ff786a2c20e0325acd306b345029041bfe23f` | 同步后 TSV byte-identical/反引号 0/权威行单例 |
| evidence/29_POST_RESCAN.log | `d268d1b7480541cd88a52bde712510f13a954f20e4fe00bff782aae3f129a7d6` | 同步后 E/CURRENT 复扫（modified=0，27 项非权威差异已定性） |
| evidence/30_AUTHORITATIVE_COMPARE.log | `b01aa9cb1b05fcdb747fbf3c5c02e27ed3f686a63bdeda381b1847483d97cf8d` | **权威** 58866 路径逐项复扫 0 漂移 PASS |

## 4. 备份修复前后证据目录

- `evidence/backup_pre_fix/`：7 文件完整副本（SOURCE/CURRENT TSV、BACKUP_METADATA、KEY_HASH TSV、RESTORE JSON/TSV、BACKUP_CONFIG）+ `PRE_FIX_SHA256.txt`。
- `evidence/backup_post_fix/`：6 文件副本 + `POST_FIX_SHA256.txt`。
- `evidence/sync_pre/`、`evidence/sync_post/`（api.ts 早期误同步/回滚，历史）。
- `evidence/w3_sync_pre/`（最终 W3 同步前 14 文件含 9 个 CURRENT 原件 + `W3_SYNC_PRE_SHA256.txt`）、`evidence/w3_sync_post/`（同步后 14 文件 + `W3_SYNC_POST_SHA256.txt`）— **最终态证据，可回滚**。
- 最终状态：9 个 W3 文件已按 team-lead 授权同步（06 §8）；其后 Task #20 完成 **E→CURRENT 全量镜像同步**（06 §9），CURRENT 58331→58885 文件、969813449→1162517685 字节，权威清单 58866 路径逐项复扫 **0 漂移**，KEY_HASH 44/44、RESTORE 35/35、DELTA=0/0、TSV byte-identical。
- `evidence/phase36_fullsync_pre/`：全量同步前回滚快照（8 件产物副本 + `keyfiles_flat/k001..k044` 44 个 keyFiles CURRENT 原件 + `KEYFILES_CURRENT_PRE_SHA256.tsv` + `PRE_SNAPSHOT_SUMMARY.json` + `E_VS_CURRENT_DIFF.tsv`），可回滚。
- `evidence/phase36_fullsync_post/`：权威复扫结果 `AUTHORITATIVE_COMPARE.json` + `POST_RESCAN_DIFF.tsv`（27 项非权威差异明细）。
- 逐文件 SHA256 对照见 06 报告 §3、§8、§9；所有回滚只需用对应 pre 副本覆盖 <BACKUP_ROOT> 文件。

## 5. 冻结文件哈希（本组未触碰）

| 文件 | SHA256 |
|---|---|
| packages/contracts/src/payment-state-machine.ts | `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9` |
| apps/api/src/auth/session.guard.ts | `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de` |
| apps/api/src/platform/platform.guard.ts | `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81` |

## 6. 边界声明

所有证据均在隔离环境生成；未连接生产 DB/Provider、未真实部署、未改冻结文件、未删测试或改断言制造 PASS。
